import { HK_QUESTIONS, HK_SCHEMES } from "../generated/catalogue.js";
import { evalScheme } from "../generated/hk-evaluator.js";
import { sourceLocator } from "./baseline-catalogue.js";
import {
  mappingGaps,
  nativeMatchStatus,
  partialMatchStatus,
  requirementDimension,
  type BaselinePathway,
  type ConditionResult,
  type ConditionStatus,
  type ModuleAdapter,
  type NativeStatus,
  type PathwayEvaluation,
  type RuleRequirement,
} from "./pathway-types.js";
import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";

const fieldMap = {
  degreeLoc: "hkDegreeLoc",
  fullTime: "hkFullTime",
  gradYears: "hkGradYears",
  workExp: "hkWorkExp",
  income: "hkIncome",
  hasOffer: "hkHasOffer",
  hadTtps: "hkHadTtps",
} as const satisfies Record<string, UserAgentFieldId>;

type NativeField = keyof typeof fieldMap;
type Answers = Partial<Record<NativeField, string>>;
type HkScheme = (typeof HK_SCHEMES)[number];
type RuleInput = {
  field: NativeField;
  status: ConditionStatus;
  kind: "hard" | "soft" | "informational";
  unit?: string;
  nativeValue?: object;
  uncertainty?: ConditionResult["uncertainty_reason"];
};

function answersFromProfile(profile: UserAgentProfile): Answers {
  const values: Answers = {};
  for (const [field, profileField] of Object.entries(fieldMap)) {
    const value = profile[profileField];
    if (value?.state === "known") values[field as NativeField] = value.value;
  }
  return values;
}

// Describes the gates traversed by the read-only upstream evaluator.
// The complete native outcome still comes from evalScheme below.
function schemeConditions(scheme: HkScheme, answers: Answers): RuleInput[] {
  const test = (
    field: NativeField,
    kind: "hard" | "soft",
    pass: (answer: string) => boolean,
    active = true,
  ): RuleInput => {
    const value = answers[field];
    const status = !active
      ? "not_applicable"
      : value === undefined
        ? "unknown"
        : pass(value)
          ? "met"
          : "unmet";
    return { field, status, kind };
  };
  const yes = (value: string) => value === "yes";
  if (scheme.id === "ttps-a") {
    return [
      {
        ...test("income", "hard", (answer) => answer === "over250"),
        nativeValue: {
          minimum: 2500000,
          currency: "HKD",
          period: "rolling_12_months",
        },
        unit: "HKD_rolling_12_months",
      },
      { field: "hadTtps", status: "not_evaluated", kind: "informational" },
    ];
  }
  if (scheme.id === "ttps-b" || scheme.id === "ttps-c") {
    const degree = test(
      "degreeLoc",
      "hard",
      (value) => value === "hk" || value === "listed",
    );
    if (answers.degreeLoc === "hk") {
      degree.status = "unknown";
      degree.uncertainty = "native_list_unverified";
    }
    const fullTime = test("fullTime", "hard", yes, degree.status !== "unmet");
    const experienceApplies =
      degree.status !== "unmet" && fullTime.status !== "unmet";
    const categoryB = scheme.id === "ttps-b";
    const work = {
      ...test(
        "workExp",
        "hard",
        (value) => (categoryB ? value === "over3" : value !== "over3"),
        experienceApplies,
      ),
      nativeValue: {
        threshold: 3,
        window: 5,
        operator: categoryB ? "gte" : "lt",
      },
      unit: "years_full_time_in_last_5_years",
    };
    return [
      degree,
      fullTime,
      work,
      ...(!categoryB
        ? [
            {
              field: "gradYears",
              uncertainty: "native_graduation_window_unchecked",
              status: "not_evaluated",
              kind: "informational",
            } as const,
          ]
        : []),
      { field: "hadTtps", status: "not_evaluated", kind: "informational" },
    ];
  }
  if (scheme.id === "iang") {
    const degree = test(
      "degreeLoc",
      "hard",
      (value) => value === "hk" || value === "gba",
    );
    const grad = test(
      "gradYears",
      "hard",
      () => true,
      degree.status !== "unmet",
    );
    const offer = test(
      "hasOffer",
      "soft",
      yes,
      degree.status !== "unmet" &&
        answers.gradYears !== "studying" &&
        answers.gradYears !== "within1",
    );
    return [
      degree,
      {
        ...grad,
        unit: "native_undergraduate_graduation_band",
        ...(grad.status === "met" && answers.gradYears === "studying"
          ? ({
              status: "not_evaluated",
              uncertainty: "native_current_study_assumption",
            } as const)
          : {}),
      },
      offer,
    ];
  }
  if (scheme.id === "asmtp") return [test("hasOffer", "hard", yes)];
  throw new Error("HK_SCHEME_UNMAPPED");
}

function nativeScheme(pathway: BaselinePathway) {
  const match = HK_SCHEMES.find((scheme) => scheme.id === pathway.native_id);
  if (!match) throw new Error("HK_SCHEME_MISSING");
  return match;
}

