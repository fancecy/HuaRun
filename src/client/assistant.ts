import { linkFor } from "./source-links.js";
import {
  maxClientMonotonicMs,
  type ExperimentAcknowledgement,
  type ExperimentActivity,
  type ExperimentTarget,
} from "../shared/experiment-events.js";
import "./assistant.css";
import "./assistant-questions.css";
import {
  CompareSelection,
  comparisonDestinations,
  filterComparisonIds,
  comparisonPageInput,
  comparisonPages,
  type CompareTarget,
} from "./assistant-compare.js";
import { followUpFieldAllowed } from "../shared/user-agent-follow-up-scope.js";
import {
  groups,
  headings,
  emptyGroups,
  subreasons,
} from "./assistant-triage.js";
import { isCurrentOfferField, maltaOfferRule } from "../shared/malta-offer.js";
import { userAgentLiveCase as example } from "../shared/user-agent-live-fixtures.js";
import type {
  ProfileField,
  UserAgentFieldId,
} from "../shared/user-agent-profile.js";
import {
  body,
  fetchApi,
  opaqueId,
  RequestError,
  type Accepted,
  type Candidate,
  type Catalogue,
  type Comparison,
  type Condition,
  type Config,
  type Details,
  type Evidence,
  type Pathway,
  type Provenance,
  type Recommendation,
  type RuleVersion,
  type Scope,
  type Session,
  type Source,
  type Turn,
  type TriageCategory,
  type TriageSummary,
} from "./assistant-api.js";
import {
  createFieldControl,
  createAnswerControl,
  answerChoices,
  displayField,
  nameFor,
  setDestinationLabels,
  sortedProfileFields,
  stateLabel,
  titleFor,
  validatedField,
} from "./assistant-profile.js";

const get = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const storageKey = "huarun.assistant.session";
const active = (turn: { state: string }) =>
  turn.state === "queued" || turn.state === "running";
const screeningKinds = new Set([
  "results",
  "conditional_results",
  "insufficient_information",
  "no_match",
]);
const state = {
  session: null as Session | null,
  config: null as Config | null,
  turnId: undefined as string | undefined,
  latest: undefined as Turn | undefined,
  result: undefined as Turn | undefined,
  resultRows: [] as Pathway[],
  pages: null as Record<TriageCategory, GroupPage> | null,
  nextCursor: null as string | null,
  toolScope: undefined as Scope | undefined,
  busy: false,
  uncertain: undefined as Operation | undefined,
  accepted: undefined as Operation | undefined,
  failed: undefined as Operation | undefined,
  selected: new CompareSelection(),
  detailEpoch: 0,
  finishingTask: false,
  offeredRelease: null as RuleVersion | null,
  updatedRules: false,
};
type GroupPage = {
  rows: Pathway[];
  nextCursor: string | null;
  preview: { size: number; cursor: string | null };
  loading: boolean;
  error: string | null;
};
const triageEnabled = () => {
  if (!state.config?.pathway_triage) return false;
  const provenance =
    state.latest?.result?.provenance ?? state.result?.result?.provenance;
  return !provenance || Boolean(provenance.recommendation_policy);
};
const groupTitle = (group: TriageCategory) => headings[group];
type Action = "message" | "continue" | "show_conditional_results";
type Operation = {
  key: string;
  input: {
    expected_profile_revision_id: string;
    action: Action;
    message?: string;
    client_monotonic_ms?: number;
    scope?: Scope;
  };
  draft?: string;
};
type Button = HTMLButtonElement;
const work = get<HTMLDialogElement>("profile-dialog");
const resource = get<HTMLDialogElement>("resource-dialog");
let editableCandidate: Candidate | undefined;
let editingField: UserAgentFieldId;
let readValue: () => unknown = () => undefined;
let connecting = false;
const shownViews = new Map<string, Promise<ExperimentAcknowledgement>>();
type ExperimentView = Extract<
  ExperimentActivity,
  {
    event_type: "recommendations_shown" | "comparison_shown";
  }
>;
const clientTime = () =>
  Math.min(maxClientMonotonicMs, Math.round(performance.now()));

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(
  label: string,
  action: () => void,
  variant = "secondary small",
) {
  const item = el("button", label, "button " + variant);
  item.type = "button";
  item.onclick = action;
  return item;
}
const isBusy = () => state.busy || Boolean(state.turnId);
const path = () => "/sessions/" + state.session!.session_id;
const modeText = (p?: Provenance) =>
  state.config
    ? `${state.config.provider === "mock" ? "Mock model" : "DeepSeek"} · ${
        state.config.replay
          ? "Synthetic inputs only · For evaluation only (unreviewed baseline)"
          : (p ? p.recommendation_policy : state.config.recommendation_policy)
            ? "Full catalogue"
            : p
              ? "Published rules only"
              : "Pathway planning"
      }`
    : "Model and rules mode unavailable";
const storage = {
  get() {
    try {
      return sessionStorage.getItem(storageKey);
    } catch {
      return null;
    }
  },
  set(id?: string) {
    try {
      id
        ? sessionStorage.setItem(storageKey, id)
        : sessionStorage.removeItem(storageKey);
    } catch {}
  },
};

function messageFor(error: unknown) {
  if (!(error instanceof RequestError))
    return "HuaRun could not finish this action. Please retry.";
  const messages: Record<string, string> = {
    NO_PUBLISHED_RELEASE:
      "Published rules are unavailable. You can still update your profile and browse the catalogue.",
    BASELINE_REPLAY_NOT_ALLOWED:
      "This profile is outside the configured synthetic replay cases.",
    LLM_TIMEOUT:
      "The model took too long to respond. Retry when you are ready.",
    RATE_LIMITED: "The service is busy right now. Wait a moment, then retry.",
    STALE_PROFILE:
      "Your profile changed. Continue planning to calculate recommendations again.",
    REVISION_MISMATCH:
      "Your profile changed in another view. It has been refreshed.",
    SESSION_BUSY: "A request is already in progress for this owner.",
    RUN_INTERRUPTED:
      "The server restarted before this request finished. You can retry it.",
    TOOL_NOT_ALLOWED: "The model requested an unavailable tool. You can retry.",
    LLM_INVALID_OUTPUT: "The response could not be validated. You can retry.",
    TOOL_CALL_REQUIRED:
      "The model did not request the required screening tool. You can retry.",
    PROVIDER_REFUSAL:
      "The model declined this request. Try rephrasing the planning details.",
    NETWORK_ERROR: "Could not reach HuaRun. Check the connection and retry.",
    PATHWAY_NOT_RELEASED:
      "This pathway is available in the catalogue. It has no reviewed evaluation for this session.",
    VERSION_CONFLICT: "The rule version changed. This result cannot be reused.",
    EXPERIMENT_RESULT_NOT_ELIGIBLE:
      "View a current result before marking the task complete.",
    RELEASE_REVOKED:
      "The rule release was withdrawn. This result cannot be reused.",
  };
  return messages[error.code] ?? error.message;
}
function notify(text?: string, reconnect = false) {
  get("notice").hidden = !text;
  get("notice-text").textContent = text ?? "";
  get<Button>("retry-connection").hidden = !reconnect;
}
function renderButtons() {
  const connected = Boolean(state.session);
  const retrying = Boolean(state.uncertain);
  const locked = !connected || isBusy();
  get<Button>("send").disabled = locked;
  get<Button>("send").textContent = retrying ? "Retry request" : "Send message";
  get<HTMLTextAreaElement>("message").readOnly = retrying;
  get<Button>("cancel").hidden = !state.turnId;
  get<Button>("cancel").disabled = state.busy;
  get<Button>("profile-open").disabled = locked || retrying;
  get<Button>("clear").disabled = !connected || state.busy;
  get<Button>("example").disabled =
    locked || retrying || Boolean(state.session?.conversation.messages.length);
  get<Button>("example").hidden = !(
    state.config?.replay && state.config.provider === "mock"
  );
}

function updateMode(provenance?: Provenance) {
  const label = modeText(provenance);
  get("mode").textContent =
    provenance && !provenance.recommendation_policy
      ? `${label} · ${provenance.release_id ?? "Baseline " + provenance.baseline_commit.slice(0, 7)} · As of ${provenance.as_of}`
      : label;
}
function currentQuestions(turn?: Turn) {
  const result = turn?.result;
  const questions = result?.questions ?? [];
  if (!result?.triage) return questions;
  const session = state.session;
  if (
    !session ||
    turn?.stale ||
    turn?.profile_revision_id !== session.profile_revision_id
  )
    return [];
  const scope = result.triage.scope ?? result.selection_scope;
  return questions.filter(
    ({ field }) =>
      (session.profile[field]?.state ?? "unknown") === "unknown" &&
      followUpFieldAllowed(field, session.profile, scope),
  );
}

function latestReply(entry: Session["conversation"]["messages"][number]) {
  const turn = state.latest;
  const result = turn?.result;
  const prefix = result?.display_message;
  if (
    !result?.triage ||
    entry.role !== "assistant" ||
    entry.profile_revision_id !== turn?.profile_revision_id ||
    !prefix ||
    !entry.text.startsWith(prefix)
  )
    return entry.text;
  // The active questions appear with their controls below this reply.
  return prefix;
}

function conversationRow(role: "assistant" | "user", message: string) {
  const row = el("li", undefined, "message " + role);
  const text = el("p", message);
  text.lang = /\p{Script=Han}/u.test(message) ? "zh" : "en";
  row.append(
    el("strong", role === "user" ? "You" : "HuaRun", "message-name"),
    text,
  );
  return row;
}

