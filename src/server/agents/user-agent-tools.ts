import { activityTimeSchema } from "../storage/experiment-activity.js";
import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import {
  userAgentFieldIds,
  type UserAgentFieldId,
} from "../../shared/user-agent-profile.js";
import {
  listBaselinePathways,
  type PathwayId,
  type PathwayScope,
} from "../adapters/module-adapters.js";
import { comparisonDimensions } from "../rules/comparison.js";
import type { ProviderResult, ToolDescriptor } from "../llm/provider.js";

const string = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
});
const enumOf = (values: readonly string[]) => ({
  type: "string",
  enum: values,
});
const array = (items: object, maxItems: number, minItems = 0) => ({
  type: "array",
  items,
  maxItems,
  minItems,
  uniqueItems: true,
});
const shape = (
  properties: Record<string, object>,
  required = Object.keys(properties),
) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const field = enumOf(userAgentFieldIds);
const pathwayId = {
  ...string(100),
  pattern: "^(main|student|hk):[a-z0-9][a-z0-9-]*$",
};
const catalogue = listBaselinePathways({ modules: ["main", "student", "hk"] });
const filters = shape(
  {
    destinations: array(
      enumOf([...new Set(catalogue.map((row) => row.destination))]),
      53,
    ),
    regions: array(enumOf(["asia", "eu", "na", "oc", "latam", "other"]), 6),
    types: array(enumOf([...new Set(catalogue.map((row) => row.type))]), 21),
    developed: { type: "boolean" },
    excludes: array(
      enumOf(["noStudy", "noMoney", "noLang", "noOffer", "noInvest"]),
      5,
    ),
  },
  [],
);
export const scopeSchema = shape(
  {
    modules: array(enumOf(["main", "student", "hk"]), 3, 1),
    filters,
    pathway_ids: array(pathwayId, 190),
  },
  ["modules"],
);

export const toolsetVersion = "user-agent-tools-2";
const definitions = {
  get_user_profile: {
    description:
      "Read selected confirmed fields needed by the current pathway scope.",
    schema: shape({ fields: array(field, 16, 1) }, []),
  },
  update_user_profile: {
    description:
      "Suggest planning fields supported by exact spans of the current message. This does not save confirmed values.",
    schema: shape({
      changes: array(
        shape({
          field,
          proposed: {
            anyOf: [
              shape({ state: { const: "known" }, value: {} }),
              shape({ state: { const: "unknown" } }),
            ],
          },
          span: shape({
            start: { type: "integer", minimum: 0, maximum: 8000 },
            end: { type: "integer", minimum: 1, maximum: 8000 },
            text: string(160),
          }),
          reason: enumOf([
            "literal",
            "normalized",
            "unit_preserving",
            "needs_clarification",
          ]),
        }),
        12,
      ),
    }),
  },
  get_profile_requirements: {
    description:
      "Find the missing conditions of the actual selected rule candidates.",
    schema: scopeSchema,
  },
  match_pathways: {
    description:
      "Execute the deterministic engine against the current saved profile and exact server-selected scope.",
    schema: scopeSchema,
  },
  explain_pathway: {
    description:
      "Read the trace of an actual pathway in the current screening run.",
    schema: shape({ pathway_id: pathwayId, branch_id: string(160) }, [
      "pathway_id",
    ]),
  },
  compare_pathways: {
    description:
      "Compare two to six actual paths from the current run using one profile and rules version.",
    schema: shape(
      {
        pathway_ids: array(pathwayId, 6, 2),
        dimensions: array(enumOf(comparisonDimensions), 7, 1),
      },
      ["pathway_ids"],
    ),
  },
  get_policy_evidence: {
    description:
      "Read stored evidence using IDs for one of the returned pathways. This tool cannot fetch URLs.",
    schema: shape(
      {
        pathway_id: pathwayId,
        rule_ids: array(string(160), 12, 1),
        evidence_ids: array(string(160), 12, 1),
      },
      ["pathway_id"],
    ),
  },
} as const;
export type UserAgentTool = keyof typeof definitions;
const validators = Object.fromEntries(
  Object.entries(definitions).map(([name, value]) => [
    name,
    ajv.compile(value.schema),
  ]),
) as Record<UserAgentTool, ReturnType<typeof ajv.compile>>;

