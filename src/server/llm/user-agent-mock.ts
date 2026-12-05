import { randomUUID } from "node:crypto";
import type { ProviderRequest, ProviderResult } from "./provider.js";
import { mockMaltaCandidates } from "../agents/malta-offer-evidence.js";

type Choice = {
  field: string;
  proposed: { state: "known"; value: unknown } | { state: "unknown" };
  span: { start: number; end: number; text: string };
  reason: "normalized" | "unit_preserving" | "needs_clarification";
};

const nativeDestinations: Record<string, string> = {
  germany: "德国",
  canada: "加拿大",
  "hong kong": "中国香港",
  japan: "日本",
  australia: "澳大利亚",
  "new zealand": "新西兰",
  ireland: "爱尔兰",
  "united kingdom": "英国",
  france: "法国",
  malta: "马耳他",
};
const fragmentMoney = (raw: string) => Number(raw.replaceAll(",", ""));

// This deterministic test provider emits tool calls. The backend still validates
// every proposal, executes the actual rules, and produces all factual results.
function extract(message: string): Choice[] {
  const values: Choice[] = [];
  const propose = (
    field: string,
    match: RegExpMatchArray | null,
    value: unknown,
    reason: Choice["reason"] = "normalized",
  ) => {
    if (
      !match ||
      match.index === undefined ||
      match[0].length > 160 ||
      value === undefined
    )
      return;
    if (values.some((entry) => entry.field === field)) return;
    const start = match.index;
    values.push({
      field,
      proposed:
        reason === "needs_clarification"
          ? { state: "unknown" }
          : { state: "known", value },
      span: { start, end: start + match[0].length, text: match[0] },
      reason,
    });
  };

  const ageRange = message.match(
    /\b(?:age[d]?\s+(?:between\s+)?|(?:I am|I'm)\s+between\s+)(\d+)\s*(?:[-–]|and|to)\s*(\d+)(?!\w|[.,]\d)(?:\s*years old)?/i,
  );
  if (ageRange) {
    const min = Number(ageRange[1]),
      max = Number(ageRange[2]);
    if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max)
      propose("age", ageRange, { min, max });
  } else {
    const age =
      message.match(
        /\b(?:I am |I'm |aged? )(\d+)(?![\w]|[.,]\d)(?:\s*years old)?/i,
      ) ?? message.match(/(?<![\w.,+-])(-?\d+)\s*years old\b/i);
    const years = Number(age?.[1]);
    if (Number.isSafeInteger(years) && years >= 0) propose("age", age, years);
  }

  const degree = message.match(
    /\b(associate|bachelor(?:'s)?|master(?:'s)?|doctorate|phd)\b/i,
  );
  if (
    degree &&
    !/\b(?:no|never|not|without|didn't)\b[^.!?,]{0,30}$/i.test(
      message.slice(0, degree.index),
    )
  ) {
    const root = degree[1].toLowerCase().replace(/'s$/, "");
    const degrees: Record<string, number> = {
      associate: 2,
      bachelor: 3,
      master: 4,
      doctorate: 5,
      phd: 5,
    };
    propose("degree", degree, degrees[root]);
  }
  const study = message.match(
    /\b(?:studied|degree in) ([\p{L}][\p{L} +#-]{1,60}?)(?=[,.!?]| and\b| with\b|$)/iu,
  );
  if (study) propose("fieldOfStudy", study, study[1].trim());
  const experience = message.match(
    /\b(\d{1,2}(?:\.\d)?)\s+years?(?: of)?(?: [\p{L}-]+){0,3} experience\b/iu,
  );
  if (experience) propose("workExp", experience, Number(experience[1]));

  const budget = message.match(
    /\b(USD|CNY|HKD|EUR|GBP|CAD|AUD)\s+([0-9][0-9,]*)(?:\s*[-–]\s*([0-9][0-9,]*))?/i,
  );
  if (
    budget &&
    /\b(?:budget|savings|available funds|saved)\b/i.test(message) &&
    !/\b(?:salary|tuition|monthly|annually|per month|per year)\b/i.test(message)
  ) {
    propose(
      "funds",
      budget,
      {
        currency: budget[1].toUpperCase(),
        amount: budget[3]
          ? { min: fragmentMoney(budget[2]), max: fragmentMoney(budget[3]) }
          : fragmentMoney(budget[2]),
        period: "available",
      },
      "unit_preserving",
    );
  }
  const destination = message.match(
    /\b(?:working in|work in|interested in|considering|prefer) ([\p{L} ]+?)(?= and\b| or\b|[,.!?]|$)/iu,
  );
  if (destination) {
    const native = nativeDestinations[destination[1].trim().toLowerCase()];
    if (native) propose("destinationPreferences", destination, [native]);
  }
  const swedishAgreement = message.match(
    /\b(?:my employer and I|I and my employer) have both signed (?:an?|the) employment (?:agreement|contract) for (?:work|a job) in Sweden\b/i,
  );
  if (swedishAgreement)
    propose("swedenSignedEmploymentAgreement", swedishAgreement, true);
  const ambiguous = message.match(
    /\b(?:might|maybe|not sure whether I)\s+have\s+(?:an?\s+)?(?:job\s+)?offer\b/i,
  );
  if (ambiguous) propose("hasOffer", ambiguous, null, "needs_clarification");
  return [...values, ...mockMaltaCandidates(message)].slice(0, 12);
}

export function mockUserAgentCompletion(
  request: ProviderRequest,
  scenario: string,
  usage: ProviderResult["usage"],
): ProviderResult {
  const phase = request.phase;
  const last = request.messages.findLast((message) => message.role === "tool");
  const toolResult = last?.content ? JSON.parse(last.content) : {};
  const instruction = request.messages.findLast(
    (message) => message.role === "system",
  )?.content;
  let input: any = {};
  if (instruction?.startsWith("{")) input = JSON.parse(instruction);
  const user =
    request.messages.findLast((message) => message.role === "user")?.content ??
    "";
  const tool =
    request.namedTool ??
    (phase === "user_agent_related" && input.pathway_ids?.[0]
      ? "get_policy_evidence"
      : undefined);
  if (tool && scenario !== "no_tool") {
    let args: unknown = input.scope ?? { modules: ["main"] };
    if (phase === "user_agent_extract") args = { changes: extract(user) };
    if (phase === "user_agent_related")
      args = { pathway_id: input.pathway_ids[0] };
    if (scenario === "extra_args")
      args = { ...(args as object), release_id: "prohibited" };
    const call = {
      id: "mock_user_agent_" + randomUUID(),
      type: "function",
      function: {
        name: scenario === "unknown_tool" ? "publish_rules" : tool,
        arguments:
          scenario === "invalid_arguments" ? "{" : JSON.stringify(args),
      },
    };
    return {
      message: {
        role: "assistant",
        content: null,
        tool_calls: scenario === "duplicate_tool" ? [call, call] : [call],
      },
      usage,
      finishReason: "tool_calls",
    };
  }
  const answer =
    phase === "user_agent_question"
      ? {
          questions: (input.question_options ?? []).map(
            ({ field }: { field: string }) => ({ field, option: 0 }),
          ),
        }
      : phase === "user_agent_final"
        ? {
            run_id: input.run_id,
            highlight_pathway_ids: (input.pathway_ids ?? []).slice(0, 3),
          }
        : { acknowledgement: "ready", pathway: toolResult.pathway_id ?? null };
  if (scenario === "unknown_id" && "highlight_pathway_ids" in answer)
    answer.highlight_pathway_ids = ["main:invented"];
  const content =
    scenario === "blank"
      ? "   "
      : scenario === "invalid_json"
        ? "not json"
        : JSON.stringify(answer);
  return {
    message: { role: "assistant", content },
    usage,
    finishReason: scenario === "truncated" ? "length" : "stop",
  };
}
