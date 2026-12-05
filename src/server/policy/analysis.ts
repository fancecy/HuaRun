import { AppError, messages, safeError } from "../../shared/types.js";
import { policyPromptVersion } from "../agents/prompts/policy-agent.js";
import { providerReady, type Config } from "../config.js";
import type { Provider } from "../llm/provider.js";
import {
  sha256,
  utcDate,
  validatePublishedPackage,
  type PublishedRuleSet,
} from "../rules/release-reader.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import { id, type Store } from "../storage/store.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import type {
  PublicBudgetReservation,
  WorkflowQueue,
} from "../storage/workflow-queue.js";
import { evidenceAssertionVersion } from "./affirmative-evidence.js";
import type { PolicyIntake } from "./intake.js";
import type {
  CoverageAssessment,
  CoverageIdentity,
  CoverageTarget,
} from "./coverage.js";
import {
  containsInstruction,
  deterministicDraft,
  policyMessages,
  readPolicyDraft,
  type CandidateRule,
  type SemanticDraft,
} from "./semantic.js";
import type { RuleEvidence } from "./packages.js";
import type { PolicyStorage } from "./storage.js";
import type { Reviewer } from "./access.js";
import type { PathwayId } from "../adapters/module-adapters.js";

export type Parent = {
  generation: number;
  release_id: string | null;
  release_hash: string | null;
};
export type Proposal = {
  proposal_id: string;
  proposal_hash: string;
  evidence_assertion_version: typeof evidenceAssertionVersion;
  namespace: RuleNamespace;
  kind: "analysis" | "bootstrap" | "coverage_addition";
  created_at: string;
  parent: Parent;
  draft: SemanticDraft | null;
  pathways: PathwayId[];
  evidence: RuleEvidence[];
  registration_hash: string;
  coverage?: {
    identity: CoverageIdentity;
    targets: CoverageTarget[];
    assessments: CoverageAssessment[];
    evidence_hash: string;
  };
  provider: {
    kind: "mock" | "deepseek" | "none";
    prompt_version: string;
    latency_ms: number | null;
    attempts: number;
    usage: "reported" | "unknown";
  } | null;
};
type Job = {
  request_hash: string;
  proposal_id: string | null;
  state: "working" | "succeeded" | "failed";
  token: string;
  expires_at: number;
  error_code: string | null;
};
export const makeProposal = (
  data: Omit<Proposal, "proposal_hash" | "evidence_assertion_version">,
): Proposal => {
  const body = {
    ...data,
    evidence_assertion_version: evidenceAssertionVersion,
  } as const;
  return { ...body, proposal_hash: sha256(canonicalJson(body)) };
};
const leaseError = () => new AppError("WORKFLOW_LEASE_LOST", 409);
const versionConflict = () => new AppError("VERSION_CONFLICT", 409);
export const providerError = () =>
  new AppError("POLICY_ANALYSIS_UNAVAILABLE", 503);

export async function activePackage(
  store: Store,
  namespace: RuleNamespace,
): Promise<{ parent: Parent; release: PublishedRuleSet | null }> {
  const active = await store.rules.active(namespace);
  if (!active)
    return {
      parent: { generation: 0, release_id: null, release_hash: null },
      release: null,
    };
  if (active.withdrawn) throw new AppError("RELEASE_REVOKED", 409);
  return {
    parent: {
      generation: active.generation,
      release_id: active.release_id,
      release_hash: active.release_hash,
    },
    release: validatePublishedPackage(
      active.body,
      active.release_id,
      active.release_hash,
      utcDate(Date.now()),
      Date.now(),
      namespace,
    ),
  };
}

export class PolicyAnalysis {
  constructor(
    private readonly store: Store,
    private readonly data: PolicyStorage,
    private readonly intake: PolicyIntake,
    private readonly provider: Provider,
    private readonly config: Config,
    private readonly queue: WorkflowQueue,
  ) {}

  private async job(key: string) {
    return this.data.db
      .prepare(
        "SELECT request_hash,proposal_id,state,token,expires_at,error_code FROM policy_analysis_jobs WHERE operation_key=?",
      )
      .get<Job>(key);
  }
  private key(value: unknown) {
    if (typeof value !== "string" || value.length < 8 || value.length > 128)
      throw new AppError("VALIDATION_ERROR", 422);
    return sha256("policy-analysis:" + value);
  }
  private async prior(key: string, requestHash: string) {
    const prior = await this.job(key);
    if (!prior) return null;
    if (prior.request_hash !== requestHash)
      throw new AppError("IDEMPOTENCY_CONFLICT", 409);
    if (prior.state === "succeeded" && prior.proposal_id)
      return {
        state: "succeeded" as const,
        replayed: true,
        proposal: await this.data.find<Proposal>("proposal", prior.proposal_id),
      };
    if (prior.state === "working" && prior.expires_at > Date.now())
      return { state: "running" as const, replayed: true };
    if (prior.state === "working") {
      await this.data.db
        .prepare(
          "UPDATE policy_analysis_jobs SET state='failed',error_code='RUN_INTERRUPTED' WHERE operation_key=? AND state='working' AND expires_at<=?",
        )
        .run(key, Date.now());
      throw new AppError("RUN_INTERRUPTED", 409);
    }
    throw new AppError(prior.error_code ?? "INTERNAL_ERROR", 409);
  }

