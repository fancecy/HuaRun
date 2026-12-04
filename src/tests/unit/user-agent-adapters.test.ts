import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { test } from "node:test";
import { baseline, verifyBaseline } from "../../scripts/verify-baseline.mjs";
import { regressionFixtures } from "../fixtures/profiles.js";
import {
  baselineRuleIdentity,
  describePathwayRequirements,
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
  type PathwayModule,
} from "../../server/adapters/module-adapters.js";
import type { UserAgentProfile } from "../../shared/user-agent-profile.js";

const readSource = (file: string) =>
  fs.readFileSync(path.join(baseline, "source", "js", file), "utf8");
const nativeContext = vm.createContext({});
const mainScript = readSource("app.js");
const inCountriesStart = mainScript.indexOf("function inCountries(");
const keepsStart = mainScript.indexOf("function keeps(");
const mainFilters =
  mainScript.slice(
    inCountriesStart,
    mainScript.indexOf("\nfunction chip(", inCountriesStart),
  ) +
  mainScript.slice(
    keepsStart,
    mainScript.indexOf("\nfunction applyFilters(", keepsStart),
  );
const hkScript = readSource("hk.js");
vm.runInContext(
  ["data.js", "engine.js", "student-data.js", "student.js", "hk-data.js"]
    .map((file) => {
      const source = readSource(file);
      return file === "student.js"
        ? source.slice(0, source.lastIndexOf("\ndocument.addEventListener("))
        : source;
    })
    .join("\n") +
    '\nconst EU_WIDE="欧盟";\n' +
    mainFilters +
    "\n" +
    hkScript.slice(
      0,
      hkScript.indexOf("const problems = validateHkSchemes()"),
    ) +
    "\nglobalThis.original = {PATHWAYS, STUDENT_PATHWAYS, HK_SCHEMES, HK_QUESTIONS, matchAll, keeps, evaluateStudentPathway, scoreStudentResult, evaluate};",
  nativeContext,
);
const original = nativeContext.original;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const allModules: PathwayModule[] = ["main", "student", "hk"];
const known = <T>(value: T) => ({ state: "known" as const, value });

test("catalogue covers all original IDs and 236 source occurrences without merging modules", () => {
  const rows = listBaselinePathways({ modules: allModules });
  assert.equal(verifyBaseline().files, 24);
  assert.equal(baselineRuleIdentity.commit, verifyBaseline().commit);
  assert.equal(baselineRuleIdentity.hash, verifyBaseline().hash);
  for (const [module, expected] of [
    ["main", original.PATHWAYS],
    ["student", original.STUDENT_PATHWAYS],
    ["hk", original.HK_SCHEMES],
  ] as const) {
    assert.deepEqual(
      rows.filter((row) => row.module === module).map((row) => row.native_id),
      plain(expected.map((row: { id: string }) => row.id)),
    );
  }
  assert.equal(rows.length, 190);
  assert.equal(new Set(rows.map((row) => row.pathway_id)).size, 190);
  const groups = new Set(rows.map((row) => row.destination));
  assert.equal(groups.size, 53);
  assert.ok(groups.has("欧盟"));
  assert.ok(groups.has("全球 / 多国"));
  assert.equal(
    listBaselinePathways({ modules: ["main"], filters: { types: ["nomad"] } })
      .length,
    26,
  );
  assert.equal(
    rows.find((row) => row.pathway_id === "student:ship-crew")
      ?.opportunity_kind,
    "employment",
  );
  assert.equal(
    rows.find((row) => row.pathway_id === "student:wwoof-global")
      ?.opportunity_kind,
    "platform",
  );
  assert.deepEqual(
    rows
      .filter((row) => row.evaluation_limit_reason)
      .map((row) => row.pathway_id),
    ["main:ge-visafree", "student:georgia-long-stay"],
  );
  assert.equal(
    new Set(
      rows.flatMap((row) =>
        row.source_references.map((ref) => ref.evidence_id),
      ),
    ).size,
    236,
  );
  const sources = rows.flatMap((row) => row.source_references);
  assert.equal(sources.length, 236);
  assert.equal(new Set(sources.map((ref) => ref.url)).size, 207);
  assert.ok(
    sources.every(
      (ref) =>
        /^https?:/.test(ref.url ?? "") &&
        ref.reviewed_at === null &&
        ref.source_review_state === "unreviewed_baseline",
    ),
  );
  assert.ok(
    rows.every(
      (row) => row.reviewed_at === null && row.origin.source_blob.length === 40,
    ),
  );
  for (const id of [
    "main:nz-whv",
    "student:nz-whv",
    "hk:ttps-a",
  ] as PathwayId[]) {
    const details = getBaselinePathwayDetails(id);
    assert.ok(details.native_record);
    assert.ok(details.rule_requirements.length);
    assert.ok(
      details.rule_requirements.every(
        (rule) =>
          rule.reviewed_at === null &&
          rule.source_review_state === "unmapped" &&
          rule.evidence_ids.length === 0 &&
          rule.origin.source_blob.length === 40,
      ),
    );
  }
  assert.deepEqual(
    Object.fromEntries(
      [
        "upstream_labelled_official",
        "upstream_labelled_secondary",
        "upstream_attribution",
        "upstream_detail_link",
      ].map((role) => [
        role,
        sources.filter(({ attribution }) => attribution === role).length,
      ]),
    ),
    {
      upstream_labelled_official: 197,
      upstream_labelled_secondary: 14,
      upstream_attribution: 14,
      upstream_detail_link: 11,
    },
  );
  assert.ok(getBaselinePathwayDetails("student:nz-whv").supplements?.guide);
});

