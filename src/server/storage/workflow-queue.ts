import { AppError, safeError } from "../../shared/types.js";
import type { PublicLivePolicy } from "../config.js";
import type {
  ProviderPhase,
  ProviderResult,
  UserAgentProviderPhase,
} from "../llm/provider.js";
import type { AgentInvoke } from "../agents/orchestrator.js";
import type { TurnInput } from "../agents/user-agent-tools.js";
import type { UserAgentLiveBudget } from "../agents/user-agent-live.js";
import { hash, id, type Store, type Turn } from "./store.js";
import type { UserAgentContext } from "./user-agent-sessions.js";

type UserAction = NonNullable<TurnInput["action"]>;
export type WorkflowInput =
  | { kind: "foundation"; message: string }
  | {
      kind: "user_agent";
      context: UserAgentContext;
      input: { action: UserAction; scope?: TurnInput["scope"] };
      liveStep?: string;
      liveBudget?: UserAgentLiveBudget;
      publicBudgetId?: string;
    };
export type ModelCheckpoint = {
  phase: ProviderPhase;
  requestHash: string;
  output?: ProviderResult;
  failure?: ReturnType<typeof safeError>;
  retryAt?: number;
};
type JobRow = {
  input: string;
  deadline: number;
  claim_token: string | null;
  claim_until: number | null;
  dispatched: number;
  checkpoints: string;
};
export type WorkflowClaim = {
  turn: Turn;
  token: string;
  input: WorkflowInput;
  checkpoints: ModelCheckpoint[];
};
const leaseLost = () => new AppError("WORKFLOW_LEASE_LOST", 409, true);

type PublicBudgetScope =
  | { phase: UserAgentProviderPhase }
  | { phase: "policy_analysis"; namespace: "genuine" | "demo" };
declare const reservationBrand: unique symbol;
export type PublicBudgetReservation = { readonly [reservationBrand]: true };
const publicReservations = new WeakMap<
  PublicBudgetReservation,
  { policy: PublicLivePolicy; scope: PublicBudgetScope }
>();

export function consumePublicBudgetReservation(
  reservation: PublicBudgetReservation,
  policy: PublicLivePolicy | undefined,
): PublicBudgetScope | undefined {
  const entry = publicReservations.get(reservation);
  if (!entry) return undefined;
  publicReservations.delete(reservation);
  const now = Date.now();
  if (
    !policy ||
    entry.policy !== policy ||
    now < policy.opensAt ||
    now >= policy.closesAt
  )
    return undefined;
  return entry.scope;
}

export class WorkflowQueue {
  constructor(private readonly store: Store) {}

  async admit(
    turn: Turn,
    input: WorkflowInput,
    deadlineMs: number,
    limit: number,
  ) {
    const queued = await this.store.db
      .prepare(
        `SELECT id FROM turns
      WHERE state IN ('queued','running') AND EXISTS (SELECT 1 FROM workflow_jobs j
        WHERE j.id=turns.id AND j.deadline>? AND COALESCE(j.claim_until,0)<=?)
      LIMIT ?`,
      )
      .all(Date.now(), Date.now(), limit);
    if (queued.length >= limit) throw new AppError("RATE_LIMITED", 429, true);
    await this.store.db
      .prepare("INSERT INTO workflow_jobs(id,input,deadline) VALUES(?,?,?)")
      .run(turn.id, JSON.stringify(input), turn.createdAt + deadlineMs);
  }

  private job(id: string) {
    return this.store.db
      .prepare("SELECT * FROM workflow_jobs WHERE id=?")
      .get<JobRow>(id);
  }

  private async recover(turn: Turn, job: JobRow, now: number) {
    if (job.claim_until !== null && job.claim_until > now) return false;
    if (job.dispatched) {
      await this.store.finish(
        turn.id,
        "failed",
        null,
        safeError(new AppError("RUN_INTERRUPTED", 409)),
      );
      return true;
    }
    if (job.deadline <= now) {
      await this.store.finish(
        turn.id,
        "failed",
        null,
        safeError(new AppError("LLM_TIMEOUT", 504)),
      );
      return true;
    }
    if (turn.stale) {
      await this.store.finish(
        turn.id,
        "failed",
        null,
        safeError(new AppError("STALE_PROFILE", 409)),
      );
      return true;
    }
    return false;
  }

