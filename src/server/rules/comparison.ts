import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import type { PathwayId } from "../adapters/module-adapters.js";
import type { BoundCondition, BoundPathway } from "./rule-types.js";

export const comparisonDimensions = [
  "education",
  "experience",
  "language",
  "funding",
  "other",
  "work_rights",
  "duration",
] as const;
type Dimension = (typeof comparisonDimensions)[number];
type ComparisonRequest = {
  profile_revision_id: string;
  pathway_ids: PathwayId[];
  display_pathway_id?: PathwayId;
  dimensions?: Dimension[];
  source_turn_ids?: string[];
};
const uuid = {
  type: "string",
  pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",
};
const validate = ajv.compile<ComparisonRequest>({
  type: "object",
  properties: {
    profile_revision_id: uuid,
    display_pathway_id: { type: "string" },
    pathway_ids: {
      type: "array",
      minItems: 2,
      maxItems: 6,
      uniqueItems: true,
      items: {
        type: "string",
        pattern: "^(main|student|hk):[a-z0-9][a-z0-9-]*$",
        maxLength: 100,
      },
    },
    dimensions: {
      type: "array",
      minItems: 1,
      maxItems: comparisonDimensions.length,
      uniqueItems: true,
      items: { enum: comparisonDimensions },
    },
    source_turn_ids: {
      type: "array",
      minItems: 1,
      maxItems: 6,
      uniqueItems: true,
      items: uuid,
    },
  },
  required: ["profile_revision_id", "pathway_ids"],
  additionalProperties: false,
});
export function parseComparison(input: unknown) {
  if (!validate(input)) throw new AppError("VALIDATION_ERROR", 422);
  if (
    input.display_pathway_id !== undefined &&
    (input.source_turn_ids?.length !== 1 ||
      !input.pathway_ids.includes(input.display_pathway_id))
  )
    throw new AppError("VALIDATION_ERROR", 422);
  return input;
}

type Fact = {
  text_original: string;
  source_language: "zh";
  source_selector: string;
};
export type PathwayFacts = { duration: Fact | null; work_rights: Fact | null };
type CellState = "available" | "unknown" | "unavailable" | "incomparable";
type Cell = {
  pathway_id: PathwayId;
  state: CellState;
  conditions: BoundCondition[];
  fact: Fact | null;
  units: string[];
  evidence_ids: string[];
};

export function nativeFacts(
  native: unknown,
  module: BoundPathway["module"],
): PathwayFacts {
  if (!native || typeof native !== "object")
    return { duration: null, work_rights: null };
  const datum = native as {
    duration?: unknown;
    timeline?: { duration?: unknown };
    workRights?: unknown;
    facts?: Record<string, unknown>;
  };
  const fact = (value: unknown, selector: string): Fact | null =>
    typeof value === "string" && value.trim()
      ? {
          text_original: value,
          source_language: "zh",
          source_selector: selector,
        }
      : null;
  if (module === "main")
    return { duration: fact(datum.duration, "duration"), work_rights: null };
  if (module === "hk")
    return {
      duration: fact(datum.facts?.["首次逗留"], "facts.首次逗留"),
      work_rights: null,
    };
  return {
    duration: fact(datum.timeline?.duration, "timeline.duration"),
    work_rights: fact(datum.workRights, "workRights"),
  };
}

function comparisonCell(
  result: BoundPathway,
  dimension: Dimension,
  facts: PathwayFacts | undefined,
): Cell {
  const conditions = result.condition_states.filter(
    (condition) => condition.dimension === dimension,
  );
  const fact =
    dimension === "duration" || dimension === "work_rights"
      ? (facts?.[dimension] ?? null)
      : null;
  const assessed = conditions.filter(
    ({ status }) => status === "met" || status === "unmet",
  );
  const unknown = conditions.some(({ status }) => status === "unknown");
  const state = unknown
    ? "unknown"
    : assessed.length || fact
      ? "available"
      : "unavailable";
  return {
    pathway_id: result.pathway_id,
    state,
    conditions,
    fact,
    units: [
      ...new Set(conditions.flatMap(({ unit }) => (unit ? [unit] : []))),
    ].sort(),
    evidence_ids: [
      ...new Set(conditions.flatMap(({ evidence_ids }) => evidence_ids)),
    ],
  };
}

export function buildComparison(
  results: BoundPathway[],
  dimensions: readonly Dimension[] = comparisonDimensions,
  facts: ReadonlyMap<PathwayId, PathwayFacts>,
) {
  return {
    columns: results.map((result) => ({
      pathway_id: result.pathway_id,
      module: result.module,
      destination: result.destination,
      destination_label: result.destination_label,
      title: result.title,
      opportunity_kind: result.opportunity_kind,
      match_status: result.match_status,
      native_status: result.native_status,
      native_score: result.native_score,
      met: result.condition_states
        .filter(({ status }) => status === "met")
        .map(({ rule_id }) => rule_id),
      limitations: result.condition_states
        .filter(({ status }) => status !== "met")
        .map(({ rule_id }) => rule_id),
      missing_fields: result.missing_fields,
      source_review_state: result.source_review_state,
      sources: result.source_references,
      ...(result.primary_source ? { primary_source: result.primary_source } : {}),
      unmodeled_conditions: result.unmodeled_conditions,
      ...(result.recommendation_authority
        ? { recommendation_authority: result.recommendation_authority }
        : {}),
      ...(result.reference ? { reference: result.reference } : {}),
      ...(result.triage ? { triage: result.triage } : {}),
    })),
    rows: dimensions.map((dimension) => {
      const values = results.map((result) =>
        comparisonCell(result, dimension, facts.get(result.pathway_id)),
      );
      if (dimension === "funding") {
        const signatures = new Set(
          values
            .filter(({ units }) => units.length)
            .map(({ units }) => units.join(",")),
        );
        if (signatures.size > 1)
          for (const cell of values)
            if (cell.state === "available" && cell.units.length)
              cell.state = "incomparable";
      }
      return { dimension, values };
    }),
  };
}