function renderConversation() {
  const list = get("messages");
  const messages = state.session?.conversation.messages ?? [];
  const last = state.latest?.result;
  const tail = messages.at(-1);
  if (!messages.length)
    list.replaceChildren(
      el(
        "li",
        triageEnabled()
          ? "Describe your background in English or Chinese. A destination is optional."
          : "Start by telling me about your background, goals and preferred destinations.",
        "empty",
      ),
    );
  else
    list.replaceChildren(
      ...messages.map((entry) =>
        conversationRow(
          entry.role,
          entry === tail ? latestReply(entry) : entry.text,
        ),
      ),
    );
  if (
    last?.kind === "needs_confirmation" &&
    last.display_message &&
    last.pending_patch?.patch_id &&
    last.pending_patch.patch_id === state.session?.pending_patch?.patch_id &&
    !state.turnId &&
    !(tail?.role === "assistant" && tail.text === last.display_message)
  )
    list.append(conversationRow("assistant", last.display_message));
  list.scrollTop = list.scrollHeight;
  const actions = get("dialogue-actions");
  actions.replaceChildren();
  if (
    !state.session ||
    !messages.some((entry) => entry.role === "user") ||
    isBusy() ||
    state.uncertain
  )
    return;
  if (last?.triage && state.latest) addQuestions(actions, state.latest);
  const questions = currentQuestions(state.latest);
  const updateQuestions = Boolean(
    last?.triage &&
    last.questions?.length &&
    !questions.length &&
    !state.latest?.stale &&
    state.latest?.profile_revision_id === state.session.profile_revision_id,
  );
  if (
    !state.session.pending_patch &&
    (updateQuestions ||
      state.session.recalculation_required ||
      last?.kind === "needs_confirmation" ||
      (!last && !state.failed))
  ) {
    actions.append(
      button(
        updateQuestions ? "Update follow-up questions" : "Continue planning",
        () => void submit("continue"),
      ),
    );
  }
  if (
    !triageEnabled() &&
    (state.session.pending_patch ||
      last?.kind === "follow_up" ||
      last?.kind === "insufficient_information" ||
      state.session.conversation.show_conditional_option)
  ) {
    actions.append(
      button(
        "Show conditional results",
        () => void submit("show_conditional_results"),
      ),
    );
  }
  if (state.failed)
    actions.append(
      button("Retry last turn", () => {
        const operation = state.failed!;
        if (
          operation.input.action === "message" &&
          operation.draft !== get<HTMLTextAreaElement>("message").value
        ) {
          notify("Your message changed. Send it as a new turn.");
          return;
        }
        void submit(operation.input.action);
      }),
    );
  const question =
    last?.kind === "follow_up" && !state.latest?.stale
      ? questions.find(
          ({ field }) =>
            !["known", "declined"].includes(
              state.session!.profile[field]?.state ?? "unknown",
            ),
        )
      : undefined;
  if (question) {
    actions.append(
      button(
        `Prefer not to answer ${nameFor(question.field).toLowerCase()}`,
        () => {
          void saveProfileField(question.field, { state: "declined" });
        },
      ),
    );
  }
}
function renderProfile() {
  const region = get("profile-summary");
  const candidates = get("candidate-list");
  candidates.classList.toggle("background-review", triageEnabled());
  region.replaceChildren();
  candidates.replaceChildren();
  if (!state.session) {
    region.append(el("p", "Your saved profile will appear here.", "empty"));
    return;
  }
  const fields = sortedProfileFields.filter(
    (field) => state.session?.profile[field],
  );
  if (!fields.length)
    region.append(el("p", "No confirmed information yet.", "empty"));
  else {
    const list = el("dl", undefined, "profile-list");
    for (const field of fields) {
      list.append(
        el("dt", nameFor(field)),
        el("dd", displayField(field, state.session.profile[field]!)),
      );
    }
    region.append(list);
  }
  const patch = state.session.pending_patch;
  if (!patch) return;
  const heading = el(
    "h3",
    triageEnabled() ? "Review your background" : "Review profile suggestions",
  );
  heading.tabIndex = -1;
  candidates.append(heading);
  if (patch.offer_context_reset === "pending") {
    candidates.append(
      el(
        "p",
        "Confirm a detail for the new offer to clear the previous employer details.",
        "muted",
      ),
    );
  }
  for (const candidate of patch.candidates) {
    const card = el("div", undefined, "candidate");
    card.append(
      el("strong", nameFor(candidate.field)),
      el("p", displayField(candidate.field, candidate.proposed)),
    );
    if (candidate.span?.text)
      card.append(el("p", `“${candidate.span.text}”`, "muted"));
    if (candidate.conflict)
      card.append(
        el("p", "This differs from your saved value.", "status-label"),
      );
    const action = el("div", undefined, "actions");
    action.setAttribute("role", "group");
    action.setAttribute(
      "aria-label",
      `Suggestion for ${nameFor(candidate.field)}`,
    );
    const accept = button(
      "Accept suggestion",
      () => void resolveCandidate(candidate, "accept"),
    );
    const edit = button("Edit suggestion", () => openProfile(candidate));
    const discard = button(
      "Discard suggestion",
      () => void resolveCandidate(candidate, "discard"),
    );
    for (const btn of [accept, edit, discard]) {
      btn.disabled = isBusy() || Boolean(state.uncertain);
      if (triageEnabled()) {
        btn.setAttribute("aria-label", btn.textContent!);
        btn.textContent = btn.textContent!.replace(" suggestion", "");
        btn.className = "text-button";
      }
    }
    action.append(accept, edit, discard);
    card.append(action);
    candidates.append(card);
  }
  if (triageEnabled() && patch.candidates.length) {
    const confirm = button(
      "Confirm background and view paths",
      () => void resolveCandidate(patch.candidates, "accept"),
      "primary",
    );
    confirm.disabled = isBusy() || Boolean(state.uncertain);
    candidates.append(confirm);
  }
}

function render() {
  renderButtons();
  renderConversation();
  renderProfile();
  renderResults();
  renderRuleUpdate();
}
function resetResults() {
  state.pages = null;
  state.result = undefined;
  state.resultRows = [];
  state.nextCursor = null;
  state.selected.clear();
  state.updatedRules = false;
  state.offeredRelease = null;
}
function useTurn(turn: Turn) {
  state.latest = turn;
  const rows = turn.result?.results;
  if (
    !turn.result ||
    !screeningKinds.has(turn.result.kind) ||
    !Array.isArray(rows)
  )
    return;
  state.result = turn;
  if (!turn.stale) state.updatedRules = false;
  state.resultRows = [...rows];
  state.nextCursor = turn.result.pagination?.next_cursor ?? null;
  const summary = turn.result.triage;
  if (state.session && !turn.stale) {
    state.selected.bind(
      [
        state.session.session_id,
        turn.turn_id,
        turn.profile_revision_id,
        summary?.pagination_identity,
      ].join(":"),
      turn.result.comparison_members ?? {
        easy: [],
        moderate: [],
        hard: [],
        not_rated: [],
        other: rows.map(({ pathway_id }) => pathway_id),
      },
    );
  } else state.selected.clear();
  state.pages = null;
  if (summary) {
    state.pages = Object.fromEntries(
      groups.map((group) => [
        group,
        {
          rows: rows
            .filter((row) => row.triage?.category === group)
            .slice(0, 2),
          loading: false,
          error: null,
          nextCursor: null,
          preview: { size: 2, cursor: null },
        },
      ]),
    ) as Record<TriageCategory, GroupPage>;
    state.resultRows = groups.flatMap((group) => state.pages![group].rows);
    state.nextCursor = null;
    if (!turn.stale)
      for (const group of groups)
        if (summary.totals[group] > state.pages[group].rows.length)
          void loadGroup(group);
  }
}
function resultLabel(pathway: Pathway) {
  if (isReference(pathway)) return authorityLabel(pathway) || "Unreviewed";
  const labels: Record<string, string> = {
    meets_modeled_conditions: "Meets modeled conditions",
    conditional_match: "Conditional match",
    insufficient_information: "Insufficient information",
    does_not_meet: "Does not meet modeled conditions",
    not_evaluated: "Not evaluated",
  };
  return (
    labels[pathway.qualification_status ?? ""] ??
    (pathway.match_status ? titleFor(pathway.match_status) : "Catalogue entry")
  );
}
function isReference(row: Recommendation) {
  return (
    row.recommendation_authority === "owner_authorized_reference" ||
    !!row.reference
  );
}
function authorityLabel(row: Recommendation) {
  if (isReference(row)) {
    switch (row.reference?.state) {
      case "exploratory_reference":
        return "Exploratory";
      case "historical_reference":
        return "Historical";
      default:
        return "";
    }
  }
  return row.recommendation_authority === "reviewed_policy"
    ? "Reviewed checks"
    : "";
}
function addAuthority(root: HTMLElement, row: Recommendation) {
  const text = authorityLabel(row);
  if (text) root.append(el("p", text, "status-label"));
}
function addPrimarySource(
  root: HTMLElement,
  row: Recommendation,
  detailedSources: HTMLElement[] = [],
) {
  const source = row.primary_source;
  if (source === undefined) return;
  const href = linkFor(source?.url ?? null);
  if (!source || !href || !href.startsWith("https://")) {
    root.append(el("span", "Source under review", "muted source-under-review"));
    return;
  }
  for (const entry of detailedSources) {
    const citation = entry.querySelector("a");
    if (citation?.href === href) {
      citation.classList.add("primary-source");
      return;
    }
  }
  const link = el("a", source.label, "primary-source");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.title = new URL(href).hostname + " (opens in a new tab)";
  const external = el("span", " ↗");
  external.setAttribute("aria-hidden", "true");
  link.append(external);
  root.append(link);
}
function addTriage(
  root: HTMLElement,
  row: Recommendation,
  view: "card" | "detail" | "comparison" = "detail",
) {
  const triage = row.triage;
  if (!triage) return;
  const compact = view !== "detail";
  const block = el("div", undefined, "triage-reason");
  const subtype = compact ? null : subreasons[triage.subreason];
  const status = [view !== "card" && groupTitle(triage.category), subtype]
    .filter(Boolean)
    .join(" · ");
  if (status) block.append(el("p", status, "status-label"));
  const difficulty =
    triage.category === "preparation_needed" && triage.preparation_difficulty;
  const rated = difficulty && difficulty.level !== "not_rated";
  if (difficulty) {
    const label = {
      easy: "Easy",
      moderate: "Moderate",
      hard: "Hard",
      not_rated: "Not rated",
    }[difficulty.level];
    const line = el("p");
    if (rated && !compact) line.append(el("strong", "Next step · "));
    const rating = el("strong", label, "preparation-difficulty");
    rating.dataset.level = difficulty.level;
    line.append(rating, " · ", difficulty.reason.en);
    block.append(line);
  }
  if (
    !difficulty ||
    (!compact && !rated && difficulty.reason.en !== triage.why.en)
  )
    block.append(el("p", triage.why.en));
  if (!rated) {
    const next = el("p");
    next.append(el("strong", "Next step · "), triage.next_action.en);
    block.append(next);
  }
  for (const proof of triage.proof) {
    if (
      compact &&
      row.reference?.closures.some((c) => c.source_url === proof.source_url)
    )
      continue;
    const line = el("p", undefined, "muted");
    const href = linkFor(proof.source_url);
    if (compact && href && href === linkFor(row.primary_source?.url ?? null)) {
      line.append("Observed " + (proof.observed_on ?? "date unknown"));
    } else {
      if (href) {
        const link = el("a", proof.section || new URL(href).hostname);
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        line.append(link);
      } else line.append(proof.section);
      line.append(" · " + "Observed " + (proof.observed_on ?? "date unknown"));
    }
    if (proof.effective_on)
      line.append(" · " + "Effective " + proof.effective_on);
    block.append(line);
  }
  if (
    !compact &&
    (triage.rule_ids.length ||
      triage.branch_id ||
      triage.confirmed_fact_fields.length ||
      triage.unresolved_fields.length)
  ) {
    const trace = el("details");
    trace.append(el("summary", "Basis for this group"));
    if (rated) trace.append(el("p", triage.why.en));
    const facts = el("dl", undefined, "facts");
    for (const field of triage.confirmed_fact_fields) {
      const value = state.session?.profile[field];
      if (value?.state === "known")
        facts.append(
          el("dt", nameFor(field)),
          el("dd", displayField(field, value)),
        );
    }
    if (triage.unresolved_fields.length)
      facts.append(
        el("dt", "Unresolved"),
        el("dd", triage.unresolved_fields.map((f) => nameFor(f)).join(" · ")),
      );
    if (triage.branch_id)
      facts.append(el("dt", "Branch"), el("dd", triage.branch_id));
    if (triage.rule_ids.length)
      facts.append(el("dt", "Checks"), el("dd", triage.rule_ids.join(" · ")));
    trace.append(facts);
    block.append(trace);
  }
  root.append(block);
}
function addReferenceNotes(
  root: HTMLElement,
  row: Recommendation,
  brief = false,
) {
  if (!isReference(row)) return;
  const ref = row.reference;
  if (ref?.availability === "scoped_closed") {
    for (const closure of ref.closures) {
      const text = [
        titleFor(closure.status),
        closure.scope,
        closure.effective_on && `From ${closure.effective_on}`,
        closure.ends_on && `Until ${closure.ends_on}`,
        closure.observed_on && `Observed ${closure.observed_on}`,
      ]
        .filter(Boolean)
        .join(" · ");
      root.append(el("p", text, "muted closure"));
      const href = linkFor(closure.source_url);
      if (
        href &&
        (!brief || href !== linkFor(row.primary_source?.url ?? null))
      ) {
        const link = el("a", "Source for this restriction");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        root.append(link);
      }
    }
  } else if (!brief) {
    root.append(el("p", "Current availability unknown.", "muted"));
  }
  if (!ref || (brief && row.triage)) return;
  const findings = [...new Set(ref.findings)];
  for (const text of brief ? findings.slice(0, 1) : findings)
    root.append(el("p", text, "muted"));
  if (!brief && ref.next_steps.length) {
    root.append(el("h4", "What to check next"));
    const list = el("ul", undefined, "condition-list");
    for (const text of new Set(ref.next_steps)) list.append(el("li", text));
    root.append(list);
  }
  if (!brief && ref.research_sources?.length) {
    const sources = el("details");
    sources.append(el("summary", "Research links · Awaiting policy review"));
    if (ref.assessed_on)
      sources.append(el("p", `Research date · ${ref.assessed_on}`, "muted"));
    for (const raw of new Set(ref.research_sources)) {
      const url = linkFor(raw);
      if (!url) continue;
      const entry = el("p");
      const link = el("a", raw);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      entry.append(link);
      sources.append(entry);
    }
    root.append(sources);
  }
}
function pathwayContext(row: {
  destination_label?: string;
  destination?: string;
  opportunity_kind: string;
  module?: string;
}) {
  const module =
    row.module === "hk"
      ? "HK schemes"
      : row.module === "student"
        ? "Student opportunities"
        : "";
  return [
    row.destination_label ?? row.destination,
    titleFor(row.opportunity_kind),
    module,
  ]
    .filter(Boolean)
    .join(" · ");
}
const conditionName = (condition: Condition) =>
  condition.rule_id === maltaOfferRule &&
  condition.fields?.includes("employmentOfferJurisdiction")
    ? "Offer from a company registered and operating in Malta"
    : condition.fields?.length
      ? condition.fields.map(nameFor).join(", ")
      : condition.label_original ||
        titleFor(condition.dimension ?? "Condition");

