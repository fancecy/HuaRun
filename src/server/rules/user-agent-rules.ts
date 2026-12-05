import { catalogueSource, withPrimarySource } from "./primary-source.js";
import { modeledNote } from "../policy/packages.js";
import { followUpFieldAllowed } from "../../shared/user-agent-follow-up-scope.js";
import {
  classifyPathway,
  orderTriage,
  summarizeTriage,
} from "./pathway-triage.js";
import {
  asReference,
  rankRecommendations,
  recommendationPolicy,
  referenceSummary,
} from "./reference-policy.js";
import {
  currentOfferFields,
  maltaJobsplusRule,
  maltaOfferContract,
  maltaOfferRule,
  maltaPathwayId,
} from "../../shared/malta-offer.js";
import {
  applyMaltaOfferContract,
  maltaReviewedRequirements,
} from "../adapters/main-pathways.js";
import { asmtpOfferRule } from "../policy/coverage.js";
import { AppError } from "../../shared/types.js";
import { requireObject } from "../../shared/schema.js";
import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import type { ExperimentActivity } from "../../shared/experiment-events.js";
import type { DisplayedPathway } from "../storage/experiment-events.js";
import {
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
  type PathwayScope,
  type RuleRequirement,
} from "../adapters/module-adapters.js";
import type { Config } from "../config.js";
import { hash, id, type Session, type Store } from "../storage/store.js";
import type { UserAgentSessions } from "../storage/user-agent-sessions.js";
import {
  buildComparison,
  nativeFacts,
  parseComparison,
  type PathwayFacts,
} from "./comparison.js";
import {
  canonicalJson,
  requireReplayFixture,
  type ReplayAccess,
} from "./replay-fixtures.js";
import {
  RuleReleaseReader,
  ruleCompatibility,
  utcDate,
  validatePublishedPackage,
  type PublishedRuleSet,
  type ReviewedEvidence,
} from "./release-reader.js";
import type {
  BoundPathway,
  BoundRequirement,
  PublishedEvidenceDto,
  RulePin,
  RuleProvenance,
} from "./rule-types.js";

const notFound = () => new AppError("NOT_FOUND", 404);
const stale = () => new AppError("STALE_PROFILE", 409);
const versionConflict = () => new AppError("VERSION_CONFLICT", 409);
function validate(condition: unknown): asserts condition {
  if (!condition) throw new AppError("VALIDATION_ERROR", 422);
}
const same = (left: unknown, right: unknown) =>
  canonicalJson(left) === canonicalJson(right);
const baselineWarnings = ["UNREVIEWED_BASELINE", "FOR_EVALUATION_ONLY"];

type BoundContext = Readonly<{
  session_id: string;
  profile_revision_id: string;
  provenance: RuleProvenance;
}>;
type ContextEntry = {
  owner: string;
  access: ReplayAccess;
  pin: RulePin;
};
type ResolvedContext = {
  session: Session;
  provenance: RuleProvenance;
  release: PublishedRuleSet | null;
  offerReplacementPending?: boolean;
};
type ComparisonData = ReturnType<typeof buildComparison> & {
  run_id: string;
  provenance: RuleProvenance;
  created_at: string;
  warnings: string[];
  recommendation_state:
    "not_approved" | "reviewed_rule_scope" | "owner_authorized_reference";
};
type ComparisonRow = {
  id: string;
  session_id: string;
  profile_id: string;
  request_hash: string;
  body: string;
};

function pathwayId(value: unknown): PathwayId {
  if (
    typeof value !== "string" ||
    !/^(main|student|hk):[a-z0-9][a-z0-9-]*$/.test(value) ||
    value.length > 100
  )
    throw new AppError("VALIDATION_ERROR", 422);
  return value as PathwayId;
}
function selection(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 30 ||
    new Set(value).size !== value.length ||
    value.some(
      (id) => typeof id !== "string" || id.length < 1 || id.length > 160,
    )
  )
    throw new AppError("VALIDATION_ERROR", 422);
  return value;
}

function sourceDto(source: ReviewedEvidence): PublishedEvidenceDto {
  return { ...source, source_review_state: "reviewed" };
}
function hasMaltaContract(release: PublishedRuleSet | null, path: PathwayId) {
  return (
    path === maltaPathwayId &&
    Boolean(
      release?.pathway_contracts?.some(
        ({ kind }) => kind === maltaOfferContract,
      ),
    )
  );
}

function bindRequirement<T extends RuleRequirement>(
  rule: T,
  release: PublishedRuleSet,
  path: PathwayId,
): Omit<T, keyof RuleRequirement> & BoundRequirement {
  const boundId =
    rule.rule_id === maltaJobsplusRule && hasMaltaContract(release, path)
      ? maltaOfferRule
      : rule.rule_id;
  const links = release.recommendable.get(path)?.get(boundId);
  if (!links?.length) return { ...rule };
  // Each date remains on its original evidence. A combined rule does not invent its own review date.
  return {
    ...rule,
    ...(path === "main:se-work" && rule.rule_id === "main:se-work/req.jobOffer"
      ? { fields: ["swedenSignedEmploymentAgreement" as const] }
      : {}),
    ...(rule.rule_id === asmtpOfferRule && release.namespace === "genuine"
      ? {
          fields: [
            "hkHasOffer" as const,
            "nationality" as const,
            "currentResidence" as const,
          ],
        }
      : {}),
    evidence_ids: [...links],
    source_review_state: "reviewed",
    reviewed_at: null,
  };
}

