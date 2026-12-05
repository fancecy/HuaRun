import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  comparisonPageInput,
  comparisonPages,
} from "../../client/assistant-compare.js";
import type { UserAgentProfile } from "../../shared/user-agent-profile.js";
import {
  evaluateBaselinePathways,
  listBaselinePathways,
  type PathwayId,
} from "../../server/adapters/module-adapters.js";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  classifyPathway,
  orderTriage,
  preparationLevels,
  legacyTriageVersion,
  triageVersion,
  triageCategories,
} from "../../server/rules/pathway-triage.js";
import { asReference } from "../../server/rules/reference-policy.js";

const as_of = "2026-12-05";
const known = <T>(value: T) => ({ state: "known", value }) as const;
const wholeCatalogue = { modules: ["main", "student", "hk"] };
const background: UserAgentProfile = {
  age: known(28),
  degree: known(3),
  workExp: known(5),
  funds: known({ currency: "USD", amount: 30000, period: "available" }),
  currentResidence: known("CA"),
};

function evaluate(path: PathwayId, profile: UserAgentProfile, day = as_of) {
  const [row] = evaluateBaselinePathways(
    { modules: [path.split(":")[0]], pathway_ids: [path] },
    profile,
  ).results;
  assert.ok(row, path);
  const reference = asReference(row, day);
  return {
    row: reference,
    triage: classifyPathway(reference, profile, { as_of: day }, null),
  };
}

test("triage uses actual modeled factors, keeps known source conflicts and prevents cash-only investment readiness", () => {
  const ready = evaluate("main:jp-language-school", background).triage;
  assert.equal(ready.category, "ready_now");
  assert.match(ready.why.en, /baseline factors, including/);
  assert.ok(ready.confirmed_fact_fields.includes("degree"));
  assert.equal(
    evaluate("main:jp-language-school", {
      ...background,
      funds: { state: "declined" },
    }).triage.category,
    "preparation_needed",
  );
  const finance = evaluate("main:jp-language-school", {
    ...background,
    funds: known({ currency: "USD", amount: 100, period: "available" }),
  }).triage;
  assert.equal(finance.subreason, "actionable_preparation");
  assert.match(finance.next_action.en, /funds/);
  for (const id of [
    "main:bg-startup",
    "main:fr-entrepreneur",
    "main:th-dtv",
    "main:kr-d10",
  ] as const)
    assert.equal(
      evaluate(id, background).triage.category,
      "preparation_needed",
      id,
    );
  for (const id of [
    "main:ge-visafree",
    "student:georgia-long-stay",
    "student:wwoof-global",
  ] as const)
    assert.equal(
      evaluate(id, background).triage.subreason,
      "exploratory_research",
      id,
    );
});

test("difficulty measures the selected branch’s next step and prefers an honest unknown to a confirmed shortfall", () => {
  const route = "main:jp-gijinkoku";
  const rating = (profile: UserAgentProfile) =>
    evaluate(route, profile).triage.preparation_difficulty!;
  const ask = rating(background);
  assert.equal(ask.level, "easy");
  assert.match(
    ask.reason.en,
    /Confirm whether you already have a qualifying offer/,
  );
  assert.deepEqual(
    rating({ ...background, hasOffer: { state: "declined" } }),
    ask,
  );
  assert.deepEqual(
    rating({ ...background, hasOffer: known(true) }),
    ask,
    "An unscoped offer needs confirmation in the destination",
  );
  const many = rating({ age: known(28) });
  assert.equal(many.level, "moderate");
  assert.match(many.reason.en, /education/);
  assert.match(many.reason.en, /offer/);
  const noOffer = rating({ ...background, hasOffer: known(false) });
  assert.equal(noOffer.level, "hard");
  assert.match(noOffer.reason.en, /Secure a qualifying offer/);
  assert.equal(
    evaluate("main:jp-language-school", {
      ...background,
      funds: known({ currency: "USD", amount: 100, period: "available" }),
    }).triage.preparation_difficulty?.level,
    "hard",
  );
  assert.equal(
    evaluate("main:it-study", { ...background, english: known(0) }).triage
      .preparation_difficulty?.level,
    "moderate",
  );
  for (const path of [
    "main:ge-visafree",
    "student:nz-whv",
    "main:uk-hpi",
    "student:wwoof-global",
  ] as const)
    assert.equal(
      evaluate(path, background).triage.preparation_difficulty?.level,
      "not_rated",
      path,
    );
  for (const path of ["main:jp-language-school", "main:sg-whp"] as const)
    assert.equal(
      evaluate(path, background).triage.preparation_difficulty,
      undefined,
    );

  const { row } = evaluate(route, background);
  const offer = row.condition_states.find((c) =>
    c.fields.includes("hasOffer"),
  )!;
  const first = { ...offer, branch_id: "missing-a" };
  const second = { ...offer, branch_id: "unused-b", status: "unmet" as const };
  const branches = [
    [first, { ...first, rule_id: "repeat" }],
    [second, second, second],
  ].map((conditions) => ({
    branch_id: conditions[0].branch_id,
    native_branch_id: conditions[0].branch_id,
    label_original: conditions[0].branch_id,
    native_passed: null,
    hard_gaps: [],
    soft_gaps: [],
    conditions,
  }));
  const result = classifyPathway(
    {
      ...row,
      branches,
      condition_states: branches.flatMap((b) => b.conditions),
    },
    background,
    { as_of },
    null,
  );
  assert.equal(result.branch_id, "missing-a");
  assert.equal(
    result.preparation_difficulty?.level,
    "easy",
    "A repeated question and gaps in a different branch add no effort",
  );
});

