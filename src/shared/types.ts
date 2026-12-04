export type FieldState = "known" | "unknown" | "declined" | "not_applicable";
export type Field = { state: FieldState; value?: unknown };
export type Profile = Record<string, Field>;
export type Filters = {
  destinations?: string[];
  regions?: string[];
  types?: string[];
  developed?: boolean;
  excludes?: string[];
};
export class AppError extends Error {
  constructor(
    public code: string,
    public status = 422,
    public retryable = false,
    public details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
export type SafeError = {
  code: string;
  message: string;
  retryable: boolean;
  details: Record<string, unknown>;
};
export const messages: Record<string, string> = {
  UNAUTHORIZED: "A valid owner session is required.",
  CAPABILITY_UNSUPPORTED:
    "This provider does not support the required User Agent capabilities.",
  USER_AGENT_LIVE_NOT_AUTHORIZED:
    "This User Agent request is outside the authorized synthetic real suite.",
  WORKFLOW_NOT_READY:
    "This conversation workflow does not accept screening requests yet.",
  STALE_MESSAGE: "A newer message replaced this message. Refresh and retry.",
  MESSAGE_ALREADY_PROCESSED: "This message has already received a response.",
  QUESTION_NOT_ELIGIBLE:
    "This field does not need another question in the current context.",
  SESSION_LIMIT_REACHED:
    "This conversation reached its storage limit. Start a new conversation.",
  VALIDATION_ERROR: "Check the highlighted fields.",
  EXPERIMENT_RESULT_NOT_SHOWN:
    "View the current screening or comparison before marking the task complete.",
  EXPERIMENT_RESULT_NOT_ELIGIBLE:
    "This screening or comparison is no longer current.",
  DATABASE_NOT_CONFIGURED:
    "This environment has no configured durable database.",
  WORKFLOW_LEASE_LOST:
    "This work is no longer assigned to the current request.",
  POLICY_AUTH_NOT_CONFIGURED:
    "Reviewer access is unavailable in this environment.",
  POLICY_NEEDS_MANUAL: "This source needs a traceable manual text import.",
  POLICY_SOURCE_NOT_REGISTERED:
    "Confirm this source and its rule mappings first.",
  POLICY_SNAPSHOTS_INCOMPATIBLE:
    "Select comparable snapshots of the same source and representation.",
  POLICY_INVALID_OVERLAY:
    "The proposed rule update is outside the executable bounds.",
  POLICY_ANALYSIS_UNAVAILABLE:
    "Policy analysis is unavailable or its approved provider limits were reached.",
  POLICY_VALIDATION_REQUIRED:
    "Approve and validate this exact candidate before publishing.",
  POLICY_REVIEW_REQUIRED:
    "Start reviewing this exact candidate before deciding.",
  POLICY_EVIDENCE_INCOMPLETE:
    "The selected assertions do not have complete reviewed evidence.",
  PROVIDER_NOT_CONFIGURED: "The provider is not configured.",
  NO_PUBLISHED_RELEASE: "No reviewed rule release is available.",
  RELEASE_REVOKED:
    "The pinned rule release was withdrawn. The previous result cannot be reused.",
  VERSION_CONFLICT:
    "The selected results use different rule versions. Recalculate before comparing.",
  PATHWAY_NOT_RELEASED:
    "A reviewed evaluation is unavailable for this pathway.",
  BASELINE_REPLAY_NOT_ALLOWED:
    "Baseline replay requires an authorized local synthetic profile.",

  MODULE_NOT_INTEGRATED:
    "This module is in the catalogue but not integrated for evaluation.",
  LLM_TIMEOUT: "The model request timed out. Its usage may be unknown.",
  PROVIDER_AUTH_ERROR: "Provider authentication failed.",
  PROVIDER_INSUFFICIENT_BALANCE:
    "The provider account has insufficient balance.",
  RATE_LIMITED: "Capacity is temporarily limited. Try again later.",
  LLM_INVALID_OUTPUT: "The model returned an invalid response.",
  TOOL_NOT_ALLOWED: "The model requested an unsupported tool.",
  TOOL_CALL_REQUIRED: "The required model tool call was missing.",
  NETWORK_ERROR: "The provider could not be reached.",
  PROVIDER_UNAVAILABLE: "The provider is unavailable.",
  BUDGET_EXCEEDED: "The approved model budget has been exhausted.",
  ATTEMPT_LIMIT: "The request attempt limit has been reached.",
  RUN_INTERRUPTED: "The server restarted before this run completed.",
  STALE_PROFILE: "Update the saved profile before retrying.",
  SESSION_BUSY: "Another turn is running in this session.",
  FORBIDDEN: "This action is not permitted.",
  NOT_FOUND: "The resource was not found.",
  REVISION_MISMATCH: "The profile changed. Refresh and retry.",
  PRECONDITION_REQUIRED: "A profile revision is required.",
  IDEMPOTENCY_CONFLICT:
    "This retry key was already used for a different request.",
  INTERNAL_ERROR: "The request could not be completed.",
  PROVIDER_REFUSAL: "The provider declined this request.",
};
export function safeError(e: unknown): SafeError {
  const a = e instanceof AppError ? e : new AppError("INTERNAL_ERROR", 500);
  return {
    code: a.code,
    message: messages[a.code] || "The request could not be completed.",
    retryable: a.retryable,
    details: a.details,
  };
}
