import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, type TestContext } from "node:test";
import { userAgentLiveCase as example } from "../../shared/user-agent-live-fixtures.js";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  DeepSeekProvider,
  MockProvider,
  type ProviderRequest,
  type Provider,
} from "../../server/llm/provider.js";
import {
  requireUserAgentLiveStep,
  userAgentLiveManifestHash,
} from "../../server/agents/user-agent-live.js";
import {
  listBaselinePathways,
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
} from "../../server/adapters/module-adapters.js";
import {
  recommendationPolicy,
  referenceSummary,
} from "../../server/rules/reference-policy.js";
import { groundedBackground } from "../../server/agents/user-agent-background.js";
import { groundProfileEvidence } from "../../server/agents/user-agent-chinese-profile.js";
import { destinationIntent } from "../../server/agents/user-agent-destination-intent.js";

const origin = "http://127.0.0.1:3100";
const seed = example.profiles[0];
const complete = example.profiles[2];

class RecordingProvider extends MockProvider {
  requests: ProviderRequest[] = [];
  override async generate(request: ProviderRequest) {
    this.requests.push(request);
    return super.generate(request);
  }
}

async function setup(
  t: TestContext,
  provider = new RecordingProvider(),
  extras: Record<string, string> = {},
  transport?: Provider | ((config: ReturnType<typeof loadConfig>) => Provider),
) {
  const temp = mkdtempSync(join(tmpdir(), "huarun-ua04-"));
  const file = join(temp, "replay.json");
  writeFileSync(
    file,
    JSON.stringify({
      schema_version: "huarun-replay-fixtures-1",
      fixtures: example.profiles.map((profile, n) => ({
        fixture_id: `test-state-${n + 1}`,
        profile,
      })),
    }),
  );
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    LLM_PROVIDER: "mock",
    LIVE_SMOKE_ENABLED: "false",
    LIVE_API_USER_APPROVED: "false",
    LLM_API_KEY: "",
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
    RULE_REPLAY_FIXTURES_FILE: file,
    RUNTIME_DATA_DIR: join(temp, "runtime"),
    ...extras,
  });
  const f = await createApp(
    config,
    typeof transport === "function"
      ? transport(config)
      : (transport ?? provider),
  );
  t.after(async () => {
    await f.app.close();
    rmSync(temp, { recursive: true, force: true });
  });
  const open = async (previousCookie?: string) => {
    const created = await f.app.inject({
      method: "POST",
      url: "/api/v1/sessions",
      headers: {
        origin,
        ...(previousCookie ? { cookie: previousCookie } : {}),
      },
      payload: { workflow: "user_agent" },
    });
    assert.equal(created.statusCode, 201);
    const cookie = created.cookies[0].name + "=" + created.cookies[0].value;
    const profile = created.json().data;
    const base = "/api/v1/sessions/" + profile.session_id;
    const headers = { origin, cookie, "x-csrf-token": profile.csrf_token };
    const update = (response: any) => {
      assert.equal(response.statusCode, 200);
      Object.assign(profile, response.json().data);
    };
    return {
      base,
      headers,
      profile,
      async save(value: object) {
        update(
          await f.app.inject({
            method: "PATCH",
            url: base + "/profile",
            headers: { ...headers, "if-match": String(profile.revision) },
            payload: { profile: value },
          }),
        );
      },
      async review(patch: any, field?: string) {
        assert.ok(
          patch.candidates.some(
            (candidate: any) => !field || candidate.field === field,
          ),
        );
        update(
          await f.app.inject({
            method: "POST",
            url: base + "/profile/candidates/" + patch.patch_id + "/resolve",
            headers: { ...headers, "if-match": String(profile.revision) },
            payload: {
              decisions: patch.candidates.map((entry: any) => ({
                candidate_id: entry.candidate_id,
                action: !field || entry.field === field ? "accept" : "discard",
              })),
            },
          }),
        );
      },
      async append(message: string) {
        const response = await f.app.inject({
          method: "POST",
          url: base + "/messages",
          headers: { ...headers, "idempotency-key": crypto.randomUUID() },
          payload: {
            message,
            expected_profile_revision_id: profile.profile_revision_id,
          },
        });
        assert.equal(response.statusCode, 201);
      },
      submit(
        body: object,
        key = crypto.randomUUID(),
        extra: Record<string, string> = {},
      ) {
        return f.app.inject({
          method: "POST",
          url: base + "/turns",
          headers: { ...headers, "idempotency-key": key, ...extra },
          payload: {
            expected_profile_revision_id: profile.profile_revision_id,
            ...body,
          },
        });
      },
      async poll(response: any) {
        assert.equal(response.statusCode, 202, response.body);
        for (let n = 0; n < 300; n++) {
          const status = await f.app.inject({
            url: response.json().data.status_url,
            headers: { cookie },
          });
          assert.equal(status.statusCode, 200);
          if (!["queued", "running"].includes(status.json().data.state))
            return status.json().data;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error("poll deadline");
      },
    };
  };
  return { ...f, config, provider, open };
}