function sourcesFor(
  release: PublishedRuleSet,
  path: PathwayId,
): PublishedEvidenceDto[] {
  return [...release.evidence.values()]
    .filter((source) => source.pathway_id === path)
    .map(sourceDto);
}

function bindPathway(
  result: ReturnType<typeof evaluateBaselinePathways>["results"][number],
  release: PublishedRuleSet | null,
  profile: UserAgentProfile,
): BoundPathway {
  if (!release) return result;
  const maltese = hasMaltaContract(release, result.pathway_id);
  if (maltese) result = applyMaltaOfferContract(result, profile);
  if (
    result.pathway_id === "hk:asmtp" &&
    release.namespace === "genuine" &&
    release.recommendable.has(result.pathway_id)
  ) {
    const confirmedNationality = profile.nationality?.state === "known";
    const confirmedResidence = profile.currentResidence?.state === "known";
    const conflictingScopeAnswers =
      (profile.nationality?.state === "known" &&
        !profile.nationality.value.includes("CN")) ||
      (profile.currentResidence?.state === "known" &&
        profile.currentResidence.value !== "CN");
    const missing: UserAgentFieldId[] = [];
    if (!confirmedNationality) missing.push("nationality");
    if (!confirmedResidence) missing.push("currentResidence");
    const conditions = result.condition_states.map((condition) => {
      if (condition.rule_id !== asmtpOfferRule) return condition;
      if (conflictingScopeAnswers || missing.length) {
        return {
          ...condition,
          status: "unknown" as const,
          missing_fields: [...condition.missing_fields, ...missing],
        };
      }
      return condition;
    });
    result = {
      ...result,
      condition_states: conditions,
      branches: result.branches.map((branch) => ({
        ...branch,
        native_passed: null,
        conditions,
        hard_gaps:
          conflictingScopeAnswers || missing.length ? [] : branch.hard_gaps,
      })),
      native_status: null,
      match_status:
        conflictingScopeAnswers || missing.length
          ? "insufficient_information"
          : result.match_status === "matched"
            ? "conditional"
            : result.match_status,
      missing_fields: [...new Set([...result.missing_fields, ...missing])],
      hard_gaps:
        conflictingScopeAnswers || missing.length ? [] : result.hard_gaps,
    };
  }
  const note =
    result.pathway_id === maltaPathwayId && !maltese
      ? undefined
      : modeledNote(result.pathway_id);
  return {
    ...result,
    source_references: sourcesFor(release, result.pathway_id),
    source_review_state: "reviewed",
    notes_original: [],
    unmodeled_conditions: [
      ...result.unmodeled_conditions,
      ...(note ? [note] : []),
    ],
    condition_states: result.condition_states.map((rule) =>
      bindRequirement(rule, release, result.pathway_id),
    ),
    branches: result.branches.map((branch) => ({
      ...branch,
      conditions: branch.conditions.map((rule) =>
        bindRequirement(rule, release, result.pathway_id),
      ),
    })),
    recommendation_state: "reviewed_rule_scope",
  };
}

export class UserAgentRules {
  private readonly reader: RuleReleaseReader;
  private readonly contexts = new WeakMap<BoundContext, ContextEntry>();

  constructor(
    private readonly store: Store,
    private readonly sessions: UserAgentSessions,
    private readonly config: Config,
    private readonly now: () => number = Date.now,
  ) {
    this.reader = new RuleReleaseReader(config.ruleRegistryDir, now);
  }

  private async release(asOf: string, pin?: RulePin) {
    if (!this.config.database && this.config.ruleRegistryDir)
      return pin
        ? this.reader.pinned(pin.release_id!, pin.release_hash!, asOf)
        : this.reader.active(asOf);
    const row = pin
      ? await this.store.rules.pinned("genuine", pin.release_id!)
      : await this.store.rules.active("genuine");
    if (!row) throw new AppError("NO_PUBLISHED_RELEASE", 409);
    if (row.withdrawn)
      throw new AppError(pin ? "RELEASE_REVOKED" : "NO_PUBLISHED_RELEASE", 409);
    if (pin && pin.release_hash !== row.release_hash) throw versionConflict();
    return validatePublishedPackage(
      row.body,
      row.release_id,
      row.release_hash,
      asOf,
      this.now(),
    );
  }