test("UA Main and Nomad retain original native match states, gaps, scores and order", () => {
  for (const fixture of regressionFixtures) {
    const filter = fixture.filters;
    const upstreamFilter = {
      countries: new Set(filter.destinations ?? []),
      regions: new Set(filter.regions ?? []),
      developed: !!filter.developed,
      excludes: filter.excludes ?? [],
    };
    const native = Object.values(
      original.matchAll(fixture.native),
    ).flat() as any[];
    assert.equal(native.length, 171);
    const expected = plain(
      native
        .filter(
          (row) =>
            original.keeps(row.pathway, upstreamFilter, fixture.native) &&
            (!filter.types?.length || filter.types.includes(row.pathway.type)),
        )
        .map((row) => ({
          id: row.pathway.id,
          status: row.status,
          score: row.score,
          hard: row.hardGaps,
          soft: row.softGaps,
        })),
    );
    const actual = evaluateBaselinePathways(
      { modules: ["main"], filters: filter },
      fixture.profile,
    );
    assert.deepEqual(
      plain(
        actual.results.map((row) => ({
          id: row.native_id,
          status: row.native_status,
          score: row.native_score,
          hard: row.hard_gaps,
          soft: row.soft_gaps,
        })),
      ),
      expected,
      fixture.fixture_id,
    );
  }
  const fixture = regressionFixtures[0];
  const native = Object.values(
    original.matchAll(fixture.native),
  ).flat() as any[];
  const result = evaluateBaselinePathways(
    { modules: ["main"], filters: { types: ["nomad"] } },
    fixture.profile,
  );
  assert.deepEqual(
    result.results.map((row) => row.native_id),
    plain(
      native
        .filter((row) => row.pathway.type === "nomad")
        .map((row) => row.pathway.id),
    ),
  );
});

const studentFields = {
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
} as const;
const studentFixture = {
  age: 24,
  stage: "university",
  education: "bachelor",
  english: "ielts65",
  japanese: "n3",
  german: "b1",
  cash: "3to8",
  tuition: "mid",
  study: "degree",
  offer: "school",
  goals: ["work", "lowCost"],
  limits: [],
};
function wrappedProfile(
  values: Record<string, unknown>,
  fields: Record<string, string>,
) {
  return Object.fromEntries(
    Object.entries(values).map(([field, value]) => [
      fields[field],
      known(value),
    ]),
  ) as UserAgentProfile;
}