test("actual Mock tool loop extracts, confirms, asks for a real missing field, screens, and compares after refresh", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  await owner.save(seed);

  const first = await owner.poll(
    await owner.submit({
      message: example.steps[0].message,
      scope: example.scope,
    }),
  );
  assert.equal(first.state, "succeeded", JSON.stringify(first.error));
  assert.equal(first.result.kind, "needs_confirmation");
  assert.equal(first.result.pending_patch.candidates[0].field, "age");
  const refreshed = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(refreshed.profile.age, undefined);
  assert.equal(
    refreshed.pending_patch.candidates[0].span.text,
    "I am 28 years old",
  );
  assert.equal(first.trace.tools[0].tool_name, "update_user_profile");
  assert.deepEqual(first.trace.tools[0].field_ids, ["age"]);
  assert.ok(!JSON.stringify(first.trace).includes("28 years old"));
  await owner.review(first.result.pending_patch, "age");

  const followup = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(followup.state, "succeeded", JSON.stringify(followup.error));
  assert.equal(followup.result.kind, "follow_up");
  assert.deepEqual(followup.result.selection_scope, example.scope);
  assert.ok(
    followup.result.questions.some(
      (question: any) => question.field === "funds",
    ),
  );
  assert.equal(followup.trace.tools[0].tool_name, "get_profile_requirements");
  const afterFollowup = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(
    afterFollowup.conversation.messages.filter(
      (entry: any) => entry.role === "user",
    ).length,
    1,
  );

  const funding = await owner.poll(
    await owner.submit({ message: example.steps[2].message }),
  );
  assert.equal(funding.state, "succeeded", JSON.stringify(funding.error));
  assert.equal(funding.result.kind, "needs_confirmation");
  await owner.review(funding.result.pending_patch, "funds");
  const result = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(result.state, "succeeded", JSON.stringify(result.error));
  assert.equal(
    result.result.rule_selection.provenance.profile_revision_id,
    owner.profile.profile_revision_id,
  );
  assert.deepEqual(
    result.result.results.map((row: any) => row.pathway_id).sort(),
    [...example.scope.pathway_ids!].sort(),
  );
  assert.deepEqual(
    result.trace.tools.map((tool: any) => tool.tool_name),
    ["match_pathways", "get_policy_evidence"],
  );
  for (const trace of result.trace.tools) {
    assert.ok(
      f.provider.requests.some((request) =>
        request.messages.some(
          (m) => m.role === "tool" && m.tool_call_id === trace.tool_call_id,
        ),
      ),
    );
  }
  assert.ok(
    result.result.results.every((row: any) => row.qualification_status),
  );
  const compared = await f.app.inject({
    method: "POST",
    url: owner.base + "/comparisons",
    headers: {
      ...owner.headers,
      "if-match": String(owner.profile.revision),
      "idempotency-key": "ua04-test-compare",
    },
    payload: {
      profile_revision_id: owner.profile.profile_revision_id,
      pathway_ids: example.scope.pathway_ids,
      source_turn_ids: [result.turn_id],
    },
  });
  assert.equal(compared.statusCode, 201, compared.body);
  assert.equal(
    compared.json().data.provenance.as_of,
    result.result.provenance.as_of,
  );
});

test("explicit conditional screening preserves pending suggestions and only uses confirmed values", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  await owner.save(seed);
  const initial = await owner.poll(
    await owner.submit({
      message: example.steps[0].message,
      scope: example.scope,
    }),
  );
  const awaiting = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(awaiting.result.kind, "needs_confirmation");
  assert.equal(awaiting.trace.tools.length, 0);
  const partial = await owner.poll(
    await owner.submit({ action: "show_conditional_results" }),
  );
  assert.equal(partial.state, "succeeded", JSON.stringify(partial.error));
  assert.equal(partial.result.kind, "conditional_results");
  assert.ok(
    partial.result.results.every((row: any) =>
      row.missing_fields.includes("age"),
    ),
  );
  const fresh = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(
    fresh.pending_patch.patch_id,
    initial.result.pending_patch.patch_id,
  );
  assert.equal(fresh.profile.age, undefined);
});

test("publication absence still permits safe profile extraction; salary and negated qualifications do not become known facts", async (t) => {
  const f = await setup(t, new RecordingProvider(), {
    DATA_MODE: "published_only",
  });
  const owner = await f.open();
  const proposed = await owner.poll(
    await owner.submit({
      message:
        "I am 29 years old. I do not have a bachelor degree. My monthly salary is USD 3,000.",
    }),
  );
  assert.equal(proposed.state, "succeeded", JSON.stringify(proposed.error));
  assert.deepEqual(
    proposed.result.pending_patch.candidates.map(
      (candidate: any) => candidate.field,
    ),
    ["age"],
  );
  await owner.review(proposed.result.pending_patch, "age");
  const refused = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(refused.state, "failed");
  assert.equal(refused.error.code, "NO_PUBLISHED_RELEASE");
  assert.equal(refused.trace.tools.length, 0);
  assert.equal(refused.trace.invocations.length, 0);
});

test("ordinary public Mock planning reaches all 190 ranked reference candidates with no reviewed release", async (t) => {
  const f = await setup(t, new RecordingProvider(), {
    DATA_MODE: "published_only",
    PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
  });
  const active = await f.app.inject({ url: "/api/v1/releases/active" });
  assert.equal(active.statusCode, 200, active.body);
  assert.equal(active.json().data.release_id, null);
  assert.equal(active.json().data.catalogue_candidate_count, 190);
  assert.equal(active.json().data.recommendable_pathway_count, 0);
  assert.deepEqual(
    active.json().data.recommendation_policy,
    recommendationPolicy,
  );

  const owner = await f.open();
  const first = await owner.poll(
    await owner.submit({ message: "Could you help me plan?" }),
  );
  assert.equal(first.result.kind, "follow_up");
  assert.equal(first.result.background_required, true);
  assert.match(
    first.result.display_message,
    /briefly describe your background/i,
  );
  assert.deepEqual(first.result.questions, []);
  assert.deepEqual(first.result.results, []);
  await owner.save({
    age: { state: "known", value: 28 },
    hasOffer: { state: "known", value: true },
  });
  const admitted = await owner.submit({ action: "continue" });
  const completed = await owner.poll(admitted);
  assert.equal(completed.state, "succeeded", JSON.stringify(completed.error));
  assert.equal(completed.result.provenance.release_id, null);
  assert.equal(completed.result.triage.total, 190);
  assert.ok(completed.result.questions.length <= 2);
  assert.ok(
    !completed.result.questions.some(
      ({ field }: any) => field === "destinationPreferences",
    ),
  );
  assert.deepEqual(
    completed.result.provenance.recommendation_policy,
    recommendationPolicy,
  );
  assert.ok(
    completed.trace.tools.some(
      ({ tool_name }: any) => tool_name === "match_pathways",
    ),
  );
  const seen = new Map<string, any>();
  let cursor: string | null = "0";
  do {
    const page = await f.app.inject({
      url: `${admitted.json().data.status_url}?limit=37&cursor=${cursor}`,
      headers: owner.headers,
    });
    assert.equal(page.statusCode, 200, page.body);
    const { pagination, results } = page.json().data.result;
    assert.equal(pagination.total, 190);
    for (const row of results) {
      assert.equal(seen.has(row.pathway_id), false);
      seen.set(row.pathway_id, row);
      assert.equal(row.recommendation_authority, "owner_authorized_reference");
      assert.equal(row.native_status, null);
      assert.equal(row.reviewed_at, null);
      assert.ok(
        row.condition_states.every(
          (rule: any) => rule.source_review_state !== "reviewed",
        ),
      );
      assert.ok(!["matched", "unmet"].includes(row.match_status));
    }
    cursor = pagination.next_cursor;
  } while (cursor !== null);
  assert.deepEqual(
    new Set(seen.keys()),
    new Set(
      listBaselinePathways({ modules: ["main", "student", "hk"] }).map(
        (row) => row.pathway_id,
      ),
    ),
  );
  for (const [module, total] of [
    ["main", 171],
    ["student", 14],
    ["hk", 5],
  ]) {
    assert.equal(
      [...seen.values()].filter((row) => row.module === module).length,
      total,
    );
  }
  for (const path of ["main:ge-visafree", "student:georgia-long-stay"]) {
    assert.equal(seen.get(path).qualification_status, "exploratory_reference");
    assert.equal(seen.get(path).reference.baseline_alignment, "not_evaluated");
  }
  assert.notEqual(
    seen.get("main:ge-visafree").opportunity_kind,
    seen.get("student:georgia-long-stay").opportunity_kind,
  );
  const qualified = [...seen.values()].findIndex(
    ({ reference }) => reference.baseline_alignment === "some_factors_match",
  );
  const conflict = [...seen.values()].findIndex(
    ({ reference }) => reference.baseline_alignment === "baseline_conflict",
  );
  assert.ok(qualified >= 0 && conflict > qualified);
  const offer = seen
    .get("main:se-work")
    .condition_states.find(
      (rule: any) => rule.rule_id === "main:se-work/req.jobOffer",
    );
  assert.equal(offer.status, "unknown");
  const ids = ["hk:asmtp", "student:georgia-long-stay"];
  for (const path of ids) {
    const detail = await f.app.inject({
      url: owner.base + "/pathways/" + path,
      headers: owner.headers,
    });
    assert.equal(detail.statusCode, 200, detail.body);
    const evidence = await f.app.inject({
      url: owner.base + "/pathways/" + path + "/evidence",
      headers: owner.headers,
    });
    assert.equal(evidence.statusCode, 200, evidence.body);
    assert.deepEqual(evidence.json().data.reviewed_sources, []);
    assert.equal(evidence.json().data.reviewed_at, null);
    assert.deepEqual(
      evidence.json().data.reference.findings,
      seen.get(path).reference.findings,
    );
  }
  const comparison = await f.app.inject({
    method: "POST",
    url: owner.base + "/comparisons",
    headers: {
      ...owner.headers,
      "if-match": String(owner.profile.revision),
      "idempotency-key": "reference-comparison",
    },
    payload: {
      profile_revision_id: owner.profile.profile_revision_id,
      pathway_ids: ids,
      source_turn_ids: [completed.turn_id],
    },
  });
  assert.equal(comparison.statusCode, 201, comparison.body);
  assert.deepEqual(
    comparison.json().data.provenance.recommendation_policy,
    recommendationPolicy,
  );
  assert.ok(
    comparison
      .json()
      .data.columns.every(
        (column: any) =>
          column.reference &&
          column.recommendation_authority === "owner_authorized_reference",
      ),
  );
});

