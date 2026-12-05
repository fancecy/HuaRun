import { AppError } from "../../shared/types.js";
import {
  maltaOfferContract,
  maltaOfferRule,
  maltaPathwayId,
  provesMaltaOfferExcerpt,
} from "../../shared/malta-offer.js";
import {
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
  type PathwayId,
} from "../adapters/module-adapters.js";
import {
  sha256,
  utcDate,
  validatePublishedPackage,
  type OverlayBundle,
  type PublishedRuleSet,
  type ReviewedEvidence,
} from "../rules/release-reader.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import { id, type Store } from "../storage/store.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import type { Reviewer } from "./access.js";
import {
  activePackage,
  makeProposal,
  type Parent,
  type Proposal,
} from "./analysis.js";
import {
  coverageIdentity,
  coverageInventory,
  CoverageReview,
  type CoverageTarget,
} from "./coverage.js";
import {
  courseLabels,
  courseProfiles,
  courseSamples,
  firstDemoRelease,
} from "./fixtures.js";
import { sourceById, type PolicyIntake } from "./intake.js";
import {
  createBundle,
  destinationOf,
  evidenceEntry,
  keyPath,
  makeOverlay,
  modeledNote,
  validateBehavior,
  verifyBundle,
  type RuleEvidence,
} from "./packages.js";
import {
  evidenceAssertionVersion,
  provesOverlay,
} from "./affirmative-evidence.js";
import { overlayKey } from "./semantic.js";
import type { PolicyDiff, Snapshot } from "./snapshots.js";
import type { PolicyStorage } from "./storage.js";

const invalid = () => new AppError("VALIDATION_ERROR", 422);
const conflict = () => new AppError("VERSION_CONFLICT", 409);
const evidenceIncomplete = () =>
  new AppError("POLICY_EVIDENCE_INCOMPLETE", 422);
const validationRequired = () =>
  new AppError("POLICY_VALIDATION_REQUIRED", 409);
const date = () => new Date().toISOString();
const nonempty = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
type ReviewStart = {
  actor: string;
  proposal_hash: string;
  started_at: string;
  reviewer_session_hash: string;
};
type Decision = {
  decision_id: string;
  proposal_hash: string;
  actor: string;
  decision: "approve" | "reject";
  reason: string;
  started_at: string;
  ended_at: string;
  duration_ms: number | null;
  outcome: "completed" | "incomplete";
};
type Validation = {
  validation_id: string;
  proposal_hash: string;
  decision_id: string;
  candidate_hash: string | null;
  validated_at: string;
  status: "passed" | "failed";
  checks: { id: string; passed: boolean }[];
  error_code: string | null;
  bundle: OverlayBundle | null;
};
type Publication = {
  proposal_id: string | null;
  publication_id: string;
  namespace: RuleNamespace;
  active_at: string;
  release_id: string;
  release_hash: string;
  generation: number;
  actor: string;
  validation_id: string | null;
  provider: Proposal["provider"];
};
const proposalPath = (key: string) => key.split("/", 1)[0] as PathwayId;
function operationKey(
  input: unknown,
  operation: string,
  namespace: RuleNamespace,
) {
  if (!nonempty(input, 128) || input.length < 8) throw invalid();
  return sha256(`${namespace}:${operation}:${input}`);
}
function releaseId(proposal: Proposal) {
  return `${proposal.namespace === "demo" ? "course" : "policy"}-${proposal.proposal_hash.slice(0, 30)}`;
}

export class PolicyReview {
  private readonly coverage: CoverageReview;
  constructor(
    private readonly store: Store,
    private readonly data: PolicyStorage,
    private readonly intake: PolicyIntake,
  ) {
    this.coverage = new CoverageReview(data, intake);
  }

