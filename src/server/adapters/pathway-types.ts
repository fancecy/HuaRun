import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import type { Filters } from "../../shared/types.js";

export const pathwayModules = ["main", "student", "hk"] as const;
export type PathwayModule = (typeof pathwayModules)[number];
export type PathwayId = `${PathwayModule}:${string}`;
export type OpportunityKind =
  | "visa_or_residence"
  | "landing_option"
  | "education"
  | "training"
  | "visa"
  | "internship"
  | "aupair"
  | "employment"
  | "longStay"
  | "platform";
export type SourceLocator = {
  source_file: string;
  source_blob: string;
  source_sha256: string;
  baseline_commit: string;
  selector: string;
};
export type PathwaySource = {
  evidence_id: string;
  title_original: string | null;
  url: string | null;
  attribution:
    | "upstream_labelled_official"
    | "upstream_labelled_secondary"
    | "upstream_attribution"
    | "upstream_detail_link";
  source_review_state: "unreviewed_baseline" | "missing";
  reviewed_at: null;
  source: SourceLocator;
};
export type BaselinePathway = {
  pathway_id: PathwayId;
  native_id: string;
  module: PathwayModule;
  title: string;
  title_original: string;
  destination: string;
  destination_label: string;
  native_region: string | null;
  region: string | null;
  opportunity_kind: OpportunityKind;
  type: string;
  evaluation_state: "integrated" | "not_evaluated";
  evaluation_limit_reason: "NO_EXECUTABLE_NATIVE_CHECKS" | null;
  source_review_state: "unreviewed_baseline" | "missing";
  reviewed_at: null;
  upstream_date_label: { field: string; value: string } | null;
  origin: SourceLocator;
  source_references: readonly PathwaySource[];
  adapter_version: string;
};
export type ConditionStatus =
  "met" | "unmet" | "unknown" | "not_evaluated" | "not_applicable";
export type MatchStatus =
  | "matched"
  | "conditional"
  | "insufficient_information"
  | "unmet"
  | "not_applicable";
export type NativeStatus =
  "eligible" | "close" | "stretch" | "prepare" | "blocked" | "na";
export type ConditionKind = "hard" | "soft" | "informational";
export type RequirementDimension =
  "education" | "experience" | "language" | "funding" | "other";
export type OverlayValue = [number, number] | number;
export type OverlayKey = "age" | "fundsUSD";
export type MainOverlay = {
  rule_id: string;
  pathway_id: `main:${string}`;
  key: OverlayKey;
  unit: "years" | "USD_available";
  base_hash: string;
  base_value: OverlayValue;
  parent_hash: string;
  parent_value: OverlayValue;
  value: OverlayValue;
  evidence_ids: string[];
  reason: string;
};
export type RuleRequirement = {
  rule_id: string;
  branch_id: string | null;
  fields: UserAgentFieldId[];
  kind: ConditionKind;
  dimension: RequirementDimension;
  label_original: string | null;
  native_value?: unknown;
  unit?: string;
  origin: SourceLocator;
  evaluator_origin?: SourceLocator;
  evidence_ids: string[];
  source_review_state: "unmapped" | "missing";
  reviewed_at: null;
};
export type ConditionResult = RuleRequirement & {
  status: ConditionStatus;
  text_original: string | null;
  missing_fields: UserAgentFieldId[];
  uncertainty_reason?:
    | "native_list_unverified"
    | "native_current_study_assumption"
    | "native_graduation_window_unchecked";
};
export type BranchResult = {
  branch_id: string;
  native_branch_id: string;
  label_original: string;
  native_passed: boolean | null;
  hard_gaps: string[];
  soft_gaps: string[];
  conditions: ConditionResult[];
};
export type ProfileMappingGap = {
  field: UserAgentFieldId;
  reason:
    | "missing"
    | "unknown"
    | "declined"
    | "not_applicable"
    | "unsupported_precision"
    | "unsupported_value";
};
export type PathwayEvaluation = BaselinePathway & {
  match_status: MatchStatus;
  native_status: NativeStatus | null;
  native_score: number | null;
  hard_gaps: unknown[];
  soft_gaps: unknown[];
  notes_original: string[];
  condition_states: ConditionResult[];
  missing_fields: UserAgentFieldId[];
  mapping_gaps: ProfileMappingGap[];
  best_branch_id: string | null;
  branches: BranchResult[];
  unmodeled_conditions: string[];
  recommendation_state: "not_approved";
};
export type PathwayFilters = Omit<Filters, "types"> & { types?: string[] };
export type PathwayScope = {
  modules: PathwayModule[];
  filters?: PathwayFilters;
  pathway_ids?: PathwayId[];
};
export type ModuleEvaluation = {
  results: PathwayEvaluation[];
  excluded: { pathway_id: PathwayId; reasons: string[] }[];
  unresolved_exclusions?: {
    pathway_id: PathwayId;
    fields: UserAgentFieldId[];
  }[];
};
export type ModuleAdapter = {
  rules(
    pathway: BaselinePathway,
    profile?: UserAgentProfile,
    overlays?: readonly MainOverlay[],
  ): RuleRequirement[];
  evaluate(
    pathways: BaselinePathway[],
    profile: UserAgentProfile,
    filters: PathwayFilters,
    overlays?: readonly MainOverlay[],
    reviewed?: boolean,
  ): ModuleEvaluation;
};

export function nativeMatchStatus(status: NativeStatus): MatchStatus {
  if (status === "eligible") return "matched";
  if (status === "blocked") return "unmet";
  if (status === "na") return "not_applicable";
  return "conditional";
}
export function partialMatchStatus(conditions: ConditionResult[]): MatchStatus {
  if (
    conditions.some(({ status, kind }) => status === "unmet" && kind === "hard")
  )
    return "unmet";
  return conditions.some(({ status }) => status === "met" || status === "unmet")
    ? "conditional"
    : "insufficient_information";
}

export function requirementDimension(
  field: UserAgentFieldId,
): RequirementDimension {
  if (
    [
      "degree",
      "uniRank",
      "ugRank",
      "studyLoc",
      "yearsSinceGrad",
      "studentStage",
      "studentEducation",
      "studentStudy",
      "hkDegreeLoc",
      "hkFullTime",
      "hkGradYears",
    ].includes(field)
  )
    return "education";
  if (["workExp", "skills", "hkWorkExp"].includes(field)) return "experience";
  if (
    [
      "english",
      "french",
      "langs",
      "studentEnglish",
      "studentJapanese",
      "studentGerman",
    ].includes(field)
  )
    return "language";
  if (
    [
      "funds",
      "incomeType",
      "activeIncome",
      "passiveIncome",
      "studentCash",
      "studentTuition",
      "hkIncome",
    ].includes(field)
  )
    return "funding";
  return "other";
}

export function mappingGaps(
  profile: UserAgentProfile,
  fields: Iterable<UserAgentFieldId>,
  unsupported: Partial<
    Record<UserAgentFieldId, "unsupported_precision" | "unsupported_value">
  > = {},
): ProfileMappingGap[] {
  return [...new Set(fields)].sort().flatMap((field): ProfileMappingGap[] => {
    const value = profile[field];
    const reason =
      value?.state === "known"
        ? unsupported[field]
        : (value?.state ?? "missing");
    return reason ? [{ field, reason }] : [];
  });
}