function condition(pathway: BaselinePathway, rule: RuleInput): ConditionResult {
  const field = fieldMap[rule.field];
  const branchId = `${pathway.pathway_id}/branch.eligibility`;
  return {
    rule_id: `${branchId}/check.${rule.field}`,
    branch_id: branchId,
    fields: [field],
    kind: rule.kind,
    dimension: requirementDimension(field),
    label_original: HK_QUESTIONS.find(({ id }) => id === rule.field)?.q ?? null,
    ...(rule.unit ? { unit: rule.unit } : {}),
    ...(rule.nativeValue ? { native_value: rule.nativeValue } : {}),
    origin: sourceLocator("js/hk-data.js", `HK_QUESTIONS[${rule.field}]`),
    evaluator_origin: sourceLocator(
      "js/hk.js",
      `evalScheme:${pathway.native_id}:${rule.field}`,
    ),
    evidence_ids: [],
    source_review_state:
      pathway.source_review_state === "missing" ? "missing" : "unmapped",
    reviewed_at: null,
    status: rule.status,
    text_original: null,
    missing_fields:
      rule.status === "unknown" && !rule.uncertainty ? [field] : [],
    ...(rule.uncertainty ? { uncertainty_reason: rule.uncertainty } : {}),
  };
}

function evaluateHk(
  pathway: BaselinePathway,
  answers: Answers,
  profile: UserAgentProfile,
): PathwayEvaluation {
  const scheme = nativeScheme(pathway);
  const conditions = schemeConditions(scheme, answers).map((rule) =>
    condition(pathway, rule),
  );
  const missing = [
    ...new Set(conditions.flatMap(({ missing_fields }) => missing_fields)),
  ].sort();
  const native = missing.length ? null : evalScheme(scheme, answers);
  const nativeStatus = native?.status as NativeStatus | undefined;
  if (nativeStatus === "na") {
    const alternative = conditions.find((check) =>
      check.fields.includes("hkWorkExp"),
    );
    if (alternative) alternative.status = "not_applicable";
  }
  const unmodeled = [
    "The native scheme checks cover selected conditions. Full legal eligibility has not been evaluated.",
  ];
  if (scheme.id === "ttps-c")
    unmodeled.push(
      "The native category C branch does not check the graduation window.",
    );
  if (scheme.id === "iang")
    unmodeled.push(
      "The native IANG branch groups current study with recent graduates.",
    );
  if (scheme.group === "ttps")
    unmodeled.push("Previous approval is presented as a native note only.");
  return {
    ...pathway,
    match_status:
      nativeStatus === "eligible" &&
      conditions.some((entry) => entry.uncertainty_reason)
        ? "conditional"
        : nativeStatus
          ? nativeMatchStatus(nativeStatus)
          : partialMatchStatus(conditions),
    native_status: nativeStatus ?? null,
    native_score: null,
    hard_gaps: nativeStatus === "blocked" ? (native?.gaps ?? []) : [],
    soft_gaps: nativeStatus === "close" ? (native?.gaps ?? []) : [],
    notes_original: native?.notes ?? [],
    condition_states: conditions,
    missing_fields: missing,
    mapping_gaps: mappingGaps(profile, missing),
    best_branch_id: native ? `${pathway.pathway_id}/branch.eligibility` : null,
    branches: [
      {
        branch_id: conditions[0].branch_id!,
        native_branch_id: scheme.id,
        label_original: scheme.name,
        native_passed: nativeStatus ? nativeStatus === "eligible" : null,
        hard_gaps: nativeStatus === "blocked" ? (native?.gaps ?? []) : [],
        soft_gaps: nativeStatus === "close" ? (native?.gaps ?? []) : [],
        conditions,
      },
    ],
    unmodeled_conditions: unmodeled,
    recommendation_state: "not_approved",
  };
}

const rank: Partial<Record<NativeStatus, number>> = {
  eligible: 0,
  close: 1,
  na: 2,
  blocked: 3,
};
export const hkAdapter: ModuleAdapter = {
  rules(pathway, profile) {
    return schemeConditions(
      nativeScheme(pathway),
      answersFromProfile(profile ?? {}),
    )
      .filter(({ status }) => status !== "not_applicable")
      .map((rule): RuleRequirement => {
        const {
          status,
          text_original: _text,
          missing_fields: _missing,
          ...requirement
        } = condition(pathway, rule);
        return requirement;
      });
  },
  evaluate(pathways, profile) {
    const answers = answersFromProfile(profile);
    const results = pathways.map((pathway) =>
      evaluateHk(pathway, answers, profile),
    );
    const nativeRank = (result: PathwayEvaluation) =>
      result.native_status ? (rank[result.native_status] ?? 4) : 4;
    results.sort((a, b) => nativeRank(a) - nativeRank(b));
    return { results, excluded: [] };
  },
};