function referenceFit(root: HTMLElement, pathway: Pathway) {
  if (pathway.reference?.state !== "baseline_reference") return;
  const conditions =
    pathway.condition_states?.filter((c) => c.kind !== "informational") ?? [];
  for (const [heading, status] of [
    ["Matches the baseline", "met"],
    ["Differs from the baseline", "unmet"],
  ]) {
    const names = [
      ...new Set(
        conditions.filter((c) => c.status === status).map(conditionName),
      ),
    ];
    if (names.length)
      root.append(el("p", heading + " · " + names.join(", "), "muted"));
  }
  if (!conditions.some((c) => ["met", "unmet"].includes(c.status)))
    root.append(
      el("p", "Insufficient information for a baseline match.", "muted"),
    );
}
function sourceState(value?: string) {
  const labels: Record<string, string> = {
    unreviewed_baseline: "Unreviewed baseline",
    reviewed: "Reviewed",
    unmapped: "Source mapping unavailable",
    missing: "Source missing",
  };
  return value
    ? (labels[value] ?? titleFor(value))
    : "Source status unavailable";
}
function reviewStatus(value?: string, reviewedAt?: string | null) {
  if (value === "reviewed")
    return reviewedAt
      ? `Reviewed ${reviewedAt}`
      : "Reviewed · Review date unavailable";
  return sourceState(value);
}
function conditionList(conditions: Condition[], reference = false) {
  const list = el("ul", undefined, "condition-list");
  for (const condition of conditions) {
    const item = el("li");
    const label = conditionName(condition);
    const current = condition.condition_state ?? condition.status;
    const labelState =
      reference && current === "met"
        ? "Matches baseline"
        : reference && ["not_met", "unmet"].includes(current)
          ? "Differs from baseline"
          : current === "unmet"
            ? "Not met"
            : titleFor(current);
    item.append(el("strong", `${label}: ${labelState}`));
    if (condition.unit)
      item.append(el("div", `Unit: ${titleFor(condition.unit)}`, "muted"));
    if (condition.text_original) {
      const excerpt = el("p", condition.text_original);
      excerpt.lang = "zh";
      item.append(excerpt);
    }
    list.append(item);
  }
  return list;
}
function scopeLimitations(conditions: Pathway["unmodeled_conditions"]) {
  if (!conditions?.length) return null;
  const list = el("ul", undefined, "condition-list muted");
  list.setAttribute("aria-label", "Scope and limitations");
  for (const condition of new Set(conditions)) list.append(el("li", condition));
  return list;
}
function postActivity(session: Session, activity: ExperimentActivity) {
  return fetchApi<ExperimentAcknowledgement>(
    `/sessions/${session.session_id}/experiment/events`,
    body(
      "POST",
      { ...activity, client_monotonic_ms: clientTime() },
      session,
      true,
    ),
  );
}

function recordView(session: Session, view: ExperimentView) {
  const key = JSON.stringify([session.session_id, view]);
  let recorded = shownViews.get(key);
  if (!recorded) {
    recorded = postActivity(session, view).catch((error: unknown) => {
      shownViews.delete(key);
      throw error;
    });
    shownViews.set(key, recorded);
  }
  return recorded;
}

function completionStatus() {
  const status = el("p", "Task marked complete.");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  return status;
}

function addTaskCompletion(root: HTMLElement, view?: ExperimentView) {
  const session = state.session;
  if (!session) return;
  if (session.task_completed_at) {
    root.append(completionStatus());
    return;
  }
  if (!view || isBusy() || !session.experiment_task_active) return;
  const controls = el("div", undefined, "actions");
  const errorText = el("p", undefined, "form-error");
  errorText.setAttribute("role", "alert");
  errorText.hidden = true;
  const mark = button("Mark task complete", async () => {
    if (
      state.finishingTask ||
      state.session?.session_id !== session.session_id ||
      state.session.profile_revision_id !== session.profile_revision_id ||
      isBusy()
    )
      return;
    state.finishingTask = true;
    mark.disabled = true;
    errorText.hidden = true;
    try {
      let acknowledgement = await recordView(session, view);
      if (!acknowledgement.completed_at) {
        const target: ExperimentTarget =
          view.event_type === "comparison_shown"
            ? "comparison"
            : "recommendations";
        acknowledgement = await postActivity(session, {
          event_type: "task_completed",
          target,
          run_id: view.run_id,
        });
      }
      if (
        state.session?.session_id === session.session_id &&
        acknowledgement.completed_at
      ) {
        state.session.experiment_task_active = false;
        state.session.task_completed_at = acknowledgement.completed_at;
        if (root.id === "results") {
          renderResults();
          root.querySelector<HTMLElement>('[role="status"]')?.focus();
        } else {
          if (controls.isConnected) {
            const status = completionStatus();
            controls.replaceChildren(status);
            status.focus();
          }
          renderResults();
        }
      }
    } catch (error) {
      errorText.textContent = messageFor(error);
      errorText.hidden = false;
    } finally {
      state.finishingTask = false;
      mark.disabled = false;
    }
  });
  controls.append(mark, errorText);
  root.append(controls);
  requestAnimationFrame(() => {
    if (
      controls.isConnected &&
      !document.hidden &&
      state.session?.session_id === session.session_id
    )
      void recordView(session, view).catch(() => undefined);
  });
}

