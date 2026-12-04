import { STUDENT_PATHWAYS, STUDENT_QUESTIONS } from "../generated/catalogue.js";
import {
  evaluateStudentPathway,
  scoreStudentResult,
} from "../generated/student-evaluator.js";
import { sourceLocator } from "./baseline-catalogue.js";
import {
  mappingGaps,
  nativeMatchStatus,
  partialMatchStatus,
  requirementDimension,
  type BaselinePathway,
  type BranchResult,
  type ConditionResult,
  type ModuleAdapter,
  type PathwayEvaluation,
  type ProfileMappingGap,
  type RuleRequirement,
} from "./pathway-types.js";
import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";

const fieldMap = {
  age: "age",
  stage: "studentStage",
  education: "studentEducation",
  english: "studentEnglish",
  japanese: "studentJapanese",
  german: "studentGerman",
  cash: "studentCash",
  tuition: "studentTuition",
  study: "studentStudy",
  offer: "studentOffer",
  goals: "studentGoals",
  limits: "studentLimits",
} as const satisfies Record<string, UserAgentFieldId>;

type StudentPathway = (typeof STUDENT_PATHWAYS)[number];
type StudentCheck = StudentPathway["branches"][number]["checks"][number];
type NativeProfile = Partial<Record<keyof typeof fieldMap, unknown>>;
type NativeBranch = {
  branchId: string;
  hardGaps: string[];
  softGaps: string[];
  passed: boolean;
};
type NativeStudentResult = {
  pathway: StudentPathway;
  results: NativeBranch[];
  best: NativeBranch;
  status: "eligible" | "close" | "prepare" | "blocked";
};

function dependencies(check: StudentCheck): (keyof typeof fieldMap)[] {
  return [
    ...new Set(
      [...check.test.toString().matchAll(/\bp\.([a-zA-Z]+)\b/g)].map(
        (match) => {
          const field = match[1] as keyof typeof fieldMap;
          if (!Object.hasOwn(fieldMap, field))
            throw new Error("STUDENT_PREDICATE_FIELD_UNMAPPED");
          return field;
        },
      ),
    ),
  ];
}

function nativePathway(pathway: BaselinePathway) {
  const match = STUDENT_PATHWAYS.find((row) => row.id === pathway.native_id);
  if (!match) throw new Error("STUDENT_PATHWAY_MISSING");
  return match;
}

function readProfile(profile: UserAgentProfile) {
  const native: NativeProfile = {};
  const unsupported: Partial<
    Record<UserAgentFieldId, "unsupported_precision">
  > = {};
  for (const [nativeField, field] of Object.entries(fieldMap)) {
    const entry = profile[field];
    if (entry?.state !== "known") continue;
    if (field === "age" && typeof entry.value !== "number") {
      const age = profile.age;
      if (
        age?.state === "known" &&
        typeof age.value !== "number" &&
        age.value.min === age.value.max
      )
        native.age = age.value.min;
      else unsupported.age = "unsupported_precision";
      continue;
    }
    native[nativeField as keyof typeof fieldMap] = entry.value;
  }
  return { native, unsupported };
}

function requirement(
  pathway: BaselinePathway,
  branch: StudentPathway["branches"][number],
  check: StudentCheck,
  index: number,
): RuleRequirement {
  const fields = dependencies(check).map((field) => fieldMap[field]);
  const branchId = `${pathway.pathway_id}/branch.${branch.id}`;
  return {
    rule_id: `${branchId}/check.${index + 1}`,
    branch_id: branchId,
    fields,
    kind: fields.length ? (check.kind as "hard" | "soft") : "informational",
    dimension: fields.length ? requirementDimension(fields[0]) : "other",
    label_original: check.label,
    ...(fields.includes("age") ? { unit: "years" } : {}),
    ...(fields.includes("studentCash")
      ? { unit: "native_CNY_startup_cash_band" }
      : {}),
    ...(fields.includes("studentTuition")
      ? { unit: "native_CNY_annual_tuition_band" }
      : {}),
    origin: sourceLocator(
      "js/student-data.js",
      `${pathway.origin.selector}.branches[${branch.id}].checks[${index}]`,
    ),
    evaluator_origin: sourceLocator("js/student.js", "evalStudentBranch"),
    evidence_ids: [],
    source_review_state:
      pathway.source_review_state === "missing" ? "missing" : "unmapped",
    reviewed_at: null,
  };
}