  async reapOwner(owner: string) {
    const now = Date.now();
    const expired = await this.store.db
      .prepare(
        `SELECT t.id FROM workflow_jobs j JOIN turns t ON t.id=j.id
      JOIN sessions s ON t.session_id=s.id WHERE s.owner=? AND t.state IN ('queued','running')
      AND COALESCE(j.claim_until,0)<=? AND (j.deadline<=? OR j.dispatched=1 OR t.stale=1)`,
      )
      .all<{ id: string }>(owner, now, now);
    for (const { id } of expired) {
      const turn = await this.store.turn(id);
      const job = await this.job(id);
      if (turn && job) await this.recover(turn, job, now);
    }
  }

  // Policy jobs can use the same singleton reservation inside their own
  // durable admission transaction. Only the matching token can release it.
  async claimProvider(
    jobId: string,
    token: string,
    leaseMs: number,
    now = Date.now(),
  ) {
    const result = await this.store.db
      .prepare(
        `INSERT INTO provider_claim VALUES(1,?,?,?)
      ON CONFLICT(singleton) DO UPDATE SET job_id=excluded.job_id,token=excluded.token,
      expires_at=excluded.expires_at WHERE provider_claim.expires_at<=?`,
      )
      .run(jobId, token, now + leaseMs, now);
    return result.changes === 1;
  }

  releaseProvider(token: string) {
    return this.store.db
      .prepare("DELETE FROM provider_claim WHERE token=?")
      .run(token);
  }

  acquire(turnId: string, leaseMs: number) {
    return this.store.transaction(async () => {
      const turn = await this.store.turn(turnId);
      const job = await this.job(turnId);
      if (!turn || !job || !["queued", "running"].includes(turn.state))
        return null;
      const now = Date.now();
      if ((await this.recover(turn, job, now)) || (job.claim_until ?? 0) > now)
        return null;
      const token = id();
      const expires = now + leaseMs;
      if (!(await this.claimProvider(turn.id, token, leaseMs, now)))
        return null;
      await this.store.db
        .prepare(
          "UPDATE workflow_jobs SET claim_token=?,claim_until=? WHERE id=?",
        )
        .run(token, expires, turn.id);
      await this.store.stage(turn.id, "running");
      return {
        turn,
        token,
        input: JSON.parse(job.input) as WorkflowInput,
        checkpoints: JSON.parse(job.checkpoints) as ModelCheckpoint[],
      };
    });
  }

  async assert(claim: WorkflowClaim) {
    const row = await this.store.db
      .prepare(
        `SELECT s.profile_id, s.id, t.stale
      FROM workflow_jobs j JOIN turns t ON t.id=j.id JOIN sessions s ON s.id=t.session_id
      JOIN provider_claim g ON g.job_id=j.id AND g.token=j.claim_token
      WHERE j.id=? AND j.claim_token=? AND j.claim_until>? AND g.expires_at>?
      AND t.state IN ('queued','running')`,
      )
      .get(claim.turn.id, claim.token, Date.now(), Date.now());
    if (!row) throw leaseLost();
    if (row.profile_id !== claim.turn.profileId || row.stale)
      throw new AppError("STALE_PROFILE", 409);
  }

  markDispatched(claim: WorkflowClaim, reserve: () => Promise<void>) {
    return this.store.transaction(async () => {
      await this.assert(claim);
      await reserve();
      const marked = await this.store.db
        .prepare(
          "UPDATE workflow_jobs SET dispatched=1 WHERE id=? AND claim_token=? AND dispatched=0",
        )
        .run(claim.turn.id, claim.token);
      if (marked.changes !== 1) throw leaseLost();
    });
  }