async function loadGroup(group: TriageCategory) {
  const turn = state.result;
  const page = state.pages?.[group];
  const summary = turn?.result?.triage;
  if (
    !turn ||
    !summary ||
    !page ||
    page.loading ||
    !state.session ||
    turn.stale ||
    turn.profile_revision_id !== state.session.profile_revision_id
  )
    return;
  const cursor = page.nextCursor;
  const start = page.rows.length;
  page.loading = true;
  page.error = null;
  if (cursor) renderResults();
  const limit = cursor ? 8 : 2;
  try {
    const result = await readTurn(turn.turn_id, cursor ?? undefined, {
      category: group,
      identity: summary.pagination_identity,
      limit,
    });
    if (state.pages?.[group] !== page) return;
    if (result.stale) turn.stale = true;
    const rows = result.result?.results;
    const pagination = result.result?.pagination;
    const total = summary.totals[group];
    const next = cursor ? [...page.rows, ...(rows ?? [])] : (rows ?? []);
    const ids = new Set(next.map((r) => r.pathway_id));
    if (
      turn.stale ||
      result.turn_id !== turn.turn_id ||
      !rows?.length ||
      rows.length > limit ||
      result.profile_revision_id !== turn.profile_revision_id ||
      result.result?.triage?.pagination_identity !==
        summary.pagination_identity ||
      pagination?.total !== total ||
      next.length > total ||
      total > next.length !== !!pagination.next_cursor ||
      (cursor && pagination.next_cursor === cursor) ||
      ids.size !== next.length ||
      rows.some((row) => row.triage?.category !== group) ||
      groups.some(
        (g) =>
          g !== group &&
          state.pages![g].rows.some((r) => ids.has(r.pathway_id)),
      )
    )
      throw new RequestError(
        "VERSION_CONFLICT",
        "The result page changed.",
        409,
      );
    page.rows = next;
    page.nextCursor = pagination.next_cursor;
    if (!cursor)
      page.preview = { size: next.length, cursor: pagination.next_cursor };
    state.resultRows = groups.flatMap((g) => state.pages![g].rows);
  } catch (error) {
    page.error = messageFor(error);
  } finally {
    page.loading = false;
    if (state.pages?.[group] === page) {
      renderResults();
      if (cursor) {
        const target = get("results").querySelector<HTMLElement>(
          `[data-group=${group}]`,
        );
        const fresh =
          target?.querySelectorAll<HTMLElement>(".result-card")[start];
        if (fresh) {
          fresh.tabIndex = -1;
          fresh.focus();
        } else target?.querySelector<HTMLElement>("[data-load-group]")?.focus();
      }
    }
  }
}
function collapseGroup(group: TriageCategory) {
  const page = state.pages?.[group];
  if (!page || page.loading || !page.preview.cursor) return;
  page.rows = page.rows.slice(0, page.preview.size);
  page.nextCursor = page.preview.cursor;
  page.error = null;
  state.resultRows = groups.flatMap((g) => state.pages![g].rows);
  renderResults();
  get("results")
    .querySelector<HTMLElement>(`[data-load-group=${group}]`)
    ?.focus();
}
async function searchEverywhere() {
  if (
    !state.session ||
    isBusy() ||
    state.uncertain ||
    state.session.pending_patch
  )
    return;
  if (
    state.session.profile.destinationPreferences?.state === "known" &&
    !(await saveProfileField("destinationPreferences", { state: "unknown" }))
  )
    return;
  state.toolScope = undefined;
  await submit("continue", { modules: ["main", "student", "hk"] });
}
function addTriageScope(
  root: HTMLElement,
  summary: TriageSummary,
  stale: boolean,
) {
  const scope = summary.scope;
  const parts = [
    ...(scope.filters?.destinations?.map(
      (key) =>
        state.config?.destinations.find((v) => v.value === key)?.label ?? key,
    ) ?? []),
    ...(scope.filters?.types?.map(titleFor) ?? []),
    ...(scope.modules.length < 3 ? scope.modules.map(titleFor) : []),
    ...(scope.pathway_ids ?? []),
  ];
  const otherFilters = Object.entries(scope.filters ?? {}).some(
    ([k, v]) => !["destinations", "types"].includes(k) && v != null,
  );
  if (otherFilters) parts.push("Selected filters");
  const prefix = parts.length ? parts.join(" · ") : "All destinations";
  const line = el("div", undefined, "triage-scope");
  line.append(el("strong", `${prefix} · ${summary.total} pathways`));
  if (parts.length && !stale) {
    const all = button(
      "Search all destinations",
      () => void searchEverywhere(),
    );
    all.disabled =
      isBusy() || !!state.uncertain || !!state.session?.pending_patch;
    line.append(all);
  }
  root.append(
    line,
    el(
      "p",
      "Readiness reflects modeled factors. Confirm eligibility and work permission with the issuing authority.",
      "muted",
    ),
  );
}
function addQuestions(root: HTMLElement, turn: Turn) {
  const questions = currentQuestions(turn).slice(0, 2);
  if (
    !questions?.length ||
    state.session?.pending_patch ||
    state.latest?.turn_id !== turn.turn_id
  )
    return;
  const panel = el("section", undefined, "triage-questions");
  const heading = el("h3", "Refine your paths");
  heading.id = "refine-title";
  heading.tabIndex = -1;
  panel.setAttribute("aria-labelledby", heading.id);
  panel.append(heading);
  for (const { field, question } of questions) {
    const form = el("form");
    form.dataset.field = field;
    const prompt = el("p", question, "follow-up-prompt");
    prompt.id = "question-" + field;
    prompt.lang = turn.result?.conversation_language ?? "en";
    form.setAttribute("aria-labelledby", prompt.id);
    const controls = el("div", undefined, "answer-controls");
    const error = el("span", undefined, "form-error");
    error.setAttribute("role", "alert");
    form.append(prompt, controls, error);
    const save = async (value: ProfileField) => {
      if (
        isBusy() ||
        state.uncertain ||
        !form.isConnected ||
        state.latest?.turn_id !== turn.turn_id ||
        !currentQuestions(turn).some((q) => q.field === field)
      )
        return;
      panel.inert = true;
      if (await saveProfileField(field, value)) await submit("continue");
    };
    const confirm = (read: () => unknown) => {
      try {
        const value = validatedField(field, "known", read);
        if (
          value.state === "known" &&
          Array.isArray(value.value) &&
          !value.value.length
        ) {
          error.textContent = "Select at least one option.";
          return;
        }
        void save(value);
      } catch {
        error.textContent = "Check your answer before applying it.";
      }
    };
    const choices = answerChoices(field);
    if (choices.length) {
      for (const { value, label } of choices)
        controls.append(button(label, () => confirm(() => value)));
      form.onsubmit = (event) => event.preventDefault();
    } else {
      const editor = createAnswerControl(field);
      form.insertBefore(editor.node, controls);
      const apply = el("button", "Apply answer", "button primary small");
      apply.type = "submit";
      controls.append(apply);
      form.onsubmit = (event) => {
        event.preventDefault();
        confirm(editor.read);
      };
    }
    const skip = button(
      "Prefer not to answer",
      () => void save({ state: "declined" }),
    );
    skip.className = "text-button";
    controls.append(skip);
    panel.append(form);
  }
  root.append(panel);
}
const compareTiers: Record<CompareTarget, string> = {
  easy: "Easy",
  moderate: "Moderate",
  hard: "Hard",
  all: "Select all",
};
function refreshCompare(region: HTMLElement) {
  const selection = state.selected;
  for (const control of region.querySelectorAll<HTMLButtonElement>(
    "[data-compare-target]",
  )) {
    const target = control.dataset.compareTarget as CompareTarget;
    const pressed = selection.pressed(target);
    const number = selection.count(target);
    control.setAttribute("aria-pressed", pressed);
    control.title = number
      ? `${pressed === "true" ? "Clear" : "Select"} ${number} ${target === "all" ? "rated" : target} ${number === 1 ? "pathway" : "pathways"} across all pages`
      : "No pathways in this tier";
    control.disabled = !number;
  }
  const compare = region.querySelector<Button>("[data-compare]");
  if (compare) {
    compare.textContent = compareLabel();
    compare.disabled = selection.size < 2 || isBusy();
  }
  for (const input of region.querySelectorAll<HTMLInputElement>(
    "[data-compare-pathway]",
  ))
    input.checked = selection.has(input.dataset.comparePathway!);
}
function addCompareToolbar(region: HTMLElement) {
  const controls = el("div", undefined, "comparison-tiers");
  controls.setAttribute("role", "group");
  controls.setAttribute(
    "aria-label",
    "Select pathways for comparison by difficulty",
  );
  for (const target of Object.keys(compareTiers) as CompareTarget[]) {
    const control = button(compareTiers[target], () => {
      state.selected.toggle(target);
      refreshCompare(get("results"));
    });
    control.dataset.compareTarget = target;
    controls.append(control);
  }
  region.append(controls);
  refreshCompare(region);
}
function comparisonCheckbox(pathway: Pathway) {
  const label = el("label", undefined, "selected");
  const input = el("input");
  input.type = "checkbox";
  input.dataset.comparePathway = pathway.pathway_id;
  input.setAttribute("aria-label", `Select ${pathway.title} for comparison`);
  input.checked = state.selected.has(pathway.pathway_id);
  input.onchange = () => {
    state.selected.set(pathway.pathway_id, input.checked);
    refreshCompare(get("results"));
  };
  label.append(input, "Compare");
  return label;
}
function groupTargets(
  root: HTMLElement,
  summary: TriageSummary,
  stale: boolean,
) {
  const layout = el("div", undefined, "triage-layout");
  const targets = new Map<TriageCategory, HTMLElement>();
  for (const group of groups) {
    const region = el("section", undefined, "triage-group");
    region.dataset.group = group;
    region.setAttribute("aria-busy", String(!!state.pages?.[group].loading));
    const header = el("header");
    const heading = el("h3", groupTitle(group));
    heading.id = "triage-" + group;
    region.setAttribute("aria-labelledby", heading.id);
    const total = summary.totals[group];
    header.append(heading, el("strong", String(total), "triage-count"));
    region.append(header);
    if (
      group === "preparation_needed" &&
      total &&
      summary.schema_version === "pathway-triage-2"
    )
      region.append(
        el("p", "Difficulty estimates the effort of your next step.", "muted"),
      );
    if (
      group === "preparation_needed" &&
      state.result?.result?.comparison_members &&
      !stale
    )
      addCompareToolbar(region);
    const cards = el("div");
    region.append(cards);
    targets.set(group, cards);
    if (!total) region.append(el("p", emptyGroups[group], "empty"));
    else {
      const page = state.pages![group];
      if (page.error) region.append(el("p", page.error, "form-error"));
      if (page.loading) region.append(el("p", "Loading pathways…", "muted"));
      if (!stale && !page.loading && (page.error || page.nextCursor)) {
        const shown = page.rows.length;
        const label = page.error
          ? "Retry this group"
          : `Load more (${shown} of ${total})`;
        const load = button(label, () => void loadGroup(group));
        load.dataset.loadGroup = group;
        region.append(load);
      }
      if (!stale && !page.loading && page.rows.length > page.preview.size)
        region.append(button("Show less", () => collapseGroup(group)));
    }
    layout.append(region);
  }
  root.append(layout);
  return targets;
}
const compareLabel = () => `Compare selected pathways (${state.selected.size})`;
function renderResults() {
  const root = get("results");
  root.replaceChildren();
  const turn = state.result;
  const data = turn?.result;
  if (!turn || !data) {
    const kind = state.latest?.result?.kind;
    root.append(
      el(
        "p",
        state.latest?.result?.background_required
          ? "Share a little about your background in the conversation to see your paths."
          : kind === "follow_up"
            ? "Answer the follow-up to narrow the pathways."
            : kind === "needs_confirmation" || state.session?.pending_patch
              ? "Review the suggested profile before screening."
              : "Recommendations appear after you run a pathway screening.",
        "empty",
      ),
    );
    return;
  }
  const stale =
    turn.stale ||
    turn.profile_revision_id !== state.session?.profile_revision_id;
  if (stale) state.selected.clear();
  if (stale)
    root.append(
      el(
        "p",
        state.updatedRules ||
          turn.profile_revision_id === state.session?.profile_revision_id
          ? "Showing results from the previous rule version. Continue planning to recalculate."
          : "Previous results are based on an older profile. Continue planning to recalculate.",
        "stale",
      ),
    );
  else if (
    state.latest?.state === "failed" &&
    state.latest.turn_id !== turn.turn_id
  )
    root.append(
      el("p", "Showing previous results. The latest request failed.", "stale"),
    );
  const caption: Record<string, string> = {
    no_match: "No pathways remain after the selected filters.",
    insufficient_information:
      "More confirmed information is needed to evaluate these pathways.",
    conditional_results: "Potential pathways have unresolved conditions.",
    results: "Review the conditions and sources for these pathways.",
  };
  if (data.triage) {
    addTriageScope(root, data.triage, stale);
    if (stale && !state.session?.pending_patch) {
      const recalculate = button(
        "Recalculate paths",
        () => void submit("continue"),
      );
      recalculate.disabled = isBusy() || !!state.uncertain;
      root.append(recalculate);
    }
  } else root.append(el("p", caption[data.kind] ?? "Screening complete."));
  if (data.provenance && !data.provenance.recommendation_policy) {
    const p = data.provenance;
    root.append(
      el(
        "p",
        `${p.release_id ?? "Baseline " + p.baseline_commit.slice(0, 7)} · As of ${p.as_of}`,
        "muted",
      ),
    );
  }
  if (!turn.stale && state.resultRows.length) {
    const set = el("div", undefined, "actions");
    const compare = button(compareLabel(), () => void compareSelected());
    compare.disabled = state.selected.size < 2 || isBusy() || stale;
    compare.dataset.compare = "";
    compare.setAttribute("aria-live", "polite");
    set.append(compare);
    root.append(set);
  }
  const targets = data.triage ? groupTargets(root, data.triage, stale) : null;
  for (const pathway of state.resultRows) {
    const card = el("article", undefined, "result-card");
    card.dataset.pathwayId = pathway.pathway_id;
    card.append(
      el(targets ? "h4" : "h3", pathway.title),
      el(
        "p",
        [pathwayContext(pathway), targets && authorityLabel(pathway)]
          .filter(Boolean)
          .join(" · "),
        "muted",
      ),
    );
    if (targets) {
      addTriage(card, pathway, "card");
      if (pathway.reference?.availability === "scoped_closed")
        addReferenceNotes(card, pathway, true);
      else if (!isReference(pathway)) {
        const limits = scopeLimitations(pathway.unmodeled_conditions);
        if (limits) card.append(limits);
      }
    } else {
      card.append(el("p", resultLabel(pathway), "status-label"));
      if (!isReference(pathway)) addAuthority(card, pathway);
      if (!isReference(pathway) || pathway.source_review_state === "missing")
        card.append(
          el(
            "p",
            reviewStatus(pathway.source_review_state, pathway.reviewed_at),
            "muted",
          ),
        );
      referenceFit(card, pathway);
      if (
        pathway.missing_fields?.length &&
        !["historical_reference", "exploratory_reference"].includes(
          pathway.reference?.state ?? "",
        )
      )
        card.append(
          el(
            "p",
            (isReference(pathway)
              ? "Unknown in baseline check · "
              : "Still needed: ") +
              pathway.missing_fields.map(nameFor).join(", "),
            "muted",
          ),
        );
      const limitations = scopeLimitations(pathway.unmodeled_conditions);
      if (isReference(pathway)) addReferenceNotes(card, pathway, true);
      else if (limitations) card.append(limitations);
    }
    const actions = el("div", undefined, "actions");
    const detail = button(
      "Pathway details",
      () => void showPathway(pathway, false),
    );
    detail.setAttribute("aria-label", `Pathway details for ${pathway.title}`);
    const evidence = button(
      "View evidence",
      () => void showPathway(pathway, true),
    );
    evidence.setAttribute("aria-label", `View evidence for ${pathway.title}`);
    detail.disabled = evidence.disabled = stale;
    if (!stale) actions.append(comparisonCheckbox(pathway));
    actions.append(detail, evidence);
    addPrimarySource(actions, pathway);
    card.append(actions);
    (targets && pathway.triage
      ? targets.get(pathway.triage.category)!
      : root
    ).append(card);
  }
  const total = data.pagination?.total;
  if (!targets && total !== undefined && total > 0)
    root.append(
      el(
        "p",
        `Showing ${state.resultRows.length} of ${total} pathways`,
        "muted",
      ),
    );
  if (!targets && !stale) {
    const actions = el("div", undefined, "actions");
    if (state.nextCursor) {
      const load = button(
        "Load more recommendations",
        () => void moreResults(),
      );
      load.dataset.loadRecommendations = "";
      actions.append(load);
    }
    const preview = data.results ?? [];
    if (state.resultRows.length > preview.length) {
      actions.append(
        button("Show less", () => {
          if (state.busy) return;
          state.resultRows = [...preview];
          state.nextCursor = data.pagination?.next_cursor ?? null;
          renderResults();
          root
            .querySelector<HTMLElement>("[data-load-recommendations]")
            ?.focus();
        }),
      );
    }
    if (actions.childElementCount) root.append(actions);
  }
  const current =
    !stale &&
    state.latest?.turn_id === turn.turn_id &&
    (!state.pages || !groups.some((group) => state.pages![group].loading));
  addTaskCompletion(
    root,
    current && (state.resultRows.length || data.kind === "no_match")
      ? {
          event_type: "recommendations_shown",
          run_id: turn.turn_id,
          pathway_ids: state.resultRows.map(({ pathway_id }) => pathway_id),
        }
      : undefined,
  );
}

