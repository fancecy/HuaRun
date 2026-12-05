import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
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
  assert.match(
    ready.why.en,
    /baseline factors.+eligibility remains unverified/,
  );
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
  const { app } = await createApp(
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
  const ids = new Set<string>();
  const firstByGroup = [];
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
      assert.equal(result.pagination.total, triage.totals[group]);
      for (const pathway of result.results) {
        assert.equal(pathway.triage.category, group);
        if (total++ === 0) firstByGroup.push(pathway);
        assert.equal(ids.has(pathway.pathway_id), false);
        ids.add(pathway.pathway_id);
      }
      cursor = result.pagination.next_cursor;
    } while (cursor !== null);
    assert.equal(total, triage.totals[group]);
  }
  assert.deepEqual(
    ids,
    new Set(
      listBaselinePathways(wholeCatalogue).map(({ pathway_id }) => pathway_id),
    ),
  );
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
  const compared = await app.inject({
    method: "POST",
    url: base + "/comparisons",
    headers: {
      ...headers,
      "if-match": String(revision.revision),
      "idempotency-key": crypto.randomUUID(),
    },
    payload: {
      profile_revision_id: revision.profile_revision_id,
      pathway_ids: pair.map(({ pathway_id }) => pathway_id),
      source_turn_ids: [turn.turn_id],
    },
  });
  assert.equal(compared.statusCode, 201, compared.body);
  assert.deepEqual(
    compared.json().data.columns.map(({ triage }: any) => triage),
    pair.map(({ triage }) => triage),
  );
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
});
