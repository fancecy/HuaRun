import { isDeepStrictEqual } from "node:util";
import { requireObject } from "../../shared/schema.js";
import {
  assertUserAgentProfile,
  isUserAgentFieldId,
  type ProfileField,
  type UserAgentFieldId,
  type UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import { AppError } from "../../shared/types.js";
import {
  currentOfferFields,
  isCurrentOfferField,
} from "../../shared/malta-offer.js";
import { offerReplacementSpan } from "../agents/malta-offer-evidence.js";
import { hash, id, type Session, type Store, type Turn } from "./store.js";

export const USER_AGENT_SESSION_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGE_LENGTH = 8000;
const MAX_MESSAGES = 80;
const MAX_CANDIDATES = 12;
const MAX_SPAN_LENGTH = 160;

export type MessageSpan = { start: number; end: number; text: string };
export type CandidateReason =
  "literal" | "normalized" | "unit_preserving" | "needs_clarification";
export type CandidateProposal = {
  field: UserAgentFieldId;
  proposed: ProfileField;
  span: MessageSpan;
  reason: CandidateReason;
};
export type ProfileCandidate = CandidateProposal & {
  candidate_id: string;
  conflict: boolean;
};
export type CandidateDecision =
  | { candidate_id: string; action: "accept" | "discard" }
  | { candidate_id: string; action: "edit"; field_value: ProfileField };
export type PendingProfilePatch = {
  patch_id: string;
  message_id: string;
  profile_revision_id: string;
  candidates: ProfileCandidate[];
  offer_context_reset?: "pending" | "applied";
};
export type ProfileProvenance =
  | { source: "owner_form"; recorded_at: string }
  | {
      source: "candidate_accept" | "candidate_edit";
      recorded_at: string;
      message_id: string;
      span: MessageSpan;
      reason: CandidateReason;
    };
export type UserAgentContext = {
  sessionId: string;
  owner: string;
  profileRevisionId: string;
  messageId: string;
};
type ConversationMessage = {
  message_id: string;
  role: "user" | "assistant";
  text: string;
  created_at: string;
  profile_revision_id: string;
};
type StoredMessage = ConversationMessage & { retry_key_hash?: string };
type FollowUpQuestion = { field: UserAgentFieldId; question: string };
type RecordedQuestion = FollowUpQuestion & {
  message_id: string;
  profile_revision_id: string;
  goal_key: string;
};
type Refusal = {
  field: UserAgentFieldId;
  message_id: string | null;
  profile_revision_id: string;
  goal_key: string;
  created_at: string;
};
type Progress = {
  message_id: string;
  profile_revision_id?: string;
  unresolved: boolean;
};
type Conversation = {
  messages: StoredMessage[];
  pending_patch: PendingProfilePatch | null;
  questions: RecordedQuestion[];
  refusals: Refusal[];
  progress: Progress[];
  run_ids: string[];
};
type ActiveSession = {
  session: Session;
  conversation: Conversation;
  expiresAt: number;
};
type Provenance = Partial<Record<UserAgentFieldId, ProfileProvenance>>;

const initialConversation = (): Conversation => ({
  messages: [],
  pending_patch: null,
  questions: [],
  refusals: [],
  progress: [],
  run_ids: [],
});
const candidateReasons: readonly CandidateReason[] = [
  "literal",
  "normalized",
  "unit_preserving",
  "needs_clarification",
];
const invalid = () => new AppError("VALIDATION_ERROR", 422);
const missing = () => new AppError("NOT_FOUND", 404);
const stale = () => new AppError("STALE_PROFILE", 409);
const assertCondition: (condition: unknown) => asserts condition = (
  condition,
) => {
  if (!condition) throw invalid();
};
const boundedText = (value: unknown, length: number): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= length;
const latestUserMessage = (conversation: Conversation) =>
  conversation.messages.findLast((message) => message.role === "user");
const goal = (profile: UserAgentProfile) => ({
  employment_goal:
    profile.employmentGoal?.state === "known"
      ? profile.employmentGoal.value
      : null,
  destinations:
    profile.destinationPreferences?.state === "known"
      ? profile.destinationPreferences.value
      : [],
  native_goals: profile.goals?.state === "known" ? profile.goals.value : null,
});
const goalKey = (profile: UserAgentProfile) =>
  hash(JSON.stringify(goal(profile)));

export class UserAgentSessions {
  constructor(
    private readonly store: Store,
    private readonly now: () => number = Date.now,
    private readonly dataMode?: "baseline_replay" | "published_only",
  ) {}

  async create(owner: string) {
    await this.purgeExpired();
    const now = this.now();
    const session = await this.store.createSession(
      owner,
      async (session) => {
        await this.store.db
          .prepare("INSERT INTO user_agent_sessions VALUES (?,?,?)")
          .run(
            session.id,
            now + USER_AGENT_SESSION_LIFETIME_MS,
            JSON.stringify(initialConversation()),
          );
        await this.saveProvenance(session.profileId, {});
      },
      now,
    );
    return await this.view(session);
  }

  private async active(
    sessionId: string,
    owner: string,
  ): Promise<ActiveSession> {
    const session = await this.store.session(sessionId);
    if (
      !session ||
      session.owner !== owner ||
      session.workflow !== "user_agent"
    )
      throw missing();
    const row = (await this.store.db
      .prepare(
        "SELECT expires_at, body FROM user_agent_sessions WHERE session_id=?",
      )
      .get(sessionId)) as { expires_at: number; body: string } | undefined;
    if (!row || row.expires_at <= this.now()) throw missing();
    return {
      session,
      conversation: JSON.parse(row.body),
      expiresAt: row.expires_at,
    };
  }

  async requireActive(session: Session) {
    if (session.workflow === "user_agent")
      await this.active(session.id, session.owner);
  }

  private async provenance(profileId: string): Promise<Provenance> {
    const row = (await this.store.db
      .prepare(
        "SELECT body FROM user_agent_profile_provenance WHERE profile_id=?",
      )
      .get(profileId)) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : {};
  }

  private async saveProvenance(profileId: string, provenance: Provenance) {
    await this.store.db
      .prepare("INSERT INTO user_agent_profile_provenance VALUES (?,?)")
      .run(profileId, JSON.stringify(provenance));
  }

  async view(session: Pick<Session, "id" | "owner">) {
    return await this.store.transaction(
      async () =>
        await this.snapshot(await this.active(session.id, session.owner)),
      "read",
    );
  }

  private async snapshot({ session, conversation, expiresAt }: ActiveSession) {
    const profile: UserAgentProfile = session.profile;
    const runs = [];
    for (const runId of conversation.run_ids) {
      const turn = await this.store.turnSummary(runId);
      if (turn)
        runs.push({
          run_id: turn.id,
          profile_revision_id: turn.profileId,
          state: turn.state,
          stale: turn.stale,
        });
    }
    const currentRun = runs.findLast((run) => !run.stale);
    const completedAt = (await this.store.experiments.task(session.id))
      ?.completed_at;
    let unresolvedTurns = 0;
    for (const progress of conversation.progress.toReversed()) {
      if (!progress.unresolved) break;
      unresolvedTurns++;
    }
    return {
      workflow: "user_agent" as const,
      session_id: session.id,
      csrf_token: session.csrf,
      experiment_task_active: completedAt === null,
      task_completed_at:
        completedAt == null ? null : new Date(completedAt).toISOString(),
      expires_at: new Date(expiresAt).toISOString(),
      profile,
      revision: session.revision,
      profile_revision_id: session.profileId,
      profile_provenance: await this.provenance(session.profileId),
      confirmed_goal: goal(profile),
      pending_patch: conversation.pending_patch,
      conversation: {
        messages: conversation.messages.map(
          ({ retry_key_hash: _key, ...message }) => message,
        ),
        questions: conversation.questions,
        refusals: conversation.refusals,
        unresolved_turns: unresolvedTurns,
        show_conditional_option: unresolvedTurns >= 3,
      },
      runs,
      current_run_id: currentRun?.run_id ?? null,
      recalculation_required:
        runs.some((run) => run.stale) && currentRun?.state !== "succeeded",
    };
  }

  private async persist({ session, conversation }: ActiveSession) {
    await this.store.db
      .prepare("UPDATE user_agent_sessions SET body=? WHERE session_id=?")
      .run(JSON.stringify(conversation), session.id);
  }

  async offerReplacementPending(session: Pick<Session, "id" | "owner">) {
    const active = await this.active(session.id, session.owner);
    return active.conversation.pending_patch?.offer_context_reset === "pending";
  }

  private assertRevision(
    session: Session,
    revision: string | string[] | undefined,
  ) {
    if (!revision) throw new AppError("PRECONDITION_REQUIRED", 428);
    if (revision !== String(session.revision))
      throw new AppError("REVISION_MISMATCH", 412);
  }

  async editProfile(
    ownerSession: Session,
    revision: string | string[] | undefined,
    changes: unknown,
    resetOffer = false,
  ) {
    return await this.store.transaction(async () => {
      const current = await this.active(ownerSession.id, ownerSession.owner);
      this.assertRevision(current.session, revision);
      assertUserAgentProfile(changes);
      assertCondition(resetOffer || Object.keys(changes).length > 0);
      const time = new Date(this.now()).toISOString();
      const sources = Object.fromEntries(
        Object.keys(changes).map((field) => [
          field,
          { source: "owner_form", recorded_at: time },
        ]),
      ) as Provenance;
      current.conversation.pending_patch = null;
      await this.advanceProfile(
        current,
        changes,
        sources,
        resetOffer ? "full" : "auto",
      );
      await this.persist(current);
      return await this.snapshot(current);
    });
  }

  private async advanceProfile(
    current: ActiveSession,
    changes: UserAgentProfile,
    sources: Provenance,
    offerReset: "auto" | "full" | "already_applied" = "auto",
  ) {
    const previous = current.session;
    const profile = { ...previous.profile, ...changes };
    const provenance = {
      ...(await this.provenance(previous.profileId)),
      ...sources,
    };
    const changedJurisdiction =
      Object.hasOwn(changes, "employmentOfferJurisdiction") &&
      !isDeepStrictEqual(
        previous.profile.employmentOfferJurisdiction,
        changes.employmentOfferJurisdiction,
      );
    if (
      offerReset === "full" ||
      (offerReset === "auto" && changedJurisdiction)
    ) {
      for (const field of currentOfferFields) {
        if (Object.hasOwn(changes, field)) continue;
        delete profile[field];
        delete provenance[field];
      }
    }
    const previousGoal = goalKey(previous.profile);
    const newGoal = goalKey(profile);
    const now = this.now();
    current.session = await this.store.persistProfileRevision(
      previous,
      profile,
      now,
    );
    await this.saveProvenance(current.session.profileId, provenance);
    if (previousGoal !== newGoal) current.conversation.progress = [];
    for (const [field, value] of Object.entries(changes)) {
      if (value.state !== "declined" || !isUserAgentFieldId(field)) continue;
      current.conversation.refusals.push({
        field,
        message_id: latestUserMessage(current.conversation)?.message_id ?? null,
        profile_revision_id: current.session.profileId,
        goal_key: newGoal,
        created_at: new Date(now).toISOString(),
      });
    }
  }

  async appendMessage(
    ownerSession: Session,
    profileRevisionId: unknown,
    message: unknown,
    key: unknown,
    clientMs?: number,
  ) {
    assertCondition(
      typeof profileRevisionId === "string" &&
        boundedText(message, MAX_MESSAGE_LENGTH),
    );
    assertCondition(
      typeof key === "string" && key.length >= 8 && key.length <= 128,
    );
    const keyHash = hash(key);
    return await this.store.transaction(async () => {
      const current = await this.active(ownerSession.id, ownerSession.owner);
      const messages = current.conversation.messages;
      const old = messages.find((entry) => entry.retry_key_hash === keyHash);
      if (old) {
        if (
          old.text !== message ||
          old.profile_revision_id !== profileRevisionId
        )
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        return {
          message_id: old.message_id,
          replayed: true,
          session: await this.snapshot(current),
        };
      }
      if (current.session.profileId !== profileRevisionId) throw stale();
      const entry = await this.addUserMessage(
        current,
        message,
        clientMs,
        keyHash,
      );
      await this.persist(current);
      return {
        message_id: entry.message_id,
        replayed: false,
        session: await this.snapshot(current),
      };
    });
  }

  private async addUserMessage(
    current: ActiveSession,
    text: string,
    clientMs?: number,
    retryKeyHash?: string,
  ) {
    this.assertMessageCapacity(current.conversation);
    const now = this.now();
    const entry: StoredMessage = {
      message_id: id(),
      role: "user",
      text,
      created_at: new Date(now).toISOString(),
      profile_revision_id: current.session.profileId,
      retry_key_hash: retryKeyHash,
    };
    current.conversation.messages.push(entry);
    await this.store.experiments.acceptedMessage(
      current.session.id,
      entry.message_id,
      now,
      clientMs,
      this.dataMode,
    );
    current.conversation.pending_patch = null;
    return entry;
  }

  async acceptAgentTurn(
    ownerSession: Session,
    input: {
      revision: string;
      newMessage?: string;
      clientMs?: number;
      key: string;
      bodyHash: string;
      requestId: string;
    },
    guard: (current: Session, message: string) => void | Promise<void>,
    attach?: (turn: Turn, context: UserAgentContext) => Promise<void>,
    beforeBusyCheck?: (owner: string) => Promise<void>,
  ): Promise<
    | { turn: Turn; replayed: true }
    | {
        turn: Turn;
        replayed: false;
        context: UserAgentContext;
        message: string;
      }
  > {
    return await this.store.transaction(async () => {
      const current = await this.active(ownerSession.id, ownerSession.owner);
      const session = current.session;
      const route = "/sessions/" + session.id + "/turns";
      const existing = await this.store.idem(session.owner, route, input.key);
      if (existing) {
        if (existing.body_hash !== input.bodyHash)
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        const turn = await this.store.turn(existing.turn_id);
        if (!turn) throw missing();
        return { turn, replayed: true };
      }
      if (session.profileId !== input.revision) throw stale();
      await beforeBusyCheck?.(session.owner);
      if (await this.store.busyOwner(session.owner))
        throw new AppError("SESSION_BUSY", 409);
      const prior = latestUserMessage(current.conversation);
      const text = input.newMessage ?? prior?.text;
      assertCondition(boundedText(text, MAX_MESSAGE_LENGTH));
      await guard(session, text);
      const entry =
        input.newMessage === undefined
          ? prior!
          : await this.addUserMessage(current, text, input.clientMs);
      const turn = await this.store.createTurn(session, input.requestId);
      await this.store.experiments.admittedRun(
        session.id,
        turn.id,
        turn.createdAt,
      );
      await this.store.saveIdem(
        session.owner,
        route,
        input.key,
        input.bodyHash,
        turn.id,
      );
      if (current.conversation.run_ids.length >= MAX_MESSAGES)
        throw new AppError("SESSION_LIMIT_REACHED", 409);
      current.conversation.run_ids.push(turn.id);
      await this.persist(current);
      const context = {
        owner: session.owner,
        sessionId: session.id,
        profileRevisionId: session.profileId,
        messageId: entry.message_id,
      };
      await attach?.(turn, context);
      return { turn, replayed: false, context, message: entry.text };
    });
  }

  private assertMessageCapacity(conversation: Conversation) {
    if (conversation.messages.length >= MAX_MESSAGES)
      throw new AppError("SESSION_LIMIT_REACHED", 409);
  }

  private async currentContext(context: UserAgentContext) {
    const current = await this.active(context.sessionId, context.owner);
    if (current.session.profileId !== context.profileRevisionId) throw stale();
    const message = latestUserMessage(current.conversation);
    if (!message || message.message_id !== context.messageId)
      throw new AppError("STALE_MESSAGE", 409);
    // User messages are associated with the revision at receipt. After a later confirmation,
    // a trusted operation may bind that same current message to the newly confirmed revision.
    return { current, message };
  }

  async turnMessage(context: UserAgentContext) {
    return this.store.transaction(
      async () => (await this.currentContext(context)).message.text,
      "read",
    );
  }

  async screeningProfile(context: UserAgentContext): Promise<UserAgentProfile> {
    return await this.store.transaction(async () => {
      const { current } = await this.currentContext(context);
      return current.session.profile;
    }, "read");
  }

  async proposePatch(
    context: UserAgentContext,
    proposals: unknown,
  ): Promise<PendingProfilePatch> {
    return await this.store.transaction(async () => {
      const { current, message } = await this.currentContext(context);
      assertCondition(
        Array.isArray(proposals) &&
          proposals.length > 0 &&
          proposals.length <= MAX_CANDIDATES,
      );
      const fields = new Set<UserAgentFieldId>();
      const candidates = proposals.map((entry): ProfileCandidate => {
        const {
          field,
          proposed,
          span: rawSpan,
          reason,
        } = requireObject(entry, ["field", "proposed", "span", "reason"]);
        assertCondition(isUserAgentFieldId(field) && !fields.has(field));
        fields.add(field);
        assertCondition(candidateReasons.includes(reason as CandidateReason));
        const profile = { [field]: proposed };
        assertUserAgentProfile(profile);
        const value = profile[field]!;
        assertCondition(
          value.state === "known" ||
            (value.state === "unknown" && reason === "needs_clarification"),
        );
        assertCondition(
          reason !== "needs_clarification" || value.state === "unknown",
        );
        const { start, end, text } = requireObject(rawSpan, [
          "start",
          "end",
          "text",
        ]);
        assertCondition(
          typeof start === "number" &&
            Number.isInteger(start) &&
            start >= 0 &&
            typeof end === "number" &&
            Number.isInteger(end) &&
            end <= message.text.length &&
            end > start &&
            boundedText(text, MAX_SPAN_LENGTH) &&
            message.text.slice(start, end) === text &&
            Buffer.from(text).toString() === text,
        );
        const prior = current.session.profile[field];
        return {
          candidate_id: id(),
          field,
          proposed: value,
          span: { start, end, text },
          reason: reason as CandidateReason,
          conflict:
            prior?.state === "known" && !isDeepStrictEqual(prior, value),
        };
      });
      const existing = current.conversation.pending_patch;
      if (existing) {
        const proposalsOnly = ({
          candidate_id: _id,
          ...candidate
        }: ProfileCandidate) => candidate;
        if (
          isDeepStrictEqual(
            existing.candidates.map(proposalsOnly),
            candidates.map(proposalsOnly),
          )
        )
          return existing;
        throw new AppError("CANDIDATE_PATCH_PENDING", 409);
      }
      const jurisdiction = candidates.find(
        ({ field }) => field === "employmentOfferJurisdiction",
      );
      const startsOfferContext = Boolean(
        offerReplacementSpan(message.text) ||
        (jurisdiction &&
          !isDeepStrictEqual(
            current.session.profile.employmentOfferJurisdiction,
            jurisdiction.proposed,
          )),
      );
      const patch = {
        patch_id: id(),
        message_id: message.message_id,
        profile_revision_id: current.session.profileId,
        candidates,
        ...(startsOfferContext
          ? { offer_context_reset: "pending" as const }
          : {}),
      };
      current.conversation.pending_patch = patch;
      await this.persist(current);
      return patch;
    });
  }

  async resolvePatch(
    ownerSession: Session,
    revision: string | string[] | undefined,
    patchId: string,
    decisions: unknown,
  ) {
    return await this.store.transaction(async () => {
      const current = await this.active(ownerSession.id, ownerSession.owner);
      this.assertRevision(current.session, revision);
      const patch = current.conversation.pending_patch;
      if (
        !patch ||
        patch.patch_id !== patchId ||
        patch.profile_revision_id !== current.session.profileId
      )
        throw missing();
      assertCondition(
        Array.isArray(decisions) &&
          decisions.length > 0 &&
          decisions.length <= patch.candidates.length,
      );
      const time = new Date(this.now()).toISOString();
      const processed = new Set<string>();
      const changes: Record<string, ProfileField> = {};
      const provenance: Provenance = {};
      for (const entry of decisions) {
        const { candidate_id, action, field_value } = requireObject(entry, [
          "candidate_id",
          "action",
          "field_value",
        ]);
        const candidate = patch.candidates.find(
          (item) => item.candidate_id === candidate_id,
        );
        assertCondition(candidate && !processed.has(candidate.candidate_id));
        processed.add(candidate.candidate_id);
        if (action === "discard") {
          assertCondition(field_value === undefined);
          continue;
        }
        let source: "candidate_accept" | "candidate_edit";
        let value: unknown;
        if (action === "accept") {
          assertCondition(field_value === undefined);
          source = "candidate_accept";
          value = candidate.proposed;
        } else {
          assertCondition(action === "edit");
          source = "candidate_edit";
          value = field_value;
        }
        const edited = { [candidate.field]: value };
        assertUserAgentProfile(edited);
        changes[candidate.field] = edited[candidate.field]!;
        provenance[candidate.field] = {
          source,
          recorded_at: time,
          message_id: patch.message_id,
          span: candidate.span,
          reason: candidate.reason,
        };
      }
      const applyingReplacement =
        patch.offer_context_reset === "pending" &&
        Object.keys(changes).some(isCurrentOfferField);
      if (Object.keys(changes).length)
        await this.advanceProfile(
          current,
          changes,
          provenance,
          applyingReplacement
            ? "full"
            : patch.offer_context_reset === "applied"
              ? "already_applied"
              : "auto",
        );
      const remaining = patch.candidates.filter(
        (candidate) => !processed.has(candidate.candidate_id),
      );
      current.conversation.pending_patch = remaining.length
        ? {
            ...patch,
            candidates: remaining,
            profile_revision_id: current.session.profileId,
            ...(applyingReplacement ? { offer_context_reset: "applied" } : {}),
          }
        : null;
      await this.persist(current);
      return await this.snapshot(current);
    });
  }

  async recordProgress(
    context: UserAgentContext,
    input: {
      reply?: string;
      questions: FollowUpQuestion[];
      unresolved: boolean;
    },
  ) {
    return await this.store.transaction(async () => {
      const { current, message } = await this.currentContext(context);
      const { conversation, session } = current;
      const priorProgress = conversation.progress.findIndex(
        (entry) => entry.message_id === message.message_id,
      );
      if (
        priorProgress >= 0 &&
        (conversation.progress[priorProgress].profile_revision_id ??
          message.profile_revision_id) === session.profileId
      )
        throw new AppError("MESSAGE_ALREADY_PROCESSED", 409);
      assertCondition(
        Array.isArray(input.questions) &&
          input.questions.length <= 2 &&
          typeof input.unresolved === "boolean",
      );
      assertCondition(input.unresolved || input.questions.length === 0);
      const key = goalKey(session.profile);
      const asked = new Set<UserAgentFieldId>();
      for (const entry of input.questions) {
        const { field, question } = requireObject(entry, ["field", "question"]);
        assertCondition(
          isUserAgentFieldId(field) &&
            boundedText(question, 240) &&
            !asked.has(field),
        );
        if (
          ["known", "declined", "not_applicable"].includes(
            session.profile[field]?.state ?? "unknown",
          ) ||
          conversation.questions.some(
            (prior) =>
              prior.field === field &&
              prior.profile_revision_id === session.profileId &&
              prior.goal_key === key,
          )
        )
          throw new AppError("QUESTION_NOT_ELIGIBLE", 409);
        asked.add(field);
        conversation.questions.push({
          field,
          question,
          message_id: message.message_id,
          profile_revision_id: session.profileId,
          goal_key: key,
        });
      }
      if (input.reply !== undefined) {
        assertCondition(boundedText(input.reply, MAX_MESSAGE_LENGTH));
        this.assertMessageCapacity(conversation);
        conversation.messages.push({
          message_id: id(),
          role: "assistant",
          text: input.reply,
          created_at: new Date(this.now()).toISOString(),
          profile_revision_id: session.profileId,
        });
      }
      const next = {
        message_id: message.message_id,
        profile_revision_id: session.profileId,
        unresolved: input.unresolved,
      };
      if (priorProgress < 0) conversation.progress.push(next);
      else conversation.progress[priorProgress] = next;
      await this.persist(current);
      return await this.snapshot(current);
    });
  }

  async linkRun(context: UserAgentContext, runId: string) {
    return await this.store.transaction(async () => {
      const { current } = await this.currentContext(context);
      const run = await this.store.turnSummary(runId);
      if (!run || run.sessionId !== context.sessionId) throw missing();
      if (run.profileId !== context.profileRevisionId || run.stale)
        throw stale();
      if (!current.conversation.run_ids.includes(runId)) {
        if (current.conversation.run_ids.length >= MAX_MESSAGES)
          throw new AppError("SESSION_LIMIT_REACHED", 409);
        current.conversation.run_ids.push(runId);
        await this.persist(current);
      }
      return await this.snapshot(current);
    });
  }

  async clear(ownerSession: Session, revision: string | string[] | undefined) {
    return await this.store.transaction(async () => {
      const { session } = await this.active(
        ownerSession.id,
        ownerSession.owner,
      );
      this.assertRevision(session, revision);
      const ids = (await this.store.db
        .prepare("SELECT id FROM turns WHERE session_id=?")
        .all(session.id)) as { id: string }[];
      await this.store.deleteUserAgentSession(session.id);
      return ids.map(({ id }) => id);
    });
  }

  async purgeExpired() {
    return await this.store.transaction(async () => {
      const expired = (await this.store.db
        .prepare(
          "SELECT session_id FROM user_agent_sessions WHERE expires_at<=?",
        )
        .all(this.now())) as { session_id: string }[];
      for (const { session_id } of expired)
        await this.store.deleteUserAgentSession(session_id);
      return expired.length;
    });
  }
}
