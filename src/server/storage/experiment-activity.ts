import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import {
  maxClientMonotonicMs,
  type ExperimentActivity,
} from "../../shared/experiment-events.js";

export const activityTimeSchema = {
  type: "integer",
  minimum: 0,
  maximum: maxClientMonotonicMs,
};
const validateActivityTime = ajv.compile<number>(activityTimeSchema);
export function activityTime(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!validateActivityTime(value)) throw new AppError("VALIDATION_ERROR", 422);
  return value;
}

const target = { enum: ["recommendations", "comparison"] };
const runId = {
  type: "string",
  pattern: "^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",
};
const pathways = {
  type: "array",
  uniqueItems: true,
  maxItems: 190,
  items: {
    type: "string",
    maxLength: 100,
    pattern: "^(main|student|hk):[a-z0-9][a-z0-9-]*$",
  },
};
const activityFields = [
  ["recommendations_shown", { pathway_ids: pathways }],
  ["comparison_shown", {}],
  ["task_completed", { target }],
] as const;
const validateActivity = ajv.compile<ExperimentActivity>({
  oneOf: activityFields.map(([kind, fields]) => ({
    type: "object",
    properties: {
      event_type: { const: kind },
      run_id: runId,
      client_monotonic_ms: activityTimeSchema,
      ...fields,
    },
    required: ["event_type", "run_id", ...Object.keys(fields)],
    additionalProperties: false,
  })),
});
export function parseExperimentActivity(input: unknown) {
  if (!validateActivity(input)) throw new AppError("VALIDATION_ERROR", 422);
  return input;
}
