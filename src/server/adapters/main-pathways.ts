import {
  EXCLUDES,
  INCOME_SOURCE_LOCATIONS,
  PATHWAYS,
} from "../generated/main.js";
import { type MainOverlay } from "./main-overlay.js";
import { checkPathway } from "./main.js";
import { sourceLocator } from "./baseline-catalogue.js";
import {
  mappingGaps,
  nativeMatchStatus,
  partialMatchStatus,
  requirementDimension,
  type BaselinePathway,
  type ConditionKind,
  type ConditionResult,
  type ModuleAdapter,
  type ModuleEvaluation,
  type NativeStatus,
  type PathwayEvaluation,
  type PathwayFilters,
  type RuleRequirement,
} from "./pathway-types.js";
import { fieldNames } from "../../shared/schema.js";
import { maltaJobsplusRule, maltaOfferRule } from "../../shared/malta-offer.js";
import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";

type MainField = (typeof fieldNames)[number];
type NativeProfile = Partial<Record<MainField, unknown>>;
type MainPath = (typeof PATHWAYS)[number];
type MainReq = NonNullable<MainPath["req"]>;
type Unsupported = Partial<
  Record<UserAgentFieldId, "unsupported_precision" | "unsupported_value">
>;

const maltaOfferFields = [
  "employmentOfferJurisdiction",
  "employmentOfferFromLocalCompany",
  "maltaSinglePermitApplicantCategory",
] as const;

export function maltaReviewedRequirements(native: RuleRequirement) {
  return [
    { ...native, fields: [...maltaOfferFields], kind: "hard" as const },
    {
      ...native,
      rule_id: maltaJobsplusRule,
      fields: ["maltaEmployerJobsplusRegistered" as const],
      kind: "hard" as const,
    },
  ];
}

export function applyMaltaOfferContract(
  result: PathwayEvaluation,
  profile: UserAgentProfile,
) {
  const native = result.condition_states.find(
    ({ rule_id }) => rule_id === maltaOfferRule,
  );
  if (!native) throw new Error("MALTA_OFFER_REQUIREMENT_MISSING");
  const jurisdiction = profile.employmentOfferJurisdiction;
  const local = profile.employmentOfferFromLocalCompany;
  const category = profile.maltaSinglePermitApplicantCategory;
  const jobsplus = profile.maltaEmployerJobsplusRegistered;
  const relevantCategory =
    category?.state === "known" && category.value === "third_country_worker";
  const outside = category?.state === "known" && !relevantCategory;
  const differentCountry =
    jurisdiction?.state === "known" && jurisdiction.value !== "MT";
  const maltaWork =
    jurisdiction?.state === "known" && jurisdiction.value === "MT";
  const offerFailed =
    differentCountry || (local?.state === "known" && !local.value);
  const jobsplusFailed =
    maltaWork && jobsplus?.state === "known" && !jobsplus.value;
  const offerMet =
    relevantCategory && maltaWork && local?.state === "known" && local.value;
  const [offer, separateRegistration] = maltaReviewedRequirements(native);
  const pendingOffer = offer.fields.filter(
    (key) => profile[key]?.state !== "known",
  );
  const conditions: ConditionResult[] = [
    {
      ...offer,
      status: outside
        ? "not_applicable"
        : offerFailed
          ? "unmet"
          : offerMet
            ? "met"
            : "unknown",
      missing_fields: outside || offerFailed || offerMet ? [] : pendingOffer,
      text_original: null,
    },
    {
      ...separateRegistration,
      status:
        outside || differentCountry
          ? "not_applicable"
          : !maltaWork || jobsplus?.state !== "known"
            ? "unknown"
            : jobsplus.value
              ? "met"
              : "unmet",
      missing_fields:
        offerMet && jobsplus?.state !== "known"
          ? ["maltaEmployerJobsplusRegistered"]
          : [],
      text_original: null,
    },
  ];
  const missing = [
    ...new Set(conditions.flatMap(({ missing_fields }) => missing_fields)),
  ];
  return {
    ...result,
    native_status: null,
    native_score: null,
    match_status: outside
      ? "not_applicable"
      : offerFailed || jobsplusFailed
        ? "unmet"
        : offerMet
          ? "conditional"
          : "insufficient_information",
    condition_states: conditions,
    hard_gaps: [],
    soft_gaps: [],
    missing_fields: missing,
    mapping_gaps: mappingGaps(profile, missing),
    unmodeled_conditions: [
      ...result.unmodeled_conditions,
      ...(outside
        ? [
            "This offer check only applies to the third-country-worker branch. See the Identità guidance for your applicable route.",
          ]
        : []),
    ],
  } satisfies PathwayEvaluation;
}

