import { toolSchema } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import type { Config } from "../config.js";
import {
  consumePublicBudgetReservation,
  type PublicBudgetReservation,
} from "../storage/workflow-queue.js";
import { mockUserAgentCompletion } from "./user-agent-mock.js";
import { mockPolicyCompletion } from "./policy-mock.js";
export type Message = {
  role: string;
  content?: string | null;
  tool_call_id?: string;
  tool_calls?: any[];
};
export type UserAgentProviderPhase =
  | "user_agent_extract"
  | "user_agent_requirements"
  | "user_agent_match"
  | "user_agent_related"
  | "user_agent_question"
  | "user_agent_final";
export type ProviderPhase =
  "tool_turn" | "final_structured" | "policy_analysis" | UserAgentProviderPhase;
export type ToolDescriptor = {
  type: "function";
  function: { name: string; description: string; parameters: object };
};
export type ProviderRequest = {
  phase: ProviderPhase;
  messages: Message[];
  signal: AbortSignal;
  tools?: ToolDescriptor[];
  namedTool?: string;
  publicBudgetReservation?: PublicBudgetReservation;
};
export type ProviderResult = {
  message: any;
  usage: any;
  finishReason: string;
  requestId?: string;
  model?: string;
};
export interface Provider {
  kind: "mock" | "deepseek";
  generate(r: ProviderRequest): Promise<ProviderResult>;
  capabilities(): { toolCalling: boolean; structuredOutput: boolean };
}
export const toolDescriptor = {
  type: "function",
  function: {
    name: "match_pathways",
    description:
      "Replay the fixed original main engine against the saved structured profile. This is unreviewed engineering output, not immigration advice.",
    parameters: toolSchema,
  },
};
export class MockProvider implements Provider {
  kind = "mock" as const;
  calls = 0;
  constructor(
    public scenario = "success",
    public filters: Record<string, unknown> = {},
  ) {}
  capabilities() {
    return { toolCalling: true, structuredOutput: true };
  }
  async generate(r: ProviderRequest): Promise<ProviderResult> {
    this.calls++;
    if (this.scenario === "timeout") throw new AppError("LLM_TIMEOUT", 504);
    if (this.scenario === "network") throw new AppError("NETWORK_ERROR", 502);
    if (this.scenario === "auth")
      throw new AppError("PROVIDER_AUTH_ERROR", 502);
    if (this.scenario === "balance")
      throw new AppError("PROVIDER_INSUFFICIENT_BALANCE", 502);
    if (this.scenario === "rate_limit")
      throw new AppError("RATE_LIMITED", 429, true, { retry_after_ms: 1 });
    if (this.scenario === "upstream")
      throw new AppError("PROVIDER_UNAVAILABLE", 502, true);
    if (this.scenario === "slow") {
      await new Promise<void>((res, rej) => {
        const t = setTimeout(res, 200);
        r.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            rej(new AppError("LLM_TIMEOUT", 504));
          },
          { once: true },
        );
      });
    }
    const usage =
      this.scenario === "unknown_usage"
        ? null
        : {
            prompt_tokens: 120,
            completion_tokens: 50,
            total_tokens: 170,
            synthetic: true,
          };
    if (this.scenario === "refusal")
      return {
        message: { role: "assistant", content: null, refusal: "Refused" },
        usage,
        finishReason: "content_filter",
      };
    if (r.phase === "policy_analysis")
      return mockPolicyCompletion(r, this.scenario, usage);
    if (r.phase !== "tool_turn" && r.phase !== "final_structured")
      return mockUserAgentCompletion(r, this.scenario, usage);
    if (r.phase === "tool_turn") {
      if (this.scenario === "no_tool")
        return {
          message: { role: "assistant", content: "No tool" },
          usage,
          finishReason: "stop",
        };
      const args =
        this.scenario === "extra_args"
          ? { modules: ["main"], filters: {}, profile: { age: -1 } }
          : { modules: ["main"], filters: this.filters };
      const call = {
        id: "mock_call_" + this.calls,
        type: "function",
        function: {
          name:
            this.scenario === "unknown_tool"
              ? "publish_rules"
              : "match_pathways",
          arguments:
            this.scenario === "invalid_arguments" ? "{" : JSON.stringify(args),
        },
      };
      return {
        message: {
          role: "assistant",
          content: null,
          tool_calls:
            this.scenario === "duplicate_tool" ? [call, call] : [call],
        },
        usage,
        finishReason: "tool_calls",
      };
    }
    const payload = JSON.parse(
      r.messages.findLast((m) => m.role === "tool")!.content!,
    );
    const answer = {
      run_id: payload.run_id,
      highlight_pathway_ids: payload.top
        .map((p: any) => p.pathway_id)
        .slice(0, 3),
      next_action: "view_results",
      message_code: payload.total ? "results_ready" : "no_matching_paths",
    };
    if (this.scenario === "unknown_id")
      answer.highlight_pathway_ids = ["main:made-up"];
    const content =
      this.scenario === "blank"
        ? "   "
        : this.scenario === "invalid_json"
          ? "not json"
          : this.scenario === "truncated"
            ? '{"run_id":'
            : JSON.stringify(answer);
    return {
      message: { role: "assistant", content },
      usage,
      finishReason: this.scenario === "truncated" ? "length" : "stop",
    };
  }
}
export class DeepSeekProvider implements Provider {
  kind = "deepseek" as const;
  constructor(
    private config: Config,
    private transport: typeof fetch = fetch,
  ) {}
  capabilities() {
    return { toolCalling: true, structuredOutput: true };
  }
  async generate(r: ProviderRequest): Promise<ProviderResult> {
    const c = this.config;
    let authorized = c.liveApproved && r.phase !== "policy_analysis";
    if (r.publicBudgetReservation) {
      const scope = consumePublicBudgetReservation(
        r.publicBudgetReservation,
        c.publicLive,
      );
      authorized = Boolean(
        scope &&
        scope.phase === r.phase &&
        (scope.phase === "policy_analysis"
          ? c.policyLiveEnabled &&
            c.policyLiveNamespaces.includes(scope.namespace)
          : c.dataMode === "published_only" && !c.replay),
      );
    }
    if (!authorized || !c.apiKey)
      throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
    const body: any = {
      model: c.model,
      messages: r.messages,
      thinking: { type: "disabled" },
      max_tokens: c.maxTokens,
      stream: false,
    };
    if (r.phase === "tool_turn") {
      body.tools = [toolDescriptor];
      body.tool_choice = {
        type: "function",
        function: { name: "match_pathways" },
      };
    } else if (r.tools?.length) {
      body.tools = r.tools;
      body.tool_choice = r.namedTool
        ? { type: "function", function: { name: r.namedTool } }
        : "auto";
    } else body.response_format = { type: "json_object" };
    let response: Response;
    try {
      response = await this.transport(c.baseUrl + "/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + c.apiKey,
        },
        body: JSON.stringify(body),
        signal: r.signal,
      });
    } catch (error: any) {
      const connectFailure = [
        "ECONNREFUSED",
        "ENOTFOUND",
        "EAI_AGAIN",
        "UND_ERR_CONNECT_TIMEOUT",
      ].includes(error?.cause?.code);
      throw new AppError(
        r.signal.aborted ? "LLM_TIMEOUT" : "NETWORK_ERROR",
        502,
        !r.signal.aborted && connectFailure,
      );
    }
    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403)
        throw new AppError("PROVIDER_AUTH_ERROR", 502);
      if (status === 402)
        throw new AppError("PROVIDER_INSUFFICIENT_BALANCE", 502);
      if (status === 429) {
        const raw = response.headers.get("retry-after");
        let ms = raw ? Number(raw) * 1000 : 0;
        if (!Number.isFinite(ms))
          ms = Math.max(0, Date.parse(raw || "") - Date.now());
        throw new AppError("RATE_LIMITED", 429, true, {
          retry_after_ms: Number.isFinite(ms)
            ? Math.min(30000, Math.max(0, ms))
            : 0,
        });
      }
      throw new AppError(
        status >= 500 ? "PROVIDER_UNAVAILABLE" : "LLM_INVALID_OUTPUT",
        502,
        status >= 500,
      );
    }
    let json: any;
    try {
      json = await response.json();
    } catch {
      throw new AppError("LLM_INVALID_OUTPUT", 502);
    }
    const choice = json.choices?.[0];
    if (!choice?.message) throw new AppError("LLM_INVALID_OUTPUT", 502);
    // Deliberately discard raw content fields such as reasoning_content and provider error bodies.
    const m = choice.message;
    return {
      message: {
        role: "assistant",
        content: m.content,
        tool_calls: m.tool_calls,
        refusal: m.refusal,
      },
      usage: json.usage || null,
      finishReason: choice.finish_reason,
      requestId: response.headers.get("x-request-id") || undefined,
      model: typeof json.model === "string" ? json.model : undefined,
    };
  }
}
