import type {
  ProfileField,
  UserAgentFieldId,
  UserAgentProfile,
} from "../shared/user-agent-profile.js";

export type Scope = {
  modules: string[];
  pathway_ids?: string[];
  filters?: { destinations?: string[]; types?: string[] };
};
export type RecommendationPolicy = { version: string; sha256: string };
export type TriageCategory =
  "ready_now" | "preparation_needed" | "not_feasible";
export type ConversationLanguage = "en" | "zh";
export type Triage = {
  category: TriageCategory;
  preparation_difficulty?: {
    level: "easy" | "moderate" | "hard" | "not_rated";
    reason: Record<ConversationLanguage, string>;
  };
  subreason: string;
  why: Record<ConversationLanguage, string>;
  next_action: Record<ConversationLanguage, string>;
  rule_ids: string[];
  confirmed_fact_fields: UserAgentFieldId[];
  unresolved_fields: UserAgentFieldId[];
  proof: {
    source_url: string;
    section: string;
    observed_on: string | null;
    effective_on: string | null;
    rule_id: string | null;
  }[];
  branch_id: string | null;
};
export type CompareMembers = Record<
  NonNullable<Triage["preparation_difficulty"]>["level"] | "other",
  string[]
>;
export type ComparisonDestination = { code: string; label: string };
export type ComparisonDestinations = Record<string, ComparisonDestination>;
export type TriageSummary = {
  schema_version: "pathway-triage-1" | "pathway-triage-2";
  scope: Scope;
  totals: Record<TriageCategory, number>;
  total: number;
  pagination_identity: string;
};
export type Recommendation = {
  primary_source?: {
    url: string;
    label: string;
    review_state?: "reviewed" | "unreviewed";
  } | null;
  triage?: Triage;
  recommendation_authority?: "reviewed_policy" | "owner_authorized_reference";
  reference?: {
    state:
      "baseline_reference" | "exploratory_reference" | "historical_reference";
    availability: "unknown" | "scoped_closed";
    findings: string[];
    assessed_on?: string;
    research_sources?: string[];
    baseline_alignment?:
      | "some_factors_match"
      | "needs_information"
      | "baseline_conflict"
      | "not_evaluated";
    next_steps: string[];
    closures: {
      status: string;
      scope: string;
      observed_on: string;
      source_url: string;
      effective_on: string | null;
      ends_on: string | null;
    }[];
  };
};
export type RuleVersion = {
  release_id: string | null;
  release_hash: string | null;
  recommendation_policy?: RecommendationPolicy;
};
export type Provenance = RuleVersion & {
  data_mode: "published_only" | "baseline_replay";
  baseline_commit: string;
  baseline_manifest_sha256: string;
  as_of: string;
  profile_revision_id: string;
  engine_version: string;
  adapter_versions: Record<string, string>;
};
export type Candidate = {
  candidate_id: string;
  field: UserAgentFieldId;
  proposed: ProfileField;
  conflict: boolean;
  span: { text: string };
};
export type Patch = {
  patch_id: string;
  candidates: Candidate[];
  offer_context_reset?: "pending" | "applied";
};
export type Question = { field: UserAgentFieldId; question: string };
export type Run = {
  run_id: string;
  state: string;
  stale: boolean;
  profile_revision_id: string;
};
export type Session = {
  workflow: "user_agent";
  session_id: string;
  csrf_token: string;
  experiment_task_active: boolean;
  task_completed_at: string | null;
  revision: number;
  profile_revision_id: string;
  profile: UserAgentProfile;
  pending_patch: Patch | null;
  conversation: {
    messages: {
      message_id: string;
      profile_revision_id?: string;
      role: "user" | "assistant";
      text: string;
    }[];
    questions: Question[];
    show_conditional_option: boolean;
  };
  runs: Run[];
  recalculation_required: boolean;
};
export type Config = {
  pathway_triage?: Pick<TriageSummary, "schema_version">;
  provider: "mock" | "deepseek";
  replay: boolean;
  recommendation_policy?: RecommendationPolicy;
  durable_execution?: boolean;
  destinations: { value: string; label: string }[];
};
export type Condition = {
  rule_id: string;
  fields: UserAgentFieldId[];
  dimension: string;
  status: string;
  condition_state?: string;
  source_review_state: string;
  text_original?: string | null;
  label_original?: string | null;
  kind?: string;
  unit?: string;
  evidence_ids: string[];
};
export type Source = {
  evidence_id: string;
  title_original: string | null;
  url: string | null;
  source_language?: string;
  source_review_state: string;
  reviewed_at: string | null;
  retrieved_at?: string | null;
  published_at?: string | null;
  effective_on?: string | null;
  attribution?: string;
  selector?: string;
  snapshot_id?: string;
  snapshot_sha256?: string;
  source?: { source_file: string; source_blob: string; selector: string };
};
export type Pathway = Recommendation & {
  destination?: string;
  pathway_id: string;
  module: string;
  title: string;
  title_original?: string;
  destination_label: string;
  opportunity_kind: string;
  qualification_status?: string;
  match_status?: string;
  missing_fields?: UserAgentFieldId[];
  condition_states?: Condition[];
  mapping_gaps?: { field: UserAgentFieldId; reason: string }[];
  unmodeled_conditions?: string[];
  source_review_state?: string;
  reviewed_at?: string | null;
  source_references?: Source[];
};
export type Result = {
  comparison_members?: CompareMembers;
  comparison_destinations?: ComparisonDestinations;
  display_message?: string;
  follow_up_policy_version?: string;
  conversation_language?: ConversationLanguage;
  background_required?: boolean;
  triage?: TriageSummary;
  kind:
    | "needs_confirmation"
    | "follow_up"
    | "conditional_results"
    | "insufficient_information"
    | "results"
    | "no_match";
  pending_patch?: Patch | null;
  results: Pathway[];
  questions?: Question[];
  show_conditional_option?: boolean;
  selection_scope?: Scope;
  warnings?: string[];
  provenance?: Provenance;
  pagination?: { total: number; next_cursor: string | null };
};
export type Turn = {
  turn_id: string;
  state: string;
  stale: boolean;
  profile_revision_id: string;
  error: SafeError | null;
  result: Result | null;
};
export type Accepted = { turn_id: string; status_url: string };
export type Catalogue = {
  items: Pathway[];
  total: number;
  next_cursor: string | null;
};
export type Evidence = Recommendation & {
  pathway_id: string;
  provenance: Provenance;
  rules: Condition[];
  reviewed_sources: Source[];
  candidate_sources: Source[];
  upstream_date_label?: { field: string; value: string } | null;
};
type Fact = {
  text_original: string;
  source_language: string;
  source_selector: string;
};
export type Details = {
  result: Pathway;
  facts?: { duration: Fact | null; work_rights: Fact | null } | null;
  evidence: Evidence;
  provenance: Provenance;
};
export type Comparison = {
  run_id: string;
  provenance: Provenance;
  warnings: string[];
  columns: (Recommendation & {
    pathway_id: string;
    title: string;
    destination: string;
    destination_label?: string;
    module?: string;
    opportunity_kind: string;
    missing_fields: UserAgentFieldId[];
    source_review_state: string;
    unmodeled_conditions?: string[];
  })[];
  rows: {
    dimension: string;
    values: {
      pathway_id: string;
      state: string;
      units: string[];
      conditions: Condition[];
      fact: Fact | null;
      evidence_ids: string[];
    }[];
  }[];
};
export type SafeError = { code: string; message: string; retryable: boolean };
export class RequestError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public uncertain = false,
  ) {
    super(message);
  }
}
export const opaqueId = (value: string | null | undefined): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export async function fetchApi<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      ...options,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new RequestError("NETWORK_ERROR", "Could not reach HuaRun.", 0, true);
  }
  if (response.status === 204) return undefined as T;
  let json: { data?: T; error?: SafeError };
  try {
    json = await response.json();
  } catch {
    throw new RequestError(
      "UNEXPECTED_RESPONSE",
      "HuaRun did not return a readable response.",
      response.status,
      true,
    );
  }
  if (!response.ok)
    throw new RequestError(
      json.error?.code ?? "REQUEST_FAILED",
      json.error?.message ?? "The request failed.",
      response.status,
    );
  if (!("data" in json))
    throw new RequestError(
      "UNEXPECTED_RESPONSE",
      "The response did not contain an expected result.",
      response.status,
      true,
    );
  return json.data as T;
}

export const body = (
  method: string,
  data: unknown,
  session?: Session,
  revision = false,
): RequestInit => ({
  method,
  headers: {
    ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(session ? { "X-CSRF-Token": session.csrf_token } : {}),
    ...(session && revision ? { "If-Match": String(session.revision) } : {}),
  },
  ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
});
