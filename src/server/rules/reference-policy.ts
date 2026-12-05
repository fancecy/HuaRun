import type { UserAgentProfile } from "../../shared/user-agent-profile.js";
import {
  baselineRuleIdentity,
  listBaselinePathways,
  type PathwayId,
} from "../adapters/module-adapters.js";
import { coverageManifestHash } from "../policy/coverage-identity.js";
import { sha256 } from "./release-reader.js";
import { canonicalJson } from "./replay-fixtures.js";
import type { BoundPathway } from "./rule-types.js";
import research from "./reference-findings.json" with { type: "json" };

type AvailabilityNotice = {
  status: string;
  scope: string;
  observed_on: string;
  effective_on: string | null;
  ends_on: string | null;
  source_url: string;
  historical_reference: boolean;
};
const observed_on = research.audit_date;
const chinaWhv = {
  status: "Closed when checked",
  scope:
    "China Working Holiday Visa for eligible PRC passport holders at the observed intake. Recheck the next opening.",
  observed_on,
  effective_on: null,
  ends_on: null,
  source_url:
    "https://www.immigration.govt.nz/visas/china-working-holiday-visa/",
  historical_reference: true,
};
const australiaBallot = {
  status: "New ballot registrations closed when checked",
  scope:
    "China passport holders registering for the 2026–27 first subclass 462 ballot. This status does not establish whether selected individuals or other passport holders can apply.",
  observed_on,
  effective_on: null,
  ends_on: null,
  source_url:
    "https://immi.homeaffairs.gov.au/what-we-do/whm-program/latest-news/new-work-and-holiday-subclass-462-visa-pre-application-process?hl=zh-CN",
  historical_reference: false,
};
const availabilityNotices: Partial<Record<PathwayId, AvailabilityNotice[]>> = {
  "main:dk-establishment": [
    {
      status: "New applications discontinued",
      scope:
        "First applications for the Establishment Card. Extensions for existing holders have a separate procedure.",
      observed_on,
      effective_on: "2023-04-01",
      ends_on: null,
      source_url:
        "https://nyidanmark.dk/en-GB/News-Front-Page/2023/03/L46-news-2",
      historical_reference: true,
    },
  ],
  "main:ca-peq": [
    {
      status: "Intake ended; next opening unconfirmed",
      scope:
        "New Québec Experience Program submissions. Processing previously filed applications is separate.",
      observed_on,
      effective_on: "2026-10-31",
      ends_on: null,
      source_url:
        "https://www.quebec.ca/immigration/permanente/travailleurs-qualifies/programme-experience-quebecoise",
      historical_reference: true,
    },
  ],
  "main:ca-suv": [
    {
      status: "New applications paused when checked",
      scope:
        "Canada Start-up Visa new applications after the June 2026 exception for eligible existing commitment certificate holders.",
      observed_on,
      effective_on: null,
      ends_on: null,
      source_url:
        "https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/start-visa.html",
      historical_reference: true,
    },
  ],
  "main:nz-whv": [chinaWhv],
  "student:nz-whv": [chinaWhv],
  "main:au-whv462": [australiaBallot],
  "student:au-whv-462": [australiaBallot],
};

const visitorNextSteps = {
  historical:
    "Check the issuer’s latest notice for reopening or an alternative route before applying.",
  exploratory:
    "Check the official entry and stay requirements for your passport and intended activity.",
  education:
    "Confirm the institution, course and enrollment requirements. Check the destination’s current student visa rules separately.",
  training:
    "Check the training provider’s entry requirements and whether you need a training contract or local permission to work.",
  platform:
    "Check the host’s terms and the destination’s legal rules for the specific activity before making arrangements.",
  placement:
    "Confirm the employer or host and placement terms. Check the destination’s entry and work rules for that role.",
  nomad:
    "Check whether your work arrangement and income documents fit the issuing authority’s current remote-work rules.",
  invest:
    "Check the issuing authority’s current requirements for the investment or business activity you are considering.",
  visa: "Check the issuing authority’s current application dates and what documents you would need for this route.",
};