async function refreshSession() {
  if (!state.session) return;
  const previous = state.session.profile_revision_id;
  state.session = await fetchApi<Session>(path());
  if (state.session.profile_revision_id !== previous) state.selected.clear();
}
async function connect() {
  if (connecting) return;
  connecting = true;
  get<Button>("retry-connection").hidden = true;
  try {
    state.config = await fetchApi<Config>("/config");
    setDestinationLabels(state.config.destinations);
    updateMode();
    const saved = state.session?.session_id ?? storage.get();
    if (opaqueId(saved)) {
      try {
        state.session = await fetchApi<Session>("/sessions/" + saved);
      } catch (error) {
        if (
          !(error instanceof RequestError) ||
          ![401, 404].includes(error.status)
        )
          throw error;
        state.session = null;
        storage.set();
        resetResults();
        shownViews.clear();
        state.latest = undefined;
        state.turnId = undefined;
        state.uncertain = undefined;
      }
    }
    if (!state.session) {
      state.session = await fetchApi<Session>(
        "/sessions",
        body("POST", { workflow: "user_agent" }),
      );
      storage.set(state.session.session_id);
    }
    get<Button>("browse").disabled = false;
    notify();
    const runs = state.session.runs.toReversed();
    const newest = runs[0];
    if (newest) {
      const loaded = await readTurn(newest.run_id);
      useTurn(loaded);
      if (!state.result) {
        for (const previous of runs.slice(1)) {
          if (previous.state !== "succeeded") continue;
          const previousTurn = await readTurn(previous.run_id);
          if (
            !previousTurn.result ||
            !screeningKinds.has(previousTurn.result.kind)
          )
            continue;
          useTurn(previousTurn);
          state.latest = loaded;
          break;
        }
      }
      if (active(loaded)) {
        const alreadyPolling = state.turnId === loaded.turn_id;
        state.turnId = loaded.turn_id;
        if (!alreadyPolling) void poll(loaded.turn_id);
      } else {
        state.turnId = undefined;
        updateMode(
          loaded.result?.provenance ?? state.result?.result?.provenance,
        );
        if (loaded.error)
          notify(
            messageFor(
              new RequestError(loaded.error.code, loaded.error.message, 0),
            ),
          );
      }
    }
    const route = new URL(location.href);
    if (route.searchParams.get("view") === "pathways") {
      route.searchParams.delete("view");
      history.replaceState(null, "", route);
      openCatalogue();
    }
  } catch (error) {
    notify(messageFor(error), true);
  } finally {
    connecting = false;
    render();
  }
}

function renderRuleUpdate() {
  const box = get("rule-update");
  box.replaceChildren();
  box.hidden =
    !state.session ||
    !state.config ||
    state.config.replay ||
    !state.session.conversation.messages.some(({ role }) => role === "user");
  if (box.hidden) return;
  const offered = state.offeredRelease;
  const trigger = offered
    ? button(
        "Use latest rules and recalculate",
        () => void applyRuleUpdate(),
        "secondary small",
      )
    : button(
        "Check latest rules",
        () => void checkRuleUpdate(),
        "secondary small",
      );
  trigger.disabled =
    isBusy() || Boolean(state.uncertain || state.session?.pending_patch);
  if (offered)
    box.append(
      el(
        "p",
        `Available version · ${[offered.recommendation_policy?.version, offered.release_id].filter(Boolean).join(" · ")}`,
        "hint",
      ),
    );
  box.append(trigger);
}
async function checkRuleUpdate() {
  try {
    const active = await fetchApi<RuleVersion>("/releases/active");
    const current = state.result?.result?.provenance;
    state.offeredRelease =
      current?.release_hash === active.release_hash &&
      current?.recommendation_policy?.sha256 ===
        active.recommendation_policy?.sha256 &&
      !state.result?.stale
        ? null
        : active;
    renderRuleUpdate();
    if (!state.offeredRelease)
      notify("Your results already use the latest version.");
    else get("rule-update").querySelector("button")?.focus();
  } catch (error) {
    notify(messageFor(error));
  }
}
async function applyRuleUpdate() {
  if (!state.session || isBusy() || !state.offeredRelease) return;
  state.busy = true;
  render();
  try {
    const update = await fetchApi<{ changed: boolean; provenance: Provenance }>(
      path() + "/rules/latest",
      body("POST", {}, state.session, true),
    );
    state.offeredRelease = null;
    state.updatedRules = update.changed;
    if (update.changed && state.result) {
      state.result.stale = true;
      state.selected.clear();
    }
    await refreshSession();
    updateMode(update.provenance);
  } catch (error) {
    notify(messageFor(error));
    return;
  } finally {
    state.busy = false;
    render();
  }
  await submit("continue");
}

