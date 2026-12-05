import { AppError } from "../../shared/types.js";
import {
  assertOverlay,
  originalOverlayValue,
  overlayDigest,
  ruleHash,
  sameValue,
  validOverlayValue,
  type MainOverlay,
} from "../adapters/main-overlay.js";
import {
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
} from "../adapters/module-adapters.js";
import {
  overlayCompatibility,
  sha256,
  utcDate,
  validatePublishedPackage,
  type CoverageItem,
  type OverlayBundle,
  type PathwayContract,
  type PublishedRuleSet,
  type ReviewedEvidence,
} from "../rules/release-reader.js";
import { buildComparison } from "../rules/comparison.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import { courseProfiles } from "./fixtures.js";
import {
  evidenceLocation,
  overlayKey,
  type EvidenceLocator,
  type PolicyChange,
} from "./semantic.js";
import type { Snapshot } from "./snapshots.js";
import { sourceById } from "./intake.js";

export type RuleEvidence = { rule_id: string; locators: EvidenceLocator[] };
const incomplete = () => new AppError("POLICY_EVIDENCE_INCOMPLETE", 422);
const catalogue = listBaselinePathways({ modules: ["main", "student", "hk"] });
const requiredRules = (pathway: PathwayId) =>
  getBaselinePathwayDetails(pathway).rule_requirements.filter(
    ({ kind }) => kind !== "informational",
  );
export const destinationOf = (id: PathwayId) =>
  getBaselinePathwayDetails(id).destination;
export const keyPath = (id: string) =>
  id.slice(0, id.indexOf("/")) as PathwayId;
const modeledNotes: Partial<Record<PathwayId, string>> = {
  "main:se-work":
    "This condition uses the applicant's confirmation that both parties signed the employment agreement for work in Sweden. HuaRun has not inspected the document. Passport, employment terms, salary, insurance and occupation-specific exceptions still need verification.",
  "main:sg-whp":
    "Recognized institution, full-time study, residence and citizenship conditions outside the modeled fields still require official verification.",
  "hk:ttps-a":
    "Category A considers taxable employment or business income of at least HKD 2.5 million, or its equivalent, in the year immediately before applying. Personal investment income and available savings do not establish that income. HuaRun does not verify documents, the applicable period or other admission requirements.",
  "hk:asmtp":
    "One modeled condition is checked: a confirmed Hong Kong employer offer for the ordinary ASMTP route. Mainland resident status, the genuineness and relevance of the job, qualifications or experience, local recruitment, market remuneration and other immigration criteria require official verification. The Technical Professionals Stream is separate.",
  "main:mt-singlepermit":
    "The offer and Jobsplus answers are self-reported. Verify company and employer details with Identità and Jobsplus. The actual contract, filing route, work or residence permission, labour-market procedure, exemptions, documents and other permit requirements remain unverified.",
};
export const modeledNote = (id: PathwayId) =>
  modeledNotes[id] ??
  (id === "main:hk-ttps" || id === "hk:ttps-b" || id === "hk:ttps-c"
    ? "Official eligible-university lists and any unstated residence, documentation and timing conditions require separate verification."
    : undefined);

export function evidenceEntry(
  pathway: PathwayId,
  locator: EvidenceLocator,
  source: Snapshot,
  reviewedAt: string | null,
): ReviewedEvidence {
  const location = evidenceLocation(locator, source);
  return {
    evidence_id:
      "e-" + sha256(JSON.stringify([pathway, location])).slice(0, 40),
    pathway_id: pathway,
    title_original: source.source_title ?? sourceById(source.source_id).title,
    url: source.url,
    source_language: source.language,
    snapshot_id: source.snapshot_id,
    snapshot_sha256: source.text_sha256,
    selector: `${location.paragraph_id}:${location.start}-${location.end}`,
    baseline_candidate_id: null,
    retrieved_at: source.retrieved_at,
    published_at: source.published_at,
    effective_on: source.effective_on,
    reviewed_at: reviewedAt,
    source_kind: source.kind,
    excerpt: locator.excerpt,
  };
}

