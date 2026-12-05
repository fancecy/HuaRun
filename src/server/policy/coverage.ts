import { AppError } from "../../shared/types.js";
import {
  maltaEvidenceUrl,
  maltaOfferContract,
  maltaOfferRule,
  maltaOfferSourceLocator,
  maltaPathwayId,
  provesMaltaOfferExcerpt,
} from "../../shared/malta-offer.js";
import {
  baselineRuleIdentity,
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
  type RuleRequirement,
} from "../adapters/module-adapters.js";
import { sha256 } from "../rules/release-reader.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import {
  registrationHash,
  type PolicyIntake,
  type Registration,
} from "./intake.js";
import { evidenceEntry, type RuleEvidence } from "./packages.js";
import {
  containsInstruction,
  evidenceLocation,
  overlayKey,
  type EvidenceLocator,
} from "./semantic.js";
import { provesOverlay } from "./affirmative-evidence.js";
import type { Snapshot } from "./snapshots.js";
import type { PolicyStorage } from "./storage.js";
import { coverageManifestHash } from "./coverage-identity.js";

export { coverageManifestHash };
const catalogue = listBaselinePathways({ modules: ["main", "student", "hk"] });
const inventory = catalogue.map(({ pathway_id, evaluation_state }) => ({
  pathway_id,
  evaluation_state,
  rules: getBaselinePathwayDetails(pathway_id).rule_requirements,
}));
const descriptorHash = sha256(canonicalJson(inventory));

export const coverageIdentity = {
  ...baselineRuleIdentity,
  descriptor_sha256: descriptorHash,
};
export type CoverageIdentity = typeof coverageIdentity;
export type CoverageTarget = {
  pathway_id: PathwayId;
  disposition: "add" | "catalogue_only" | "requires_code_change";
  reason: string;
  bindings: RuleEvidence[];
};
export type CoverageAssessment = {
  pathway_id: PathwayId;
  blockers: string[];
};

export const asmtpOfferRule = "hk:asmtp/branch.eligibility/check.hasOffer";
const asmtpSource = "https://www.immd.gov.hk/eng/services/visas/ASMTP.html";
const asmtpScope = "mainland_chinese_residents";
const asmtpOffer = "the applicant has a confirmed offer of employment";
const normalize = (text: string) =>
  text.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase();
const asmtpAudience =
  /(?:^|[\r\n]|\. )\s*chinese residents of the mainland(?:\s*(?:\(\s*note\s*1\s*\)|note\s*1))?\s+who possess\b[^.\n]{1,300}\bmay apply to come to work under the asmtp\./i;
const asmtpOfferClause =
  /^(?:\d+[.)] )?the applicant has a confirmed offer of employment and is employed in a job relevant to [a-z]+ academic qualifications or work experience that cannot be readily taken up by the local work force(?:[.;](?: and)?)?$/i;

function contract(rule: RuleRequirement) {
  if (rule.rule_id === asmtpOfferRule) return "asmtp_confirmed_hong_kong_offer";
  if (rule.rule_id === maltaOfferRule) return maltaOfferContract;
  return overlayKey(rule.rule_id) ?? null;
}

function provesCoverage(
  rule: RuleRequirement,
  row: ReturnType<typeof getBaselinePathwayDetails>,
  locator: EvidenceLocator,
  snapshot: Snapshot,
  registration: Registration,
) {
  const scope = registration.added_source?.scope;
  if (
    snapshot.kind !== "real_current" ||
    snapshot.language.split("-")[0] !== "en" ||
    scope?.authority !== "government" ||
    containsInstruction(snapshot.text) ||
    snapshot.text.indexOf(locator.excerpt) !==
      snapshot.text.lastIndexOf(locator.excerpt)
  )
    return false;
  if (rule.rule_id === asmtpOfferRule) {
    return (
      snapshot.url === asmtpSource &&
      scope.jurisdiction === "HK" &&
      scope.applicability === asmtpScope &&
      asmtpAudience.test(snapshot.text) &&
      (normalize(locator.excerpt) === asmtpOffer ||
        asmtpOfferClause.test(normalize(locator.excerpt))) &&
      asmtpOfferClause.test(
        normalize(
          snapshot.paragraphs.find(({ id }) => id === locator.paragraph_id)
            ?.text ?? "",
        ),
      )
    );
  }
  if (rule.rule_id === maltaOfferRule) {
    return (
      row.pathway_id === maltaPathwayId &&
      snapshot.url === maltaEvidenceUrl &&
      scope.jurisdiction === "MT" &&
      scope.applicability === maltaOfferSourceLocator &&
      provesMaltaOfferExcerpt(locator.excerpt) &&
      provesMaltaOfferExcerpt(
        snapshot.paragraphs.find(({ id }) => id === locator.paragraph_id)
          ?.text ?? "",
      )
    );
  }
  const key = overlayKey(rule.rule_id);
  return Boolean(
    key &&
    scope.applicability === "all_applicants" &&
    normalize(scope.jurisdiction) === normalize(row.destination_label) &&
    snapshot.paragraphs.some(
      (paragraph) => normalize(paragraph.text) === normalize(row.title),
    ) &&
    provesOverlay(key, rule.native_value, [locator.excerpt], snapshot.text),
  );
}