const activeIncomeTypes = ["employee", "selfEmployed", "mixed"];
const passiveIncomeTypes = ["passive", "mixed"];

function readProfile(profile: UserAgentProfile) {
  const values: NativeProfile = {};
  const unsupported: Unsupported = {};
  for (const field of fieldNames) {
    const entry = profile[field];
    if (entry?.state !== "known") continue;
    if (field === "age" || field === "workExp") {
      const quantity = profile[field];
      if (quantity?.state !== "known") continue;
      const value = quantity.value;
      if (typeof value === "number") values[field] = value;
      else if (value.min === value.max) values[field] = value.min;
      else unsupported[field] = "unsupported_precision";
      continue;
    }
    if (field === "funds") {
      const funds = profile.funds;
      if (funds?.state !== "known") continue;
      const value = funds.value;
      if (typeof value === "number") values.funds = value;
      else if (value.currency === "USD" && value.period === "available") {
        if (typeof value.amount === "number") values.funds = value.amount;
        else if (value.amount.min === value.amount.max)
          values.funds = value.amount.min;
        else unsupported.funds = "unsupported_precision";
      } else unsupported.funds = "unsupported_value";
      continue;
    }
    if (
      field === "primaryIncomeCountry" &&
      !INCOME_SOURCE_LOCATIONS.includes(entry.value as never)
    ) {
      unsupported.primaryIncomeCountry = "unsupported_value";
      continue;
    }
    values[field] = entry.value;
  }
  if (
    values.yearsSinceGrad === null &&
    typeof values.degree === "number" &&
    values.degree < 1
  ) {
    delete values.yearsSinceGrad;
    unsupported.yearsSinceGrad = "unsupported_value";
  }
  return { values, unsupported };
}

function nativePath(
  pathway: BaselinePathway,
  overlays: readonly MainOverlay[] = [],
) {
  const match = PATHWAYS.find((row) => row.id === pathway.native_id);
  if (!match) throw new Error("MAIN_PATHWAY_MISSING");
  const selected = overlays.filter(
    (item) => item.pathway_id === pathway.pathway_id,
  );
  if (!selected.length) return match;
  const req = { ...match.req };
  for (const { key, value } of selected) {
    if (key === "age" && Array.isArray(value)) req.age = [...value];
    if (key === "fundsUSD" && typeof value === "number") req.fundsUSD = value;
  }
  return { ...match, req } as MainPath;
}

type Plan = {
  key: keyof MainReq;
  fields: MainField[];
  gap: string;
  kind: ConditionKind;
  unit?: string;
};

function educationFields(req: MainReq, p: NativeProfile): MainField[] {
  const degree = p.degree as number | undefined;
  if (degree !== undefined && req.minDeg !== undefined && degree >= req.minDeg)
    return ["degree"];
  if (
    req.degOrWorkExp !== undefined &&
    p.workExp !== undefined &&
    Number(p.workExp) >= req.degOrWorkExp
  )
    return ["workExp"];
  if (
    req.allowCurrentStudent &&
    p.yearsSinceGrad === null &&
    degree !== undefined &&
    degree >= 1
  )
    return ["degree", "yearsSinceGrad"];
  return [
    "degree",
    ...(req.allowCurrentStudent ? ["yearsSinceGrad" as const] : []),
    ...(req.degOrWorkExp !== undefined ? ["workExp" as const] : []),
  ];
}

function incomeFields(
  income: NonNullable<MainReq["income"]>,
  p: NativeProfile,
): MainField[] {
  const fields: MainField[] = ["incomeType"];
  if (typeof p.incomeType !== "string") return fields;
  if (income.mode !== "passive" && activeIncomeTypes.includes(p.incomeType)) {
    fields.push("remoteAbroad");
    if (p.remoteAbroad === "yes") {
      fields.push("activeIncome");
      if (income.foreignSource || income.sourceIn)
        fields.push("primaryIncomeCountry");
    }
  }
  if (income.mode !== "remote" && passiveIncomeTypes.includes(p.incomeType))
    fields.push("passiveIncome");
  return fields;
}