  observe(
    claim: WorkflowClaim,
    checkpoint: ModelCheckpoint,
    record: () => Promise<void>,
  ) {
    return this.store.transaction(async () => {
      await this.assert(claim);
      const checkpoints = [...claim.checkpoints, checkpoint];
      const saved = await this.store.db
        .prepare(
          "UPDATE workflow_jobs SET checkpoints=?,dispatched=0 WHERE id=? AND claim_token=? AND dispatched=1",
        )
        .run(JSON.stringify(checkpoints), claim.turn.id, claim.token);
      if (saved.changes !== 1) throw leaseLost();
      await record();
      claim.checkpoints.push(checkpoint);
    });
  }

  release(claim: WorkflowClaim) {
    return this.store.transaction(async () => {
      await this.store.db
        .prepare(
          "UPDATE workflow_jobs SET claim_token=NULL,claim_until=NULL WHERE id=? AND claim_token=?",
        )
        .run(claim.turn.id, claim.token);
      await this.releaseProvider(claim.token);
    });
  }

  failCurrent(claim: WorkflowClaim, error: unknown) {
    return this.store.transaction(async () => {
      const job = await this.job(claim.turn.id);
      if (
        job?.claim_token !== claim.token ||
        (job.claim_until ?? 0) <= Date.now()
      )
        return;
      await this.store.finish(claim.turn.id, "failed", null, safeError(error));
    });
  }

  countRequest(scope: string, subject: string, ceiling: number) {
    return this.store.transaction(async () => {
      const now = Math.floor(Date.now() / 60_000) * 60_000;
      const bucket = await this.store.db
        .prepare(
          `INSERT INTO request_buckets VALUES(?,?,?,1)
        ON CONFLICT(scope,subject,window_start) DO UPDATE SET count=count+1
        WHERE request_buckets.count<? RETURNING count`,
        )
        .get(scope, hash(subject), now, ceiling);
      if (!bucket) return false;
      await this.store.db
        .prepare("DELETE FROM request_buckets WHERE window_start<?")
        .run(now - 120_000);
      return true;
    });
  }

  async reservePublic(
    policy: PublicLivePolicy,
    owner: string,
    pricingIdentity: string,
    reserve: number,
    scope?: PublicBudgetScope,
  ) {
    const now = Date.now();
    if (now < policy.opensAt || now >= policy.closesAt)
      throw new AppError("BUDGET_EXCEEDED", 409);
    const key = "public:" + policy.id;
    const identity = hash(JSON.stringify({ policy, pricingIdentity }));
    await this.store.db
      .prepare("INSERT OR IGNORE INTO public_live_policy VALUES(?,?,?)")
      .run(key, identity, policy.closesAt);
    const previous = await this.store.db
      .prepare("SELECT policy_hash FROM public_live_policy WHERE id=?")
      .get(key);
    if (previous?.policy_hash !== identity)
      throw new AppError("BUDGET_EXCEEDED", 409);
    await this.store.budgetInit(key, policy.amount, policy.currency, identity);
    const perOwner = await this.store.db
      .prepare(
        `INSERT INTO public_live_owner_attempts VALUES(?,?,1)
      ON CONFLICT(policy_id,owner_key) DO UPDATE SET attempts=attempts+1
      WHERE public_live_owner_attempts.attempts<?`,
      )
      .run(key, hash(owner), policy.ownerAttempts);
    if (
      perOwner.changes !== 1 ||
      !(await this.store.reserve(key, policy.maxAttempts, reserve))
    )
      throw new AppError("BUDGET_EXCEEDED", 409);
    if (scope) {
      const reservation = Object.freeze({}) as PublicBudgetReservation;
      publicReservations.set(reservation, { policy, scope: { ...scope } });
      return reservation;
    }
  }
}

export const providerRequestHash = (
  phase: ProviderPhase,
  messages: Parameters<AgentInvoke>[1],
  options: Parameters<AgentInvoke>[2],
) => hash(JSON.stringify([phase, messages, options ?? null]));