function readTurn(
  turnId: string,
  cursor?: string,
  group?: { category: TriageCategory; identity: string; limit: number },
) {
  const params = new URLSearchParams({ limit: String(group?.limit ?? 8) });
  if (group) {
    params.set("group", group.category);
    params.set("pagination_identity", group.identity);
  }
  if (cursor) params.set("cursor", cursor);
  return fetchApi<Turn>(
    path() + "/turns/" + encodeURIComponent(turnId) + "?" + params,
  );
}
async function poll(turnId: string) {
  let phase = "";
  while (state.turnId === turnId) {
    try {
      const turn = await readTurn(turnId);
      if (state.turnId !== turnId) return;
      if (active(turn)) {
        if (phase !== turn.state) {
          phase = turn.state;
          notify(
            phase === "queued"
              ? "Waiting for the User Agent…"
              : "The User Agent is working…",
          );
        }
        if (state.config?.durable_execution && state.session)
          await fetchApi(
            path() + "/turns/" + turnId + "/advance",
            body("POST", {}, state.session),
          );
        if (state.turnId === turnId)
          await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      state.turnId = undefined;
      const operation = state.accepted;
      state.accepted = undefined;
      useTurn(turn);
      updateMode(turn.result?.provenance ?? state.result?.result?.provenance);
      if (turn.state === "succeeded") {
        const input = get<HTMLTextAreaElement>("message");
        if (operation?.draft !== undefined && input.value === operation.draft)
          input.value = "";
        state.failed = undefined;
        const outcomes: Record<string, string> = {
          needs_confirmation: "Review the suggested profile before continuing.",
          follow_up: "A follow-up question is ready.",
          results: "Recommendations are ready.",
          conditional_results: "Conditional results are ready to review.",
          insufficient_information:
            "The selected pathways need more information.",
          no_match: "No pathways match the selected filters.",
        };
        notify(outcomes[turn.result?.kind ?? ""] ?? "Turn complete.");
      } else {
        state.failed = operation;
        notify(
          turn.state === "cancelled"
            ? "Request cancelled. Your draft is still available."
            : turn.error
              ? messageFor(
                  new RequestError(turn.error.code, turn.error.message, 0),
                )
              : "This request did not complete.",
        );
      }
      try {
        await refreshSession();
      } catch (error) {
        notify(messageFor(error), true);
      }
      render();
      if (turn.result?.kind === "needs_confirmation")
        get("candidate-list")
          .querySelector<HTMLElement>(triageEnabled() ? "h3" : "button")
          ?.focus();
      else if (turn.result?.triage)
        (get("refine-title") || get("results-title")).focus();
      else if (turn.result?.background_required) get("message").focus();
      return;
    } catch (error) {
      if (state.turnId !== turnId) return;
      state.turnId = undefined;
      notify(
        "Could not check the accepted request. Reconnect to restore its status.",
        true,
      );
      render();
      return;
    }
  }
}

async function submit(action: Action, scope = state.toolScope) {
  if (!state.session || isBusy()) return;
  const editor = get<HTMLTextAreaElement>("message");
  if (state.uncertain) {
    return sendOperation(state.uncertain);
  }
  const input: Operation["input"] = {
    expected_profile_revision_id: state.session.profile_revision_id,
    action,
    ...(scope ? { scope } : {}),
  };
  if (action === "message") {
    if (!editor.value.trim()) {
      notify("Enter a planning message before sending.");
      editor.focus();
      return;
    }
    input.message = editor.value;
    input.client_monotonic_ms = clientTime();
  }
  await sendOperation({
    key: crypto.randomUUID(),
    input,
    ...(action === "message" ? { draft: editor.value } : {}),
  });
}

async function sendOperation(operation: Operation) {
  if (!state.session || isBusy()) return;
  state.busy = true;
  state.failed = undefined;
  renderButtons();
  notify("Sending request…");
  try {
    const options = body("POST", operation.input, state.session);
    const accepted = await fetchApi<Accepted>(path() + "/turns", {
      ...options,
      headers: { ...options.headers, "Idempotency-Key": operation.key },
    });
    if (!opaqueId(accepted.turn_id))
      throw new RequestError(
        "UNEXPECTED_RESPONSE",
        "No turn was returned.",
        0,
        true,
      );
    state.uncertain = undefined;
    state.accepted = operation;
    state.turnId = accepted.turn_id;
    try {
      await refreshSession();
    } catch {
      /* The accepted ID is sufficient to poll. */
    }
    void poll(accepted.turn_id);
  } catch (error) {
    if (
      error instanceof RequestError &&
      (error.uncertain || error.status >= 500)
    ) {
      state.uncertain = operation;
      notify(
        "Request status unknown. Retry the same request to recover the accepted turn.",
      );
    } else {
      state.uncertain = undefined;
      if (
        error instanceof RequestError &&
        ["STALE_PROFILE", "REVISION_MISMATCH"].includes(error.code)
      )
        await refreshSession().catch(() => undefined);
      notify(messageFor(error));
    }
  } finally {
    state.busy = false;
    render();
  }
}

async function cancelTurn() {
  if (!state.session || !state.turnId) return;
  const id = state.turnId;
  state.busy = true;
  renderButtons();
  try {
    await fetchApi(
      path() + "/turns/" + encodeURIComponent(id) + "/cancel",
      body("POST", {}, state.session),
    );
  } catch (error) {
    notify(messageFor(error));
  } finally {
    state.busy = false;
    renderButtons();
  }
}

async function saveProfileField(
  field: UserAgentFieldId,
  value: ProfileField,
  fromDialog = false,
  resetEmploymentOffer = false,
) {
  if (!state.session || isBusy() || state.uncertain) return false;
  state.busy = true;
  get<Button>("profile-save").disabled = true;
  renderButtons();
  try {
    state.session = await fetchApi<Session>(
      path() + "/profile",
      body(
        "PATCH",
        {
          profile: { [field]: value },
          ...(resetEmploymentOffer ? { reset_employment_offer: true } : {}),
        },
        state.session,
        true,
      ),
    );
    state.selected.clear();
    state.failed = undefined;
    notify("Profile saved.");
    return true;
  } catch (error) {
    await handleEditError(error, fromDialog);
    return false;
  } finally {
    state.busy = false;
    get<Button>("profile-save").disabled = false;
    render();
  }
}
async function handleEditError(error: unknown, fromDialog: boolean) {
  if (
    error instanceof RequestError &&
    ["REVISION_MISMATCH", "PRECONDITION_REQUIRED"].includes(error.code)
  ) {
    await refreshSession().catch(() => undefined);
    if (fromDialog) work.close();
  }
  if (fromDialog && work.open) setProfileError(messageFor(error));
  else notify(messageFor(error));
}
async function resolveCandidate(
  candidate: Candidate | Candidate[],
  action: "accept" | "edit" | "discard",
  value?: ProfileField,
) {
  const patch = state.session?.pending_patch;
  if (!state.session || !patch || isBusy() || state.uncertain) return;
  const visible = Array.isArray(candidate) ? candidate : [candidate];
  if (
    !visible.length ||
    !visible.every((item) => patch.candidates.includes(item))
  )
    return;
  let plan = false;
  state.busy = true;
  get<Button>("profile-save").disabled = true;
  renderButtons();
  try {
    state.session = await fetchApi<Session>(
      path() +
        "/profile/candidates/" +
        encodeURIComponent(patch.patch_id) +
        "/resolve",
      body(
        "POST",
        {
          decisions: visible.map((item) => ({
            candidate_id: item.candidate_id,
            action,
            ...(action === "edit" ? { field_value: value } : {}),
          })),
        },
        state.session,
        true,
      ),
    );
    state.selected.clear();
    plan = Array.isArray(candidate) && !state.session.pending_patch;
    const dialogWasOpen = action === "edit" && work.open;
    if (dialogWasOpen) work.close();
    notify(
      state.session.pending_patch
        ? "Suggestion updated."
        : "Profile review complete. Continue planning when ready.",
    );
  } catch (error) {
    await handleEditError(error, action === "edit");
  } finally {
    state.busy = false;
    get<Button>("profile-save").disabled = false;
    render();
    if (state.session?.pending_patch)
      get("candidate-list").querySelector("button")?.focus();
    else get("dialogue-actions").querySelector("button")?.focus();
  }
  if (plan) await submit("continue");
}

function openProfile(candidate?: Candidate) {
  if (!state.session || isBusy() || state.uncertain) return;
  editableCandidate = candidate;
  get<HTMLInputElement>("replace-employment-offer").checked = false;
  const choice = get<HTMLSelectElement>("profile-field");
  get("profile-field-choice").hidden = Boolean(candidate);
  get("profile-dialog-title").textContent = candidate
    ? "Edit suggestion"
    : "Edit profile";
  get<Button>("profile-save").textContent = candidate
    ? "Save edited suggestion"
    : "Save profile";
  const applicable = currentQuestions(state.latest)[0]?.field;
  const initial = candidate?.field ?? applicable ?? sortedProfileFields[0];
  choice.value = initial;
  chooseField(initial, candidate?.proposed ?? state.session.profile[initial]);
  openDialog(work);
}
function chooseField(
  field: UserAgentFieldId,
  initial: ProfileField | undefined,
) {
  editingField = field;
  get("offer-replacement-label").hidden =
    Boolean(editableCandidate) || !isCurrentOfferField(field);
  get<HTMLInputElement>("replace-employment-offer").checked = false;
  get<HTMLSelectElement>("profile-state").value = initial?.state ?? "unknown";
  const editor = createFieldControl(
    field,
    initial?.state === "known" ? initial.value : undefined,
  );
  const target = get("profile-value");
  target.replaceChildren(editor.node);
  target.hidden = initial?.state !== "known";
  readValue = editor.read;
  setProfileError();
}
function setProfileError(text?: string) {
  get("profile-error").hidden = !text;
  get("profile-error").textContent = text ?? "";
}
const dialogOrigins = new WeakMap<HTMLDialogElement, HTMLElement>();
function openDialog(dialog: HTMLDialogElement) {
  if (dialog.open) return;
  if (document.activeElement instanceof HTMLElement)
    dialogOrigins.set(dialog, document.activeElement);
  dialog.showModal();
}
for (const dialog of [work, resource, get<HTMLDialogElement>("clear-dialog")]) {
  dialog.addEventListener("close", () => {
    const origin = dialogOrigins.get(dialog);
    if (origin?.isConnected) origin.focus();
    if (dialog === resource) state.detailEpoch++;
  });
}
async function moreResults() {
  if (!state.result || !state.nextCursor || state.busy || !state.session)
    return;
  const captured = state.result.turn_id;
  const cursor = state.nextCursor;
  state.busy = true;
  renderButtons();
  try {
    const turn = await readTurn(captured, cursor);
    if (state.result?.turn_id !== captured) return;
    if (turn.stale) {
      state.result.stale = true;
      return;
    }
    const ids = new Set(state.resultRows.map(({ pathway_id }) => pathway_id));
    state.resultRows.push(
      ...(turn.result?.results ?? []).filter(
        ({ pathway_id }) => !ids.has(pathway_id),
      ),
    );
    state.nextCursor = turn.result?.pagination?.next_cursor ?? null;
  } catch (error) {
    notify(messageFor(error));
  } finally {
    state.busy = false;
    render();
  }
}

function provenanceBlock(p: Provenance) {
  const box = el("section");
  const list = el("dl", undefined, "facts");
  if (p.recommendation_policy) {
    const versionDetails = el("details");
    versionDetails.append(el("summary", "Version details"), list);
    if (p.release_id) {
      const release = el("dl", undefined, "facts");
      release.append(
        el("dt", "Reviewed rules in this session"),
        el("dd", p.release_id),
      );
      box.append(release);
    }
    for (const [name, value] of [
      ["Catalogue commit", p.baseline_commit],
      ["Catalogue hash", p.baseline_manifest_sha256],
      ["Recommendation policy", p.recommendation_policy.version],
      ["Recommendation policy hash", p.recommendation_policy.sha256],
      ["Reviewed release hash", p.release_hash ?? "No reviewed release"],
      ["Evaluation date", p.as_of],
      ["Profile revision", p.profile_revision_id],
      ["Rule engine", p.engine_version],
    ])
      list.append(el("dt", name), el("dd", value));
    box.append(versionDetails);
    return box;
  }
  const facts = [
    ["Data version", p.release_id ?? p.baseline_commit],
    ["Version hash", p.release_hash ?? p.baseline_manifest_sha256],
    ["As of", p.as_of],
    ["Profile revision", p.profile_revision_id],
    ["Rule engine", p.engine_version],
  ];
  for (const [label, value] of facts)
    list.append(el("dt", label), el("dd", value));
  box.append(list);
  if (p.data_mode === "baseline_replay")
    box.append(el("p", "Unreviewed baseline · For evaluation only", "muted"));
  return box;
}
function sourceCard(source: Source) {
  const entry = el("section", undefined, "source-row");
  const address = linkFor(source.url);
  const title = source.title_original || "Source reference";
  if (address) {
    const link = el("a", title);
    link.href = address;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (source.source_language) link.lang = source.source_language;
    entry.append(link);
  } else entry.append(el("strong", title), el("p", "Source link unavailable."));
  const attribution: Record<string, string> = {
    upstream_labelled_official: "Official link as labeled in the baseline",
    upstream_labelled_secondary: "Secondary link as labeled in the baseline",
    upstream_attribution: "Baseline attribution",
    upstream_detail_link: "Baseline detail link",
  };
  const status = reviewStatus(source.source_review_state, source.reviewed_at);
  const sourceType =
    source.attribution &&
    (attribution[source.attribution] ?? titleFor(source.attribution));
  entry.append(
    el("p", sourceType ? `${status} · ${sourceType}` : status, "muted"),
  );
  if (source.source_language)
    entry.append(
      el("p", "Source language: " + source.source_language, "muted"),
    );
  for (const [label, date] of [
    ["Retrieved", source.retrieved_at],
    ["Published", source.published_at],
    ["Effective", source.effective_on],
  ]) {
    if (date) entry.append(el("p", `${label}: ${date}`, "muted"));
  }
  const provenance = el("details");
  provenance.append(
    el("summary", "Source record"),
    el("p", `Evidence ID: ${source.evidence_id}`, "muted"),
  );
  for (const [label, date] of [
    ["Retrieved", source.retrieved_at],
    ["Published", source.published_at],
    ["Effective", source.effective_on],
    ["Human review date", source.reviewed_at],
  ])
    if (!date) provenance.append(el("p", `${label} · Unknown`, "muted"));
  if (source.source) {
    provenance.append(
      el("p", `Original file: ${source.source.source_file}`, "muted"),
      el("p", `Source blob: ${source.source.source_blob}`, "muted"),
      el("p", `Location: ${source.source.selector}`, "muted"),
    );
  }
  if (source.snapshot_id)
    provenance.append(el("p", `Snapshot: ${source.snapshot_id}`, "muted"));
  if (source.snapshot_sha256)
    provenance.append(
      el("p", `Snapshot hash: ${source.snapshot_sha256}`, "muted"),
    );
  entry.append(provenance);
  return entry;
}
function renderEvidence(evidence: Evidence, root: HTMLElement) {
  const reviewed = evidence.reviewed_sources.map(sourceCard);
  const candidates = evidence.candidate_sources.map(sourceCard);
  addPrimarySource(root, evidence, [...reviewed, ...candidates]);
  if (evidence.primary_source?.review_state)
    root.append(
      el(
        "p",
        "Primary source review: " +
          sourceState(evidence.primary_source.review_state),
        "muted",
      ),
    );
  addTriage(root, evidence);
  addAuthority(root, evidence);
  addReferenceNotes(root, evidence);
  if (evidence.upstream_date_label?.value)
    root.append(
      el(
        "p",
        "Upstream date label: " + evidence.upstream_date_label.value,
        "muted",
      ),
    );
  else if (isReference(evidence))
    root.append(el("p", "Original source date unknown.", "muted"));
  if (evidence.rules.length) {
    root.append(el("h3", "Rule-to-source mapping"));
    const mapping = el("ul", undefined, "condition-list");
    for (const rule of evidence.rules) {
      const row = el("li");
      row.append(
        el(
          "strong",
          (rule.fields?.length
            ? rule.fields.map(nameFor).join(", ")
            : titleFor(rule.dimension)) + ": ",
        ),
        el("span", sourceState(rule.source_review_state)),
      );
      if (rule.evidence_ids.length)
        row.append(
          el("p", "Bound evidence: " + rule.evidence_ids.join(", "), "muted"),
        );
      mapping.append(row);
    }
    root.append(mapping);
  }
  if (reviewed.length) root.append(el("h3", "Reviewed evidence"), ...reviewed);
  if (candidates.length)
    root.append(el("h3", "Baseline source candidates"), ...candidates);
  if (!evidence.reviewed_sources.length && !evidence.candidate_sources.length)
    root.append(
      el("p", "No stored source is available for this selection.", "empty"),
    );
  root.append(provenanceBlock(evidence.provenance));
}
async function showPathway(
  pathway: Pathway,
  evidenceOnly: boolean,
  catalogueOnly = false,
) {
  if (!state.session) return;
  const epoch = ++state.detailEpoch;
  const id = encodeURIComponent(pathway.pathway_id);
  const root = get("resource-body");
  get("resource-title").textContent = evidenceOnly
    ? "Policy evidence"
    : "Pathway details";
  root.replaceChildren(el("p", "Loading pathway information…", "empty"));
  openDialog(resource);
  try {
    if (catalogueOnly) {
      const catalogue = await fetchApi<Pathway>("/pathways/" + id);
      if (epoch !== state.detailEpoch) return;
      root.replaceChildren(
        el("h3", catalogue.title),
        el(
          "p",
          `${catalogue.destination_label} · ${titleFor(catalogue.opportunity_kind)}`,
        ),
        el("p", "Catalogue entry · No personalized screening result", "muted"),
      );
      if (
        catalogue.title_original &&
        catalogue.title_original !== catalogue.title
      ) {
        const original = el("p", catalogue.title_original, "muted");
        original.lang = "zh";
        root.append(original);
      }
      const sources = catalogue.source_references?.map(sourceCard) ?? [];
      addPrimarySource(root, catalogue, sources);
      addReferenceNotes(root, catalogue);
      root.append(el("p", sourceState(catalogue.source_review_state), "muted"));
      root.append(...sources);
      return;
    }
    const route = path() + "/pathways/" + id;
    if (evidenceOnly) {
      const evidence = await fetchApi<Evidence>(route + "/evidence");
      if (epoch !== state.detailEpoch) return;
      root.replaceChildren(
        el("h3", pathway.title),
        el("p", pathwayContext(pathway), "muted"),
      );
      const limitations = scopeLimitations(pathway.unmodeled_conditions);
      if (limitations) root.append(limitations);
      renderEvidence(evidence, root);
      return;
    }
    const details = await fetchApi<Details>(route);
    if (epoch !== state.detailEpoch) return;
    root.replaceChildren(
      el("h3", pathway.title),
      el("p", pathwayContext(pathway), "muted"),
      el("p", resultLabel(details.result), "status-label"),
    );
    const reference = isReference(details.result);
    addPrimarySource(root, details.result);
    addTriage(root, details.result);
    if (!reference) addAuthority(root, details.result);
    addReferenceNotes(root, details.result);
    if (details.result.condition_states?.length)
      root.append(
        el("h3", reference ? "Baseline factors" : "Conditions"),
        conditionList(details.result.condition_states, reference),
      );
    else
      root.append(el("p", "This record has no modeled conditions.", "empty"));
    const limitations = scopeLimitations(details.result.unmodeled_conditions);
    if (limitations)
      root.append(el("h3", "Scope and limitations"), limitations);
    const gaps = details.result.mapping_gaps?.filter(({ reason }) =>
      reason.startsWith("unsupported"),
    );
    if (reference && gaps?.length) {
      const list = el("ul", undefined, "condition-list");
      for (const gap of gaps)
        list.append(
          el("li", `${nameFor(gap.field)} · ${titleFor(gap.reason)}`),
        );
      root.append(el("h3", "Profile values outside the baseline model"), list);
    }
    for (const [name, fact] of [
      ["Duration", details.facts?.duration],
      ["Work rights", details.facts?.work_rights],
    ] as const) {
      if (!fact) continue;
      const original = el("p", fact.text_original);
      original.lang = fact.source_language;
      root.append(
        el(
          "h3",
          details.provenance.recommendation_policy
            ? `${name} in the original catalogue`
            : name,
        ),
        original,
      );
    }
    root.append(
      button("View policy evidence", () => void showPathway(pathway, true)),
      provenanceBlock(details.provenance),
    );
  } catch (error) {
    if (epoch !== state.detailEpoch) return;
    root.replaceChildren(
      el("p", messageFor(error), "form-error"),
      button(
        "Retry details",
        () => void showPathway(pathway, evidenceOnly, catalogueOnly),
      ),
    );
  }
}

const comparisonDimensions: Record<string, string> = {
  education: "Education",
  experience: "Work experience",
  language: "Language",
  funding: "Funding",
  other: "Other conditions",
  work_rights: "Work rights",
  duration: "Duration",
};
const comparisonStates: Record<string, string> = {
  available: "Available",
  unknown: "Unknown",
  unavailable: "Unavailable",
  incomparable: "Incomparable",
};
const languageLabel = (language: string) =>
  language === "zh" ? "Chinese" : language === "en" ? "English" : language;
function renderComparison(root: HTMLElement, data: Comparison) {
  root.replaceChildren();
  const table = el("table", undefined, "comparison");
  if (data.columns.length === 1) table.classList.add("single-pathway");
  const header = el("thead");
  const headerRow = el("tr");
  const label = el("th", "Dimension");
  label.scope = "col";
  headerRow.append(label);
  for (const column of data.columns) {
    const heading = el("th", column.title);
    heading.dataset.pathwayId = column.pathway_id;
    heading.scope = "col";
    heading.append(
      el(
        "p",
        [pathwayContext(column), authorityLabel(column)]
          .filter(Boolean)
          .join(" · "),
        "muted",
      ),
    );
    addPrimarySource(heading, column);
    addTriage(heading, column, "comparison");
    if (!column.recommendation_authority)
      heading.append(el("p", sourceState(column.source_review_state), "muted"));
    else if (column.reference?.availability === "scoped_closed")
      addReferenceNotes(heading, column, true);
    if (data.provenance.recommendation_policy)
      heading.append(
        button(
          "View evidence",
          () =>
            void showPathway(
              {
                ...column,
                module: "",
                destination_label:
                  column.destination_label ?? column.destination,
              },
              true,
            ),
        ),
      );
    headerRow.append(heading);
  }
  header.append(headerRow);
  const tbody = el("tbody");
  for (const row of data.rows) {
    const tr = el("tr");
    const cellTitle = el(
      "th",
      comparisonDimensions[row.dimension] ?? titleFor(row.dimension),
    );
    cellTitle.scope = "row";
    tr.append(cellTitle);
    for (const value of row.values) {
      const cell = el("td");
      const column = data.columns.find(
        ({ pathway_id }) => pathway_id === value.pathway_id,
      );
      const reference = !!column && isReference(column);
      cell.append(
        el(
          "strong",
          value.state === "available" &&
            (reference || (value.fact && data.provenance.recommendation_policy))
            ? "Baseline data"
            : (comparisonStates[value.state] ?? titleFor(value.state)),
          "status-label",
        ),
      );
      if (value.units.length)
        cell.append(el("p", value.units.map(titleFor).join(" · "), "muted"));
      if (value.conditions.length)
        cell.append(conditionList(value.conditions, reference));
      if (value.fact) {
        const original = el("p", value.fact.text_original);
        original.lang = value.fact.source_language;
        cell.append(
          original,
          el(
            "p",
            "Original source text · " +
              languageLabel(value.fact.source_language),
            "muted",
          ),
        );
      }
      if (
        column &&
        value.evidence_ids.length &&
        !data.provenance.recommendation_policy
      ) {
        cell.append(
          button(
            "View evidence",
            () =>
              void showPathway(
                {
                  ...column,
                  module: "",
                  destination_label: column.destination,
                },
                true,
              ),
          ),
        );
      }
      tr.append(cell);
    }
    tbody.append(tr);
  }
  table.append(header, tbody);
  const scroll = el("div", undefined, "table-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", "Pathway comparison");
  scroll.append(table);
  root.append(scroll);
  const scopes = el("section");
  const scopeHeading = el("h3", "Scope and limitations");
  scopes.append(scopeHeading);
  for (const column of data.columns) {
    const limitations = scopeLimitations(column.unmodeled_conditions);
    if (limitations || isReference(column)) {
      scopes.append(el("h4", column.title));
      if (limitations) scopes.append(limitations);
      addReferenceNotes(scopes, column);
    }
  }
  if (scopes.childElementCount > 1) root.append(scopes);
  root.append(provenanceBlock(data.provenance));
  addTaskCompletion(
    root,
    !state.latest || state.latest.state === "succeeded"
      ? { event_type: "comparison_shown", run_id: data.run_id }
      : undefined,
  );
}
async function compareSelected() {
  if (
    !state.result ||
    state.result.stale ||
    !state.session ||
    state.selected.size < 2 ||
    isBusy() ||
    state.result.profile_revision_id !== state.session.profile_revision_id
  )
    return;
  const session = state.session;
  const turn = state.result;
  const selected = [...state.selected];
  const destinations = turn.result?.comparison_destinations ?? {};
  const choices = comparisonDestinations(selected, destinations);
  const countries = new Set<string>();
  let visible = selected;
  let pages = comparisonPages(selected);
  const keys = new Map<string, string>();
  const runIds = new Map<string, string>();
  let controller: AbortController;
  resource.addEventListener("close", () => controller?.abort(), { once: true });
  const root = el("div", undefined, "comparison-content");
  const drawer = get("resource-body");
  get("resource-title").textContent = "Compare pathways";
  drawer.replaceChildren();
  if (choices.length) {
    const filter = el("details", undefined, "comparison-destinations");
    const heading = el("summary", "Destinations");
    heading.setAttribute("aria-label", "Destinations");
    const scope = el("span", "All destinations");
    scope.id = "comparison-destination-scope";
    scope.setAttribute("role", "status");
    heading.setAttribute("aria-describedby", scope.id);
    heading.append(scope);
    const list = el("div", undefined, "destination-choices");
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", "Countries and regions");
    const reset = button("All destinations", () => {
      if (!countries.size) return;
      countries.clear();
      for (const checkbox of list.querySelectorAll("input"))
        checkbox.checked = false;
      filterChanged();
    });
    reset.setAttribute("aria-pressed", "true");
    function filterChanged() {
      visible = filterComparisonIds(selected, destinations, countries);
      pages = comparisonPages(visible);
      reset.setAttribute("aria-pressed", String(countries.size === 0));
      const labels = choices
        .filter((d) => countries.has(d.code))
        .map((d) => d.label);
      const names =
        labels.length > 2 ? `${labels.length} destinations` : labels.join(", ");
      scope.textContent = labels.length
        ? `${names} · ${visible.length} of ${selected.length} pathways`
        : "All destinations";
      void send(0, false, true);
    }
    for (const { code, label } of choices) {
      const item = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.value = code;
      checkbox.onchange = () => {
        if (checkbox.checked) countries.add(code);
        else countries.delete(code);
        filterChanged();
      };
      item.append(checkbox, label);
      list.append(item);
    }
    filter.append(heading, reset, list);
    drawer.append(filter);
  }
  drawer.append(root);
  openDialog(resource);

  function navigation(page: number, focus: boolean) {
    if (pages.length < 2) return;
    const nav = el("nav", undefined, "comparison-pages");
    nav.setAttribute("aria-label", "Comparison pages");
    const first = visible.indexOf(pages[page][0]) + 1;
    const last = first + pages[page].length - 1;
    const range = el(
      "span",
      `Pathways ${first}–${last} of ${visible.length} · Page ${page + 1} of ${pages.length}`,
    );
    range.tabIndex = -1;
    const previous = button("Previous", () => void send(page - 1, true));
    const next = button("Next", () => void send(page + 1, true));
    previous.disabled = page === 0;
    next.disabled = page === pages.length - 1;
    nav.append(previous, range, next);
    root.prepend(nav);
    if (focus) range.focus();
  }

  async function send(page: number, focus: boolean, debounce = false) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const epoch = ++state.detailEpoch;
    const active = () =>
      epoch === state.detailEpoch &&
      resource.open &&
      root.isConnected &&
      !signal.aborted;
    const loading = el("p", "Comparing pathways…", "empty");
    loading.setAttribute("role", "status");
    root.replaceChildren(loading);
    const pathwayIds = pages[page];
    if (!pathwayIds?.length) {
      root.replaceChildren(
        el("p", "No selected pathways in these destinations.", "empty"),
      );
      return;
    }
    const signature = JSON.stringify(pathwayIds);
    if (debounce) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      if (!active()) return;
    }
    try {
      let runId = runIds.get(signature);
      if (!runId) {
        const input = {
          ...comparisonPageInput(pathwayIds, selected),
          profile_revision_id: session.profile_revision_id,
          source_turn_ids: [turn.turn_id],
        };
        const request = body("POST", input, session, true);
        if (!keys.has(signature)) keys.set(signature, crypto.randomUUID());
        const accepted = await fetchApi<Comparison>(
          `/sessions/${session.session_id}/comparisons`,
          {
            ...request,
            signal,
            headers: {
              ...request.headers,
              "Idempotency-Key": keys.get(signature)!,
            },
          },
        );
        if (!active()) return;
        if (!opaqueId(accepted?.run_id))
          throw new RequestError(
            "UNEXPECTED_RESPONSE",
            "No comparison was returned.",
            0,
            true,
          );
        runId = accepted.run_id;
        runIds.set(signature, runId);
      }
      const comparison = await fetchApi<Comparison>("/comparisons/" + runId, {
        signal,
      });
      if (!active()) return;
      const expected = turn.result?.provenance;
      const received = comparison?.provenance;
      if (
        state.result?.turn_id !== turn.turn_id ||
        state.result.stale ||
        state.session?.profile_revision_id !== session.profile_revision_id ||
        received?.profile_revision_id !== session.profile_revision_id
      )
        throw new RequestError("STALE_PROFILE", "The plan changed.", 409);
      if (
        expected &&
        (expected.release_id !== received.release_id ||
          expected.release_hash !== received.release_hash ||
          expected.baseline_manifest_sha256 !==
            received.baseline_manifest_sha256 ||
          expected.recommendation_policy?.sha256 !==
            received.recommendation_policy?.sha256)
      )
        throw new RequestError(
          "VERSION_CONFLICT",
          "The rule version changed.",
          409,
        );
      if (
        comparison.run_id !== runId ||
        comparison.columns?.length !== pathwayIds.length ||
        comparison.columns.some(
          ({ pathway_id }, i) => pathway_id !== pathwayIds[i],
        )
      )
        throw new RequestError(
          "UNEXPECTED_RESPONSE",
          "The comparison did not match the selection.",
          0,
          true,
        );
      renderComparison(root, comparison);
      navigation(page, focus);
    } catch (error) {
      if (!active()) return;
      const message = el("p", messageFor(error), "form-error");
      message.setAttribute("role", "alert");
      root.replaceChildren(message);
      if (
        !(error instanceof RequestError) ||
        error.uncertain ||
        error.status === 429 ||
        error.status >= 500
      ) {
        navigation(page, false);
        const retry = button("Retry comparison", () => void send(page, true));
        root.append(retry);
        if (focus) retry.focus();
      }
    }
  }
  await send(0, false);
}