  async activeRelease() {
    const release = this.config.catalogueRecommendations
      ? await this.catalogueReview()
      : await this.release(utcDate(this.now()));
    return {
      release_id: release?.release_id ?? null,
      release_hash: release?.release_hash ?? null,
      published_at: release?.published_at ?? null,
      as_of_from: release?.as_of_from ?? null,
      as_of_through: release?.as_of_through ?? null,
      recommendable_pathway_count: release?.recommendable.size ?? 0,
      compatibility: release?.compatibility ?? null,
      ...(this.config.catalogueRecommendations
        ? {
            recommendation_policy: recommendationPolicy,
            catalogue_candidate_count: 190,
          }
        : {}),
    };
  }

  async catalogueReview(asOf = utcDate(this.now())) {
    if (this.config.dataMode !== "published_only") return null;
    try {
      return await this.release(asOf);
    } catch (error) {
      if (
        error instanceof AppError &&
        ["NO_PUBLISHED_RELEASE", "RELEASE_REVOKED"].includes(error.code)
      )
        return null;
      throw error;
    }
  }

  private async current(sessionId: string, owner: string) {
    const current = await this.store.session(sessionId);
    if (
      !current ||
      current.owner !== owner ||
      current.workflow !== "user_agent"
    )
      throw notFound();
    await this.sessions.requireActive(current);
    return current;
  }

  private async readPin(sessionId: string): Promise<RulePin | null> {
    const row = (await this.store.db
      .prepare("SELECT body FROM user_agent_rule_pins WHERE session_id=?")
      .get(sessionId)) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : null;
  }

  private catalogueEnabled(pin: RulePin | null) {
    return (
      this.config.dataMode === "published_only" &&
      (pin
        ? Boolean(pin.recommendation_policy)
        : this.config.catalogueRecommendations)
    );
  }

  async catalogueForConfirmation(session: Session) {
    return this.catalogueEnabled(await this.readPin(session.id));
  }

  private async loadRules(
    session: Session,
    access: ReplayAccess,
    pin: RulePin | null,
  ) {
    const mode =
      this.config.dataMode === "baseline_replay"
        ? "baseline_replay"
        : "published_only";
    if (pin && pin.data_mode !== mode) throw versionConflict();
    let release: PublishedRuleSet | null = null;
    const asOf = pin?.as_of ?? utcDate(this.now());
    const references = this.catalogueEnabled(pin);
    if (
      pin?.recommendation_policy &&
      (!references || !same(pin.recommendation_policy, recommendationPolicy))
    )
      throw versionConflict();
    if (mode === "baseline_replay")
      requireReplayFixture(this.config, session.profile, access);
    else if (!references || pin?.release_id)
      release = await this.release(asOf, pin ?? undefined);
    else if (!pin) release = await this.catalogueReview(asOf);

    const effective: RulePin = {
      data_mode: mode,
      release_id: release?.release_id ?? null,
      release_hash: release?.release_hash ?? null,
      ...(references ? { recommendation_policy: recommendationPolicy } : {}),
      ...(release?.compatibility.rule_semantics !== "compiled_baseline" &&
      release?.compatibility &&
      "engine_sha256" in release.compatibility
        ? {
            overlay_sha256: release.overlay_sha256,
            rule_semantics: release.compatibility.rule_semantics,
            engine_sha256: release.compatibility.engine_sha256,
            adapter_sha256: release.compatibility.adapter_sha256,
            overlay_schema_sha256: release.compatibility.overlay_schema_sha256,
          }
        : {}),
      as_of: asOf,
      baseline_commit: ruleCompatibility.baseline_commit,
      baseline_manifest_sha256: ruleCompatibility.baseline_manifest_sha256,
      engine_version: ruleCompatibility.engine_version,
      adapter_versions: ruleCompatibility.adapter_versions,
    };
    if (pin && !same(pin, effective)) throw versionConflict();
    return { pin: effective, release };
  }

  private async bindCurrent(
    session: Session,
    access: ReplayAccess,
  ): Promise<BoundContext> {
    const existing = await this.readPin(session.id);
    const { pin } = await this.loadRules(session, access, existing);
    if (!existing)
      await this.store.db
        .prepare("INSERT INTO user_agent_rule_pins VALUES (?,?)")
        .run(session.id, JSON.stringify(pin));
    const provenance = Object.freeze({
      ...pin,
      profile_revision_id: session.profileId,
    });
    const context: BoundContext = Object.freeze({
      session_id: session.id,
      profile_revision_id: session.profileId,
      provenance,
    });
    this.contexts.set(context, {
      owner: session.owner,
      access: { ...access },
      pin,
    });
    return context;
  }

  async bind(
    session: Session,
    access: ReplayAccess,
    runId?: string,
  ): Promise<BoundContext> {
    return await this.store.transaction(async () => {
      const current = await this.current(session.id, session.owner);
      if (current.profileId !== session.profileId) throw stale();
      const context = await this.bindCurrent(current, access);
      if (runId)
        await this.store.experiments.rulesBound(runId, context.provenance);
      return context;
    });
  }