  private async reviewerActive(reviewer: Reviewer) {
    if (
      !(await this.store.db
        .prepare(
          "SELECT id FROM policy_reviewer_sessions WHERE id=? AND expires_at>?",
        )
        .get(reviewer.session_hash, Date.now()))
    )
      throw new AppError("UNAUTHORIZED", 401);
  }
  private async select(proposalId: string, expectedHash: unknown) {
    const proposal = await this.data.find<Proposal>("proposal", proposalId);
    if (
      proposal.proposal_hash !== expectedHash ||
      proposal.evidence_assertion_version !== evidenceAssertionVersion
    )
      throw conflict();
    const { proposal_hash, ...body } = proposal;
    if (makeProposal(body).proposal_hash !== proposal_hash) throw conflict();
    return proposal;
  }
  async inspect(proposalId: string) {
    const proposal = await this.data.find<Proposal>("proposal", proposalId);
    const { namespace } = proposal;
    const [review, decision, validation, publication] = await Promise.all([
      this.data.read<ReviewStart>(namespace, "review-start", proposalId),
      this.data.read<Decision>(namespace, "decision", proposalId),
      this.data.read<Validation>(namespace, "validation", proposalId),
      this.data.read<Publication>(namespace, "publication", proposalId),
    ]);
    const inspection = proposal.draft
      ? await this.intake.context(proposal.draft.diff_id)
      : null;
    const bootstrapSnapshots =
      proposal.kind === "bootstrap" || proposal.kind === "coverage_addition"
        ? await Promise.all(
            [
              ...new Set(
                proposal.evidence.flatMap(({ locators }) =>
                  locators.map(({ snapshot_id }) => snapshot_id),
                ),
              ),
            ].map((id) => this.data.read<Snapshot>(namespace, "snapshot", id)),
          )
        : [];
    const state = publication
      ? "published"
      : decision?.decision === "reject"
        ? "rejected"
        : validation?.status === "passed"
          ? "ready_to_publish"
          : validation?.status === "failed"
            ? "validation_failed"
            : decision
              ? "approved"
              : review
                ? "in_review"
                : "pending_review";
    return {
      proposal,
      state,
      review: review
        ? { actor: review.actor, started_at: review.started_at }
        : null,
      decision: decision ?? null,
      validation: validation ? { ...validation, bundle: undefined } : null,
      publication: publication ?? null,
      inspection,
      bootstrap_snapshots: bootstrapSnapshots,
    };
  }
  async coverageCatalogue() {
    return this.store.transaction(async () => {
      const { parent, release } = await activePackage(
        this.store,
        "genuine",
      ).catch(async (error: unknown) => {
        if (
          !(error instanceof AppError) ||
          !["NO_PUBLISHED_RELEASE", "RELEASE_REVOKED"].includes(error.code)
        )
          throw error;
        const active = await this.store.rules.active("genuine");
        if (!active) throw error;
        return {
          parent: {
            generation: active.generation,
            release_id: active.release_id,
            release_hash: active.release_hash,
          },
          release: null,
        };
      });
      return {
        parent,
        can_propose: Boolean(release),
        identity: coverageIdentity,
        pathways: coverageInventory(new Set(release?.recommendable.keys())),
      };
    }, "read");
  }