test("bilingual destination intent produces real scope while residence and a foreign offer do not", async (t) => {
  const f = await setup(t, new RecordingProvider(), {
    DATA_MODE: "published_only",
    PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
  });
  for (const { message, values, question } of [
    {
      message: "I live in Canada. I would like to compare Japan and Germany.",
      values: ["日本", "德国"],
      question: /\?/,
    },
    {
      message: "我住在加拿大，希望比较日本和德国。",
      values: ["日本", "德国"],
      question: /？/,
    },
  ]) {
    const owner = await f.open();
    const proposed = await owner.poll(await owner.submit({ message }));
    assert.equal(proposed.state, "succeeded", JSON.stringify(proposed.error));
    const patch = proposed.result.pending_patch;
    assert.deepEqual(
      patch.candidates.find(
        ({ field }: any) => field === "destinationPreferences",
      ).proposed.value,
      values,
    );
    await owner.review(patch, "destinationPreferences");
    await owner.save({ age: { state: "known", value: 28 } });
    const query = await owner.poll(await owner.submit({ action: "continue" }));
    assert.ok(query.result.triage);
    if (query.result.questions.length)
      assert.match(query.result.questions[0].question, question);
    const screened = query;
    assert.equal(screened.state, "succeeded", JSON.stringify(screened.error));
    assert.ok(
      screened.result.results.some((row: any) => row.destination === "日本"),
    );
    assert.ok(
      screened.result.results.some((row: any) => row.destination === "德国"),
    );
    assert.ok(
      !screened.result.results.some((row: any) => row.destination === "加拿大"),
    );
  }
  const owner = await f.open();
  const generic = await owner.poll(
    await owner.submit({
      message: "I live in Germany, and I received an offer to work in France.",
    }),
  );
  assert.equal(generic.state, "succeeded", JSON.stringify(generic.error));
  assert.ok(
    !(generic.result.pending_patch?.candidates ?? []).some(
      ({ field }: any) => field === "destinationPreferences",
    ),
  );
});