function plans(req: MainReq, p: NativeProfile): Plan[] {
  const definitions: Plan[] = [
    { key: "age", fields: ["age"], gap: "age", kind: "hard", unit: "years" },
    {
      key: "minDeg",
      fields: educationFields(req, p),
      gap: "degree",
      kind: "soft",
    },
    { key: "uniRank", fields: ["uniRank"], gap: "uniRank", kind: "hard" },
    { key: "ugRank", fields: ["ugRank"], gap: "ugRank", kind: "hard" },
    {
      key: "gradWithin",
      fields: ["yearsSinceGrad"],
      gap: "gradWithin",
      kind: "hard",
      unit: "years_since_graduation",
    },
    { key: "minEng", fields: ["english"], gap: "english", kind: "soft" },
    { key: "minFrench", fields: ["french"], gap: "french", kind: "soft" },
    { key: "otherLang", fields: ["langs"], gap: "otherLang", kind: "soft" },
    {
      key: "workExp",
      fields: ["workExp"],
      gap: "workExp",
      kind: "soft",
      unit: "years",
    },
    {
      key: "fundsUSD",
      fields: ["funds"],
      gap: "funds",
      kind: "soft",
      unit: "USD_available",
    },
    { key: "studyIn", fields: ["studyLoc"], gap: "studyIn", kind: "soft" },
    { key: "studyInAny", fields: ["studyLoc"], gap: "studyIn", kind: "soft" },
    { key: "jobOffer", fields: ["hasOffer"], gap: "jobOffer", kind: "soft" },
    { key: "skills", fields: ["skills"], gap: "skills", kind: "soft" },
    {
      key: "income",
      fields: req.income ? incomeFields(req.income, p) : [],
      gap: "income",
      kind: "soft",
      unit: "USD_monthly_native_band",
    },
  ];
  return definitions.filter(({ key }) => req[key] !== undefined);
}

function requirement(
  pathway: BaselinePathway,
  req: MainReq,
  plan: Plan,
): RuleRequirement {
  const qualifiers =
    plan.key === "minDeg"
      ? {
          minimumDegree: req.minDeg,
          degreeOrWorkExperienceYears: req.degOrWorkExp,
          allowsCurrentStudent: req.allowCurrentStudent,
        }
      : req[plan.key];
  const dimension =
    plan.key === "minDeg" ? "education" : requirementDimension(plan.fields[0]);
  return {
    rule_id: `${pathway.pathway_id}/req.${plan.key}`,
    branch_id: null,
    fields: plan.fields,
    kind: plan.kind,
    dimension,
    label_original: null,
    native_value: qualifiers,
    ...(plan.unit ? { unit: plan.unit } : {}),
    origin: sourceLocator(
      "js/data.js",
      `${pathway.origin.selector}.req.${plan.key}`,
    ),
    evaluator_origin: sourceLocator(
      "js/engine.js",
      plan.key === "income" ? "checkIncome" : `checkPathway:${plan.gap}`,
    ),
    evidence_ids: [],
    source_review_state:
      pathway.source_review_state === "missing" ? "missing" : "unmapped",
    reviewed_at: null,
  };
}