function condition(
  rule: RuleRequirement,
  check: StudentCheck,
  native: NativeProfile,
): ConditionResult {
  // The trusted predicates use direct reads from p. Stop exactly at an unknown
  // value that is actually read. Native short-circuiting can bypass other inputs.
  const unknown = Symbol("unknown Student answer");
  try {
    const profile = new Proxy(native, {
      get(target, prop) {
        if (
          typeof prop === "string" &&
          Object.hasOwn(fieldMap, prop) &&
          !Object.hasOwn(target, prop)
        )
          throw unknown;
        return Reflect.get(target, prop);
      },
    });
    const passed = check.test(profile as never);
    return {
      ...rule,
      status: rule.fields.length ? (passed ? "met" : "unmet") : "not_evaluated",
      text_original: passed ? null : check.gap || null,
      missing_fields: [],
    };
  } catch (error) {
    if (error !== unknown) throw error;
    return {
      ...rule,
      status: "unknown",
      text_original: null,
      missing_fields: dependencies(check)
        .filter((field) => !Object.hasOwn(native, field))
        .map((field) => fieldMap[field]),
    };
  }
}

function evaluateStudent(
  pathway: BaselinePathway,
  profile: UserAgentProfile,
): PathwayEvaluation {
  const record = nativePathway(pathway);
  const { native, unsupported } = readProfile(profile);
  const conditions = record.branches.flatMap((branch) =>
    branch.checks.map((check, index) =>
      condition(requirement(pathway, branch, check, index), check, native),
    ),
  );
  const missing = [
    ...new Set(conditions.flatMap(({ missing_fields }) => missing_fields)),
  ].sort();
  const nativeResult = missing.length
    ? null
    : (evaluateStudentPathway(record, native) as NativeStudentResult);
  const fullyAnswered = STUDENT_QUESTIONS.every(({ id }) =>
    Object.hasOwn(native, id),
  );
  const score =
    nativeResult && fullyAnswered
      ? scoreStudentResult(nativeResult, native)
      : null;
  const branchRows: BranchResult[] = record.branches.map(({ id, label }) => {
    const branchId = `${pathway.pathway_id}/branch.${id}`;
    const nativeBranch = nativeResult?.results.find(
      (branch) => branch.branchId === id,
    );
    const branchConditions = conditions.filter(
      (rule) => rule.branch_id === branchId,
    );
    return {
      branch_id: branchId,
      native_branch_id: id,
      label_original: label,
      native_passed: nativeBranch?.passed ?? null,
      hard_gaps:
        nativeBranch?.hardGaps ??
        branchConditions
          .filter((c) => c.kind === "hard" && c.status === "unmet")
          .flatMap((c) => c.text_original ?? []),
      soft_gaps:
        nativeBranch?.softGaps ??
        branchConditions
          .filter((c) => c.kind === "soft" && c.status === "unmet")
          .flatMap((c) => c.text_original ?? []),
      conditions: branchConditions,
    };
  });
  const selected =
    nativeResult &&
    branchRows.find(
      (branch) => branch.native_branch_id === nativeResult.best.branchId,
    );
  const evaluable = conditions.some(
    (entry) => entry.status === "met" || entry.status === "unmet",
  );
  const placeholderPath = conditions.every(
    ({ kind }) => kind === "informational",
  );
  const unmodeled = [
    "Work authorization and legal requirements outside the native predicates have not been evaluated.",
  ];
  if (conditions.some(({ status }) => status === "not_evaluated"))
    unmodeled.push(
      "At least one native check is a constant placeholder for manual verification.",
    );
  const status =
    nativeResult && !placeholderPath
      ? nativeMatchStatus(nativeResult.status)
      : partialMatchStatus(conditions);
  // A hard gap in one of several alternatives cannot rule out a different branch.
  const matchStatus =
    !nativeResult &&
    record.branches.length > 1 &&
    status === "unmet" &&
    !branchRows.every((branch) =>
      branch.conditions.some(
        (entry) => entry.kind === "hard" && entry.status === "unmet",
      ),
    )
      ? evaluable
        ? "conditional"
        : "insufficient_information"
      : status;
  const gaps: ProfileMappingGap[] = mappingGaps(profile, missing, unsupported);
  return {
    ...pathway,
    match_status: matchStatus,
    native_status: nativeResult?.status ?? null,
    native_score: score,
    hard_gaps: selected ? selected.hard_gaps : [],
    soft_gaps: selected ? selected.soft_gaps : [],
    notes_original: [],
    condition_states: conditions,
    missing_fields: missing,
    mapping_gaps: gaps,
    best_branch_id: selected ? selected.branch_id : null,
    branches: branchRows,
    unmodeled_conditions: unmodeled,
    recommendation_state: "not_approved",
  };
}

export const studentAdapter: ModuleAdapter = {
  rules(pathway) {
    return nativePathway(pathway).branches.flatMap((branch) =>
      branch.checks.map((check, index) =>
        requirement(pathway, branch, check, index),
      ),
    );
  },
  evaluate(pathways, profile) {
    const results = pathways.map((pathway) =>
      evaluateStudent(pathway, profile),
    );
    results.sort(
      (a, b) => (b.native_score ?? -1000) - (a.native_score ?? -1000),
    );
    return { results, excluded: [] };
  },
};