test("Student retains both branches, all 42 checks, cases and order from the original evaluator", () => {
  const selectors = [
    {},
    {
      age: 16,
      stage: "alumni",
      education: "highschool",
      english: "none",
      cash: "under1",
      tuition: "zero",
      study: "none",
      offer: "none",
      limits: ["noManual", "noHostFamily", "noShortStay"],
    },
    {
      age: 28,
      stage: "recent",
      study: "vocational",
      offer: "training",
      goals: ["skill", "pr"],
    },
    {
      age: 38,
      stage: "alumni",
      japanese: "none",
      german: "none",
      study: "language",
      offer: "employer",
      cash: "8to20",
      goals: ["leaveFast"],
    },
    {
      age: 50,
      stage: "graduate",
      education: "master",
      study: "short",
      offer: "sponsor",
      goals: [],
      limits: ["noHighTuition", "noRemote", "noLanguageExam"],
    },
    { age: 29, offer: "none", limits: ["noHostFamily"] },
  ];
  for (const changes of selectors) {
    const native = { ...studentFixture, ...changes };
    const expected = plain(
      original.STUDENT_PATHWAYS.map((pathway: any) =>
        original.evaluateStudentPathway(pathway, native),
      )
        .map((row: any) => ({
          id: row.pathway.id,
          status: row.status,
          score: original.scoreStudentResult(row, native),
          branches: row.results,
          best: row.best.branchId,
        }))
        .sort((a: any, b: any) => b.score - a.score),
    );
    const actual = evaluateBaselinePathways(
      { modules: ["student"] },
      wrappedProfile(native, studentFields),
    );
    assert.deepEqual(
      plain(
        actual.results.map((row) => ({
          id: row.native_id,
          status: row.native_status,
          score: row.native_score,
          best: row.branches.find(
            (branch) => branch.branch_id === row.best_branch_id,
          )?.native_branch_id,
          branches: row.branches.map((branch) => ({
            branchId: branch.native_branch_id,
            label: branch.label_original,
            passed: branch.native_passed,
            hardGaps: branch.hard_gaps,
            softGaps: branch.soft_gaps,
          })),
        })),
      ),
      expected,
    );
    assert.equal(actual.results.flatMap((row) => row.branches).length, 15);
    assert.equal(
      actual.results.flatMap((row) => row.condition_states).length,
      42,
    );
    assert.equal(
      actual.results
        .flatMap((row) => row.condition_states)
        .filter((entry) => entry.status === "not_evaluated").length,
      5,
    );
  }
  const nl = evaluateBaselinePathways(
    { modules: ["student"], pathway_ids: ["student:nl-aupair"] },
    { age: known(28), studentOffer: known("school") },
  ).results[0];
  assert.ok(
    nl.condition_states.some(
      (check) =>
        check.fields.includes("studentOffer") && check.status === "met",
    ),
  );
  assert.ok(
    nl.condition_states.some((check) =>
      check.missing_fields.includes("studentLimits"),
    ),
  );
});

const hkFields = {
  degreeLoc: "hkDegreeLoc",
  fullTime: "hkFullTime",
  gradYears: "hkGradYears",
  workExp: "hkWorkExp",
  income: "hkIncome",
  hasOffer: "hkHasOffer",
  hadTtps: "hkHadTtps",
} as const;