export function buildCoverage(
  pathways: PathwayId[],
  bindings: ReadonlyMap<string, readonly string[]>,
): CoverageItem[] {
  const enabled = new Set(pathways);
  return catalogue.map(({ pathway_id }) => ({
    pathway_id,
    status: enabled.has(pathway_id) ? "recommendable" : "catalogue_only",
    bindings: enabled.has(pathway_id)
      ? requiredRules(pathway_id).map(({ rule_id }) => {
          const ids = bindings.get(rule_id);
          if (!ids?.length) throw incomplete();
          return { rule_id, evidence_ids: [...ids] };
        })
      : [],
  }));
}

export function makeOverlay(
  change: PolicyChange,
  bindings: string[],
  parent: PublishedRuleSet,
  summary: string,
): MainOverlay {
  const pathway_id = keyPath(change.rule_id);
  const key = overlayKey(change.rule_id);
  if (
    !key ||
    !pathway_id.startsWith("main:") ||
    !validOverlayValue(key, change.before) ||
    !validOverlayValue(key, change.after)
  )
    throw new AppError("POLICY_INVALID_OVERLAY", 422);
  const base_value = originalOverlayValue(pathway_id, key);
  const expected =
    parent.overlays.find(({ rule_id }) => rule_id === change.rule_id)?.value ??
    base_value;
  if (base_value === null || !sameValue(expected, change.before))
    throw new AppError("VERSION_CONFLICT", 409);
  const proposal: MainOverlay = {
    rule_id: change.rule_id,
    pathway_id: pathway_id as `main:${string}`,
    key,
    unit: key === "age" ? "years" : "USD_available",
    base_value,
    base_hash: ruleHash(change.rule_id, base_value),
    parent_value: change.before,
    parent_hash: ruleHash(change.rule_id, change.before),
    value: change.after,
    evidence_ids: bindings,
    reason: summary,
  };
  assertOverlay(proposal);
  return proposal;
}

export function createBundle(
  namespace: RuleNamespace,
  id: string,
  pathways: PathwayId[],
  bind: ReadonlyMap<string, readonly string[]>,
  overlays: readonly MainOverlay[],
  evidence: Iterable<ReviewedEvidence>,
  now: number,
  contracts: readonly PathwayContract[] = [],
): OverlayBundle {
  const coverage = buildCoverage(pathways, bind);
  const used = new Set(
    coverage.flatMap(({ bindings }) =>
      bindings.flatMap(({ evidence_ids }) => evidence_ids),
    ),
  );
  const sorted = [...overlays].sort((a, b) =>
    a.rule_id.localeCompare(b.rule_id),
  );
  const start = utcDate(now);
  const published = new Date(now).toISOString();
  return {
    schema_version: "huarun-rule-bundle-2",
    compatibility: overlayCompatibility,
    namespace,
    release_id: id,
    test_only: false,
    coverage,
    overlays: sorted,
    overlay_sha256: overlayDigest(sorted),
    published_at: published,
    as_of_from: start,
    as_of_through: utcDate(now + 365 * 86_400_000),
    evidence: [...evidence].filter(({ evidence_id }) => used.has(evidence_id)),
    ...(contracts.length ? { pathway_contracts: [...contracts] } : {}),
  };
}
export function verifyBundle(bundle: OverlayBundle, now: number) {
  const body = JSON.stringify(bundle),
    hash = sha256(body);
  const parsed = validatePublishedPackage(
    body,
    bundle.release_id,
    hash,
    utcDate(now),
    now,
    bundle.namespace,
  );
  return { body, hash, parsed };
}