  private async resolve(context: BoundContext): Promise<ResolvedContext> {
    const entry = this.contexts.get(context);
    if (!entry) throw notFound();
    const session = await this.current(context.session_id, entry.owner);
    if (session.profileId !== context.profile_revision_id) throw stale();
    const persisted = await this.readPin(session.id);
    if (!persisted || !same(persisted, entry.pin)) throw versionConflict();
    const { release } = await this.loadRules(session, entry.access, persisted);
    return {
      session,
      provenance: context.provenance,
      release,
      ...(hasMaltaContract(release, maltaPathwayId)
        ? {
            offerReplacementPending:
              await this.sessions.offerReplacementPending(session),
          }
        : {}),
    };
  }

  private requirePath(resolved: ResolvedContext, path: PathwayId) {
    const { release, provenance } = resolved;
    const details = getBaselinePathwayDetails(path, release?.overlays);
    if (
      release &&
      !release.recommendable.has(path) &&
      !provenance.recommendation_policy
    )
      throw new AppError("PATHWAY_NOT_RELEASED", 409);
    return hasMaltaContract(release, path)
      ? {
          ...details,
          rule_requirements: details.rule_requirements.flatMap((rule) =>
            rule.rule_id === maltaOfferRule
              ? maltaReviewedRequirements(rule)
              : [rule],
          ),
        }
      : details;
  }

  private evaluate(resolved: ResolvedContext, scope: unknown, forQuestions = false) {
    const references = Boolean(resolved.provenance.recommendation_policy);
    const scoped = listBaselinePathways(scope);
    const allowed = scoped.filter(
      (path) =>
        references ||
        !resolved.release ||
        resolved.release.recommendable.has(path.pathway_id),
    );
    const request = requireObject(scope, ["modules", "filters", "pathway_ids"]);
    if (
      !references &&
      resolved.release &&
      Array.isArray(request.pathway_ids) &&
      request.pathway_ids.some((id) => !resolved.release?.recommendable.has(id))
    )
      throw new AppError("PATHWAY_NOT_RELEASED", 409);
    const raw = evaluateBaselinePathways(
      resolved.release
        ? { ...request, pathway_ids: allowed.map((row) => row.pathway_id) }
        : request,
      resolved.session.profile,
      resolved.release?.overlays,
      resolved.release?.namespace === "genuine" &&
        resolved.release.recommendable.has("main:se-work"),
    );
    const profile = resolved.offerReplacementPending
      ? { ...resolved.session.profile }
      : resolved.session.profile;
    if (resolved.offerReplacementPending)
      for (const field of currentOfferFields) delete profile[field];
    // Keep preference-based exclusions inspectable without treating them as legal blockers.
    const selectedIds = new Set(allowed.map(({ pathway_id }) => pathway_id));
    const excludedIds = references
      ? raw.excluded
          .filter(({ pathway_id }) => selectedIds.has(pathway_id))
          .map(({ pathway_id }) => pathway_id)
      : [];
    const recovered = excludedIds.length
      ? evaluateBaselinePathways(
          { modules: request.modules, pathway_ids: excludedIds },
          profile,
          resolved.release?.overlays,
        ).results
      : [];
    const rows = [...raw.results, ...recovered].map((result): BoundPathway => {
      if (resolved.release?.recommendable.has(result.pathway_id)) {
        const reviewed = bindPathway(result, resolved.release, profile);
        return references
          ? { ...reviewed, recommendation_authority: "reviewed_policy" }
          : reviewed;
      }
      return references
        ? asReference(result, resolved.provenance.as_of)
        : result;
    });
    const results = references
      ? orderTriage(
          rankRecommendations(rows, profile).map((row): BoundPathway => ({
            ...row,
            triage: classifyPathway(
              row,
              profile,
              resolved.provenance,
              resolved.release,
            ),
          })),
          profile,
          forQuestions,
        )
      : rows;
    return {
      provenance: resolved.provenance,
      warnings: references
        ? rows.some(({ reference }) => reference)
          ? ["CURRENT_ELIGIBILITY_UNVERIFIED"]
          : []
        : resolved.release
          ? []
          : baselineWarnings,
      results: results.map(withPrimarySource),
      ...(references
        ? {
            triage: summarizeTriage(
              scope as PathwayScope,
              resolved.provenance,
              results,
            ),
          }
        : {}),
      excluded: raw.excluded,
      unresolved_exclusions: raw.unresolved_exclusions,
    };
  }

  async useLatest(
    ownerSession: Session,
    access: ReplayAccess,
    ifMatch: unknown,
  ) {
    return this.store.transaction(async () => {
      if (this.config.dataMode !== "published_only")
        throw new AppError("NO_PUBLISHED_RELEASE", 409);
      const current = await this.current(ownerSession.id, ownerSession.owner);
      if (ifMatch === undefined)
        throw new AppError("PRECONDITION_REQUIRED", 428);
      if (ifMatch !== String(current.revision))
        throw new AppError("REVISION_MISMATCH", 412);
      if (await this.store.busy(current.id))
        throw new AppError("SESSION_BUSY", 409);
      const existing = await this.readPin(current.id);
      const { pin } = await this.loadRules(current, access, null);
      if (!same(existing, pin)) {
        await this.store.db
          .prepare(
            `INSERT INTO user_agent_rule_pins VALUES(?,?) ON CONFLICT(session_id)
          DO UPDATE SET body=excluded.body`,
          )
          .run(current.id, JSON.stringify(pin));
        await this.store.db
          .prepare("UPDATE turns SET stale=1 WHERE session_id=?")
          .run(current.id);
      }
      return {
        changed: !same(existing, pin),
        provenance: { ...pin, profile_revision_id: current.profileId },
        action: "continue" as const,
      };
    });
  }

