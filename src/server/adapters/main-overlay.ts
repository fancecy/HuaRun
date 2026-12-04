import { createHash } from "node:crypto";
import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import { PATHWAYS } from "../generated/main.js";
import type {
  MainOverlay,
  OverlayKey,
  OverlayValue,
  PathwayId,
} from "./pathway-types.js";
export type { MainOverlay, OverlayKey, OverlayValue } from "./pathway-types.js";

export const overlayVersion = "typed-main-overlay-1";
const digest = { type: "string", pattern: "^[a-f0-9]{64}$" };
const id = { type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,159}$" };
const fields = [
  "rule_id",
  "pathway_id",
  "key",
  "unit",
  "base_hash",
  "base_value",
  "parent_hash",
  "parent_value",
  "value",
  "evidence_ids",
  "reason",
];
export const overlaySchema = {
  type: "object",
  additionalProperties: false,
  required: fields,
  properties: {
    rule_id: id,
    pathway_id: { type: "string", pattern: "^main:[a-z0-9-]+$" },
    key: { enum: ["age", "fundsUSD"] },
    unit: { enum: ["years", "USD_available"] },
    base_hash: digest,
    parent_hash: digest,
    base_value: {},
    parent_value: {},
    value: {},
    evidence_ids: {
      type: "array",
      items: id,
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
    },
    reason: { type: "string", minLength: 1, maxLength: 600 },
  },
};
const schemaValid = ajv.compile<MainOverlay>(overlaySchema);
export const sameValue = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);
export const ruleHash = (ruleId: string, value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify([overlayVersion, ruleId, value]))
    .digest("hex");
export const overlayDigest = (entries: readonly MainOverlay[]) =>
  createHash("sha256").update(JSON.stringify(entries)).digest("hex");
export function validOverlayValue(
  key: OverlayKey,
  value: unknown,
): value is OverlayValue {
  if (key === "age")
    return (
      Array.isArray(value) &&
      value.length === 2 &&
      value.every((n) => Number.isSafeInteger(n) && n >= 0) &&
      value[0] <= value[1]
    );
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 10_000_000
  );
}
export function originalOverlayValue(
  pathId: PathwayId,
  key: OverlayKey,
): OverlayValue | null {
  if (!pathId.startsWith("main:")) return null;
  const req = PATHWAYS.find((row) => row.id === pathId.slice(5))?.req;
  const value = req?.[key];
  return validOverlayValue(key, value) ? structuredClone(value) : null;
}
export function assertOverlay(value: unknown): asserts value is MainOverlay {
  if (
    !schemaValid(value) ||
    value.rule_id !== `${value.pathway_id}/req.${value.key}` ||
    value.unit !== (value.key === "age" ? "years" : "USD_available") ||
    !validOverlayValue(value.key, value.value) ||
    !validOverlayValue(value.key, value.parent_value) ||
    !sameValue(
      originalOverlayValue(value.pathway_id, value.key),
      value.base_value,
    ) ||
    value.base_hash !== ruleHash(value.rule_id, value.base_value) ||
    value.parent_hash !== ruleHash(value.rule_id, value.parent_value) ||
    sameValue(value.value, value.parent_value)
  )
    throw new AppError("POLICY_INVALID_OVERLAY", 422);
}