export function validateBehavior(
  candidate: OverlayBundle,
  parent: PublishedRuleSet | null,
  changes: PolicyChange[],
) {
  const checks: Array<{ id: string; passed: boolean }> = [];
  const run = (check: string, passed: boolean) => {
    checks.push({ id: check, passed });
  };
  const scope = (path: PathwayId) => ({
    modules: [path.split(":")[0]],
    pathway_ids: [path],
  });
  const prior = parent?.overlays ?? [];
  for (const change of changes) {
    const overlay = candidate.overlays.find(
      ({ rule_id }) => rule_id === change.rule_id,
    );
    if (!overlay) {
      run(`overlay:${change.rule_id}`, false);
      continue;
    }
    const path = overlay.pathway_id;
    const boundaries =
      overlay.key === "age"
        ? [
            ...new Set([
              ...(overlay.value as number[]),
              ...(overlay.parent_value as number[]),
            ]),
          ]
            .flatMap((n) => [n - 1, n, n + 1])
            .filter((n) => Number.isSafeInteger(n) && n >= 0)
        : [
            ...new Set([Number(overlay.value), Number(overlay.parent_value)]),
          ].flatMap((n) => [n - 1, n, n + 1]);
    const expected = (value: unknown, n: number) =>
      Array.isArray(value)
        ? n >= value[0] && n <= value[1]
        : n >= Number(value);
    let changed = false;
    for (const n of boundaries) {
      const profile =
        overlay.key === "age"
          ? { ...courseProfiles.target, age: { state: "known", value: n } }
          : {
              ...courseProfiles.target,
              funds: {
                state: "known",
                value: { currency: "USD", amount: n, period: "available" },
              },
            };
      const [old] = evaluateBaselinePathways(
        scope(path),
        profile,
        prior,
      ).results;
      const [next] = evaluateBaselinePathways(
        scope(path),
        profile,
        candidate.overlays,
      ).results;
      const oldRule = old?.condition_states.find(
        ({ rule_id }) => rule_id === overlay.rule_id,
      );
      const nextRule = next?.condition_states.find(
        ({ rule_id }) => rule_id === overlay.rule_id,
      );
      changed ||= oldRule?.status !== nextRule?.status;
      run(
        `boundary:${overlay.rule_id}:${n}`,
        oldRule?.status ===
          (expected(overlay.parent_value, n) ? "met" : "unmet") &&
          nextRule?.status === (expected(overlay.value, n) ? "met" : "unmet"),
      );
      const comparison = buildComparison([next], undefined, new Map());
      const compared = comparison.rows
        .flatMap(({ values }) => values)
        .flatMap(({ conditions }) => conditions)
        .find(({ rule_id }) => rule_id === overlay.rule_id);
      const described = getBaselinePathwayDetails(
        path,
        candidate.overlays,
      ).rule_requirements.find(({ rule_id }) => rule_id === overlay.rule_id);
      run(
        `details-comparison:${overlay.rule_id}:${n}`,
        compared?.status === nextRule?.status &&
          sameValue(described?.native_value, overlay.value),
      );
    }
    run(`changed:${overlay.rule_id}`, changed);
    if (
      path === "main:sg-whp" &&
      overlay.key === "age" &&
      candidate.namespace === "demo"
    ) {
      const [previous] = evaluateBaselinePathways(
        scope(path),
        courseProfiles.control,
        prior,
      ).results;
      const [next] = evaluateBaselinePathways(
        scope(path),
        courseProfiles.control,
        candidate.overlays,
      ).results;
      run(
        "synthetic-age-24-control",
        previous.match_status === "matched" && next.match_status === "matched",
      );
    }
  }
  const controls = ["main:nz-whv", "student:ca-coop", "hk:ttps-a"] as const;
  for (const id of controls) {
    if (changes.some(({ rule_id }) => keyPath(rule_id) === id)) continue;
    run(
      `unchanged:${id}`,
      sameValue(
        evaluateBaselinePathways(scope(id), courseProfiles.target, prior)
          .results,
        evaluateBaselinePathways(
          scope(id),
          courseProfiles.target,
          candidate.overlays,
        ).results,
      ),
    );
  }
  run("coverage-190", candidate.coverage.length === 190);
  return checks;
}