  async evaluatePathways(context: BoundContext, scope: unknown) {
    return await this.store.transaction(
      async () => this.evaluate(await this.resolve(context), scope),
      "read",
    );
  }

  async assertCurrent(context: BoundContext) {
    await this.store.transaction(async () => {
      await this.resolve(context);
    }, "read");
  }

  // The caller holds the terminal result write transaction.
  async assertResultProvenance(
    sessionId: string,
    owner: string,
    access: ReplayAccess,
    provenance: RuleProvenance,
  ) {
    const session = await this.current(sessionId, owner);
    if (session.profileId !== provenance.profile_revision_id) throw stale();
    const pin = await this.readPin(session.id);
    if (!pin) throw versionConflict();
    const { pin: effective } = await this.loadRules(session, access, pin);
    if (
      !same(provenance, {
        ...effective,
        profile_revision_id: session.profileId,
      })
    )
      throw versionConflict();
  }

  async profileRequirements(context: BoundContext, scope: unknown) {
    return await this.store.transaction(async () => {
      const resolved = await this.resolve(context);
      const references = Boolean(resolved.provenance.recommendation_policy);
      const current = this.evaluate(resolved, scope, true);
      const profile = resolved.offerReplacementPending
        ? { ...resolved.session.profile }
        : resolved.session.profile;
      if (resolved.offerReplacementPending)
        for (const field of currentOfferFields) delete profile[field];
      const { employmentGoal, languageQualifications: qualifications } =
        resolved.session.profile as UserAgentProfile;
      const recordedLanguages = new Set(
        qualifications?.state === "known"
          ? qualifications.value.map(({ language }) => language)
          : [],
      );
      const alreadyReportedLanguage = (field: UserAgentFieldId) => {
        if (field === "english" || field === "studentEnglish")
          return recordedLanguages.has("en") || recordedLanguages.has("eng");
        if (field === "french")
          return recordedLanguages.has("fr") || recordedLanguages.has("fra");
        if (field === "studentGerman")
          return recordedLanguages.has("de") || recordedLanguages.has("deu");
        if (field === "studentJapanese")
          return recordedLanguages.has("ja") || recordedLanguages.has("jpn");
        return false;
      };
      const asksForWork =
        employmentGoal?.state === "known" &&
        /\b(?:work|employment|job)\b|工作|就[业業]/iu.test(
          employmentGoal.value,
        );
      const askable = (field: UserAgentFieldId, row: BoundPathway) =>
        !alreadyReportedLanguage(field) &&
        (!profile[field] || profile[field]?.state === "unknown") &&
        followUpFieldAllowed(field, profile, scope as PathwayScope, row);
      const plausible = current.results.filter((row) => {
        const { triage, reference } = row;
        return (
          triage?.category === "preparation_needed" &&
          triage.unresolved_fields.some((field) => askable(field, row)) &&
          reference?.baseline_alignment !== "baseline_conflict"
        );
      });
      const offer = asksForWork
        ? plausible.find((row) =>
            row.triage?.unresolved_fields.some(
              (field) =>
                askable(field, row) &&
                (field === "hasOffer" ||
                  field === "hkHasOffer" ||
                  field === "swedenSignedEmploymentAgreement" ||
                  field === "employmentOfferJurisdiction"),
            ),
          )
        : undefined;
      const priorities = [
        ...new Set([...(offer ? [offer] : []), ...plausible]),
      ].slice(0, 6);
      // A branch-aware preflight supplies dependencies only. No ranking,
      // recommendations, result rows or tool trace are produced at this stage.
      return {
        provenance: current.provenance,
        warnings: current.warnings,
        planning_fields: undefined as UserAgentFieldId[] | undefined,
        candidates: (references
          ? priorities
          : current.results.filter(
              (row) =>
                row.match_status !== "unmet" &&
                row.match_status !== "not_applicable",
            )
        ).map((row) => {
          const { condition_states, triage, pathway_id, module, destination } =
            row;
          return {
            pathway_id,
            module,
            destination,
            conditions: (triage?.branch_id
              ? condition_states.filter(
                  (condition) =>
                    !condition.branch_id ||
                    triage.branch_id === condition.branch_id,
                )
              : condition_states
            )
              .map((condition) =>
                triage?.unresolved_fields.includes("hkHadTtps") &&
                condition.fields.includes("hkHadTtps")
                  ? {
                      ...condition,
                      status: "unknown" as const,
                      kind: "hard" as const,
                      missing_fields: ["hkHadTtps" as const],
                    }
                  : condition,
              )
              .filter(
                ({ status, kind, missing_fields }) =>
                  status === "unknown" &&
                  kind !== "informational" &&
                  (!triage ||
                    missing_fields.some((field) =>
                      triage.unresolved_fields.includes(field),
                    )),
              )
              .map(
                ({
                  rule_id,
                  kind,
                  branch_id,
                  uncertainty_reason,
                  missing_fields,
                }) => ({
                  rule_id,
                  kind,
                  branch_id,
                  uncertainty_reason,
                  missing_fields: references
                    ? missing_fields.filter((field) => askable(field, row))
                    : missing_fields,
                }),
              ),
          };
        }),
      };
    }, "read");
  }