  async proposeCoverage(
    reviewer: Reviewer,
    expected: Parent,
    requested: CoverageTarget[],
    key: unknown,
  ) {
    const operation = operationKey(key, "coverage", "genuine");
    const pathways = requested.map(({ pathway_id }) => pathway_id);
    if (new Set(pathways).size !== pathways.length) throw invalid();
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const prior = await this.data.read<Proposal>(
        "genuine",
        "proposal",
        "p-" + operation,
      );
      if (prior) {
        if (
          !same(prior.parent, expected) ||
          !same(prior.coverage?.targets, requested)
        )
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        return prior;
      }
      const { parent, release } = await activePackage(this.store, "genuine");
      if (
        !release ||
        !same(parent, expected) ||
        pathways.some((path) => release.recommendable.has(path))
      )
        throw conflict();
      const checked = await this.coverage.inspect(requested);
      const proposal = makeProposal({
        proposal_id: "p-" + operation,
        parent,
        kind: "coverage_addition",
        namespace: "genuine",
        created_at: date(),
        provider: null,
        draft: null,
        pathways,
        evidence: requested.flatMap(({ bindings }) => bindings),
        registration_hash: checked.registration_hash,
        coverage: {
          identity: coverageIdentity,
          targets: requested,
          assessments: checked.assessments,
          evidence_hash: checked.evidence_hash,
        },
      });
      await this.data.insert(
        "genuine",
        "proposal",
        proposal.proposal_id,
        proposal,
      );
      return proposal;
    });
  }

  private async checkedCoverage(
    proposal: Proposal,
    reviewedAt: string | null = null,
  ) {
    if (
      !proposal.coverage ||
      !same(proposal.coverage.identity, coverageIdentity)
    )
      throw conflict();
    const checked = await this.coverage.inspect(
      proposal.coverage.targets,
      reviewedAt,
    );
    if (
      checked.registration_hash !== proposal.registration_hash ||
      checked.evidence_hash !== proposal.coverage.evidence_hash ||
      !same(checked.assessments, proposal.coverage.assessments)
    )
      throw conflict();
    return checked;
  }
  async state() {
    const sections = await Promise.all(
      (["genuine", "demo"] as const).map(async (namespace) => {
        const [
          snapshots,
          diffs,
          proposals,
          releases,
          restores,
          active,
          analysis_attempts,
        ] = await Promise.all([
          this.data.summaries(namespace, "snapshot", 60),
          this.data.summaries(namespace, "diff", 60),
          this.data.entries<Proposal>(namespace, "proposal", undefined, 60),
          this.data.entries<Publication>(
            namespace,
            "publication",
            undefined,
            60,
          ),
          this.data.entries<Publication & { reason: string }>(
            namespace,
            "restore",
            undefined,
            60,
          ),
          this.store.rules.active(namespace),
          this.data.analysisAttempts(namespace),
        ]);
        const items = await Promise.all(
          proposals.map(async (item) => {
            const [decision, validation, publication] = await Promise.all([
              this.data.read<Decision>(namespace, "decision", item.proposal_id),
              this.data.read<Validation>(
                namespace,
                "validation",
                item.proposal_id,
              ),
              this.data.read<Publication>(
                namespace,
                "publication",
                item.proposal_id,
              ),
            ]);
            return {
              ...item,
              decision: decision?.decision ?? null,
              validation: validation?.status ?? null,
              published: Boolean(publication),
            };
          }),
        );
        return {
          namespace,
          active: active
            ? {
                id: active.release_id,
                hash: active.release_hash,
                generation: active.generation,
                withdrawn: Boolean(active.withdrawn),
              }
            : null,
          snapshots,
          diffs,
          analysis_attempts,
          proposals: items,
          releases,
          restores,
        };
      }),
    );
    return {
      sources: await this.intake.sources(),
      samples: courseSamples.map(
        ({ id, source_id, kind, expected, before_hash, after_hash }) => ({
          id,
          source_id,
          kind,
          expected,
          before_hash,
          after_hash,
        }),
      ),
      sections,
    };
  }

  private async validateBindings(pathways: PathwayId[], refs: RuleEvidence[]) {
    if (
      pathways.length < 2 ||
      pathways.length > 5 ||
      new Set(pathways).size !== pathways.length ||
      new Set(pathways.map(destinationOf)).size < 2
    )
      throw evidenceIncomplete();
    const required = pathways.flatMap((id) =>
      getBaselinePathwayDetails(id).rule_requirements.filter(
        ({ kind }) => kind !== "informational",
      ),
    );
    if (
      required.length !== refs.length ||
      new Set(refs.map(({ rule_id }) => rule_id)).size !== refs.length
    )
      throw evidenceIncomplete();
    const registrations = new Map<string, unknown>();
    for (const { rule_id, locators } of refs) {
      const rule = required.find((entry) => entry.rule_id === rule_id);
      if (
        !rule ||
        !locators.length ||
        locators.length > 6 ||
        rule_id === "main:hk-ttps/req.ugRank" ||
        rule_id === "main:uk-hpi/req.uniRank"
      )
        throw evidenceIncomplete();
      if (
        rule_id === "main:se-work/req.jobOffer" &&
        !locators.some(({ excerpt }) =>
          /(?:^|[.!?] )the employment contract must be signed by both you and your employer(?:\.|$)/i.test(
            excerpt.replace(/\s+/g, " ").trim(),
          ),
        )
      )
        throw evidenceIncomplete();
      for (const locator of locators) {
        const saved = await this.data.read<Snapshot>(
          "genuine",
          "snapshot",
          locator.snapshot_id,
        );
        if (
          !saved ||
          saved.kind === "synthetic" ||
          !sourceById(saved.source_id).mappings.some(
            ({ pathway_id }) => pathway_id === proposalPath(rule_id),
          )
        )
          throw evidenceIncomplete();
        const registration = await this.intake.requireRegistration(
          saved.source_id,
        );
        if (!registration.rule_ids.includes(rule_id))
          throw evidenceIncomplete();
        if (
          rule.unit === "USD_available" &&
          !/(?:\bUSD\b|\bUS dollars\b|US\$)/i.test(locator.excerpt)
        )
          throw evidenceIncomplete();
        evidenceEntry(proposalPath(rule_id), locator, saved, date());
        registrations.set(saved.source_id, registration);
      }
    }
    return sha256(
      canonicalJson(
        [...registrations.entries()].sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
  }

  async bootstrap(
    reviewer: Reviewer,
    pathways: PathwayId[],
    refs: RuleEvidence[],
  ) {
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const sourceHash = await this.validateBindings(pathways, refs);
      const { parent } = await activePackage(this.store, "genuine");
      if (parent.generation !== 0) throw conflict();
      const proposal = makeProposal({
        proposal_id: "p-" + id(),
        namespace: "genuine",
        kind: "bootstrap",
        created_at: date(),
        parent,
        draft: null,
        pathways,
        evidence: refs,
        registration_hash: sourceHash,
        provider: null,
      });
      await this.data.insert(
        "genuine",
        "proposal",
        proposal.proposal_id,
        proposal,
      );
      return proposal;
    });
  }
  async start(reviewer: Reviewer, id: string, hash: unknown) {
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const proposal = await this.select(id, hash),
        namespace = proposal.namespace;
      if (await this.data.read(namespace, "decision", id)) throw conflict();
      const started = await this.data.read<ReviewStart>(
        namespace,
        "review-start",
        id,
      );
      if (started) return { started_at: started.started_at };
      const start: ReviewStart = {
        actor: reviewer.access_actor,
        proposal_hash: proposal.proposal_hash,
        reviewer_session_hash: reviewer.session_hash,
        started_at: date(),
      };
      await this.data.insert(namespace, "review-start", id, start);
      return { started_at: start.started_at };
    });
  }
  async decide(
    reviewer: Reviewer,
    id: string,
    hash: unknown,
    choice: unknown,
    reason: unknown,
  ) {
    if ((choice !== "approve" && choice !== "reject") || !nonempty(reason, 600))
      throw invalid();
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const proposal = await this.select(id, hash),
        namespace = proposal.namespace;
      const existing = await this.data.read<Decision>(
        namespace,
        "decision",
        id,
      );
      if (existing) {
        if (existing.decision === choice && existing.reason === reason)
          return existing;
        throw conflict();
      }
      if (
        !same(
          (await activePackage(this.store, namespace)).parent,
          proposal.parent,
        )
      )
        throw conflict();
      const start = await this.data.read<ReviewStart>(
        namespace,
        "review-start",
        id,
      );
      if (!start || start.proposal_hash !== proposal.proposal_hash)
        throw new AppError("POLICY_REVIEW_REQUIRED", 409);
      if (proposal.kind === "coverage_addition")
        await this.checkedCoverage(proposal);
      const ended_at = date();
      const uninterrupted =
        start.reviewer_session_hash === reviewer.session_hash;
      const decision: Decision = {
        decision_id: "r-" + globalThis.crypto.randomUUID(),
        proposal_hash: proposal.proposal_hash,
        actor: reviewer.access_actor,
        decision: choice,
        reason,
        started_at: start.started_at,
        ended_at,
        duration_ms: uninterrupted
          ? Date.parse(ended_at) - Date.parse(start.started_at)
          : null,
        outcome: uninterrupted ? "completed" : "incomplete",
      };
      await this.data.insert(namespace, "decision", id, decision);
      return decision;
    });
  }

  private async rebuild(
    proposal: Proposal,
    decision: Decision,
    release: PublishedRuleSet | null,
    now: number,
  ) {
    const { namespace } = proposal,
      reviewedAt = namespace === "genuine" ? decision.ended_at : null;
    if (proposal.kind === "coverage_addition") {
      if (namespace !== "genuine" || !release) throw validationRequired();
      const checked = await this.checkedCoverage(proposal, reviewedAt);
      if (
        checked.assessments.some(({ blockers }) => blockers.length) ||
        proposal.pathways.some((id) => release.recommendable.has(id))
      )
        throw evidenceIncomplete();
      const evidence = new Map(release.evidence);
      for (const [id, source] of checked.evidence) evidence.set(id, source);
      const bindings = new Map<string, readonly string[]>(checked.bindings);
      for (const rules of release.recommendable.values())
        for (const [rule, ids] of rules) bindings.set(rule, ids);
      const contracts = [...(release.pathway_contracts ?? [])];
      if (proposal.pathways.includes(maltaPathwayId)) {
        contracts.push({
          pathway_id: maltaPathwayId,
          rule_id: maltaOfferRule,
          kind: maltaOfferContract,
          registration_hash: proposal.registration_hash,
          descriptor_sha256: coverageIdentity.descriptor_sha256,
        });
      }
      const bundle = createBundle(
        namespace,
        releaseId(proposal),
        [...release.recommendable.keys(), ...proposal.pathways],
        bindings,
        release.overlays,
        evidence.values(),
        now,
        contracts,
      );
      const compiled = verifyBundle(bundle, now).parsed;
      if (
        !same(compiled.overlays, release.overlays) ||
        !same(compiled.pathway_contracts ?? [], contracts) ||
        compiled.recommendable.size !==
          release.recommendable.size + proposal.pathways.length ||
        [...release.recommendable].some(
          ([id, rules]) =>
            !same([...rules], [...(compiled.recommendable.get(id) ?? [])]),
        ) ||
        [...release.evidence].some(
          ([id, source]) => !same(compiled.evidence.get(id), source),
        )
      )
        throw conflict();
      return bundle;
    }
    if (proposal.kind === "bootstrap") {
      if (
        proposal.registration_hash !==
        (await this.validateBindings(proposal.pathways, proposal.evidence))
      )
        throw conflict();
      const evidence = new Map<string, ReviewedEvidence>();
      const bindings = new Map<string, string[]>();
      for (const { rule_id, locators } of proposal.evidence) {
        const ids: string[] = [];
        for (const entry of locators) {
          const captured = await this.data.read<Snapshot>(
            namespace,
            "snapshot",
            entry.snapshot_id,
          );
          if (!captured) throw evidenceIncomplete();
          const source = evidenceEntry(
            proposalPath(rule_id),
            entry,
            captured,
            reviewedAt,
          );
          evidence.set(source.evidence_id, source);
          ids.push(source.evidence_id);
        }
        bindings.set(rule_id, [...new Set(ids)]);
      }
      return createBundle(
        namespace,
        releaseId(proposal),
        proposal.pathways,
        bindings,
        [],
        evidence.values(),
        now,
      );
    }
    const draft = proposal.draft;
    if (
      !draft ||
      draft.materiality !== "substantive" ||
      draft.mapping_incomplete ||
      draft.requires_code_change ||
      !draft.changes.length ||
      !release
    )
      throw validationRequired();
    const { diff, after } = await this.intake.context(draft.diff_id);
    if (
      diff.namespace !== namespace ||
      diff.source_id !== draft.source_id ||
      diff.classification !== "changed"
    )
      throw conflict();
    const registry =
      namespace === "genuine"
        ? await this.intake.requireRegistration(diff.source_id)
        : null;
    if (sha256(canonicalJson(registry)) !== proposal.registration_hash)
      throw conflict();
    const evidence = new Map(release.evidence),
      bindings = new Map<string, readonly string[]>(),
      overlays = new Map(release.overlays.map((row) => [row.rule_id, row]));
    for (const bound of release.recommendable.values())
      for (const [rule, refs] of bound) bindings.set(rule, refs);
    for (const change of draft.changes) {
      const pathway = keyPath(change.rule_id);
      if (
        !release.recommendable.get(pathway)?.has(change.rule_id) ||
        (registry && !registry.rule_ids.includes(change.rule_id))
      )
        throw evidenceIncomplete();
      const entries = change.evidence.map((entry) =>
        evidenceEntry(pathway, entry, after, reviewedAt),
      );
      const key = overlayKey(change.rule_id);
      if (
        !key ||
        !provesOverlay(
          key,
          change.after,
          entries.map(({ excerpt }) => excerpt ?? ""),
          after.text,
          namespace === "demo",
        )
      )
        throw evidenceIncomplete();
      for (const entry of entries) evidence.set(entry.evidence_id, entry);
      const ids = [...new Set(entries.map(({ evidence_id }) => evidence_id))];
      bindings.set(change.rule_id, ids);
      overlays.set(
        change.rule_id,
        makeOverlay(change, ids, release, draft.summary),
      );
    }
    return createBundle(
      namespace,
      releaseId(proposal),
      [...release.recommendable.keys()],
      bindings,
      [...overlays.values()],
      evidence.values(),
      now,
      release.pathway_contracts,
    );
  }

  private async verifyOverlayEvidence(release: PublishedRuleSet) {
    const { namespace } = release;
    for (const contract of release.pathway_contracts ?? []) {
      const ids =
        release.recommendable.get(contract.pathway_id)?.get(contract.rule_id) ??
        [];
      if (!ids.length) throw evidenceIncomplete();
      for (const id of ids) {
        const source = release.evidence.get(id);
        const snapshot =
          source &&
          (await this.data.read<Snapshot>(
            namespace,
            "snapshot",
            source.snapshot_id,
          ));
        if (
          !source?.excerpt ||
          !snapshot?.registration_sha256 ||
          snapshot.kind !== "real_current" ||
          snapshot.url !== source.url ||
          sha256(snapshot.text) !== source.snapshot_sha256 ||
          !provesMaltaOfferExcerpt(source.excerpt)
        )
          throw evidenceIncomplete();
        const restored = evidenceEntry(
          contract.pathway_id,
          {
            snapshot_id: source.snapshot_id,
            paragraph_id: source.selector.split(":", 1)[0],
            excerpt: source.excerpt,
          },
          snapshot,
          source.reviewed_at,
        );
        if (!same(restored, source)) throw evidenceIncomplete();
      }
    }
    for (const overlay of release.overlays) {
      for (const id of overlay.evidence_ids) {
        const source = release.evidence.get(id);
        const snapshot =
          source &&
          (await this.data.read<Snapshot>(
            namespace,
            "snapshot",
            source.snapshot_id,
          ));
        if (
          !source?.excerpt ||
          !snapshot ||
          snapshot.namespace !== namespace ||
          snapshot.text_sha256 !== source.snapshot_sha256 ||
          sha256(snapshot.text) !== source.snapshot_sha256 ||
          !provesOverlay(
            overlay.key,
            overlay.value,
            [source.excerpt],
            snapshot.text,
            namespace === "demo",
          )
        )
          throw evidenceIncomplete();
        const original = evidenceEntry(
          overlay.pathway_id,
          {
            snapshot_id: source.snapshot_id,
            paragraph_id: source.selector.split(":", 1)[0],
            excerpt: source.excerpt,
          },
          snapshot,
          source.reviewed_at,
        );
        if (!same(original, source)) throw evidenceIncomplete();
        if (namespace === "genuine") {
          const registration = await this.intake.requireRegistration(
            snapshot.source_id,
          );
          if (!registration.rule_ids.includes(overlay.rule_id))
            throw evidenceIncomplete();
        }
      }
    }
  }

  async validate(reviewer: Reviewer, id: string, hash: unknown) {
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const proposal = await this.select(id, hash),
        { namespace } = proposal;
      const decision = await this.data.read<Decision>(
        namespace,
        "decision",
        id,
      );
      if (
        !decision ||
        decision.decision !== "approve" ||
        decision.proposal_hash !== proposal.proposal_hash
      )
        throw validationRequired();
      const current = await activePackage(this.store, namespace);
      if (!same(current.parent, proposal.parent)) throw conflict();
      if (proposal.kind === "coverage_addition")
        await this.checkedCoverage(proposal);
      const prior = await this.data.read<Validation>(
        namespace,
        "validation",
        id,
      );
      if (prior) return { ...prior, bundle: undefined };
      let checks: Validation["checks"] = [],
        bundle: OverlayBundle | null = null,
        error_code: string | null = null;
      const now = Date.now();
      try {
        bundle = await this.rebuild(proposal, decision, current.release, now);
        await this.verifyOverlayEvidence(verifyBundle(bundle, now).parsed);
        checks = validateBehavior(
          bundle,
          current.release,
          proposal.draft?.changes ?? [],
        );
      } catch (error) {
        error_code =
          error instanceof AppError ? error.code : "POLICY_VALIDATION_REQUIRED";
        checks.push({ id: "bundle-preflight", passed: false });
      }
      const passed = Boolean(
        bundle && checks.length && checks.every((entry) => entry.passed),
      );
      const fixed = passed && bundle ? sha256(canonicalJson(bundle)) : null;
      const validation: Validation = {
        validation_id: "v-" + globalThis.crypto.randomUUID(),
        proposal_hash: proposal.proposal_hash,
        decision_id: decision.decision_id,
        candidate_hash: fixed,
        validated_at: date(),
        status: passed ? "passed" : "failed",
        checks,
        error_code,
        bundle: passed ? bundle : null,
      };
      await this.data.insert(namespace, "validation", id, validation);
      return { ...validation, bundle: undefined };
    });
  }

  async publish(reviewer: Reviewer, id: string, hash: unknown, key: unknown) {
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const proposal = await this.select(id, hash),
        { namespace } = proposal;
      const operation = operationKey(key, "publish", namespace);
      const archived = await this.data.read<Publication>(
        namespace,
        "publication",
        id,
      );
      if (archived) {
        if (archived.publication_id !== operation) throw conflict();
        return { ...archived, replayed: true };
      }
      const decision = await this.data.read<Decision>(
        namespace,
        "decision",
        id,
      );
      const validation = await this.data.read<Validation>(
        namespace,
        "validation",
        id,
      );
      if (
        decision?.decision !== "approve" ||
        decision.proposal_hash !== proposal.proposal_hash ||
        validation?.status !== "passed" ||
        !validation.bundle ||
        validation.proposal_hash !== proposal.proposal_hash ||
        validation.decision_id !== decision.decision_id ||
        sha256(canonicalJson(validation.bundle)) !== validation.candidate_hash
      )
        throw validationRequired();
      const current = await activePackage(this.store, namespace);
      if (!same(current.parent, proposal.parent)) throw conflict();
      const rechecked = await this.rebuild(
        proposal,
        decision,
        current.release,
        Date.parse(validation.bundle.published_at),
      );
      if (sha256(canonicalJson(rechecked)) !== validation.candidate_hash)
        throw conflict();
      const now = Date.now(),
        published_at = new Date(now).toISOString();
      const bundle = { ...rechecked, published_at };
      const compiled = verifyBundle(bundle, now);
      await this.verifyOverlayEvidence(compiled.parsed);
      const entry = await this.store.rules.activate({
        namespace,
        id: bundle.release_id,
        hash: compiled.hash,
        body: compiled.body,
        expectedGeneration: proposal.parent.generation,
        operationKey: operation,
        requestHash: proposal.proposal_hash,
      });
      const metadata: Publication = {
        proposal_id: id,
        publication_id: operation,
        namespace,
        active_at: published_at,
        release_id: entry.release_id,
        release_hash: entry.release_hash,
        generation: entry.generation,
        actor: reviewer.access_actor,
        validation_id: validation.validation_id,
        provider: proposal.provider,
      };
      await this.data.insert(namespace, "publication", id, metadata);
      return { ...metadata, replayed: false };
    });
  }

  async restore(
    reviewer: Reviewer,
    namespace: RuleNamespace,
    releaseId: string,
    generation: number,
    reason: string,
    key: unknown,
  ) {
    if (
      !nonempty(reason, 600) ||
      !Number.isInteger(generation) ||
      generation < 0
    )
      throw invalid();
    const operation = operationKey(key, "restore", namespace);
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const requestHash = sha256(
        canonicalJson([namespace, releaseId, generation, reason]),
      );
      const archive = await this.data.read<
        Publication & { reason: string; request_hash: string }
      >(namespace, "restore", operation);
      if (archive) {
        if (archive.request_hash !== requestHash)
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        return { ...archive, replayed: true };
      }
      const now = Date.now();
      const row = await this.store.rules.pinned(namespace, releaseId);
      if (!row || row.withdrawn) throw new AppError("NOT_FOUND", 404);
      const historic = validatePublishedPackage(
        row.body,
        row.release_id,
        row.release_hash,
        utcDate(now),
        now,
        namespace,
      );
      await this.verifyOverlayEvidence(historic);
      if (namespace === "genuine" && historic.overlay_sha256) {
        for (const source of historic.evidence.values()) {
          const snapshot = await this.data.read<Snapshot>(
            namespace,
            "snapshot",
            source.snapshot_id,
          );
          if (!snapshot || snapshot.text_sha256 !== source.snapshot_sha256)
            throw evidenceIncomplete();
          await this.intake.requireRegistration(snapshot.source_id);
        }
      }
      const active = await this.store.rules.activate({
        namespace,
        id: releaseId,
        hash: row.release_hash,
        expectedGeneration: generation,
        operationKey: operation,
        requestHash,
      });
      const recorded = {
        ...active,
        publication_id: operation,
        active_at: date(),
        actor: reviewer.access_actor,
        namespace,
        reason,
        request_hash: requestHash,
      };
      await this.data.insert(namespace, "restore", operation, recorded);
      return recorded;
    });
  }

  async resetDemo(
    reviewer: Reviewer,
    generation: number,
    reason: string,
    key: unknown,
  ) {
    if (
      !nonempty(reason, 600) ||
      !Number.isInteger(generation) ||
      generation < 0
    )
      throw invalid();
    const saved = await this.store.rules.pinned("demo", firstDemoRelease);
    const seedOperation = operationKey(key, "demo-seed", "demo");
    const requestHash = sha256(canonicalJson([generation, reason]));
    // Recover the original first-run result before falling through to Restore.
    const retried = await this.data.read<
      Publication & { request_hash: string }
    >("demo", "publication", seedOperation);
    if (retried) {
      if (retried.request_hash !== requestHash)
        throw new AppError("IDEMPOTENCY_CONFLICT", 409);
      return { ...retried, replayed: true };
    }
    if (saved)
      return this.restore(
        reviewer,
        "demo",
        firstDemoRelease,
        generation,
        reason,
        key,
      );
    if (generation !== 0) throw conflict();
    const { before } = await this.intake.sample("sg-age-threshold");
    return this.store.transaction(async () => {
      await this.reviewerActive(reviewer);
      const path = "main:sg-whp";
      const bindings = new Map<string, string[]>();
      const paragraph = before.paragraphs[0];
      const evidence = evidenceEntry(
        path,
        {
          snapshot_id: before.snapshot_id,
          paragraph_id: paragraph.id,
          excerpt: paragraph.text,
        },
        before,
        null,
      );
      for (const rule of getBaselinePathwayDetails(
        path,
      ).rule_requirements.filter(({ kind }) => kind !== "informational"))
        bindings.set(rule.rule_id, [evidence.evidence_id]);
      const now = Date.now();
      const demo = verifyBundle(
        createBundle(
          "demo",
          firstDemoRelease,
          [path],
          bindings,
          [],
          [evidence],
          now,
        ),
        now,
      );
      const active = await this.store.rules.activate({
        namespace: "demo",
        id: firstDemoRelease,
        hash: demo.hash,
        body: demo.body,
        expectedGeneration: 0,
        operationKey: seedOperation,
        requestHash,
      });
      const existing = await this.data.read<
        Publication & { request_hash: string }
      >("demo", "publication", seedOperation);
      if (existing) return { ...existing, replayed: true };
      const publication: Publication & {
        reason: string;
        request_hash: string;
      } = {
        proposal_id: null,
        publication_id: seedOperation,
        namespace: "demo",
        active_at: date(),
        release_id: active.release_id,
        release_hash: active.release_hash,
        generation: active.generation,
        actor: reviewer.access_actor,
        validation_id: null,
        provider: null,
        reason,
        request_hash: requestHash,
      };
      await this.data.insert("demo", "publication", seedOperation, publication);
      return { ...publication, replayed: false };
    });
  }

  async course() {
    const active = await this.store.rules.active("demo");
    const first = await this.store.rules.pinned("demo", firstDemoRelease);
    const readable = (row: typeof active | typeof first) => {
      if (!row || row.withdrawn) return false;
      try {
        const now = Date.now();
        validatePublishedPackage(
          row.body,
          row.release_id,
          row.release_hash,
          utcDate(now),
          now,
          "demo",
        );
        return true;
      } catch (error) {
        if (error instanceof AppError) return false;
        throw error;
      }
    };
    return {
      mode: "course_demo",
      labels: courseLabels,
      ready: readable(active) && readable(first),
      before_release_id: first && !first.withdrawn ? first.release_id : null,
      active_release_id: active && !active.withdrawn ? active.release_id : null,
      profiles: [
        { id: "target", age: 26 },
        { id: "control", age: 24 },
      ],
      samples: courseSamples.map(
        ({ id, kind, expected, before_hash, after_hash }) => ({
          id,
          kind,
          expected,
          before_hash,
          after_hash,
        }),
      ),
    };
  }
  async screenCourse(
    version: "before" | "active",
    profileId: keyof typeof courseProfiles,
    expectedReleaseId?: string,
  ) {
    return this.store.transaction(async () => {
      const saved =
        version === "before"
          ? await this.store.rules.pinned("demo", firstDemoRelease)
          : await this.store.rules.active("demo");
      if (!saved || saved.withdrawn)
        throw new AppError("NO_PUBLISHED_RELEASE", 409);
      if (expectedReleaseId && saved.release_id !== expectedReleaseId)
        throw conflict();
      const now = Date.now();
      const published = validatePublishedPackage(
        saved.body,
        saved.release_id,
        saved.release_hash,
        utcDate(now),
        now,
        "demo",
      );
      const profile = courseProfiles[profileId];
      const path = "main:sg-whp";
      const [result] = evaluateBaselinePathways(
        { modules: ["main"], pathway_ids: [path] },
        profile,
        published.overlays,
      ).results;
      const publications = await this.data.entries<Publication>(
        "demo",
        "publication",
      );
      const producer = publications.find(
        (item) => item.release_id === saved.release_id,
      );
      const run_id =
        "course-" +
        sha256(canonicalJson([saved.release_hash, profileId])).slice(0, 32);
      const data = {
        run_id,
        mode: "course_demo",
        labels: courseLabels,
        profile_id: profileId,
        synthetic_profile: profile,
        provider_mode: producer?.provider?.kind ?? "none",
        release_id: saved.release_id,
        release_hash: saved.release_hash,
        overlay_sha256: published.overlay_sha256,
        compatibility: published.compatibility,
        baseline_commit: published.compatibility.baseline_commit,
        engine_version: published.compatibility.engine_version,
        as_of: published.as_of_from,
        source_traceability: "synthetic",
        result: {
          ...result,
          source_references: [...published.evidence.values()],
          unmodeled_conditions: [
            ...result.unmodeled_conditions,
            modeledNote(path),
          ],
        },
      };
      await this.data.insert("demo", "demo-run", run_id, data);
      return data;
    });
  }
}