test("bilingual free background confirms into all-catalogue triage with same-language questions and no detour", async (t) => {
  for (const [language, message] of [
    [
      "zh",
      "我今年28岁，本科毕业，有5年软件开发经验，存款3万美元。我住在加拿大，想出国工作，目的地不限。",
    ],
    [
      "en",
      "I am 28 years old. I have a bachelor degree and 5 years of software development experience. I have saved USD 30,000 as available funds. I live in Canada. I want to work abroad.",
    ],
  ] as const) {
    const f = await setup(t, new RecordingProvider(), {
      DATA_MODE: "published_only",
      PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
    });
    const owner = await f.open();
    const extracted = await owner.poll(await owner.submit({ message }));
    assert.equal(extracted.state, "succeeded", JSON.stringify(extracted.error));
    assert.equal(extracted.result.kind, "needs_confirmation");
    assert.equal(extracted.result.conversation_language, language);
    assert.ok(!extracted.result.triage);
    const patch = extracted.result.pending_patch;
    const facts = Object.fromEntries(
      patch.candidates.map((candidate: any) => [
        candidate.field,
        candidate.proposed.value,
      ]),
    );
    assert.equal(facts.age, 28);
    assert.equal(facts.degree, 3);
    assert.equal(facts.workExp, 5);
    assert.equal(facts.currentResidence, "CA");
    assert.match(String(facts.employmentGoal), /work|工作/);
    assert.deepEqual(facts.funds, {
      currency: "USD",
      amount: 30_000,
      period: "available",
    });
    assert.ok(
      facts.destinationPreferences === undefined ||
        (Array.isArray(facts.destinationPreferences) &&
          facts.destinationPreferences.length === 0),
    );
    for (const { span } of patch.candidates)
      assert.equal(message.slice(span.start, span.end), span.text);
    const before = (
      await f.app.inject({ url: owner.base, headers: owner.headers })
    ).json().data;
    assert.equal(
      before.profile.age,
      undefined,
      "Pending suggestions cannot affect screening profile",
    );
    await owner.review(patch);
    const screened = await owner.poll(
      await owner.submit({ action: "continue" }),
    );
    assert.equal(screened.state, "succeeded", JSON.stringify(screened.error));
    assert.equal(screened.result.triage.total, 190);
    assert.deepEqual(screened.result.selection_scope, {
      modules: ["main", "student", "hk"],
    });
    assert.equal(screened.result.triage.schema_version, "pathway-triage-2");
    assert.equal(
      Object.values(screened.result.triage.totals).reduce(
        (sum: any, n: any) => sum + n,
        0,
      ),
      190,
    );
    assert.equal(screened.result.show_conditional_option, false);
    const firstPreparation = await f.app.inject({
      url: `${owner.base}/turns/${screened.turn_id}?group=preparation_needed&limit=2`,
      headers: owner.headers,
    });
    assert.equal(firstPreparation.statusCode, 200, firstPreparation.body);
    const preparation = firstPreparation.json().data.result.results;
    assert.equal(preparation.length, 2);
    assert.ok(
      preparation.every(
        ({ triage }: any) => triage.category === "preparation_needed",
      ),
    );
    assert.ok(
      preparation.every(({ type }: any) =>
        [
          "work",
          "skilled",
          "talent",
          "jobseek",
          "employment",
          "asmtp",
          "ttps",
          "iang",
        ].includes(type),
      ),
      JSON.stringify(
        preparation.map(({ pathway_id, type }: any) => [pathway_id, type]),
      ),
    );
    assert.ok(screened.result.questions.length <= 2);
    for (const { question, field } of screened.result.questions) {
      assert.notEqual(field, "destinationPreferences");
      assert.match(question, language === "zh" ? /[\p{Script=Han}]/u : /\?/);
    }
    assert.match(
      screened.result.display_message,
      language === "zh"
        ? /立即可行：\d+；需要准备：\d+；已经不可能：\d+/
        : /Ready now: \d+; Preparation needed: \d+; Not feasible under current rules: \d+/,
    );
    assert.ok(
      screened.trace.invocations.length <= 3,
      "Groups and deterministic follow-up add no provider invocation",
    );
    assert.deepEqual(
      f.provider.requests.map(({ phase }) => phase),
      ["user_agent_extract", "user_agent_match", "user_agent_related"],
    );
  }
});

