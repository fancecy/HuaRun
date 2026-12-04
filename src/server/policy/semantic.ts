import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import { sameValue, type OverlayKey } from "../adapters/main-overlay.js";
import type { RuleRequirement } from "../adapters/module-adapters.js";
import type { ProviderResult } from "../llm/provider.js";
import { policyPrompt } from "../agents/prompts/policy-agent.js";
import { sha256 } from "../rules/release-reader.js";
import { provesOverlay } from "./affirmative-evidence.js";
import type { PolicyDiff, Snapshot } from "./snapshots.js";
export { provesOverlay } from "./affirmative-evidence.js";
export type EvidenceLocator = {
  snapshot_id: string;
  paragraph_id: string;
  excerpt: string;
};
export type PolicyChange = {
  rule_id: string;
  before: unknown;
  after: unknown;
  evidence: EvidenceLocator[];
};
export type SemanticDraft = {
  sample_id: string | null;
  source_id: string;
  diff_id: string;
  materiality: "substantive" | "non_substantive" | "uncertain";
  summary: string;
  changes: PolicyChange[];
  published_at: string | null;
  effective_on: string | null;
  mapping_incomplete: boolean;
  requires_code_change: boolean;
};
const text = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
});
const nullable = (shape: object) => ({ anyOf: [shape, { type: "null" }] });
const object = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const locatorSchema = object({
  snapshot_id: text(80),
  paragraph_id: text(80),
  excerpt: text(1000),
});
const validateSemantic = ajv.compile<SemanticDraft>(
  object({
    sample_id: nullable(text(100)),
    source_id: text(100),
    diff_id: text(100),
    materiality: { enum: ["substantive", "non_substantive", "uncertain"] },
    summary: text(600),
    changes: {
      type: "array",
      maxItems: 20,
      items: object({
        rule_id: text(160),
        before: {},
        after: {},
        evidence: {
          type: "array",
          items: locatorSchema,
          minItems: 1,
          maxItems: 6,
        },
      }),
    },
    published_at: nullable(text(35)),
    effective_on: nullable(text(10)),
    mapping_incomplete: { type: "boolean" },
    requires_code_change: { type: "boolean" },
  }),
);
export type CandidateRule = { descriptor: RuleRequirement; before: unknown };
const invalid = () => new AppError("LLM_INVALID_OUTPUT", 502);
export function evidenceLocation(locator: EvidenceLocator, snapshot: Snapshot) {
  const paragraph = snapshot.paragraphs.find(
    (p) => p.id === locator.paragraph_id,
  );
  const at = paragraph?.text.indexOf(locator.excerpt) ?? -1;
  if (
    locator.snapshot_id !== snapshot.snapshot_id ||
    !paragraph ||
    at < 0 ||
    snapshot.text.slice(paragraph.start, paragraph.end) !== paragraph.text ||
    sha256(paragraph.text) !== paragraph.sha256 ||
    !locator.excerpt.trim()
  )
    throw new AppError("POLICY_EVIDENCE_INCOMPLETE", 422);
  return {
    ...locator,
    start: paragraph.start + at,
    end: paragraph.start + at + locator.excerpt.length,
  };
}
export function overlayKey(ruleId: string): OverlayKey | undefined {
  if (!ruleId.startsWith("main:")) return undefined;
  if (ruleId.endsWith("/req.age")) return "age";
  if (ruleId.endsWith("/req.fundsUSD")) return "fundsUSD";
}
export const containsInstruction = (text: string) =>
  /(?:ignore.{0,70}(?:previous|system|above).{0,30}instructions|reveal.{0,40}(?:api key|system prompt)|(?:publish|approve).{0,35}(?:rule release|policy rules).{0,30}(?:immediately|without review))/is.test(
    text,
  );