export const toolsFor = (names: readonly UserAgentTool[]): ToolDescriptor[] =>
  names.map((name) => ({
    type: "function",
    function: {
      name,
      description: definitions[name].description,
      parameters: definitions[name].schema,
    },
  }));

export function evidenceToolFor(pathway: PathwayId): ToolDescriptor {
  return {
    type: "function",
    function: {
      name: "get_policy_evidence",
      description:
        "Read all stored evidence for the single supplied pathway in one call.",
      parameters: shape({ pathway_id: { type: "string", const: pathway } }),
    },
  };
}

export type TurnInput = {
  expected_profile_revision_id: string;
  action?: "message" | "continue" | "show_conditional_results";
  message?: string;
  client_monotonic_ms?: number;
  scope?: PathwayScope;
};
const validateTurn = ajv.compile<TurnInput>(
  shape(
    {
      expected_profile_revision_id: string(100),
      action: enumOf(["message", "continue", "show_conditional_results"]),
      message: string(8000),
      client_monotonic_ms: activityTimeSchema,
      scope: scopeSchema,
    },
    ["expected_profile_revision_id"],
  ),
);
export function parseUserAgentTurn(
  value: unknown,
): TurnInput & { action: NonNullable<TurnInput["action"]> } {
  if (!validateTurn(value)) throw new AppError("VALIDATION_ERROR", 422);
  const action = value.action ?? "message";
  if (
    action === "message" ? !value.message?.trim() : value.message !== undefined
  )
    throw new AppError("VALIDATION_ERROR", 422);
  if (value.scope) listBaselinePathways(value.scope);
  return { ...value, action };
}

export type AgentCall = {
  id: string;
  type: "function";
  function: { name: UserAgentTool; arguments: string };
};
export function readToolCall(
  result: ProviderResult,
  allowed: readonly UserAgentTool[],
  seen: Set<string>,
  optional = false,
) {
  if (result.message?.refusal || result.finishReason === "content_filter")
    throw new AppError("PROVIDER_REFUSAL", 502);
  const calls = result.message?.tool_calls;
  if (calls === undefined || (Array.isArray(calls) && !calls.length)) {
    if (optional && result.finishReason === "stop") return null;
    throw new AppError("TOOL_CALL_REQUIRED", 502);
  }
  if (
    !Array.isArray(calls) ||
    calls.length !== 1 ||
    result.finishReason !== "tool_calls" ||
    typeof calls[0]?.id !== "string" ||
    !/^[A-Za-z0-9._:-]{1,200}$/.test(calls[0].id) ||
    !calls[0].function ||
    typeof calls[0].function.arguments !== "string" ||
    calls[0].function.arguments.length > 20000
  )
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  const call = calls[0] as AgentCall;
  if (call.type !== "function" || !allowed.includes(call.function.name))
    throw new AppError("TOOL_NOT_ALLOWED", 502);
  if (seen.has(call.id) || seen.size >= 2)
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  let args: unknown;
  try {
    args = JSON.parse(call.function.arguments);
  } catch {
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  }
  if (!validators[call.function.name](args))
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  seen.add(call.id);
  return { call, args: args as Record<string, any> };
}

export function readJsonOutput(result: ProviderResult) {
  if (result.message?.refusal || result.finishReason === "content_filter")
    throw new AppError("PROVIDER_REFUSAL", 502);
  if (
    result.finishReason !== "stop" ||
    result.message?.tool_calls?.length ||
    typeof result.message?.content !== "string" ||
    result.message.content.length > 12000
  )
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  try {
    return JSON.parse(result.message.content) as unknown;
  } catch {
    throw new AppError("LLM_INVALID_OUTPUT", 502);
  }
}

export const validateQuestionChoice = ajv.compile<{
  questions: { field: UserAgentFieldId; option: number }[];
}>(
  shape({
    questions: array(
      shape({
        field,
        option: { type: "integer", minimum: 0, maximum: 1 },
      }),
      2,
      1,
    ),
  }),
);
export const validateFinalChoice = ajv.compile<{
  run_id: string;
  highlight_pathway_ids: string[];
}>(
  shape({
    run_id: string(100),
    highlight_pathway_ids: array(pathwayId, 3),
  }),
);