test("public DeepSeek delivers the grouped plan after confirmed extraction and evidence", async (t) => {
  const openBackground =
    "I’m 26 years old. I have a bachelor’s degree in computer science, and I want to work abroad. I’m open to different countries.";
  // The seven original tool candidates from the synthetic Production case.
  const capturedChanges = [
    ["age", 26, "literal", 4, 17, "26 years old"],
    ["degree", 3, "literal", 22, 48, "bachelor’s degree"],
    ["fieldOfStudy", "computer science", "literal", 52, 68, "computer science"],
    [
      "graduation",
      { status: "graduated" },
      "normalized",
      20,
      48,
      "have a bachelor’s degree",
    ],
    ["skills", ["tech"], "normalized", 52, 68, "computer science"],
    ["employmentGoal", "work abroad", "literal", 75, 86, "work abroad"],
    [
      "destinationPreferences",
      [],
      "literal",
      89,
      110,
      "open to different countries",
    ],
  ].map(([field, value, reason, start, end, text]) => ({
    field,
    proposed: { state: "known", value },
    reason,
    span: { start, end, text },
  }));
  for (const [scenario, message, badEvidence, openScope] of [
    [
      "complete public workflow",
      "I am 28 years old. I have a bachelor's degree.",
      false,
      false,
    ],
    [
      "reject unrelated evidence",
      "I am 28 years old. I have a bachelor's degree.",
      true,
      false,
    ],
    [
      "keep background facts with an open destination preference",
      openBackground,
      false,
      true,
    ],
    [
      "keep facts with pasted opening quote and omitted final punctuation",
      "“" + openBackground.slice(0, -1),
      false,
      true,
    ],
    [
      "seven-field extraction from the public provider",
      openBackground,
      false,
      true,
    ],
    [
      "empty provider extraction with clear self declarations",
      openBackground,
      false,
      true,
    ],
  ] as const) {
    const change = (field: string, text: string, value: unknown) => ({
      field,
      proposed: { state: "known", value },
      span: {
        // Live extraction can offset all four literal spans. The unique quote
        // must relocate them within the exact message that the user submitted.
        start: openScope ? 0 : message.indexOf(text),
        end: openScope ? 1 : message.indexOf(text) + text.length,
        text,
      },
      reason: "normalized",
    });
    await t.test(
      scenario,
      async (sub) => {
        const dir = mkdtempSync(join(tmpdir(), "huarun-public-triage-"));
        const now = Date.now();
        const calls: string[] = [];
        const f = await setup(
          sub,
          new RecordingProvider(),
          {
            DATA_MODE: "published_only",
            PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
            LLM_PROVIDER: "deepseek",
            LLM_API_KEY: "offline-injected-transport",
            DATABASE_URL: pathToFileURL(join(dir, "test.sqlite")).href,
            DATABASE_NAMESPACE: "public-triage-test",
            LIVE_INPUT_PRICE_PER_MILLION: "1",
            LIVE_OUTPUT_PRICE_PER_MILLION: "1",
            LIVE_PRICING_VERSION: "offline",
            PUBLIC_LIVE_ENABLED: "true",
            PUBLIC_LIVE_BUDGET_ID: "test-triage",
            PUBLIC_LIVE_BUDGET_AMOUNT: "1",
            PUBLIC_LIVE_BUDGET_CURRENCY: "CNY",
            PUBLIC_LIVE_WINDOW_START: new Date(now - 1000).toISOString(),
            PUBLIC_LIVE_WINDOW_END: new Date(now + 60000).toISOString(),
            PUBLIC_LIVE_MAX_ATTEMPTS: "3",
            PUBLIC_LIVE_OWNER_MAX_ATTEMPTS: "3",
          },
          (config) =>
            new DeepSeekProvider(config, async (_, init) => {
              const wire = JSON.parse(String(init?.body));
              const name = wire.tool_choice?.function?.name;
              calls.push(name ?? "unexpected_final");
              const instruction = JSON.parse(wire.messages.at(-1).content);
              const args =
                name === "update_user_profile"
                  ? {
                      changes:
                        scenario ===
                        "seven-field extraction from the public provider"
                          ? capturedChanges
                          : scenario ===
                              "empty provider extraction with clear self declarations"
                            ? []
                            : openScope
                              ? [
                                  change("age", "26 years old", 26),
                                  change("degree", "bachelor’s degree", 3),
                                  change(
                                    "fieldOfStudy",
                                    "computer science",
                                    "computer science",
                                  ),
                                  change(
                                    "destinationPreferences",
                                    "open to different countries",
                                    [],
                                  ),
                                ]
                              : [
                                  change("age", "28 years old", 28),
                                  change("degree", "bachelor's degree", 3),
                                ],
                    }
                  : name === "match_pathways"
                    ? instruction.scope
                    : {
                        pathway_id: badEvidence
                          ? "main:unrelated"
                          : instruction.pathway_ids[0],
                      };
              return Response.json({
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      tool_calls: [
                        {
                          id: "test-call-" + calls.length,
                          type: "function",
                          function: { name, arguments: JSON.stringify(args) },
                        },
                      ],
                    },
                  },
                ],
              });
            }),
        );
        sub.after(() => rmSync(dir, { recursive: true, force: true }));
        const owner = await f.open();
        const run = async (input: object) => {
          const start = await owner.submit(input);
          assert.equal(start.statusCode, 202, start.body);
          const url = start.json().data.status_url;
          for (let n = 0; n < 8; n++) {
            const step = await f.app.inject({
              method: "POST",
              url: url + "/advance",
              payload: {},
              headers: owner.headers,
            });
            assert.ok([200, 202].includes(step.statusCode), step.body);
            const turn = (
              await f.app.inject({ url, headers: owner.headers })
            ).json().data;
            if (!["running", "queued"].includes(turn.state)) return turn;
          }
          throw new Error("The public workflow did not finish.");
        };
        const pending = await run({ message });
        assert.equal(pending.state, "succeeded", JSON.stringify(pending.error));
        assert.equal(pending.result.kind, "needs_confirmation");
        assert.deepEqual(calls, ["update_user_profile"]);
        if (openScope) {
          const fields = pending.result.pending_patch.candidates
            .map((c: any) => c.field)
            .sort();
          const expected = [
            "age",
            "degree",
            "destinationPreferences",
            "fieldOfStudy",
          ];
          if (scenario === "seven-field extraction from the public provider")
            expected.push("employmentGoal");
          assert.deepEqual(fields, expected.sort());
          for (const { span } of pending.result.pending_patch.candidates)
            assert.equal(message.slice(span.start, span.end), span.text);
          assert.equal(owner.profile.profile.age, undefined);
        }
        await owner.review(pending.result.pending_patch);
        if (openScope) {
          assert.equal(
            owner.profile.profile.fieldOfStudy.value,
            "computer science",
          );
          assert.deepEqual(
            owner.profile.profile.destinationPreferences.value,
            [],
          );
        }
        assert.equal(owner.profile.profile.age.value, openScope ? 26 : 28);
        assert.equal(owner.profile.profile.degree.value, 3);
        const plan = await run({ action: "continue" });
        assert.deepEqual(calls, [
          "update_user_profile",
          "match_pathways",
          "get_policy_evidence",
        ]);
        if (badEvidence) {
          assert.equal(plan.state, "failed");
          assert.equal(plan.error.code, "TOOL_NOT_ALLOWED");
          assert.equal(plan.result, null);
          return;
        }
        assert.equal(plan.state, "succeeded", JSON.stringify(plan.error));
        assert.equal(plan.result.triage.total, 190);
        const ids = plan.result.rule_selection.pathway_ids;
        assert.equal(new Set(ids).size, 190);
        assert.deepEqual(plan.result.answer, {
          run_id: plan.turn_id,
          highlight_pathway_ids: ids.slice(0, 3),
        });
        assert.match(
          plan.result.display_message,
          /Ready now: \d+; Preparation needed: \d+; Not feasible under current rules: \d+/,
        );
        assert.ok(
          plan.result.questions.length > 0 && plan.result.questions.length <= 2,
        );
        assert.ok(
          plan.result.questions.every(({ question }: any) =>
            question.endsWith("?"),
          ),
        );
        assert.deepEqual(
          plan.trace.tools.map(({ tool_name }: any) => tool_name),
          ["match_pathways", "get_policy_evidence"],
        );
        const denied = await run({ action: "continue" });
        assert.equal(denied.error.code, "BUDGET_EXCEEDED");
        assert.equal(calls.length, 3);
      },
    );
  }
});

test("explicit restriction and return-to-all preserve the full triage universe", async (t) => {
  const f = await setup(t, new RecordingProvider(), {
    DATA_MODE: "published_only",
    PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
  });
  const owner = await f.open();
  await owner.save({
    age: { state: "known", value: 28 },
    destinationPreferences: { state: "known", value: ["德国"] },
  });
  await owner.append("Plan from my saved background.");
  const narrow = await owner.poll(
    await owner.submit({
      action: "continue",
      scope: {
        modules: ["main", "student", "hk"],
        filters: { destinations: ["德国"] },
      },
    }),
  );
  assert.equal(narrow.state, "succeeded", JSON.stringify(narrow.error));
  assert.ok(narrow.result.triage.total < 190);
  const all = await owner.poll(
    await owner.submit({
      action: "continue",
      scope: { modules: ["main", "student", "hk"] },
    }),
  );
  assert.equal(all.state, "succeeded", JSON.stringify(all.error));
  assert.equal(all.result.triage.total, 190);
  assert.deepEqual(all.result.selection_scope, {
    modules: ["main", "student", "hk"],
  });
  await owner.poll(
    await owner.submit({
      action: "continue",
      scope: {
        modules: ["main", "student", "hk"],
        filters: { destinations: ["德国"] },
      },
    }),
  );
  const reset = await owner.poll(
    await owner.submit({ message: "返回所有目的地" }),
  );
  assert.equal(reset.result.kind, "needs_confirmation");
  assert.deepEqual(
    reset.result.pending_patch.candidates.find(
      ({ field }: any) => field === "destinationPreferences",
    ).proposed.value,
    [],
  );
  await owner.review(reset.result.pending_patch);
  const continued = await owner.poll(
    await owner.submit({ action: "continue" }),
  );
  assert.equal(continued.result.triage.total, 190);
});