type Finding = { finding: string; sources: string[] };
const findings: Readonly<Partial<Record<PathwayId, Finding>>> =
  research.findings;
const pathways = listBaselinePathways({ modules: ["main", "student", "hk"] });
const ids = pathways.map(({ pathway_id }) => pathway_id);
if (
  ids.length !== 190 ||
  new Set(ids).size !== 190 ||
  Object.keys(findings).length !== 188 ||
  ids.some((id) => !findings[id] && id !== "main:se-work" && id !== "hk:ttps-a")
)
  throw new Error("REFERENCE_INVENTORY_MISMATCH");
const version = "owner-catalogue-reference-1";
export const recommendationPolicy = Object.freeze({
  version,
  sha256: sha256(
    canonicalJson({
      version,
      baselineRuleIdentity,
      descriptor_sha256: coverageManifestHash,
      pathways: ids,
      research,
      availabilityNotices,
      visitorNextSteps,
    }),
  ),
});

export type ReferenceRecommendation = {
  state:
    "baseline_reference" | "exploratory_reference" | "historical_reference";
  availability: "unknown" | "scoped_closed";
  findings: string[];
  next_steps: string[];
  closures: Omit<AvailabilityNotice, "historical_reference">[];
  research_sources: string[];
  assessed_on?: string;
  baseline_alignment:
    | "some_factors_match"
    | "needs_information"
    | "baseline_conflict"
    | "not_evaluated";
};

export function referenceSummary(
  row: Pick<
    BoundPathway,
    "pathway_id" | "evaluation_state" | "opportunity_kind" | "type"
  > &
    Partial<Pick<BoundPathway, "condition_states">>,
  asOf: string,
): ReferenceRecommendation {
  const findingsForPath = findings[row.pathway_id];
  const notices = (availabilityNotices[row.pathway_id] ?? []).filter(
    (notice) =>
      notice.observed_on <= asOf &&
      (notice.effective_on ?? notice.observed_on) <= asOf &&
      (!notice.ends_on || asOf <= notice.ends_on),
  );
  const historical = notices.some(
    ({ historical_reference }) => historical_reference,
  );
  const exploratory = row.evaluation_state === "not_evaluated";
  const hardConflict = row.condition_states?.some(
    ({ kind, status }) => kind === "hard" && status === "unmet",
  );
  const aligned = row.condition_states?.some(
    ({ kind, status }) => kind !== "informational" && status === "met",
  );
  const opportunity = row.opportunity_kind;
  const action = historical
    ? "historical"
    : exploratory
      ? "exploratory"
      : opportunity === "education" ||
          opportunity === "training" ||
          opportunity === "platform"
        ? opportunity
        : ["internship", "aupair", "employment"].includes(opportunity)
          ? "placement"
          : row.type === "nomad" || row.type === "invest"
            ? row.type
            : "visa";
  return {
    state: historical
      ? "historical_reference"
      : exploratory
        ? "exploratory_reference"
        : "baseline_reference",
    availability: notices.length ? "scoped_closed" : "unknown",
    findings:
      findingsForPath && research.audit_date <= asOf
        ? [findingsForPath.finding]
        : [],
    next_steps: [visitorNextSteps[action]],
    closures: notices.map(
      ({ historical_reference: _historic, ...notice }) => notice,
    ),
    research_sources:
      findingsForPath && research.audit_date <= asOf
        ? findingsForPath.sources
        : [],
    ...(research.audit_date <= asOf
      ? { assessed_on: research.audit_date }
      : {}),
    baseline_alignment: exploratory
      ? "not_evaluated"
      : hardConflict
        ? "baseline_conflict"
        : aligned
          ? "some_factors_match"
          : "needs_information",
  };
}