  private evidence(
    resolved: ResolvedContext,
    args: unknown,
    evaluated?: BoundPathway,
  ) {
    const body = requireObject(args, [
      "pathway_id",
      "rule_ids",
      "evidence_ids",
    ]);
    const id = pathwayId(body.pathway_id);
    const ruleIds = selection(body.rule_ids);
    const evidenceIds = selection(body.evidence_ids);
    const detail = this.requirePath(resolved, id);
    if (
      ruleIds?.some(
        (key) => !detail.rule_requirements.some((rule) => rule.rule_id === key),
      )
    )
      throw notFound();
    const requirements = detail.rule_requirements.filter(
      (rule) => !ruleIds || ruleIds.includes(rule.rule_id),
    );
    const release = resolved.release?.recommendable.has(id)
      ? resolved.release
      : null;
    const publicReference = Boolean(
      resolved.provenance.recommendation_policy && !release,
    );
    const evaluatedResult = resolved.provenance.recommendation_policy
      ? (evaluated ??
        this.evaluate(resolved, { modules: [detail.module], pathway_ids: [id] })
          .results[0])
      : undefined;
    const reference = publicReference
      ? (evaluatedResult?.reference ??
        referenceSummary(detail, resolved.provenance.as_of))
      : undefined;
    const rules = release
      ? requirements.map((rule) => bindRequirement(rule, release, id))
      : requirements;
    const associatedIds = new Set(rules.flatMap((rule) => rule.evidence_ids));
    const candidates = detail.source_references;
    const reviewed = release ? sourcesFor(release, id) : [];
    if (
      evidenceIds?.some(
        (key) =>
          !reviewed.some((source) => source.evidence_id === key) &&
          !candidates.some((source) => source.evidence_id === key),
      )
    )
      throw notFound();
    if (
      ruleIds &&
      evidenceIds?.some(
        (key) =>
          reviewed.some((source) => source.evidence_id === key) &&
          !associatedIds.has(key),
      )
    )
      throw notFound();
    return {
      pathway_id: id,
      provenance: resolved.provenance,
      primary_source: catalogueSource(id, release),
      upstream_date_label: detail.upstream_date_label,
      source_review_state: release ? "reviewed" : detail.source_review_state,
      reviewed_at: null,
      warnings: release
        ? []
        : publicReference
          ? ["CURRENT_ELIGIBILITY_UNVERIFIED"]
          : baselineWarnings,
      ...(resolved.provenance.recommendation_policy
        ? {
            recommendation_authority: release
              ? ("reviewed_policy" as const)
              : ("owner_authorized_reference" as const),
            ...(reference ? { reference } : {}),
            ...(evaluatedResult
              ? {
                  unmodeled_conditions: evaluatedResult.unmodeled_conditions,
                  triage: evaluatedResult.triage,
                }
              : {}),
          }
        : {}),
      rules,
      reviewed_sources: reviewed.filter(
        (source) =>
          (!ruleIds || associatedIds.has(source.evidence_id)) &&
          (!evidenceIds || evidenceIds.includes(source.evidence_id)),
      ),
      candidate_sources: candidates.filter(
        (source) => !evidenceIds || evidenceIds.includes(source.evidence_id),
      ),
    };
  }

  async getPolicyEvidence(context: BoundContext, args: unknown) {
    return await this.store.transaction(
      async () => this.evidence(await this.resolve(context), args),
      "read",
    );
  }

  async getPathwayDetails(
    context: BoundContext,
    path: string,
    branchId?: string,
  ) {
    return await this.store.transaction(async () => {
      const resolved = await this.resolve(context);
      const id = pathwayId(path);
      const detail = this.requirePath(resolved, id);
      if (
        branchId &&
        !detail.rule_requirements.some((rule) => rule.branch_id === branchId)
      )
        throw notFound();
      const evaluated = this.evaluate(resolved, {
        modules: [detail.module],
        pathway_ids: [id],
      });
      const facts =
        !resolved.release && !resolved.provenance.recommendation_policy
          ? nativeFacts(detail.native_record, detail.module)
          : null;
      return {
        result: evaluated.results[0],
        facts,
        branch: branchId
          ? (evaluated.results[0]?.branches.find(
              (branch) => branch.branch_id === branchId,
            ) ?? null)
          : null,
        evidence: this.evidence(
          resolved,
          { pathway_id: id },
          evaluated.results[0],
        ),
        provenance: resolved.provenance,
        warnings: evaluated.warnings,
      };
    }, "read");
  }