test("only applicable exact official assertions can establish a decisive blocker or programme discontinuation", () => {
  const above = evaluate("main:sg-whp", { age: known(28) }).triage;
  assert.equal(above.category, "not_feasible");
  assert.deepEqual(above.rule_ids, ["main:sg-whp/req.age"]);
  assert.equal(above.proof[0].observed_on, as_of);
  assert.match(above.proof[0].source_url, /^https:\/\/www\.mom\.gov\.sg\//);
  assert.match(above.why.zh, /28.*25/);
  for (const profile of [
    { age: known(14) },
    { age: { state: "unknown" } },
    { age: known({ min: 28, max: 35 }) },
  ] as const)
    assert.equal(
      evaluate("main:sg-whp", profile).triage.category,
      "preparation_needed",
    );
  assert.equal(
    evaluate("main:sg-whp", { age: known(28) }, "2026-12-04").triage.category,
    "preparation_needed",
  );
  const permanent = evaluate("main:dk-establishment", {}).triage;
  assert.equal(permanent.subreason, "permanently_discontinued");
  assert.equal(permanent.proof[0].effective_on, "2023-04-01");
  assert.match(permanent.why.en, /first applications.*Extensions/);
  assert.equal(
    evaluate("student:nz-whv", { age: known(28) }).triage.subreason,
    "temporary_intake_wait",
  );
  const australia = evaluate("main:au-whv462", {
    age: known(28),
    nationality: known(["CN"]),
  }).triage;
  assert.equal(australia.subreason, "verification_needed");
  assert.match(australia.why.en, /specific first-application ballot cohort/);
});

test("qualifying graduation and previous grant proof stay limited to Hong Kong's specific initial route", () => {
  const expired: UserAgentProfile = {
    hkDegreeLoc: known("listed"),
    hkGradYears: known("over5"),
    graduation: known({ status: "graduated", date: "2020-03-05" }),
  };
  assert.equal(evaluate("hk:ttps-c", expired).triage.category, "not_feasible");
  assert.match(
    evaluate("hk:ttps-c", expired).triage.why.en,
    /2020-03-05.+Category C/,
  );
  assert.equal(
    evaluate("hk:ttps-b", expired).triage.category,
    "preparation_needed",
  );
  assert.equal(
    evaluate("hk:ttps-c", {
      ...expired,
      graduation: known({ status: "graduated", date: "2020" }),
    }).triage.category,
    "preparation_needed",
  );
  assert.equal(
    evaluate("hk:ttps-c", {
      ...expired,
      graduation: known({ status: "graduated", date: "2021-12-05" }),
    }).triage.category,
    "preparation_needed",
  );
  assert.equal(
    evaluate("hk:ttps-c", { ...expired, hkDegreeLoc: known("hk") }).triage
      .category,
    "preparation_needed",
  );
  for (const path of ["hk:ttps-a", "hk:ttps-b", "hk:ttps-c"] as const) {
    const priorGrant = evaluate(path, { hkHadTtps: known("yes") }).triage;
    assert.equal(priorGrant.category, "not_feasible");
    assert.match(priorGrant.why.en, /initial grant.*Extensions/);
    assert.equal(priorGrant.proof[0].effective_on, null);
  }
  assert.equal(
    evaluate("hk:iang", { hkHadTtps: known("yes") }).triage.category,
    "preparation_needed",
  );
});

test("one plausible alternate branch remains usable and a soft preference does not become an entry restriction", () => {
  const { row } = evaluate("main:jp-language-school", background);
  const first = row.condition_states.find(
    ({ status, fields }) => status === "met" && fields.includes("degree"),
  )!;
  assert.ok(first);
  const proof = {
    source_url: "https://example.test/official-controlled-fixture",
    section: "Scope of the controlled branch",
    observed_on: as_of,
    effective_on: null,
    rule_id: first.rule_id,
  };
  const branches = ["expired", "different"].map((branch_id) => ({
    branch_id,
    native_branch_id: branch_id,
    label_original: branch_id,
    native_passed: null,
    hard_gaps: [],
    soft_gaps: [],
    conditions: [
      { ...first, branch_id },
      {
        ...first,
        kind: "soft" as const,
        branch_id,
        fields: ["studentLimits" as const],
        status: "unmet" as const,
      },
    ],
  }));
  const alternative = {
    ...row,
    condition_states: branches.flatMap(({ conditions }) => conditions),
    branches,
  };
  const certified = {
    pathway_id: row.pathway_id,
    branch_id: "expired",
    fact_fields: ["age" as const],
    why: {
      en: "The controlled deadline passed.",
      zh: "此受控示例的时限已经届满。",
    },
    source: proof,
  };
  assert.equal(
    classifyPathway(alternative, background, { as_of }, null, [certified])
      .branch_id,
    "different",
  );
  assert.equal(
    classifyPathway(alternative, background, { as_of }, null, [certified])
      .category,
    "ready_now",
  );
  assert.equal(
    classifyPathway(alternative, background, { as_of }, null, [
      certified,
      { ...certified, branch_id: "different" },
    ]).category,
    "not_feasible",
  );
  assert.equal(
    classifyPathway(
      alternative,
      { ...background, age: { state: "declined" } },
      { as_of },
      null,
      [certified, { ...certified, branch_id: "different" }],
    ).category,
    "ready_now",
  );
});

test("normal owned status pages preserve all group memberships and maintain one triage identity across detail and comparison", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "huarun-pathway-triage-"));
  const origin = "http://127.0.0.1:3100";
  const { app, store } = await createApp(
    loadConfig({
      APP_ENV: "test",
      APP_ORIGIN: origin,
      RUNTIME_DATA_DIR: root,
      DATA_MODE: "published_only",
      PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
      LLM_PROVIDER: "mock",
      LLM_API_KEY: "",
      PUBLIC_LIVE_ENABLED: "false",
      POLICY_LIVE_ENABLED: "false",
    }),
  );
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  });
  const opened = await app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  assert.equal(opened.statusCode, 201, opened.body);
  const session = opened.json().data;
  const base = "/api/v1/sessions/" + session.session_id;
  const headers = {
    origin,
    cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
    "x-csrf-token": session.csrf_token,
  };
  const saved = await app.inject({
    method: "PATCH",
    url: base + "/profile",
    headers: { ...headers, "if-match": String(session.revision) },
    payload: {
      profile: {
        ...background,
        employmentGoal: known("work abroad"),
        languageQualifications: known([
          { language: "en", test: "IELTS", scale: "0_to_9", score: 7 },
        ]),
      },
    },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const revision = saved.json().data;
  const submitted = await app.inject({
    method: "POST",
    url: base + "/turns",
    headers: { ...headers, "idempotency-key": crypto.randomUUID() },
    payload: {
      message: "Could you help me explore work paths?",
      expected_profile_revision_id: revision.profile_revision_id,
    },
  });
  assert.equal(submitted.statusCode, 202, submitted.body);
  const turn = submitted.json().data;
  let completed;
  for (let n = 0; n < 160; n++) {
    completed = (await app.inject({ url: turn.status_url, headers })).json()
      .data;
    if (!["queued", "running"].includes(completed.state)) break;
    await sleep(10);
  }
  assert.equal(completed.state, "succeeded", JSON.stringify(completed.error));
  const triage = completed.result.triage;
  assert.deepEqual(triage.scope, wholeCatalogue);
  assert.equal(triage.total, 190);
  assert.ok(completed.result.questions.length <= 2);
  assert.ok(
    completed.result.questions.every(
      ({ field }: any) => field !== "english" && field !== "studentEnglish",
    ),
  );
  const triageById = new Map<string, unknown>();
  const destinations = Object.fromEntries(
    listBaselinePathways(wholeCatalogue).map(
      ({ pathway_id, destination, destination_label }) => [
        pathway_id,
        { code: destination, label: destination_label },
      ],
    ),
  );
  assert.deepEqual(completed.result.comparison_destinations, destinations);
  const firstByGroup = [];
  const levels: number[] = [];
  const expectedMembers: Record<string, string[]> = {
    other: [],
    easy: [], moderate: [], hard: [], not_rated: [],
  };
  for (const group of triageCategories) {
    let cursor: string | null = "0",
      total = 0;
    do {
      const page = await app.inject({
        url: `${turn.status_url}?group=${group}&cursor=${cursor}&limit=17&pagination_identity=${triage.pagination_identity}`,
        headers,
      });
      assert.equal(page.statusCode, 200, page.body);
      const result = page.json().data.result;
      assert.deepEqual(result.triage, triage);
      assert.deepEqual(result.comparison_destinations, destinations);
      assert.deepEqual(
        result.comparison_members,
        completed.result.comparison_members,
      );
      assert.equal(result.pagination.total, triage.totals[group]);
      for (const pathway of result.results) {
        assert.equal(pathway.triage.category, group);
        if (group === "preparation_needed") {
          const difficulty = pathway.triage.preparation_difficulty;
          expectedMembers[difficulty.level].push(pathway.pathway_id);
          assert.ok(difficulty.reason.en.length);
          if (difficulty.level !== "not_rated")
            assert.deepEqual(pathway.triage.next_action, difficulty.reason);
          const level = preparationLevels.indexOf(difficulty.level);
          assert.ok(level >= 0);
          levels.push(level);
        } else {
          expectedMembers.other.push(pathway.pathway_id);
          assert.equal(pathway.triage.preparation_difficulty, undefined);
        }
        if (total++ === 0) firstByGroup.push(pathway);
        assert.equal(triageById.has(pathway.pathway_id), false);
        triageById.set(pathway.pathway_id, pathway.triage);
      }
      cursor = result.pagination.next_cursor;
    } while (cursor !== null);
    assert.equal(total, triage.totals[group]);
  }
  assert.deepEqual(
    new Set(triageById.keys()),
    new Set(
      listBaselinePathways(wholeCatalogue).map(({ pathway_id }) => pathway_id),
    ),
  );
  assert.deepEqual(
    levels,
    [...levels].sort(),
    "Pagination keeps global difficulty order",
  );
  assert.equal(new Set(levels).size, 4);
  assert.deepEqual(completed.result.comparison_members, expectedMembers);
  const pair = firstByGroup.slice(0, 2);
  assert.equal(pair.length, 2);
  for (const row of pair) {
    const url = `${base}/pathways/${row.pathway_id}`;
    const detail = await app.inject({ url, headers });
    assert.equal(detail.statusCode, 200, detail.body);
    assert.deepEqual(detail.json().data.result.triage, row.triage);
    const evidence = await app.inject({ url: url + "/evidence", headers });
    assert.deepEqual(evidence.json().data.triage, row.triage);
  }
  const ids = [...triageById.keys()];
  const compare = (fields: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: base + "/comparisons",
      headers: {
        ...headers,
        "if-match": String(revision.revision),
        "idempotency-key": crypto.randomUUID(),
      },
      payload: {
        profile_revision_id: revision.profile_revision_id,
        source_turn_ids: [turn.turn_id],
        ...fields,
      },
    });
  for (const page of [...comparisonPages(ids), [ids[ids.length - 1]]]) {
    const compared = await compare(comparisonPageInput(page, ids));
    assert.equal(compared.statusCode, 201, compared.body);
    const response = await app.inject({
      url: "/api/v1/comparisons/" + compared.json().data.run_id,
      headers,
    });
    assert.equal(response.statusCode, 200, response.body);
    const result = response.json().data;
    assert.deepEqual(result.provenance, completed.result.provenance);
    assert.deepEqual(
      result.columns.map(({ pathway_id }: any) => pathway_id),
      page,
    );
    assert.deepEqual(
      result.columns.map(({ triage }: any) => triage),
      page.map((id) => triageById.get(id)),
    );
    for (const row of result.rows)
      assert.deepEqual(
        row.values.map(({ pathway_id }: any) => pathway_id),
        page,
      );
    if (page.length === 1) {
      assert.ok(
        result.rows.every(({ values }: any) => values[0].state !== "incomparable"),
      );
      const url = base + "/experiment/events";
      const logged = await app.inject({
        method: "POST",
        url,
        headers: { ...headers, "if-match": String(revision.revision) },
        payload: { event_type: "comparison_shown", run_id: result.run_id },
      });
      assert.equal(logged.statusCode, 200, logged.body);
      const events = (await app.inject({ url, headers })).json().data.events;
      const event = events.find(
        ({ event_type, payload }: any) =>
          event_type === "comparison_shown" && payload.run_id === result.run_id,
      );
      assert.deepEqual(
        event.payload.pathways.map(({ pathway_id }: any) => pathway_id),
        page,
      );
    }
  }
  for (const fields of [
    { pathway_ids: ids.slice(0, 1) },
    { pathway_ids: ids.slice(0, 7) },
    { pathway_ids: ids.slice(0, 2), display_pathway_id: ids[2] },
    {
      pathway_ids: ids.slice(0, 2),
      display_pathway_id: ids[0],
      source_turn_ids: undefined,
    },
  ])
    assert.equal((await compare(fields)).statusCode, 422);
  const extraneous = await compare({
    pathway_ids: [ids[0], "main:outside"],
    display_pathway_id: ids[0],
  });
  assert.equal(extraneous.statusCode, 409);
  const stale = await app.inject({
    url: `${turn.status_url}?group=ready_now&pagination_identity=${"a".repeat(64)}`,
    headers,
  });
  assert.equal(stale.statusCode, 409, stale.body);
  assert.equal(
    (await app.inject({ url: turn.status_url + "?group=unknown", headers }))
      .statusCode,
    422,
  );
  assert.equal(
    (await app.inject({ url: turn.status_url + "?group=ready_now" }))
      .statusCode,
    401,
  );

  // Replay an authentic v1 envelope shape in this isolated store. Projecting
  // it should neither trigger another plan nor rewrite the stored evidence.
  const original = (await store.turn(turn.turn_id))!.result;
  assert.equal(original.comparison_members, undefined);
  assert.equal(original.comparison_destinations, undefined);
  const legacy = structuredClone(original);
  legacy.triage.schema_version = legacyTriageVersion;
  legacy.triage.pagination_identity = "b".repeat(64);
  for (const row of legacy.results) {
    delete row.triage.preparation_difficulty;
    delete row.primary_source;
    if (row.triage.category === "ready_now" && row.reference)
      row.triage.why.en += " Current official eligibility remains unverified.";
  }
  legacy.results = orderTriage(legacy.results, revision.profile, true);
  await store.db
    .prepare("UPDATE turns SET result=? WHERE id=?")
    .run(JSON.stringify(legacy), turn.turn_id);
  const check = async (isStale: boolean) => {
    const page = await app.inject({
      url: turn.status_url + "?limit=100",
      headers,
    });
    assert.equal(page.statusCode, 200, page.body);
    const data = page.json().data;
    assert.equal(data.stale, isStale);
    assert.equal(data.result.triage.schema_version, triageVersion);
    assert.deepEqual(data.result.triage, original.triage);
    assert.deepEqual(data.result.comparison_members, expectedMembers);
    assert.deepEqual(data.result.comparison_destinations, destinations);
    assert.deepEqual(data.result.results, original.results.slice(0, 100));
    assert.deepEqual(data.trace, completed.trace);
    assert.deepEqual((await store.turn(turn.turn_id))!.result, legacy);
  };
  await check(false);
  assert.equal(
    (
      await app.inject({
        url:
          turn.status_url +
          "?pagination_identity=" +
          legacy.triage.pagination_identity,
        headers,
      })
    ).statusCode,
    409,
  );
  const edited = await app.inject({
    method: "PATCH",
    url: base + "/profile",
    headers: { ...headers, "if-match": String(revision.revision) },
    payload: { profile: { hasOffer: known(false) } },
  });
  assert.equal(edited.statusCode, 200, edited.body);
  await check(true);
});