test("location history never implies destination intent, while explicit preferences and reset remain confirmable", () => {
  for (const message of [
    "I live in Canada and studied in Germany. My employer is in Sweden.",
    "我是中国公民，住在加拿大，曾在日本工作，收入来自瑞典。",
    "I do not want to work in Sweden.",
    "I’m not open to different countries.",
    "My colleague is open to different countries.",
    "I am open to different countries if my visa is refused.",
    "Does that mean I’m open to different countries?",
    "I am open to different countries in Europe.",
    "我不想去瑞典工作。",
  ])
    assert.equal(destinationIntent(message), undefined, message);
  assert.deepEqual(
    destinationIntent("我住在加拿大，希望比较日本和德国。")?.destinations,
    ["日本", "德国"],
  );
  assert.deepEqual(
    destinationIntent("I live in Canada. Please compare Japan and Germany.")
      ?.destinations,
    ["日本", "德国"],
  );
  assert.deepEqual(
    destinationIntent("No destination preference")?.destinations,
    [],
  );
  for (const lead of ["I'm", "I’m", "I am"]) {
    assert.deepEqual(
      destinationIntent(lead + " open to different countries.")?.destinations,
      [],
    );
    assert.deepEqual(
      destinationIntent(
        lead + " open to different countries. I want to work in Sweden.",
      )?.destinations,
      ["瑞典"],
    );
  }
  const residence = "I live in Canada.";
  assert.throws(
    () =>
      groundProfileEvidence(residence, [
        {
          field: "destinationPreferences",
          proposed: { state: "known", value: ["加拿大"] },
          span: { start: 0, end: residence.length, text: residence },
        },
      ]),
    { code: "VALIDATION_ERROR" },
  );
});

test("Mock does not turn a child's age, historical age or a planned degree into background facts", async () => {
  const provider = new MockProvider();
  for (const message of [
    "孩子8岁，我希望读硕士。",
    "我18岁时去加拿大，现在希望读硕士。",
    "我有5年软件工程师工作经验，想读硕士。",
  ]) {
    const completion = await provider.generate({
      phase: "user_agent_extract",
      namedTool: "update_user_profile",
      signal: new AbortController().signal,
      messages: [
        { role: "user", content: message },
        { role: "system", content: JSON.stringify({}) },
      ],
    });
    const changes = JSON.parse(
      completion.message.tool_calls[0].function.arguments,
    ).changes;
    assert.ok(
      !changes.some(({ field }: any) => field === "age" || field === "degree"),
      message,
    );
    if (message.includes("5年"))
      assert.equal(
        changes.find(({ field }: any) => field === "workExp").proposed.value,
        5,
      );
  }
});

test("reference notices stay scoped to the source, identified application branch and observation date", () => {
  const nz = getBaselinePathwayDetails("main:nz-whv");
  const after = referenceSummary(nz, "2026-12-05");
  assert.equal(after.state, "historical_reference");
  assert.match(after.closures[0].scope, /PRC passport holders/);
  assert.match(after.next_steps[0], /reopening or an alternative route/);
  assert.equal(referenceSummary(nz, "2026-12-04").closures.length, 0);
  const au = referenceSummary(
    getBaselinePathwayDetails("main:au-whv462"),
    "2026-12-05",
  );
  assert.equal(au.state, "baseline_reference");
  assert.match(au.closures[0].scope, /2026–27 first subclass 462 ballot/);
  const [germanPathway] = listBaselinePathways({
    modules: ["main"],
    filters: { destinations: ["德国"] },
  });
  const germany = referenceSummary(
    getBaselinePathwayDetails(germanPathway.pathway_id),
    "2026-12-05",
  );
  assert.equal(germany.availability, "unknown");
  assert.deepEqual(germany.closures, []);
  const [training] = listBaselinePathways({
    modules: ["student"],
    filters: { types: ["training"] },
  });
  const guidance = referenceSummary(training, "2026-12-05");
  assert.match(guidance.next_steps[0], /training contract or local permission/);
  assert.ok(guidance.findings.length > 0);
  assert.ok(guidance.research_sources.length > 0);
});

test("null, unknown and malicious tool replies cannot produce a screening result or policy trace", async (t) => {
  for (const [scenario, code] of [
    ["no_tool", "TOOL_CALL_REQUIRED"],
    ["unknown_tool", "TOOL_NOT_ALLOWED"],
    ["extra_args", "LLM_INVALID_OUTPUT"],
    ["duplicate_tool", "LLM_INVALID_OUTPUT"],
    ["rate_limit", "RATE_LIMITED"],
    ["timeout", "LLM_TIMEOUT"],
  ]) {
    const f = await setup(t, new RecordingProvider(scenario));
    const owner = await f.open();
    await owner.save(complete);
    await owner.append(
      "Prior unrelated text must stay outside the follow-up provider request.",
    );
    const result = await owner.poll(
      await owner.submit({ action: "continue", scope: example.scope }),
    );
    assert.equal(result.state, "failed");
    assert.equal(result.error.code, code);
    assert.equal(result.result, null);
    assert.deepEqual(result.trace.tools, []);
    assert.ok(
      !JSON.stringify(f.provider.requests).includes("Prior unrelated text"),
    );
  }
});

test("empty profile extraction only recovers affirmative complete first-person statements", () => {
  for (const text of [
    "My daughter is 26 years old. My son has a bachelor's degree in chemistry.",
    "I am not 31 years old. I do not have a master's degree.",
    "If I have a bachelor's degree in physics, can I apply?",
    "I am pursuing a master's degree in mathematics.",
    "I have a bachelor's degree in progress.",
    "My friend said “I'm 26 years old.”",
    "She said. I am 42 years old. I hold a master's degree in physics.",
    "Imagine this. I am 42 years old. I hold a master's degree in physics.",
    "I have a master's degree in mind. I am 31 years old.",
    "Am I 26 years old? I have a master's degree?",
    "I am 26 years old. I am 30 years old.",
  ]) assert.deepEqual(groundedBackground(text,[]),[],text);
  const statement = "I am 42 years old. I hold a master's degree in physics.";
  assert.deepEqual(groundedBackground(statement,[]).map(c=>c.proposed.value), [42,4,"physics"]);
});