test("HK exactly preserves native states, notes, gaps, na and order across 1,536 complete profiles", () => {
  const fixtureRows = original.HK_QUESTIONS.reduce(
    (
      rows: Record<string, string>[],
      question: { id: string; opts: { v: string }[] },
    ) =>
      rows.flatMap((row) =>
        question.opts.map(({ v }) => ({ ...row, [question.id]: v })),
      ),
    [{}],
  );
  assert.equal(fixtureRows.length, 1536);
  let sawNotApplicable = false;
  for (const native of fixtureRows) {
    const expected = plain(
      original.evaluate(native).map((row: any) => ({
        id: row.scheme.id,
        status: row.status,
        gaps: row.gaps,
        notes: row.notes,
      })),
    );
    const result = evaluateBaselinePathways(
      { modules: ["hk"] },
      wrappedProfile(native, hkFields),
    );
    assert.deepEqual(
      plain(
        result.results.map((row) => ({
          id: row.native_id,
          status: row.native_status,
          gaps: [...row.hard_gaps, ...row.soft_gaps],
          notes: row.notes_original,
        })),
      ),
      expected,
      JSON.stringify(native),
    );
    if (
      result.results.some(
        (row) =>
          row.native_status === "na" && row.match_status === "not_applicable",
      )
    )
      sawNotApplicable = true;
  }
  assert.equal(sawNotApplicable, true);
});

test("partial profiles distinguish unsupported units, declined values, prerequisites, and incomplete rules", () => {
  const scope = { modules: ["main"], pathway_ids: ["main:nz-whv"] };
  const full = regressionFixtures[0].profile;
  const partial = {
    ...full,
    age: known({ min: 25, max: 29 }),
    funds: known({ amount: 80000, currency: "CNY", period: "available" }),
    english: { state: "declined" },
  };
  const [unresolved] = evaluateBaselinePathways(scope, partial).results;
  assert.equal(unresolved.native_status, null);
  assert.equal(unresolved.native_score, null);
  assert.equal(unresolved.match_status, "conditional");
  assert.deepEqual(unresolved.mapping_gaps, [
    { field: "age", reason: "unsupported_precision" },
    { field: "english", reason: "declined" },
    { field: "funds", reason: "unsupported_value" },
  ]);
  const [insufficient] = evaluateBaselinePathways(scope, {}).results;
  assert.equal(insufficient.match_status, "insufficient_information");
  const [blocked] = evaluateBaselinePathways(scope, { age: known(65) }).results;
  assert.equal(blocked.match_status, "unmet");
  const [satisfied] = evaluateBaselinePathways(scope, {
    ...full,
    age: known(25),
    degree: known(5),
    funds: known({ amount: 20000, currency: "USD", period: "available" }),
    english: known(4),
  }).results;
  assert.equal(satisfied.match_status, "matched");
  const hkScope = { modules: ["hk"], pathway_ids: ["hk:ttps-b", "hk:iang"] };
  const hk = evaluateBaselinePathways(hkScope, {
    hkDegreeLoc: known("hk"),
    hkFullTime: known("yes"),
    hkWorkExp: known("over3"),
    hkGradYears: known("studying"),
  }).results;
  assert.ok(
    hk.every(
      (row) =>
        row.native_status === "eligible" && row.match_status === "conditional",
    ),
  );
  assert.ok(
    hk.every((row) =>
      row.condition_states.some((entry) => entry.uncertainty_reason),
    ),
  );
  const [missingHkIncome] = evaluateBaselinePathways(
    { modules: ["hk"], pathway_ids: ["hk:ttps-a"] },
    { funds: known(1000000) },
  ).results;
  assert.equal(missingHkIncome.native_status, null);
  assert.deepEqual(missingHkIncome.missing_fields, ["hkIncome"]);
  assert.equal(
    missingHkIncome.condition_states[0].unit,
    "HKD_rolling_12_months",
  );
  const [placeholder] = evaluateBaselinePathways(
    { modules: ["student"], pathway_ids: ["student:georgia-long-stay"] },
    {},
  ).results;
  assert.equal(placeholder.native_status, "eligible");
  assert.equal(placeholder.match_status, "insufficient_information");
  assert.equal(placeholder.condition_states[0].status, "not_evaluated");
});

