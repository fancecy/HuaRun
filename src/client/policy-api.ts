import { body, fetchApi } from "./assistant-api.js";
type RuleNamespace = "genuine" | "demo";
type EvidenceLocator = {
  snapshot_id: string;
  paragraph_id: string;
  excerpt: string;
};
type Registration = { url: string; rule_ids: string[] };
type Snapshot = {
  snapshot_id: string;
  source_id: string;
  namespace: RuleNamespace;
  kind: "real_current" | "historical" | "synthetic";
  text: string;
  url: string;
  language: string;
  text_sha256: string;
  retrieved_at: string;
  published_at: string | null;
  effective_on: string | null;
  historical_as_of: string | null;
  paragraphs: { id: string; text: string }[];
};
type PolicyDiff = {
  diff_id: string;
  sample_id: string | null;
  source_id: string;
  namespace: RuleNamespace;
  before_hash: string | null;
  after_hash: string;
  classification: "initial_review" | "no_change" | "cosmetic" | "changed";
  hunks: {
    before: string;
    after: string;
    deleted_words: string[];
    added_words: string[];
  }[];
};
type Proposal = {
  proposal_id: string;
  proposal_hash: string;
  namespace: RuleNamespace;
  kind: "analysis" | "bootstrap";
  parent: { release_id: string | null };
  provider: { kind: string } | null;
  evidence: { rule_id: string; locators: EvidenceLocator[] }[];
  draft: {
    sample_id: string | null;
    source_id: string;
    summary: string;
    materiality: string;
    mapping_incomplete: boolean;
    requires_code_change: boolean;
    changes: {
      rule_id: string;
      before: unknown;
      after: unknown;
      evidence: EvidenceLocator[];
    }[];
  } | null;
};
type Rule = { rule_id: string; label_original: string | null };
type Mapping = { pathway_id: string; rules: Rule[] };
export type Source = {
  source_id: string;
  title: string;
  url: string;
  destination: string;
  publisher: string;
  state: string;
  registration: Registration | null;
  last_attempt: { status: string; attempted_at: string } | null;
  mappings: Mapping[];
};
export type SnapshotSummary = Omit<Snapshot, "text" | "paragraphs">;
export type Capture = { diff: PolicyDiff; after: Snapshot; before?: Snapshot };
type DiffSummary = Omit<PolicyDiff, "hunks">;
export type Active = {
  id: string;
  hash: string;
  generation: number;
  withdrawn: boolean;
};
type Publication = {
  release_id: string;
  release_hash: string;
  active_at: string;
  validation_id: string | null;
};
type Validation = {
  validation_id: string;
  status: string;
  error_code: string | null;
  checks: { id: string; passed: boolean }[];
};
type Decision = {
  decision: string;
  reason: string;
  ended_at: string;
  duration_ms: number | null;
};
export type ReviewRecord = {
  proposal: Proposal;
  state: string;
  review: { started_at: string } | null;
  decision: Decision | null;
  validation: Validation | null;
  publication: Publication | null;
  inspection: Capture | null;
  bootstrap_snapshots: Snapshot[];
};
export type Section = {
  namespace: RuleNamespace;
  active: Active | null;
  snapshots: SnapshotSummary[];
  diffs: DiffSummary[];
  proposals: (Proposal & {
    decision: string | null;
    validation: string | null;
    published: boolean;
  })[];
  releases: Publication[];
  restores: Publication[];
};
export type PolicyState = {
  sources: Source[];
  samples: { id: string; kind: string; expected: string }[];
  sections: Section[];
};
export type Selection = {
  tasks: { id: string; status: string; started_at: string }[];
  proposals: {
    id: string;
    namespace: RuleNamespace;
    sample_id: string | null;
  }[];
  max_selection: number;
};
export type { Snapshot, RuleNamespace, EvidenceLocator };
export type Reviewer = { csrf_token: string; expires_at: string };

export const policy = <T>(path: string, options?: RequestInit) =>
  fetchApi<T>("/internal/policy" + path, options);

export function policyAction<T>(
  path: string,
  data: unknown,
  reviewer?: Reviewer | null,
  key?: string,
) {
  const request = body("POST", data);
  return policy<T>(path, {
    ...request,
    headers: {
      ...request.headers,
      ...(reviewer ? { "X-CSRF-Token": reviewer.csrf_token } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
  });
}