test("an invented extracted quote fails without creating a pending patch or revision", async (t) => {
  const provider = new (class extends RecordingProvider {
    override async generate(request: ProviderRequest) {
      const result = await super.generate(request);
      if (request.phase === "user_agent_extract")
        result.message.tool_calls[0].function.arguments = JSON.stringify({
          changes: [
            {
              field: "age",
              proposed: { state: "known", value: 28 },
              reason: "literal",
              span: { start: 0, end: 2, text: "29" },
            },
          ],
        });
      return result;
    }
  })();
  const f = await setup(t, provider);
  const owner = await f.open();
  const result = await owner.poll(
    await owner.submit({ message: "I am 28 years old." }),
  );
  assert.equal(result.state, "failed");
  assert.equal(result.error.code, "LLM_INVALID_OUTPUT");
  assert.equal(result.trace.tools[0].status, "failed");
  const fresh = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(fresh.revision, 0);
  assert.equal(fresh.pending_patch, null);
});

test("accepted retry returns the same turn and owner activity excludes concurrent sessions", async (t) => {
  const f = await setup(t, new RecordingProvider("slow"));
  const first = await f.open();
  const second = await f.open(first.headers.cookie);
  const input = { message: "I am 28 years old.", scope: example.scope };
  const accepted = await first.submit(input, "recover-operation");
  const replayed = await first.submit(input, "recover-operation");
  assert.equal(replayed.statusCode, 202);
  assert.equal(replayed.json().data.turn_id, accepted.json().data.turn_id);
  assert.equal(replayed.json().data.replayed, true);
  assert.equal(
    (await first.submit({ message: "different" }, "recover-operation")).json()
      .error.code,
    "IDEMPOTENCY_CONFLICT",
  );
  assert.equal((await second.submit(input)).json().error.code, "SESSION_BUSY");
  const cancelled = await f.app.inject({
    method: "POST",
    url: accepted.json().data.status_url + "/cancel",
    headers: first.headers,
    payload: {},
  });
  assert.equal(cancelled.json().data.state, "cancelled");
  assert.equal((await first.poll(accepted)).state, "cancelled");
});

test("every versioned real fixture resolves against actual rules offline and an unapproved gate reads no key", async (t) => {
  assert.deepEqual(
    listBaselinePathways(example.scope)
      .map(({ pathway_id }) => pathway_id)
      .sort(),
    [...example.scope.pathway_ids!].sort(),
  );
  const partial = evaluateBaselinePathways(example.scope, example.profiles[1]);
  assert.ok(
    partial.results.some((row) => row.missing_fields.includes("funds")),
  );
  const matches = evaluateBaselinePathways(example.scope, complete);
  assert.equal(matches.results.length, 2);
  assert.match(userAgentLiveManifestHash, /^[a-f0-9]{64}$/);
  const f = await setup(t);
  const owner = await f.open();
  const session = (await f.store.session(owner.profile.session_id))!;
  const config = {
    ...f.config,
    provider: "deepseek" as const,
    get apiKey(): string {
      throw new Error("key read without current authorization");
    },
  };
  assert.throws(
    () =>
      requireUserAgentLiveStep(
        config,
        "127.0.0.1",
        session,
        {
          action: "message",
          message: example.steps[0].message,
          scope: example.scope,
          expected_profile_revision_id: session.profileId,
        },
        example.steps[0].message,
        example.steps[0].id,
      ),
    /USER_AGENT_LIVE_NOT_AUTHORIZED/,
  );
});

function enableInjectedLive(t: TestContext) {
  const toggles = {
    UA04_REAL_ENABLED: "true",
    UA04_REAL_USER_APPROVED: "true",
    LIVE_SMOKE_ENABLED: "true",
    LIVE_API_USER_APPROVED: "true",
    UA04_REAL_FIXTURES_SHA256: userAgentLiveManifestHash,
    UA04_REAL_RUN_ID: "injected-offline-fixture",
    UA04_REAL_BUDGET_AMOUNT: "1",
    UA04_REAL_MAX_ATTEMPTS: "4",
    UA04_REAL_CURRENCY: "CNY",
  };
  const existing = Object.fromEntries(
    Object.keys(toggles).map((key) => [key, process.env[key]]),
  );
  t.after(() => {
    for (const [key, prior] of Object.entries(existing)) {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    }
  });
  Object.assign(process.env, toggles);
}

test("the approved fake-transport fixture sends no arbitrary prior text and debits only its UA04 ledger", async (t) => {
  enableInjectedLive(t);
  const recorded = new RecordingProvider();
  const fakeTransport: Provider = {
    kind: "deepseek",
    capabilities: () => recorded.capabilities(),
    generate: (request) => recorded.generate(request),
  };
  const f = await setup(
    t,
    recorded,
    {
      LLM_PROVIDER: "deepseek",
      LIVE_SMOKE_ENABLED: "true",
      LIVE_API_USER_APPROVED: "true",
      LLM_API_KEY: "offline-fake-key",
      LIVE_PRICING_VERSION: "offline-test-price",
      LIVE_INPUT_PRICE_PER_MILLION: "1",
      LIVE_OUTPUT_PRICE_PER_MILLION: "1",
    },
    fakeTransport,
  );
  const owner = await f.open();
  await owner.save(seed);
  await owner.append("private previous text outside the synthetic fixture");
  const spoofed = await owner.submit(
    {
      message: "I am 35 years old.",
      scope: example.scope,
    },
    "offline-forbidden",
    { "x-ua04-live-step": example.steps[0].id },
  );
  assert.equal(spoofed.statusCode, 403);
  assert.equal(recorded.calls, 0);
  const result = await owner.poll(
    await owner.submit(
      {
        message: example.steps[0].message,
        scope: example.scope,
      },
      "offline-approved",
      { "x-ua04-live-step": example.steps[0].id },
    ),
  );
  assert.equal(result.state, "succeeded", JSON.stringify(result.error));
  assert.equal(result.result.kind, "needs_confirmation");
  assert.equal(recorded.calls, 2);
  assert.ok(
    recorded.requests.every(
      (request) =>
        !JSON.stringify(request.messages).includes("private previous text"),
    ),
  );
  const ledger = await f.store.db
    .prepare("SELECT id, attempts, reserved FROM live_budget")
    .all();
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].id, "v020-user-agent:injected-offline-fixture");
  assert.equal(ledger[0].attempts, 2);
  assert.ok(Number(ledger[0].reserved) > 0);
  assert.ok(!JSON.stringify(result.trace).includes("offline-fake-key"));
});