function evaluateMain(
  pathway: BaselinePathway,
  profile: UserAgentProfile,
  values: NativeProfile,
  unsupported: Unsupported,
  path: MainPath,
  useSwedenAgreement = false,
) {
  if (useSwedenAgreement) {
    values = { ...values };
    delete values.hasOffer;
    const agreement = profile.swedenSignedEmploymentAgreement;
    if (agreement?.state === "known") values.hasOffer = agreement.value;
  }
  const req = path.req ?? {};
  // The native logic unconditionally reads skills.length. The empty value keeps
  // that internal call safe. The corresponding rule and score remain unresolved
  // unless the owner actually supplied an answer.
  const native = checkPathway({ ...values, skills: values.skills ?? [] }, path);
  const nativeGaps = [...native.hardGaps, ...native.softGaps];
  const rulePlans = plans(req, values);
  const conditions = rulePlans.map((plan): ConditionResult => {
    const baseRule = requirement(pathway, req, plan);
    const localAgreement = useSwedenAgreement && plan.key === "jobOffer";
    const rule = localAgreement
      ? { ...baseRule, fields: ["swedenSignedEmploymentAgreement" as const] }
      : baseRule;
    const gap = nativeGaps.find((entry) => entry.field === plan.gap);
    const missing = plan.fields.filter(
      (field) => !Object.hasOwn(values, field),
    );
    // The native income evaluator already recognizes a successful remote or
    // passive alternative even if other inputs remain unknown.
    if (plan.key === "income" && !gap)
      return {
        ...rule,
        status: "met",
        text_original: null,
        missing_fields: [],
      };
    if (missing.length)
      return {
        ...rule,
        status: "unknown",
        text_original: null,
        missing_fields: localAgreement
          ? ["swedenSignedEmploymentAgreement"]
          : missing,
      };
    if (
      plan.key === "skills" &&
      Array.isArray(values.skills) &&
      values.skills.length === 0
    )
      return {
        ...rule,
        status: "not_evaluated",
        text_original: null,
        missing_fields: [],
      };
    const ambiguous =
      gap && plan.key === "income" && /无法确认|需补充|需先确认/.test(gap.text);
    return {
      ...rule,
      kind: gap?.kind === "hard" || gap?.kind === "soft" ? gap.kind : rule.kind,
      status: ambiguous ? "unknown" : gap ? "unmet" : "met",
      text_original: localAgreement ? null : (gap?.text ?? null),
      missing_fields: [],
    };
  });
  const missing = [
    ...new Set(conditions.flatMap(({ missing_fields }) => missing_fields)),
  ].sort();
  const nativeStatus = missing.length ? null : (native.status as NativeStatus);
  const scored =
    nativeStatus !== null &&
    Object.hasOwn(values, "goals") &&
    Object.hasOwn(values, "skills");
  const isConclusive = conditions.some(
    ({ status }) => status === "met" || status === "unmet",
  );
  const hasAmbiguity = conditions.some(({ status }) => status === "unknown");
  const knownGaps = new Set(
    rulePlans
      .filter((_plan, index) => conditions[index].status === "unmet")
      .map(({ gap }) => gap),
  );
  const effective = (gap: { field: string }) =>
    !missing.length || knownGaps.has(gap.field);
  const evaluation: PathwayEvaluation = {
    ...pathway,
    match_status:
      nativeStatus && isConclusive && !hasAmbiguity
        ? nativeMatchStatus(nativeStatus)
        : partialMatchStatus(conditions),
    native_status: nativeStatus,
    native_score: scored ? native.score : null,
    hard_gaps: native.hardGaps.filter(effective),
    soft_gaps: native.softGaps.filter(effective),
    condition_states: conditions,
    notes_original: [],
    missing_fields: missing,
    mapping_gaps: mappingGaps(profile, missing, unsupported),
    best_branch_id: null,
    branches: [],
    unmodeled_conditions: [
      "Citizenship and legal requirements outside the native predicates have not been independently evaluated.",
    ],
    recommendation_state: "not_approved",
  };
  return evaluation;
}

function filterDependencies(path: MainPath, key: string): MainField[] {
  const req = path.req ?? {};
  if (key === "noStudy")
    return req.studyIn || req.studyInAny?.length ? ["studyLoc"] : [];
  if (key === "noLang")
    return [
      ...(req.minEng ? ["english" as const] : []),
      ...(req.minFrench ? ["french" as const] : []),
      ...(req.otherLang ? ["langs" as const] : []),
    ];
  return [];
}

const rank: Partial<Record<NativeStatus, number>> = {
  eligible: 0,
  close: 1,
  stretch: 2,
  blocked: 3,
};
export const mainPathwayAdapter: ModuleAdapter = {
  rules(pathway, profile, overlays) {
    const req = nativePath(pathway, overlays).req ?? {};
    const { values } = readProfile(profile ?? {});
    return plans(req, values).map((plan) => requirement(pathway, req, plan));
  },
  evaluate(pathways, profile, filters: PathwayFilters, overlays, reviewed) {
    const { values, unsupported } = readProfile(profile);
    const result: ModuleEvaluation = {
      results: [],
      excluded: [],
      unresolved_exclusions: [],
    };
    for (const pathway of pathways) {
      const path = nativePath(pathway, overlays);
      const reasons = [];
      const unresolved = new Set<UserAgentFieldId>();
      for (const key of filters.excludes ?? []) {
        const needed = filterDependencies(path, key).filter(
          (field) => !Object.hasOwn(values, field),
        );
        if (needed.length) {
          for (const field of needed) unresolved.add(field);
          continue;
        }
        const exclude = EXCLUDES[key as keyof typeof EXCLUDES];
        if (exclude.test(path, values)) reasons.push(key);
      }
      if (reasons.length) {
        result.excluded.push({ pathway_id: pathway.pathway_id, reasons });
        continue;
      }
      if (unresolved.size)
        result.unresolved_exclusions!.push({
          pathway_id: pathway.pathway_id,
          fields: [...unresolved].sort(),
        });
      result.results.push(
        evaluateMain(
          pathway,
          profile,
          values,
          unsupported,
          path,
          reviewed && pathway.pathway_id === "main:se-work",
        ),
      );
    }
    const position = (r: PathwayEvaluation) =>
      r.native_status ? (rank[r.native_status] ?? 4) : 4;
    result.results.sort(
      (a, b) =>
        position(a) - position(b) ||
        (b.native_score ?? -1) - (a.native_score ?? -1) ||
        nativePath(a).difficulty - nativePath(b).difficulty,
    );
    return result;
  },
};