export function coverageInventory(recommendable: ReadonlySet<PathwayId>) {
  return catalogue.map((row, i) => {
    const rules = inventory[i].rules.filter(
      ({ kind }) => kind !== "informational",
    );
    const contracts = [...new Set(rules.map(contract))];
    return {
      pathway_id: row.pathway_id,
      title: row.title,
      module: row.module,
      type: row.type,
      destination: row.destination_label,
      opportunity_kind: row.opportunity_kind,
      evaluation_state: row.evaluation_state,
      recommendable: recommendable.has(row.pathway_id),
      release_contracts:
        contracts.length && !contracts.includes(null) ? contracts : [],
      rules,
    };
  });
}

export class CoverageReview {
  constructor(
    private readonly data: PolicyStorage,
    private readonly intake: PolicyIntake,
  ) {}

  async inspect(
    targets: readonly CoverageTarget[],
    reviewedAt: string | null = null,
  ) {
    if (descriptorHash !== coverageManifestHash)
      throw new AppError("VERSION_CONFLICT", 409);
    const sources = new Map<string, string>();
    const evidence = new Map<string, ReturnType<typeof evidenceEntry>>();
    const bindings = new Map<string, string[]>();
    const assessments: CoverageAssessment[] = [];

    for (const target of targets) {
      const { pathway_id } = target;
      const row = getBaselinePathwayDetails(pathway_id);
      const required = row.rule_requirements.filter(
        ({ kind }) => kind !== "informational",
      );
      const targetIds = target.bindings.map(({ rule_id }) => rule_id);
      const blockers = new Set<string>();
      if (target.disposition !== "add") blockers.add(target.disposition);
      if (row.evaluation_state !== "integrated" || !required.length)
        blockers.add("no_executable_native_requirements");
      if (required.some((rule) => !contract(rule)))
        blockers.add("unsupported_modeled_assertions");
      if (pathway_id === "student:nl-aupair")
        blockers.add("native_age_18_to_30_conflicts_with_reviewed_scope");
      if (pathway_id === "hk:iang")
        blockers.add(
          "native_one_year_graduation_band_conflicts_with_reviewed_scope",
        );
      if (row.opportunity_kind === "platform")
        blockers.add("operator_terms_do_not_establish_immigration_eligibility");
      if (
        new Set(targetIds).size !== targetIds.length ||
        targetIds.some(
          (id) => !required.some(({ rule_id }) => rule_id === id),
        ) ||
        (target.disposition === "add" && targetIds.length !== required.length)
      )
        blockers.add("modeled_rule_bindings_incomplete");

      for (const binding of target.bindings) {
        const ids = new Set<string>();
        for (const locator of binding.locators) {
          const snapshot = await this.data.read<Snapshot>(
            "genuine",
            "snapshot",
            locator.snapshot_id,
          );
          if (
            !snapshot ||
            snapshot.namespace !== "genuine" ||
            snapshot.kind === "synthetic" ||
            sha256(snapshot.text) !== snapshot.text_sha256
          ) {
            blockers.add("snapshot_missing_or_untrusted");
            continue;
          }
          const registration = await this.intake.registration(
            snapshot.source_id,
          );
          if (registration)
            sources.set(snapshot.source_id, registrationHash(registration));
          if (
            !registration ||
            !registration.rule_ids.includes(binding.rule_id) ||
            snapshot.url !== registration.url ||
            (registration.added_source &&
              snapshot.registration_sha256 !== registrationHash(registration))
          ) {
            blockers.add("snapshot_registration_or_rule_mismatch");
            continue;
          }
          try {
            evidenceLocation(locator, snapshot);
          } catch {
            blockers.add("excerpt_not_found_in_snapshot");
            continue;
          }
          const rule = required.find(
            (rule) => rule.rule_id === binding.rule_id,
          );
          if (
            target.disposition === "add" &&
            (!rule ||
              !provesCoverage(rule, row, locator, snapshot, registration))
          ) {
            blockers.add("source_does_not_prove_modeled_assertion");
            continue;
          }
          const item = evidenceEntry(pathway_id, locator, snapshot, reviewedAt);
          evidence.set(item.evidence_id, item);
          ids.add(item.evidence_id);
        }
        bindings.set(binding.rule_id, [...ids]);
      }
      assessments.push({ pathway_id, blockers: [...blockers].sort() });
    }

    return {
      assessments,
      bindings,
      evidence,
      registration_hash: sha256(canonicalJson([...sources.entries()].sort())),
      evidence_hash: sha256(
        canonicalJson(
          [...evidence.values()].map(
            ({ reviewed_at: _reviewed, ...item }) => item,
          ),
        ),
      ),
    };
  }
}