test("scoped requirements and native filters preserve boundaries without coercing module types", () => {
  const scope = {
    modules: ["main"],
    filters: { destinations: ["德国"], regions: ["eu"], excludes: ["noLang"] },
  };
  const rows = listBaselinePathways(scope);
  assert.ok(rows.some((row) => row.destination === "欧盟"));
  const unresolved = evaluateBaselinePathways(scope, {});
  assert.ok(
    unresolved.unresolved_exclusions.some((row) =>
      row.fields.includes("english"),
    ),
  );
  const compareScope = {
    modules: ["student", "hk"],
    pathway_ids: ["student:ca-coop", "hk:asmtp"],
  };
  const rules = describePathwayRequirements(compareScope);
  assert.equal(rules.length, 2);
  assert.deepEqual(
    rules.find((row) => row.pathway_id === "hk:asmtp")?.rules[0].fields,
    ["hkHasOffer"],
  );
  assert.ok(
    rules
      .find((row) => row.pathway_id === "student:ca-coop")
      ?.rules.some((rule) => rule.fields.includes("studentOffer")),
  );
  assert.throws(
    () =>
      listBaselinePathways({
        modules: ["student"],
        filters: { excludes: ["noOffer"] },
      }),
    /VALIDATION_ERROR/,
  );
  assert.throws(
    () =>
      listBaselinePathways({
        modules: ["hk"],
        filters: { types: ["training"] },
      }),
    /VALIDATION_ERROR/,
  );
  assert.throws(
    () =>
      listBaselinePathways({
        modules: ["main"],
        pathway_ids: ["student:nz-whv"],
      }),
    /VALIDATION_ERROR/,
  );
  assert.throws(
    () => evaluateBaselinePathways(scope, { age: known("25") }),
    /VALIDATION_ERROR/,
  );
});

test("only pathways with their own age condition read confirmed ages", () => {
  const scope = {
    modules: ["main", "hk"],
    pathway_ids: ["main:sg-whp", "hk:ttps-a"],
  };
  const full = {
    degree: known(3),
    studyLoc: known("uk"),
    hkIncome: known("over250"),
  } satisfies UserAgentProfile;
  const unaffected = evaluateBaselinePathways(scope, full).results.find(
    (row) => row.pathway_id === "hk:ttps-a",
  );
  assert.ok(unaffected);
  assert.ok(unaffected.condition_states.length);
  assert.ok(
    !unaffected.condition_states.some((condition) =>
      condition.fields.includes("age"),
    ),
  );
  for (const [age, expected] of [
    [known(14), "unmet"],
    [known(81), "unmet"],
    [known(105), "unmet"],
    [known(24), "met"],
    [known({ min: 14, max: 14 }), "unmet"],
    [known({ min: 14, max: 81 }), "unknown"],
    [undefined, "unknown"],
    [{ state: "unknown" }, "unknown"],
    [{ state: "declined" }, "unknown"],
    [{ state: "not_applicable" }, "unknown"],
  ] satisfies Array<[UserAgentProfile["age"], string]>) {
    const { results } = evaluateBaselinePathways(
      scope,
      age ? { ...full, age } : full,
    );
    assert.equal(results.length, 2);
    const ageCondition = results
      .find((row) => row.pathway_id === "main:sg-whp")
      ?.condition_states.find(
        (condition) => condition.rule_id === "main:sg-whp/req.age",
      );
    assert.equal(ageCondition?.status, expected, JSON.stringify(age));
    assert.deepEqual(
      results.find((row) => row.pathway_id === "hk:ttps-a"),
      unaffected,
    );
  }
  for (const value of [-1, 18.5, "21", { min: 81, max: 14 }]) {
    assert.throws(
      () =>
        evaluateBaselinePathways(scope, {
          ...full,
          age: known(value),
        } as UserAgentProfile),
      {
        code: "VALIDATION_ERROR",
      },
    );
  }
});