  private async verifySourceTurns(
    resolved: ResolvedContext,
    ids: string[],
    selected: PathwayId[],
  ) {
    const membership = new Set<string>();
    for (const id of ids) {
      const turn = await this.store.turn(id);
      if (!turn || turn.sessionId !== resolved.session.id) throw notFound();
      if (turn.stale || turn.profileId !== resolved.session.profileId)
        throw stale();
      const selection = turn.result?.rule_selection;
      if (
        turn.state !== "succeeded" ||
        !selection ||
        !same(selection.provenance, resolved.provenance)
      )
        throw versionConflict();
      if (!Array.isArray(selection.pathway_ids)) throw versionConflict();
      for (const pathway of selection.pathway_ids) membership.add(pathway);
    }
    if (selected.some((pathway) => !membership.has(pathway)))
      throw versionConflict();
  }

  private async compareCurrent(
    resolved: ResolvedContext,
    input: ReturnType<typeof parseComparison>,
  ) {
    if (input.source_turn_ids)
      await this.verifySourceTurns(
        resolved,
        input.source_turn_ids,
        input.pathway_ids,
      );
    // Validate the source selection above, then compute every dimension from
    // exactly the displayed paths, including the funding unit comparison.
    const visible = input.display_pathway_id
      ? [input.display_pathway_id]
      : input.pathway_ids;
    const selected = visible.map((id) => this.requirePath(resolved, id));
    const facts = new Map<PathwayId, PathwayFacts>();
    if (!resolved.release && !resolved.provenance.recommendation_policy)
      for (const pathway of selected)
        facts.set(
          pathway.pathway_id,
          nativeFacts(pathway.native_record, pathway.module),
        );
    const evaluated = this.evaluate(resolved, {
      modules: [...new Set(selected.map((pathway) => pathway.module))],
      pathway_ids: visible,
    });
    const rows = new Map(
      evaluated.results.map((pathway) => [pathway.pathway_id, pathway]),
    );
    const outcomes = visible.map((pathway) => rows.get(pathway)!);
    return {
      ...buildComparison(outcomes, input.dimensions, facts),
      provenance: resolved.provenance,
      warnings: evaluated.warnings,
      recommendation_state: outcomes.some(({ reference }) => reference)
        ? ("owner_authorized_reference" as const)
        : resolved.release
          ? ("reviewed_rule_scope" as const)
          : ("not_approved" as const),
    };
  }

  async comparePathways(context: BoundContext, input: unknown) {
    const request = parseComparison({
      ...requireObject(input, ["pathway_ids", "dimensions", "source_turn_ids"]),
      profile_revision_id: context.profile_revision_id,
    });
    return await this.store.transaction(
      async () =>
        await this.compareCurrent(await this.resolve(context), request),
      "read",
    );
  }

  async createComparison(
    ownerSession: Session,
    access: ReplayAccess,
    body: unknown,
    ifMatch: unknown,
    idempotencyKey: unknown,
  ) {
    const input = parseComparison(body);
    validate(
      typeof idempotencyKey === "string" &&
        idempotencyKey.length >= 8 &&
        idempotencyKey.length <= 128,
    );
    const keyHash = hash(idempotencyKey);
    const requestHash = hash(canonicalJson(input));
    return await this.store.transaction(async () => {
      const session = await this.current(ownerSession.id, ownerSession.owner);
      if (ifMatch === undefined)
        throw new AppError("PRECONDITION_REQUIRED", 428);
      if (ifMatch !== String(session.revision))
        throw new AppError("REVISION_MISMATCH", 412);
      if (input.profile_revision_id !== session.profileId) throw stale();
      const resolved = await this.resolve(
        await this.bindCurrent(session, access),
      );
      const existing = (await this.store.db
        .prepare(
          "SELECT * FROM user_agent_comparisons WHERE session_id=? AND key_hash=?",
        )
        .get(session.id, keyHash)) as ComparisonRow | undefined;
      if (existing) {
        if (existing.request_hash !== requestHash)
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        const data: ComparisonData = JSON.parse(existing.body);
        if (!same(data.provenance, resolved.provenance))
          throw versionConflict();
        return { data: { ...data, columns: data.columns.map(withPrimarySource) }, replayed: true };
      }
      const data: ComparisonData = {
        ...(await this.compareCurrent(resolved, input)),
        run_id: id(),
        created_at: new Date(this.now()).toISOString(),
      };
      await this.store.db
        .prepare("INSERT INTO user_agent_comparisons VALUES (?,?,?,?,?,?)")
        .run(
          data.run_id,
          session.id,
          session.profileId,
          keyHash,
          requestHash,
          JSON.stringify(data),
        );
      return { data, replayed: false };
    });
  }