export function asReference(row: BoundPathway, asOf: string): BoundPathway {
  // The baseline can consume a worldwide offer flag. It cannot establish the location of that offer.
  const maskUnscopedOffer = (
    condition: (typeof row.condition_states)[number],
  ): typeof condition =>
    condition.status === "met" && condition.fields.includes("hasOffer")
      ? { ...condition, status: "unknown", text_original: null }
      : condition;
  const unknownOffer = row.condition_states.some(
    (condition) => maskUnscopedOffer(condition) !== condition,
  );
  const condition_states = row.condition_states.map(maskUnscopedOffer);
  row = {
    ...row,
    condition_states,
    native_status: null,
    native_score: null,
    branches: row.branches.map((branch) => ({
      ...branch,
      native_passed: null,
      conditions: branch.conditions.map(maskUnscopedOffer),
    })),
    unmodeled_conditions: unknownOffer
      ? [
          ...row.unmodeled_conditions,
          "A reported job offer does not establish that the employer or agreement is valid for this destination.",
        ]
      : row.unmodeled_conditions,
  };
  const reference = referenceSummary(row, asOf);
  return {
    ...row,
    recommendation_authority: "owner_authorized_reference",
    recommendation_state: "owner_authorized_reference",
    match_status:
      reference.state !== "baseline_reference"
        ? "not_applicable"
        : reference.baseline_alignment === "some_factors_match"
          ? "conditional"
          : "insufficient_information",
    reference,
  };
}

export function rankRecommendations(
  rows: BoundPathway[],
  profile: UserAgentProfile,
) {
  const goals =
    profile.goals?.state === "known" && Array.isArray(profile.goals.value)
      ? profile.goals.value
      : [];
  const studentGoals =
    profile.studentGoals?.state === "known" ? profile.studentGoals.value : [];
  const personalGoal =
    profile.employmentGoal?.state === "known"
      ? profile.employmentGoal.value.toLowerCase()
      : "";
  const goalAffinity = (row: BoundPathway) => {
    if (
      (goals.includes("study") ||
        studentGoals.includes("skill") ||
        /\b(?:study|train|education)\b|留学|留學|培训|培訓/u.test(
          personalGoal,
        )) &&
      ["student", "education", "training", "study"].some((kind) =>
        [row.module, row.opportunity_kind, row.type].includes(kind),
      )
    )
      return 10;
    if (
      (goals.includes("remote") ||
        /\b(?:remote|nomad)\b|远程|遠程/u.test(personalGoal)) &&
      row.type === "nomad"
    )
      return 10;
    if (
      (goals.includes("business") ||
        /\b(?:business|startup|entrepreneur)\b|创业|創業/u.test(
          personalGoal,
        )) &&
      row.type === "invest"
    )
      return 10;
    if (
      (studentGoals.includes("work") ||
        /\b(?:work|employment|job)\b|就业|就業|工作/u.test(personalGoal)) &&
      [row.type, row.opportunity_kind].some((kind) =>
        ["work", "skilled", "talent", "employment"].includes(kind),
      )
    )
      return 10;
    return 0;
  };
  const score = (row: BoundPathway) => {
    if (!row.reference)
      return (
        {
          matched: 140,
          conditional: 115,
          insufficient_information: 55,
          unmet: 0,
          not_applicable: -10,
        }[row.match_status] + goalAffinity(row)
      );
    if (row.reference.state === "historical_reference") return -50;
    if (row.reference.state === "exploratory_reference")
      return -20 + goalAffinity(row);
    if (row.reference.baseline_alignment === "baseline_conflict") return -5;
    if (row.reference.baseline_alignment === "needs_information")
      return 35 + goalAffinity(row);
    const confirmed = row.condition_states.filter(
      ({ status, kind }) => status === "met" && kind !== "informational",
    ).length;
    return 80 + Math.min(confirmed, 8) * 2 + goalAffinity(row);
  };
  return rows
    .map((row) => ({ row, score: score(row) }))
    .sort((a, b) => b.score - a.score)
    .map(({ row }) => row);
}
