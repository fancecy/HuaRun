import type { MainOverlay } from "./main-overlay.js";
import { ajv } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import { assertUserAgentProfile } from "../../shared/user-agent-profile.js";
import { DEVELOPED, EU_MEMBERS } from "../generated/main.js";
import {
  baselineCatalogue,
  baselinePathway,
  baselineRuleIdentity,
} from "./baseline-catalogue.js";
import { hkAdapter } from "./hk.js";
import { catalogueDetail, COUNTRY_EN, geographyKeeps } from "./main.js";
import { mainPathwayAdapter } from "./main-pathways.js";
import {
  pathwayModules,
  type ModuleAdapter,
  type PathwayFilters,
  type PathwayId,
  type PathwayModule,
  type PathwayScope,
} from "./pathway-types.js";
import { studentAdapter } from "./student.js";

export type {
  BaselinePathway,
  BranchResult,
  ConditionResult,
  ConditionStatus,
  MatchStatus,
  PathwayEvaluation,
  PathwayFilters,
  PathwayId,
  PathwayModule,
  PathwayScope,
  PathwaySource,
  RuleRequirement,
  SourceLocator,
} from "./pathway-types.js";
export { baselineRuleIdentity };

const adapters: Record<PathwayModule, ModuleAdapter> = {
  main: mainPathwayAdapter,
  student: studentAdapter,
  hk: hkAdapter,
};
const types = [...new Set(baselineCatalogue.map((row) => row.type))];
const enumeration = (values: readonly string[]) => ({
  type: "string",
  enum: values,
});
const selection = (values: readonly string[]) => ({
  type: "array",
  items: enumeration(values),
  uniqueItems: true,
  maxItems: values.length,
});
const supportedFilters = {
  type: "object",
  properties: {
    destinations: selection(Object.keys(COUNTRY_EN)),
    regions: selection(["asia", "eu", "na", "oc", "latam", "other"]),
    types: selection(types),
    developed: { type: "boolean" },
    excludes: selection([
      "noStudy",
      "noMoney",
      "noLang",
      "noOffer",
      "noInvest",
    ]),
  },
  additionalProperties: false,
};
const validateScope = ajv.compile<PathwayScope>({
  type: "object",
  properties: {
    modules: { ...selection(pathwayModules), minItems: 1 },
    filters: supportedFilters,
    pathway_ids: {
      type: "array",
      items: {
        type: "string",
        pattern: "^(main|student|hk):[a-z0-9][a-z0-9-]*$",
        maxLength: 100,
      },
      uniqueItems: true,
      maxItems: 190,
    },
  },
  required: ["modules"],
  additionalProperties: false,
});

function scopeRows(scope: unknown) {
  if (!validateScope(scope)) throw new AppError("VALIDATION_ERROR", 422);
  const { modules, filters = {}, pathway_ids: ids } = scope;
  if (filters.excludes?.length && modules.some((module) => module !== "main"))
    throw new AppError("VALIDATION_ERROR", 422, false, {
      unsupported_filter: "excludes",
    });
  if (
    filters.types?.some(
      (type) =>
        !baselineCatalogue.some(
          (row) => modules.includes(row.module) && row.type === type,
        ),
    )
  )
    throw new AppError("VALIDATION_ERROR", 422, false, {
      unsupported_filter: "types",
    });
  for (const id of ids ?? []) {
    const row = baselinePathway(id);
    if (!row || !modules.includes(row.module))
      throw new AppError("VALIDATION_ERROR", 422, false, {
        invalid_scope: "pathway_ids",
      });
  }
  const candidates = baselineCatalogue.filter(
    (row) =>
      modules.includes(row.module) && (!ids || ids.includes(row.pathway_id)),
  );
  const matches = (
    row: (typeof candidates)[number],
    filters: PathwayFilters,
  ) => {
    if (row.module === "main")
      return geographyKeeps(
        { country: row.destination, type: row.type },
        filters,
      );
    return (
      (!filters.destinations?.length ||
        filters.destinations.includes(row.destination) ||
        (row.destination === "欧盟" &&
          filters.destinations.some((country) => EU_MEMBERS.has(country)))) &&
      (!filters.types?.length || filters.types.includes(row.type)) &&
      (!filters.regions?.length ||
        (row.region !== null && filters.regions.includes(row.region))) &&
      (!filters.developed || DEVELOPED.has(row.destination))
    );
  };
  return {
    modules,
    filters,
    rows: candidates.filter((row) => matches(row, filters)),
    candidates,
  };
}

export function listBaselinePathways(scope: unknown) {
  return scopeRows(scope).rows;
}

export function getBaselinePathwayDetails(
  pathwayId: PathwayId,
  overlays?: readonly MainOverlay[],
) {
  const row = baselinePathway(pathwayId);
  const detail = row && catalogueDetail(pathwayId);
  if (!row || !detail) throw new AppError("NOT_FOUND", 404);
  return {
    ...row,
    rule_requirements: adapters[row.module].rules(row, undefined, overlays),
    native_record: detail.native_record,
    supplements: "supplements" in detail ? detail.supplements : null,
    rule_identity: baselineRuleIdentity,
  };
}

export function describePathwayRequirements(
  scope: unknown,
  profile: unknown = {},
) {
  assertUserAgentProfile(profile);
  const { rows } = scopeRows(scope);
  return rows.map((row) => ({
    pathway_id: row.pathway_id,
    rules: adapters[row.module].rules(row, profile),
  }));
}

export function evaluateBaselinePathways(
  scope: unknown,
  profile: unknown,
  overlays?: readonly MainOverlay[],
  reviewed = false,
) {
  assertUserAgentProfile(profile);
  const { rows, modules, filters, candidates } = scopeRows(scope);
  const resultRows = new Set(rows.map((row) => row.pathway_id));
  const moduleResults = modules.map((module) =>
    adapters[module].evaluate(
      rows.filter((row) => row.module === module),
      profile,
      filters,
      overlays,
      reviewed,
    ),
  );
  return {
    kind: "baseline_replay" as const,
    rule_identity: baselineRuleIdentity,
    release_id: null,
    release_hash: null,
    recommendation_state: "not_approved" as const,
    warnings: ["UNREVIEWED_BASELINE", "FOR_EVALUATION_ONLY"],
    results: moduleResults.flatMap((group) => group.results),
    excluded: [
      ...candidates
        .filter((row) => !resultRows.has(row.pathway_id))
        .map((row) => ({
          pathway_id: row.pathway_id,
          reasons: ["GEOGRAPHY_OR_TYPE_FILTER"],
        })),
      ...moduleResults.flatMap((group) => group.excluded),
    ],
    unresolved_exclusions: moduleResults.flatMap(
      (group) => group.unresolved_exclusions ?? [],
    ),
  };
}