function option(value: string, label: string) {
  return new Option(label, value);
}
function openCatalogue() {
  const root = get("resource-body");
  get("resource-title").textContent = "Browse pathways";
  const epoch = ++state.detailEpoch;
  const form = el("form");
  const moduleField = el("select");
  moduleField.setAttribute("aria-label", "Catalogue module");
  moduleField.append(
    option("", "All modules"),
    option("main", "Main"),
    option("student", "Student"),
    option("hk", "Hong Kong"),
  );
  const destination = el("select");
  destination.setAttribute("aria-label", "Catalogue destination");
  destination.append(option("", "All destinations"));
  for (const entry of state.config?.destinations ?? [])
    destination.append(option(entry.value, entry.label));
  const filters = el("div", undefined, "actions");
  filters.append(moduleField, destination);
  form.append(filters);
  const display = el("div");
  root.replaceChildren(form, display);
  openDialog(resource);
  let generation = 0;
  let preview: { size: number; cursor: string | null } = {
    size: 0,
    cursor: null,
  };
  const controls = el("div", undefined, "actions");
  function pagination(next: string | null, expanded: boolean) {
    controls.replaceChildren();
    if (next)
      controls.append(
        button("Load more catalogue entries", () => void load(next)),
      );
    if (expanded) {
      controls.append(
        button("Show less", () => {
          const cards = [...display.querySelectorAll(".catalogue-card")];
          cards.slice(preview.size).forEach((card) => card.remove());
          pagination(preview.cursor, false);
          controls.querySelector("button")?.focus();
        }),
      );
    }
    if (controls.childElementCount) display.append(controls);
  }
  async function load(cursor?: string) {
    const index = ++generation;
    controls.remove();
    if (!cursor)
      display.replaceChildren(el("p", "Loading catalogue…", "empty"));
    const params = new URLSearchParams({ limit: "12" });
    if (moduleField.value) params.set("module", moduleField.value);
    if (destination.value) params.set("destination", destination.value);
    if (cursor) params.set("cursor", cursor);
    try {
      const data = await fetchApi<Catalogue>("/pathways?" + params);
      if (epoch !== state.detailEpoch || index !== generation) return;
      if (!cursor)
        display.replaceChildren(
          el("p", `${data.total} catalogue entries`, "muted"),
        );
      if (!data.items.length && !cursor)
        display.append(
          el("p", "No catalogue entries match these filters.", "empty"),
        );
      for (const item of data.items) {
        const card = el("article", undefined, "catalogue-card");
        card.append(
          el("h3", item.title),
          el(
            "p",
            [
              item.destination_label,
              titleFor(item.opportunity_kind),
              item.source_review_state?.startsWith("unreviewed")
                ? ""
                : sourceState(item.source_review_state),
            ]
              .filter(Boolean)
              .join(" · "),
            "muted",
          ),
          button(
            "Catalogue details",
            () => void showPathway(item, false, true),
          ),
        );
        addPrimarySource(card, item);
        display.append(card);
      }
      if (!cursor)
        preview = { size: data.items.length, cursor: data.next_cursor ?? null };
      pagination(data.next_cursor ?? null, Boolean(cursor));
    } catch (error) {
      if (epoch !== state.detailEpoch || index !== generation) return;
      display.replaceChildren(
        el("p", messageFor(error), "form-error"),
        button("Retry catalogue", () => void load()),
      );
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    void load();
  };
  moduleField.onchange = destination.onchange = () => {
    void load();
  };
  void load();
}

get<HTMLFormElement>("composer").onsubmit = (event) => {
  event.preventDefault();
  void submit("message");
};
get<Button>("cancel").onclick = () => void cancelTurn();
get<Button>("browse").onclick = openCatalogue;
get<Button>("browse").disabled = true;
get<Button>("retry-connection").onclick = () => void connect();
get<Button>("profile-open").onclick = () => openProfile();
get<HTMLSelectElement>("profile-field").append(
  ...sortedProfileFields.map((field) => option(field, nameFor(field))),
);
get<HTMLSelectElement>("profile-field").onchange = () => {
  const field = get<HTMLSelectElement>("profile-field")
    .value as UserAgentFieldId;
  chooseField(field, state.session?.profile[field]);
};
get<HTMLSelectElement>("profile-state").onchange = () => {
  get("profile-value").hidden =
    get<HTMLSelectElement>("profile-state").value !== "known";
  setProfileError();
};
get<HTMLFormElement>("profile-form").onsubmit = (event) => {
  event.preventDefault();
  try {
    const stateValue = get<HTMLSelectElement>("profile-state")
      .value as ProfileField["state"];
    const value = validatedField(editingField, stateValue, readValue);
    if (editableCandidate)
      void resolveCandidate(editableCandidate, "edit", value);
    else
      void saveProfileField(
        editingField,
        value,
        true,
        isCurrentOfferField(editingField) &&
          get<HTMLInputElement>("replace-employment-offer").checked,
      ).then((saved) => {
        if (saved && work.open) work.close();
      });
  } catch {
    setProfileError(
      "Check the value, units and any required fields before saving.",
    );
  }
};
get<Button>("example").onclick = async () => {
  if (
    !state.session ||
    isBusy() ||
    !state.config?.replay ||
    state.config.provider !== "mock" ||
    state.session.conversation.messages.length
  )
    return;
  state.busy = true;
  renderButtons();
  try {
    state.session = await fetchApi<Session>(
      path() + "/profile",
      body("PATCH", { profile: example.profiles[0] }, state.session, true),
    );
    state.toolScope = example.scope;
    const editor = get<HTMLTextAreaElement>("message");
    if (!editor.value) editor.value = example.steps[0].message;
    editor.focus();
    notify("Synthetic profile loaded. Send the message to begin.");
  } catch (error) {
    await handleEditError(error, false);
  } finally {
    state.busy = false;
    render();
  }
};
const clearDialog = get<HTMLDialogElement>("clear-dialog");
get<Button>("clear").onclick = () => openDialog(clearDialog);
get<Button>("confirm-clear").onclick = async () => {
  if (!state.session || state.busy) return;
  state.busy = true;
  get<Button>("confirm-clear").disabled = true;
  try {
    await fetchApi(path(), body("DELETE", undefined, state.session, true));
    clearDialog.close();
    storage.set();
    shownViews.clear();
    Object.assign(state, {
      session: null,
      turnId: undefined,
      latest: undefined,
      accepted: undefined,
      uncertain: undefined,
      failed: undefined,
      toolScope: undefined,
    });
    resetResults();
    get<HTMLTextAreaElement>("message").value = "";
    await connect();
  } catch (error) {
    clearDialog.close();
    await handleEditError(error, false);
  } finally {
    state.busy = false;
    get<Button>("confirm-clear").disabled = false;
    render();
  }
};

render();
void connect();