  async analyze(diffId: string, operation: unknown, reviewer: Reviewer) {
    const key = this.key(operation),
      requestHash = sha256(diffId);
    const existing = await this.prior(key, requestHash);
    if (existing) return existing;
    const { diff, after } = await this.intake.context(diffId);
    const source = await this.intake.source(diff.source_id);
    const registered =
      diff.namespace === "genuine"
        ? await this.intake.requireRegistration(source.source_id)
        : null;
    const registrationHash = sha256(canonicalJson(registered));
    const initial = await this.store.transaction(
      () => activePackage(this.store, diff.namespace),
      "read",
    );
    const rules: CandidateRule[] = source.mappings
      .flatMap(({ rules }) => rules)
      .filter(
        (rule) => !registered || registered.rule_ids.includes(rule.rule_id),
      )
      .map((descriptor) => ({
        descriptor,
        before:
          initial.release?.overlays.find(
            ({ rule_id }) => rule_id === descriptor.rule_id,
          )?.value ??
          descriptor.native_value ??
          null,
      }));
    const unsafe = diff.hunks.some(
      ({ before, after }) =>
        containsInstruction(before) || containsInstruction(after),
    );
    const model = diff.classification === "changed" && !unsafe;
    const messagesForModel = model ? policyMessages(diff, after, rules) : null;
    const timeout = Math.min(30_000, this.config.timeoutMs);
    const token = id(),
      now = Date.now(),
      expires = now + timeout + 8000;
    let publicBudgetReservation: PublicBudgetReservation | undefined;
    const queued = await this.store.transaction(async () => {
      const same = await this.prior(key, requestHash);
      if (same) return same;
      if (model) {
        if (!this.provider.capabilities().structuredOutput)
          throw providerError();
        if (
          !(await this.queue.claimProvider(
            "policy:" + diffId,
            token,
            timeout + 8000,
            now,
          ))
        )
          throw new AppError("SESSION_BUSY", 409, true);
        if (this.provider.kind === "deepseek") {
          const approved = this.config.publicLive;
          if (
            !this.config.policyLiveEnabled ||
            !this.config.policyLiveNamespaces.includes(diff.namespace) ||
            !approved ||
            !providerReady(this.config)
          )
            throw providerError();
          const estimate =
            ((Buffer.byteLength(JSON.stringify(messagesForModel)) + 8000) *
              this.config.inputPrice +
              this.config.maxTokens * this.config.outputPrice) /
            1e6;
          const pricing = `${this.config.pricingVersion}:${this.config.inputPrice}:${this.config.outputPrice}:${this.config.model}:${this.config.maxTokens}`;
          publicBudgetReservation = await this.queue.reservePublic(
            approved,
            reviewer.access_actor,
            pricing,
            estimate,
            { phase: "policy_analysis", namespace: diff.namespace },
          );
        }
      }
      await this.data.db
        .prepare(
          "INSERT INTO policy_analysis_jobs VALUES(?,?,NULL,'working',?,?,NULL,?,?,?,?,NULL)",
        )
        .run(
          key,
          requestHash,
          token,
          expires,
          diffId,
          diff.namespace,
          model ? this.provider.kind : "none",
          now,
        );
      return null;
    });
    if (queued) return queued;
    const started = Date.now();
    try {
      let draft = deterministicDraft(
        diff,
        after,
        unsafe || diff.classification === "initial_review",
      );
      let usage: "reported" | "unknown" = "unknown";
      if (messagesForModel) {
        const signal = AbortSignal.timeout(timeout);
        const output = await this.provider.generate({
          phase: "policy_analysis",
          messages: messagesForModel,
          signal,
          publicBudgetReservation,
        });
        if (signal.aborted) throw new AppError("LLM_TIMEOUT", 504);
        draft = readPolicyDraft(output, diff, after, rules);
        usage = output.usage ? "reported" : "unknown";
      }
      const proposal = makeProposal({
        proposal_id: "p-" + id(),
        namespace: diff.namespace,
        kind: "analysis",
        created_at: new Date().toISOString(),
        parent: initial.parent,
        draft,
        pathways: [
          ...new Set(
            draft.changes.map(
              ({ rule_id }) => rule_id.split("/", 1)[0] as PathwayId,
            ),
          ),
        ],
        evidence: [],
        registration_hash: registrationHash,
        provider: {
          kind: model ? this.provider.kind : "none",
          prompt_version: policyPromptVersion,
          latency_ms: model ? Date.now() - started : null,
          attempts: model ? 1 : 0,
          usage,
        },
      });
      return await this.store.transaction(async () => {
        const job = await this.job(key);
        if (
          job?.state !== "working" ||
          job.token !== token ||
          job.expires_at <= Date.now()
        )
          throw leaseError();
        if (
          diff.namespace === "genuine" &&
          sha256(
            canonicalJson(
              await this.intake.requireRegistration(diff.source_id),
            ),
          ) !== registrationHash
        )
          throw versionConflict();
        await this.data.insert(
          diff.namespace,
          "proposal",
          proposal.proposal_id,
          proposal,
          diff.source_id,
        );
        await this.data.db
          .prepare(
            "UPDATE policy_analysis_jobs SET state='succeeded',proposal_id=?,model_latency_ms=? WHERE operation_key=? AND token=?",
          )
          .run(
            proposal.proposal_id,
            proposal.provider?.latency_ms ?? null,
            key,
            token,
          );
        return { state: "succeeded" as const, replayed: false, proposal };
      });
    } catch (error) {
      const raw = safeError(error).code;
      const code = Object.hasOwn(messages, raw) ? raw : "INTERNAL_ERROR";
      await this.data.db
        .prepare(
          "UPDATE policy_analysis_jobs SET state='failed',error_code=?,model_latency_ms=? WHERE operation_key=? AND token=? AND state='working'",
        )
        .run(code, model ? Date.now() - started : null, key, token);
      throw error;
    } finally {
      if (model) await this.queue.releaseProvider(token);
    }
  }
}