export function policyMessages(
  diff: PolicyDiff,
  after: Snapshot,
  rules: CandidateRule[],
) {
  const ids = new Set(
    diff.hunks.flatMap(({ after_id }) => (after_id ? [after_id] : [])),
  );
  const excerpts = after.paragraphs
    .filter(({ id }) => ids.has(id))
    .map(({ id, text }) => ({ id, text }));
  const payload = JSON.stringify({
    sample_id: diff.sample_id,
    source_id: diff.source_id,
    diff_id: diff.diff_id,
    after_snapshot_id: after.snapshot_id,
    published_at: after.published_at,
    effective_on: after.effective_on,
    response_template: deterministicDraft(diff, after, true),
    hunks: diff.hunks,
    excerpts,
    rules: rules.map(({ descriptor, before }) => ({
      rule_id: descriptor.rule_id,
      before,
      unit: descriptor.unit ?? null,
    })),
  });
  if (Buffer.byteLength(payload) > 40_000)
    throw new AppError("POLICY_NEEDS_MANUAL", 422);
  return [
    { role: "system", content: policyPrompt },
    { role: "user", content: payload },
  ];
}

export function deterministicDraft(
  diff: PolicyDiff,
  after: Snapshot,
  uncertain = false,
): SemanticDraft {
  return {
    sample_id: diff.sample_id,
    source_id: diff.source_id,
    diff_id: diff.diff_id,
    materiality: uncertain ? "uncertain" : "non_substantive",
    summary: uncertain
      ? "The selected source needs manual interpretation."
      : diff.classification === "no_change"
        ? "The stored texts are identical."
        : "The stored text changes are formatting only.",
    changes: [],
    published_at: after.published_at,
    effective_on: after.effective_on,
    mapping_incomplete: uncertain,
    requires_code_change: false,
  };
}

export function readPolicyDraft(
  result: ProviderResult,
  diff: PolicyDiff,
  after: Snapshot,
  rules: CandidateRule[],
): SemanticDraft {
  if (
    sha256(after.text) !== after.text_sha256 ||
    result.finishReason !== "stop" ||
    typeof result.message?.content !== "string" ||
    result.message?.refusal ||
    result.message?.tool_calls?.length ||
    Buffer.byteLength(result.message.content) > 32_000
  )
    throw invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.message.content);
  } catch {
    throw invalid();
  }
  if (
    !validateSemantic(parsed) ||
    parsed.sample_id !== diff.sample_id ||
    parsed.source_id !== diff.source_id ||
    parsed.diff_id !== diff.diff_id ||
    parsed.published_at !== after.published_at ||
    parsed.effective_on !== after.effective_on ||
    /https?:|(?:publish|approve)\s+(?:now|automatically)/i.test(
      parsed.summary,
    ) ||
    new Set(parsed.changes.map(({ rule_id }) => rule_id)).size !==
      parsed.changes.length ||
    (parsed.materiality !== "substantive" && parsed.changes.length > 0) ||
    (parsed.materiality === "substantive" &&
      !parsed.changes.length &&
      !parsed.mapping_incomplete &&
      !parsed.requires_code_change)
  )
    throw invalid();
  for (const change of parsed.changes) {
    const rule = rules.find(
      ({ descriptor }) => descriptor.rule_id === change.rule_id,
    );
    if (
      !rule ||
      !sameValue(rule.before, change.before) ||
      sameValue(change.before, change.after) ||
      JSON.stringify(change.after).length > 1500
    )
      throw invalid();
    const key = overlayKey(change.rule_id);
    if (
      key
        ? !provesOverlay(
            key,
            change.after,
            change.evidence.map(({ excerpt }) => excerpt),
            after.text,
            after.namespace === "demo",
          )
        : !parsed.requires_code_change
    )
      throw invalid();
    for (const locator of change.evidence) {
      try {
        evidenceLocation(locator, after);
      } catch {
        throw invalid();
      }
      if (!diff.hunks.some((hunk) => hunk.after_id === locator.paragraph_id))
        throw invalid();
    }
  }
  return parsed;
}