  async recordExperimentActivity(
    ownerSession: Session,
    access: ReplayAccess,
    input: ExperimentActivity,
    ifMatch: unknown,
  ) {
    return await this.store.transaction(async () => {
      const session = await this.current(ownerSession.id, ownerSession.owner);
      if (ifMatch === undefined)
        throw new AppError("PRECONDITION_REQUIRED", 428);
      if (ifMatch !== String(session.revision))
        throw new AppError("REVISION_MISMATCH", 412);
      const task = await this.store.experiments.task(session.id);
      const ineligible = () =>
        new AppError("EXPERIMENT_RESULT_NOT_ELIGIBLE", 409);
      if (!task) throw ineligible();
      const target =
        input.event_type === "task_completed"
          ? input.target
          : input.event_type === "comparison_shown"
            ? "comparison"
            : "recommendations";
      if (
        task.completed_at !== null &&
        task.completed_run_id === input.run_id &&
        task.completed_target === target &&
        input.event_type === "task_completed"
      )
        return {
          task_id: task.id,
          completed_at: new Date(task.completed_at).toISOString(),
        };
      const latest = (await this.store.db
        .prepare(
          `
        SELECT id, state, created_at FROM turns WHERE session_id=? ORDER BY rowid DESC LIMIT 1
      `,
        )
        .get(session.id)) as
        { id: string; state: string; created_at: number } | undefined;
      let provenance: RuleProvenance;
      let shown: DisplayedPathway[];
      if (target === "recommendations") {
        const turn = await this.store.turn(input.run_id);
        if (!turn || turn.sessionId !== session.id) throw notFound();
        const result = turn.result;
        if (turn.stale || turn.profileId !== session.profileId) throw stale();
        if (
          latest?.id !== turn.id ||
          turn.state !== "succeeded" ||
          turn.createdAt < task.started_at ||
          !result?.provenance ||
          result.schema_version !== "user-agent-result-1" ||
          !result.rule_selection ||
          !Array.isArray(result.results) ||
          !(
            result.kind === "no_match" ||
            ([
              "results",
              "conditional_results",
              "insufficient_information",
            ].includes(result.kind) &&
              result.results.length)
          )
        )
          throw ineligible();
        provenance = result.provenance;
        const items: BoundPathway[] = result.results;
        if (input.event_type === "recommendations_shown") {
          if (
            (!input.pathway_ids.length && result.kind !== "no_match") ||
            input.pathway_ids.some(
              (id) => !items.some((item) => item.pathway_id === id),
            )
          )
            throw ineligible();
          const ids = new Set(input.pathway_ids);
          shown = items
            .filter((item) => ids.has(item.pathway_id))
            .map((item) => ({
              pathway_id: item.pathway_id,
              source_traceability: item.source_review_state,
            }));
        } else shown = [];
      } else {
        const row = (await this.store.db
          .prepare(
            `
          SELECT * FROM user_agent_comparisons WHERE id=? AND session_id=?
        `,
          )
          .get(input.run_id, session.id)) as ComparisonRow | undefined;
        if (!row) throw notFound();
        if (row.profile_id !== session.profileId) throw stale();
        const data: ComparisonData = JSON.parse(row.body);
        if (
          Date.parse(data.created_at) < task.started_at ||
          (latest &&
            (latest.state !== "succeeded" ||
              Date.parse(data.created_at) < latest.created_at))
        )
          throw ineligible();
        provenance = data.provenance;
        shown = data.columns.map((item) => ({
          pathway_id: item.pathway_id,
          source_traceability: item.source_review_state,
        }));
      }
      const pin = await this.readPin(session.id);
      if (!pin) throw versionConflict();
      const { pin: effective } = await this.loadRules(session, access, pin);
      if (
        !same(provenance, {
          ...effective,
          profile_revision_id: session.profileId,
        })
      )
        throw versionConflict();
      if (task.completed_at !== null)
        return {
          task_id: task.id,
          completed_at: new Date(task.completed_at).toISOString(),
        };
      const display = {
        target,
        run_id: input.run_id,
        provenance,
        pathways: shown,
      };
      if (input.event_type === "task_completed")
        return await this.store.experiments.complete(
          task,
          display,
          input.client_monotonic_ms,
        );
      await this.store.experiments.shown(
        task,
        display,
        input.client_monotonic_ms,
      );
      return { task_id: task.id, completed_at: null };
    });
  }

  async getComparison(owner: string, runId: string, access: ReplayAccess) {
    return await this.store.transaction(async () => {
      const row = (await this.store.db
        .prepare("SELECT * FROM user_agent_comparisons WHERE id=?")
        .get(runId)) as ComparisonRow | undefined;
      if (!row) throw notFound();
      const session = await this.current(row.session_id, owner);
      const data: ComparisonData = JSON.parse(row.body);
      if (row.profile_id !== session.profileId) throw stale();
      const pin = await this.readPin(session.id);
      if (!pin) throw versionConflict();
      const { pin: effective } = await this.loadRules(session, access, pin);
      if (
        !same(data.provenance, {
          ...effective,
          profile_revision_id: session.profileId,
        })
      )
        throw versionConflict();
      return { ...data, columns: data.columns.map(withPrimarySource) };
    }, "read");
  }
}
