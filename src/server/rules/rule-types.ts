import type {
  BranchResult,
  ConditionResult,
  PathwayEvaluation,
  PathwaySource,
  RuleRequirement,
} from "../adapters/module-adapters.js";
import type { ReviewedEvidence, ruleCompatibility } from "./release-reader.js";
import type { ReferenceRecommendation } from "./reference-policy.js";
import type { PrimarySource } from "./primary-source.js";
import type { PathwayTriage } from "./pathway-triage.js";

export type RulePin = {
  data_mode: "baseline_replay" | "published_only";
  release_id: string | null;
  release_hash: string | null;
  overlay_sha256?: string;
  rule_semantics?: string;
  engine_sha256?: string;
  adapter_sha256?: string;
  overlay_schema_sha256?: string;
  recommendation_policy?: { version: string; sha256: string };
  as_of: string;
  baseline_commit: string;
  baseline_manifest_sha256: string;
  engine_version: string;
  adapter_versions: typeof ruleCompatibility.adapter_versions;
};
export type RuleProvenance = RulePin & { profile_revision_id: string };
export type PublishedEvidenceDto = ReviewedEvidence & {
  source_review_state: "reviewed";
};
export type RuleSource = PathwaySource | PublishedEvidenceDto;
export type BoundRequirement = Omit<
  RuleRequirement,
  "source_review_state" | "reviewed_at"
> & {
  source_review_state: "unmapped" | "missing" | "reviewed";
  reviewed_at: string | null;
};
export type BoundCondition = Omit<ConditionResult, keyof RuleRequirement> &
  BoundRequirement;
type BoundBranch = Omit<BranchResult, "conditions"> & {
  conditions: BoundCondition[];
};
export type BoundPathway = Omit<
  PathwayEvaluation,
  | "condition_states"
  | "source_references"
  | "source_review_state"
  | "branches"
  | "recommendation_state"
> & {
  condition_states: BoundCondition[];
  branches: BoundBranch[];
  source_references: readonly RuleSource[];
  source_review_state: "unreviewed_baseline" | "missing" | "reviewed";
  recommendation_state:
    "not_approved" | "reviewed_rule_scope" | "owner_authorized_reference";
  recommendation_authority?: "reviewed_policy" | "owner_authorized_reference";
  reference?: ReferenceRecommendation;
  primary_source?: PrimarySource | null;
  triage?: PathwayTriage;
};
