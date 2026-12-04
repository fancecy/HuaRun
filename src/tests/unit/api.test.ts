import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticProfile } from "../../shared/fixture.js";
import { fixture } from "../fixtures/http.js";

test("full HTTP mock tool roundtrip, pagination and idempotency", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.save()).statusCode, 200);
    const key = crypto.randomUUID();
    const accepted = await f.submit(key);
    assert.equal(accepted.statusCode, 202);
    const tid = accepted.json().data.turn_id;
    const duplicate = await f.submit(key);
    assert.equal(duplicate.json().data.turn_id, tid);
    const conflict = await f.submit(key, "Different body");
    assert.equal(conflict.statusCode, 409);
    const t = await f.poll(tid);
    assert.equal(t.state, "succeeded");
    assert.equal(t.result.pagination.total, 171);
    assert.equal(t.result.results.length, 20);
    assert.equal(f.provider.calls, 2);
    assert.equal(t.trace.invocations.length, 2);
    assert.equal(t.trace.tools.length, 1);
    assert.equal(t.trace.tools[0].tool_name, "match_pathways");
    assert.equal(t.result.answer.run_id, tid);
    assert.ok(
      t.result.results[0].condition_states.some(
        (c: any) => c.status === "not_evaluated",
      ),
    );
    assert.equal(
      (await f.app.inject({ url: "/api/v1/releases/active" })).statusCode,
      409,
    );
  } finally {
    await f.app.close();
  }
});
test("missing profile zero calls; owner, origin, CSRF, revision and extra fields rejected", async () => {
  const f = await fixture();
  try {
    const accepted = await f.submit();
    const t = await f.poll(accepted.json().data.turn_id);
    assert.equal(t.result.kind, "needs_information");
    assert.equal(f.provider.calls, 0);
    assert.ok(t.result.missing_fields.includes("degree"));
    assert.ok(!t.result.missing_fields.includes("age"));
    const url = `/api/v1/sessions/${f.session.session_id}/profile`;
    assert.equal(
      (
        await f.app.inject({
          method: "PATCH",
          url,
          headers: {
            ...f.headers,
            origin: "https://evil.example",
            "if-match": "0",
          },
          payload: { profile: syntheticProfile },
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await f.app.inject({
          method: "PATCH",
          url,
          headers: { ...f.headers, "x-csrf-token": "wrong", "if-match": "0" },
          payload: { profile: syntheticProfile },
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await f.app.inject({
          method: "PATCH",
          url,
          headers: {
            ...f.headers,
            cookie: "hu_owner=" + "a".repeat(64),
            "if-match": "0",
          },
          payload: { profile: syntheticProfile },
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await f.app.inject({
          method: "PATCH",
          url,
          headers: f.headers,
          payload: { profile: syntheticProfile },
        })
      ).statusCode,
      428,
    );
    assert.equal(
      (
        await f.app.inject({
          method: "PATCH",
          url,
          headers: { ...f.headers, "if-match": "99" },
          payload: { profile: syntheticProfile },
        })
      ).statusCode,
      412,
    );
    assert.equal(
      (await f.save({ degree: { state: "known", value: 99 } })).statusCode,
      422,
    );
    assert.equal(
      (await f.save({ newRole: { state: "known", value: "system" } }))
        .statusCode,
      422,
    );
  } finally {
    await f.app.close();
  }
});
test("complete catalogue and published-only readiness", async () => {
  const f = await fixture("success", { DATA_MODE: "published_only" });
  try {
    const rows: any[] = [];
    let cursor = "0";
    do {
      const r = (
        await f.app.inject({
          url: "/api/v1/pathways?limit=100&cursor=" + cursor,
        })
      ).json().data;
      rows.push(...r.items);
      cursor = r.next_cursor;
    } while (cursor);
    assert.equal(rows.length, 190);
    assert.deepEqual(
      Object.fromEntries(
        ["main", "student", "hk"].map((m) => [
          m,
          rows.filter((r) => r.module === m).length,
        ]),
      ),
      { main: 171, student: 14, hk: 5 },
    );
    assert.equal(new Set(rows.map((r) => r.pathway_id)).size, 190);
    assert.ok(
      rows
        .filter((r) => r.module !== "main")
        .every((r) => r.evaluation_state === "not_integrated"),
    );
    assert.equal(
      (await f.app.inject({ url: "/health/ready" })).statusCode,
      503,
    );
    await f.save();
    assert.equal((await f.submit()).statusCode, 409);
  } finally {
    await f.app.close();
  }
});
for (const [scenario, code, attempts] of [
  ["auth", "PROVIDER_AUTH_ERROR", 1],
  ["balance", "PROVIDER_INSUFFICIENT_BALANCE", 1],
  ["timeout", "LLM_TIMEOUT", 1],
  ["network", "NETWORK_ERROR", 1],
  ["rate_limit", "RATE_LIMITED", 2],
  ["upstream", "PROVIDER_UNAVAILABLE", 2],
  ["unknown_tool", "TOOL_NOT_ALLOWED", 1],
  ["extra_args", "LLM_INVALID_OUTPUT", 1],
  ["invalid_arguments", "LLM_INVALID_OUTPUT", 1],
  ["duplicate_tool", "LLM_INVALID_OUTPUT", 1],
  ["no_tool", "TOOL_CALL_REQUIRED", 1],
  ["refusal", "PROVIDER_REFUSAL", 1],
  ["unknown_id", "LLM_INVALID_OUTPUT", 2],
  ["blank", "LLM_INVALID_OUTPUT", 2],
  ["invalid_json", "LLM_INVALID_OUTPUT", 2],
  ["truncated", "LLM_INVALID_OUTPUT", 2],
] as const) {
  test("failure contract " + scenario, async () => {
    const f = await fixture(scenario);
    try {
      await f.save();
      const a = await f.submit(),
        t = await f.poll(a.json().data.turn_id);
      assert.equal(t.state, "failed");
      assert.equal(t.error.code, code);
      assert.equal(f.provider.calls, attempts);
      assert.equal(t.result, null);
      if (attempts === 1) assert.equal(t.trace.tools.length, 0);
    } finally {
      await f.app.close();
    }
  });
}
test("session concurrency, cancellation, stale profile and unknown usage", async () => {
  const f = await fixture("slow");
  try {
    await f.save();
    const a = await f.submit();
    assert.equal((await f.submit()).statusCode, 409);
    const tid = a.json().data.turn_id;
    await f.app.inject({
      method: "POST",
      url: `/api/v1/sessions/${f.session.session_id}/turns/${tid}/cancel`,
      headers: f.headers,
      payload: {},
    });
    await new Promise((r) => setTimeout(r, 250));
    assert.equal((await f.poll(tid)).state, "cancelled");
    const b = await f.submit();
    await new Promise((r) => setTimeout(r, 20));
    await f.save({ ...syntheticProfile, age: { state: "known", value: 45 } });
    const stale = await f.poll(b.json().data.turn_id);
    assert.equal(stale.state, "failed");
    assert.equal(stale.error.code, "STALE_PROFILE");
    assert.equal(stale.stale, true);
  } finally {
    await f.app.close();
  }
  const u = await fixture("unknown_usage");
  try {
    await u.save();
    const a = await u.submit(),
      t = await u.poll(a.json().data.turn_id);
    assert.equal(t.state, "succeeded");
    assert.ok(
      t.trace.invocations.every(
        (i: any) => i.usage_state === "unknown" && i.total_tokens === null,
      ),
    );
  } finally {
    await u.app.close();
  }
});

test("hard per-turn attempt limit prevents the final provider request", async () => {
  const f = await fixture("success", { TURN_MAX_HTTP_ATTEMPTS: "1" });
  try {
    await f.save();
    const a = await f.submit(),
      t = await f.poll(a.json().data.turn_id);
    assert.equal(t.state, "failed");
    assert.equal(t.error.code, "ATTEMPT_LIMIT");
    assert.equal(f.provider.calls, 1);
    assert.equal(t.trace.invocations.length, 1);
    assert.equal(t.trace.tools.length, 1);
  } finally {
    await f.app.close();
  }
});

test("Foundation admits either side of the former age interval and evaluates age-independent paths without age", async (t) => {
  const f = await fixture();
  t.after(() => f.app.close());
  for (const age of [14, 81, 105]) {
    const saved = await f.save({
      ...syntheticProfile,
      age: { state: "known", value: age },
    });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.equal(saved.json().data.profile.age.value, age);
  }
  const rejected = await f.save({
    ...syntheticProfile,
    age: { state: "known", value: -1 },
  });
  assert.equal(rejected.statusCode, 422);
  const unknown = await f.save({
    ...syntheticProfile,
    age: { state: "declined" },
  });
  assert.equal(unknown.statusCode, 200, unknown.body);
  const response = await f.submit();
  assert.equal(response.statusCode, 202, response.body);
  const turn = await f.poll(response.json().data.turn_id);
  assert.equal(turn.state, "succeeded", JSON.stringify(turn.error));
  assert.equal(turn.result.kind, "baseline_replay");
  assert.ok(turn.result.pagination.total > 0);
  assert.deepEqual(turn.result.missing_fields, ["age"]);
  assert.ok(
    turn.result.excluded.some((row: { reasons: string[] }) =>
      row.reasons.includes("AGE_INFORMATION_MISSING"),
    ),
  );
  assert.ok(
    turn.result.results.every(
      (row: { condition_states: Array<{ field: string }> }) =>
        row.condition_states.every(({ field }) => field !== "age"),
    ),
  );
});