test("ordinary conversations propose complete ages and ranges on both sides of the old interval", async (t) => {
  const f = await setup(t);
  const scope = { modules: ["main"], pathway_ids: ["main:sg-whp"] };
  for (const [message, value] of [
    ["I am 14 years old.", 14],
    ["I am 81 years old.", 81],
    ["I am 9 years old.", 9],
    ["I am 105 years old.", 105],
    ["I am between 9 and 104 years old.", { min: 9, max: 104 }],
  ] as const) {
    const owner = await f.open();
    const turn = await owner.poll(await owner.submit({ message, scope }));
    assert.equal(turn.state, "succeeded", JSON.stringify(turn.error));
    assert.equal(turn.result.kind, "needs_confirmation");
    const patch = turn.result.pending_patch;
    assert.deepEqual(patch.candidates[0].proposed, { state: "known", value });
    await owner.review(patch, "age");
    const refreshed = await f.app.inject({
      url: owner.base,
      headers: owner.headers,
    });
    assert.equal(refreshed.statusCode, 200);
    assert.deepEqual(refreshed.json().data.profile.age, {
      state: "known",
      value,
    });
  }
});

test("DeepSeek receives a single closed evidence target and preserves both deterministic screening rows", async (t) => {
  enableInjectedLive(t);
  const scope = example.scope;
  const step = example.steps.find(({ id }) => id === "match-and-evidence")!;
  const extras = {
    LLM_PROVIDER: "deepseek",
    LIVE_SMOKE_ENABLED: "true",
    LIVE_API_USER_APPROVED: "true",
    LLM_API_KEY: "offline-fake-key",
    LIVE_PRICING_VERSION: "offline-test-price",
    LIVE_INPUT_PRICE_PER_MILLION: "1",
    LIVE_OUTPUT_PRICE_PER_MILLION: "1",
  };
  for (const [scenario, error] of [
    ["one_selected_path", null],
    ["original_parallel_wire", "LLM_INVALID_OUTPUT"],
    ["outside_effective_scope", "TOOL_NOT_ALLOWED"],
    ["extra_evidence_filter", "TOOL_NOT_ALLOWED"],
  ] as const) {
    await t.test(scenario, async (sub) => {
      const expectedPaths = evaluateBaselinePathways(
        scope,
        step.profile,
      ).results.map((row) => row.pathway_id);
      assert.equal(expectedPaths.length, 2);
      const [selected, other] = expectedPaths;
      let requests = 0;
      const functionCall = (id: string, name: string, args: object) => ({
        id,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      });
      const f = await setup(
        sub,
        new RecordingProvider(),
        extras,
        (config) =>
          new DeepSeekProvider(config, async (url, init) => {
            assert.equal(url, "https://api.deepseek.com/chat/completions");
            requests++;
            const sent = JSON.parse(String(init?.body));
            const name = sent.tool_choice?.function?.name;
            let message: object;
            if (name === "match_pathways")
              message = {
                role: "assistant",
                tool_calls: [functionCall("mock-match", name, scope)],
              };
            else if (name === "get_policy_evidence") {
              assert.equal(sent.tools.length, 1);
              assert.deepEqual(sent.tools[0].function.parameters, {
                type: "object",
                properties: { pathway_id: { type: "string", const: selected } },
                required: ["pathway_id"],
                additionalProperties: false,
              });
              assert.ok(JSON.stringify(sent.messages).includes(selected));
              assert.ok(!JSON.stringify(sent.messages).includes(other));
              assert.ok(
                sent.messages.every(
                  ({ role }: { role: string }) => role === "system",
                ),
              );
              const target =
                scenario === "outside_effective_scope" ? other : selected;
              const first = functionCall("mock-evidence-first", name, {
                pathway_id: target,
                ...(scenario === "extra_evidence_filter"
                  ? { evidence_ids: ["mock"] }
                  : {}),
              });
              message = {
                role: "assistant",
                tool_calls:
                  scenario === "original_parallel_wire"
                    ? [
                        first,
                        functionCall("mock-evidence-second", name, {
                          pathway_id: other,
                        }),
                      ]
                    : [first],
              };
            } else {
              const index = sent.messages.findIndex(
                ({ tool_calls }: { tool_calls?: { id: string }[] }) =>
                  tool_calls?.some(({ id }) => id === "mock-evidence-first"),
              );
              assert.ok(index >= 0);
              const tool = sent.messages[index + 1];
              assert.equal(tool.role, "tool");
              assert.equal(tool.tool_call_id, "mock-evidence-first");
              assert.equal(JSON.parse(tool.content).pathway_id, selected);
              assert.equal(
                JSON.parse(tool.content).source_review_state,
                "unreviewed_baseline",
              );
              const instruction = JSON.parse(sent.messages.at(-1).content);
              assert.deepEqual(instruction.pathway_ids, expectedPaths);
              message = {
                role: "assistant",
                content: JSON.stringify({
                  run_id: instruction.run_id,
                  highlight_pathway_ids: expectedPaths,
                }),
              };
            }
            return new Response(
              JSON.stringify({
                choices: [
                  { message, finish_reason: name ? "tool_calls" : "stop" },
                ],
                usage: {
                  prompt_tokens: 100,
                  completion_tokens: 20,
                  total_tokens: 120,
                },
              }),
              { status: 200 },
            );
          }),
      );
      const owner = await f.open();
      await owner.save(step.profile);
      await owner.append(step.message);
      const turn = await owner.poll(
        await owner.submit(
          { action: step.action, scope },
          "offline-two-row-screen",
          { "x-ua04-live-step": step.id },
        ),
      );
      if (error) {
        assert.equal(turn.state, "failed");
        assert.equal(turn.error.code, error);
        assert.equal(turn.result, null);
        assert.deepEqual(
          turn.trace.tools.map(
            ({ tool_name }: { tool_name: string }) => tool_name,
          ),
          ["match_pathways"],
        );
        assert.equal(requests, 2);
      } else {
        assert.equal(turn.state, "succeeded", JSON.stringify(turn.error));
        assert.deepEqual(
          turn.result.results.map(
            ({ pathway_id }: { pathway_id: string }) => pathway_id,
          ),
          expectedPaths,
        );
        assert.deepEqual(
          turn.trace.tools.map(
            ({ tool_call_id }: { tool_call_id: string }) => tool_call_id,
          ),
          ["mock-match", "mock-evidence-first"],
        );
        assert.equal(requests, 3);
      }
    });
  }
});
