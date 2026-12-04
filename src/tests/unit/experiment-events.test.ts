import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { userAgentLiveCase as example } from "../../shared/user-agent-live-fixtures.js";
import { AppError } from "../../shared/types.js";
import type { ExperimentActivity } from "../../shared/experiment-events.js";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  MockProvider,
  type ProviderRequest,
} from "../../server/llm/provider.js";

const origin = "http://127.0.0.1:3100";
const sentinel = "synthetic-private-content@example.invalid";
class FailingProvider extends MockProvider {
  override async generate(request: ProviderRequest) {
    if (request.messages.some(({ content }) => content === sentinel))
      throw new AppError("LLM_TIMEOUT", 504, false, { raw_body: sentinel });
    return super.generate(request);
  }
}

async function setup(t: TestContext, provider = new MockProvider()) {
  const dir = mkdtempSync(join(tmpdir(), "huarun-ua06-"));
  const fixtures = join(dir, "fixtures.json");
  writeFileSync(
    fixtures,
    JSON.stringify({
      schema_version: "huarun-replay-fixtures-1",
      fixtures: example.profiles.map((profile, n) => ({
        fixture_id: `state-${n + 1}`,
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
    RULE_REPLAY_FIXTURES_FILE: fixtures,
    RUNTIME_DATA_DIR: join(dir, "runtime"),
  });
  let runtime = await createApp(config, provider);
  t.after(async () => {
    await runtime.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const open = async (previousCookie?: string) => {
    const created = await runtime.app.inject({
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
    const revision = () => ({
      ...headers,
      "if-match": String(profile.revision),
    });
    async function update(
      url: string,
      method: "PATCH" | "POST",
      payload: object,
    ) {
      const response = await runtime.app.inject({
        method,
        url,
        headers: revision(),
        payload,
      });
      assert.equal(response.statusCode, 200, response.body);
      Object.assign(profile, response.json().data);
    }
    function submit(input: object, key = crypto.randomUUID()) {
      return runtime.app.inject({
        method: "POST",
        url: base + "/turns",
        headers: { ...headers, "idempotency-key": key },
        payload: {
          expected_profile_revision_id: profile.profile_revision_id,
          ...input,
        },
      });
    }
    async function poll(accepted: Awaited<ReturnType<typeof submit>>) {
      assert.equal(accepted.statusCode, 202, accepted.body);
      for (let i = 0; i < 80; i++) {
        const response = await runtime.app.inject({
          url: accepted.json().data.status_url,
          headers,
        });
        assert.equal(response.statusCode, 200, response.body);
        const data = response.json().data;
        if (!["queued", "running"].includes(data.state)) return data;
        await sleep(5);
      }
      assert.fail("Turn did not finish in time.");
    }
    return {
      base,
      cookie,
      headers,
      profile,
      revision,
      submit,
      poll,
      async save(value: object) {
        await update(base + "/profile", "PATCH", { profile: value });
      },
      async accept(turn: any) {
        const patch = turn.result.pending_patch;
        await update(
          base + "/profile/candidates/" + patch.patch_id + "/resolve",
          "POST",
          {
            decisions: patch.candidates.map((candidate: any) => ({
              action: "accept",
              candidate_id: candidate.candidate_id,
            })),
          },
        );
      },
      inspect() {
        return runtime.app.inject({
          url: base + "/experiment/events",
          headers,
        });
      },
      activity(
        payload: ExperimentActivity | Record<string, unknown>,
        overrides = {},
      ) {
        return runtime.app.inject({
          method: "POST",
          url: base + "/experiment/events",
          headers: { ...revision(), ...overrides },
          payload,
        });
      },
      async compare(turnId: string) {
        const response = await runtime.app.inject({
          method: "POST",
          url: base + "/comparisons",
          headers: { ...revision(), "idempotency-key": crypto.randomUUID() },
          payload: {
            profile_revision_id: profile.profile_revision_id,
            pathway_ids: [...example.scope.pathway_ids!],
            source_turn_ids: [turnId],
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        return response.json().data;
      },
    };
  };
  return {
    open,
    get app() {
      return runtime.app;
    },
    get store() {
      return runtime.store;
    },
    get sessions() {
      return runtime.userAgentSessions;
    },
    async restart() {
      await runtime.app.close();
      runtime = await createApp(config, provider);
    },
  };
}

test("deduplicates authenticated task activity and persists an explicit completion with bounded anonymous data", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  const old = await f.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: {},
  });
  assert.equal(old.statusCode, 201);
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT version FROM migrations WHERE version=4")
        .get()
    )?.version,
    4,
  );
  assert.equal(
    (await f.store.db.prepare("SELECT * FROM experiment_tasks").all()).length,
    0,
  );
  assert.equal((await owner.inspect()).json().data, null);
  assert.equal((await owner.submit({ action: "continue" })).statusCode, 422);
  await owner.save(example.profiles[0]);
  const start = {
    message: example.steps[0].message + " " + sentinel,
    scope: example.scope,
    client_monotonic_ms: 123,
  };
  const key = crypto.randomUUID();
  const first = await owner.poll(await owner.submit(start, key));
  const duplicate = await owner.submit(start, key);
  assert.equal(duplicate.json().data.turn_id, first.turn_id);
  assert.equal(duplicate.json().data.replayed, true);
  await owner.accept(first);
  const question = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(question.result.kind, "follow_up");
  const second = await owner.poll(
    await owner.submit({ message: example.steps[2].message }),
  );
  await owner.accept(second);
  const screened = await owner.poll(await owner.submit({ action: "continue" }));
  assert.equal(screened.state, "succeeded", JSON.stringify(screened.error));
  const paths = screened.result.results.map(
    ({ pathway_id }: any) => pathway_id,
  );
  assert.equal(paths.length, 2);
  const read = await owner.inspect();
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.headers["cache-control"], "no-store");
  const initial = read.json().data;
  assert.equal(initial.status, "incomplete");
  assert.equal(initial.completed_at, null);
  assert.equal(initial.dialogue_turn_count, 2);
  assert.equal(initial.follow_up_count, question.result.questions.length);
  assert.notEqual(initial.task_id, owner.profile.session_id);
  assert.notEqual(initial.session_pseudonym, owner.profile.session_id);
  assert.equal(initial.events[0].event_type, "task_started");
  assert.equal(initial.events[0].client_monotonic_ms, 123);
  assert.ok(Date.parse(initial.events[0].server_received_at) > 0);
  assert.ok(
    !initial.events.some(
      (event: any) => event.event_type === "recommendations_shown",
    ),
  );
  const complete = {
    event_type: "task_completed",
    target: "recommendations",
    run_id: screened.turn_id,
  } as const;
  const view = {
    event_type: "recommendations_shown",
    run_id: screened.turn_id,
    pathway_ids: paths,
  } as const;
  assert.equal(
    (await owner.activity(complete)).json().error.code,
    "EXPERIMENT_RESULT_NOT_SHOWN",
  );
  assert.equal(
    (await owner.activity({ ...view, client_monotonic_ms: 86_400_001 }))
      .statusCode,
    422,
  );
  assert.equal(
    (await owner.activity({ ...view, message: sentinel })).statusCode,
    422,
  );
  assert.equal(
    (await owner.activity({ ...view, pathway_ids: ["main:invented"] }))
      .statusCode,
    409,
  );
  assert.equal(
    (await owner.activity(view, { "if-match": "0" })).statusCode,
    412,
  );
  assert.equal(
    (await owner.activity(view, { "x-csrf-token": sentinel })).statusCode,
    403,
  );
  const foreign = await f.open();
  assert.equal(
    (
      await f.app.inject({
        url: owner.base + "/experiment/events",
        headers: foreign.headers,
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await f.app.inject({
        url: owner.base + "/experiment/events",
        headers: owner.headers,
        remoteAddress: "192.0.2.42",
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await f.app.inject({
        url: owner.base + "/experiment/events",
        headers: { cookie: owner.cookie },
      })
    ).statusCode,
    403,
  );
  const reports = await Promise.all([
    owner.activity({
      ...view,
      pathway_ids: [paths[0]],
      client_monotonic_ms: 290,
    }),
    owner.activity(view),
    owner.activity(view),
  ]);
  assert.ok(
    reports.every((response) => response.statusCode === 200),
    reports.map((r) => r.body).join("\n"),
  );
  const completions = await Promise.all([
    owner.activity(complete),
    owner.activity(complete),
  ]);
  assert.ok(completions.every((response) => response.statusCode === 200));
  assert.deepEqual(completions[0].json().data, completions[1].json().data);
  await f.restart();
  const inspection = (await owner.inspect()).json().data;
  assert.equal(inspection.status, "completed");
  assert.equal(inspection.task_id, initial.task_id);
  assert.equal(inspection.session_pseudonym, initial.session_pseudonym);
  assert.equal(inspection.events.at(-1).event_type, "task_completed");
  assert.equal(
    inspection.events.filter(
      (event: any) => event.event_type === "task_completed",
    ).length,
    1,
  );
  assert.deepEqual(
    inspection.events.map((event: any) => event.sequence),
    inspection.events.map((_: any, i: number) => i + 1),
  );
  const shown = inspection.events.filter(
    (event: any) => event.event_type === "recommendations_shown",
  );
  assert.equal(shown.length, 2);
  assert.deepEqual(
    shown
      .flatMap((event: any) =>
        event.payload.pathways.map((row: any) => row.pathway_id),
      )
      .sort(),
    paths.sort(),
  );
  for (const { payload } of shown) {
    assert.equal(
      payload.rule_version.baseline_commit,
      screened.result.provenance.baseline_commit,
    );
    assert.equal(
      payload.rule_version.baseline_manifest_sha256,
      screened.result.provenance.baseline_manifest_sha256,
    );
    assert.equal(payload.rule_version.as_of, screened.result.provenance.as_of);
    assert.equal(payload.rule_version.release_id, null);
    assert.ok(
      ["unreviewed_baseline", "missing"].includes(
        payload.pathways[0].source_traceability,
      ),
    );
  }
  const model = inspection.events.find(
    (event: any) => event.event_type === "model_attempt",
  ).payload;
  assert.equal(model.provider, "mock");
  assert.equal(model.status, "completed");
  assert.equal(typeof model.latency_ms, "number");
  assert.equal(model.error_code, null);
  const tool = inspection.events.find(
    (event: any) =>
      event.event_type === "tool_call" &&
      event.payload.tool_name === "match_pathways",
  ).payload;
  assert.equal(tool.run_id, screened.turn_id);
  assert.ok(
    await f.store.db
      .prepare("SELECT id FROM tool_traces WHERE id=?")
      .get(tool.tool_id),
  );
  for (const privateValue of [
    sentinel,
    owner.cookie,
    owner.profile.session_id,
    owner.profile.csrf_token,
    owner.profile.profile_revision_id,
    example.steps[0].message,
    example.steps[2].message,
  ]) {
    assert.ok(!JSON.stringify(inspection).includes(privateValue), privateValue);
    const persisted = await f.store.db
      .prepare("SELECT payload FROM experiment_events")
      .all();
    assert.ok(!JSON.stringify(persisted).includes(privateValue), privateValue);
  }
  assert.equal(
    (await f.app.inject({ url: owner.base, headers: owner.headers })).json()
      .data.task_completed_at,
    inspection.completed_at,
  );

  const deleted = await f.app.inject({
    method: "DELETE",
    url: owner.base,
    headers: owner.revision(),
  });
  assert.equal(deleted.statusCode, 204);
  assert.equal((await owner.inspect()).statusCode, 404);
  assert.equal(
    (await f.store.db.prepare("SELECT * FROM experiment_events").all()).length,
    0,
  );
  assert.equal(
    (await f.store.db.prepare("SELECT * FROM experiment_tasks").all()).length,
    0,
  );
});

test("keeps timeout and restart incomplete, then allows a recovered comparison to finish only its own task", async (t) => {
  const f = await setup(t, new FailingProvider());
  const owner = await f.open();
  await owner.save(example.profiles[2]);
  const payload = {
    message: "Please help me compare work pathways.",
    expected_profile_revision_id: owner.profile.profile_revision_id,
    client_monotonic_ms: 456,
  };
  const headers = { ...owner.headers, "idempotency-key": crypto.randomUUID() };
  const append = () =>
    f.app.inject({
      method: "POST",
      url: owner.base + "/messages",
      headers,
      payload,
    });
  assert.equal((await append()).statusCode, 201);
  assert.equal((await append()).statusCode, 200);
  const successful = await owner.poll(
    await owner.submit({ action: "continue", scope: example.scope }),
  );
  const previous = await owner.compare(successful.turn_id);
  const comparisonShown = (run_id: string) =>
    ({ event_type: "comparison_shown", run_id }) as const;
  assert.equal(
    (await owner.activity(comparisonShown(previous.run_id))).statusCode,
    200,
  );
  const failed = await owner.poll(await owner.submit({ message: sentinel }));
  assert.equal(failed.error.code, "LLM_TIMEOUT");
  assert.equal(
    (
      await owner.activity({
        event_type: "task_completed",
        target: "comparison",
        run_id: previous.run_id,
      })
    ).statusCode,
    409,
  );
  const pending = await f.sessions.acceptAgentTurn(
    (await f.store.session(owner.profile.session_id))!,
    {
      revision: owner.profile.profile_revision_id,
      requestId: crypto.randomUUID(),
      bodyHash: "synthetic-direct-queued-fixture",
      key: crypto.randomUUID(),
    },
    () => undefined,
  );
  await f.restart();
  const incomplete = (await owner.inspect()).json().data;
  assert.equal(incomplete.status, "incomplete");
  assert.equal(incomplete.completed_at, null);
  assert.equal(incomplete.dialogue_turn_count, 2);
  assert.ok(!JSON.stringify(incomplete).includes(sentinel));
  assert.ok(
    incomplete.events.some(
      ({ event_type, payload }: any) =>
        event_type === "model_attempt" && payload.error_code === "LLM_TIMEOUT",
    ),
  );
  assert.ok(
    incomplete.events.some(
      ({ event_type, payload }: any) =>
        event_type === "run_finished" &&
        payload.run_id === pending.turn.id &&
        payload.error_code === "RUN_INTERRUPTED",
    ),
  );
  const recovered = await owner.poll(
    await owner.submit({ action: "continue", scope: example.scope }),
  );
  assert.equal(recovered.state, "succeeded", JSON.stringify(recovered.error));
  const compared = await owner.compare(recovered.turn_id);
  const other = await f.open(owner.cookie);
  await other.save(example.profiles[2]);
  await other.poll(
    await other.submit({
      message: "Find work pathways.",
      scope: example.scope,
    }),
  );
  assert.equal(
    (await other.activity(comparisonShown(compared.run_id))).statusCode,
    404,
  );
  const before = await owner.activity(comparisonShown(compared.run_id));
  assert.equal(before.statusCode, 200, before.body);
  const completed = await owner.activity({
    event_type: "task_completed",
    target: "comparison",
    run_id: compared.run_id,
  });
  assert.equal(completed.statusCode, 200, completed.body);
  const inspected = (await owner.inspect()).json().data;
  assert.equal(inspected.events.at(-1).payload.target, "comparison");
  assert.equal(
    inspected.events.at(-1).payload.rule_version.as_of,
    compared.provenance.as_of,
  );
  assert.equal((await other.inspect()).json().data.status, "incomplete");
});

test("a displayed zero-row deterministic no-match can complete, and expiry cascades its event data", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  await owner.save(example.profiles[2]);
  const result = await owner.poll(
    await owner.submit({
      message: "Screen this pathway.",
      scope: {
        modules: ["main"],
        pathway_ids: ["main:nz-whv"],
        filters: { destinations: ["澳大利亚"] },
      },
    }),
  );
  assert.equal(result.result?.kind, "no_match", JSON.stringify(result.error));
  assert.equal(
    (
      await owner.activity({
        event_type: "recommendations_shown",
        run_id: result.turn_id,
        pathway_ids: [],
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await owner.activity({
        event_type: "task_completed",
        target: "recommendations",
        run_id: result.turn_id,
      })
    ).statusCode,
    200,
  );
  assert.equal((await owner.inspect()).json().data.status, "completed");
  await f.store.db
    .prepare("UPDATE user_agent_sessions SET expires_at=1 WHERE session_id=?")
    .run(owner.profile.session_id);
  await f.sessions.purgeExpired();
  assert.equal((await owner.inspect()).statusCode, 404);
  assert.equal(
    (await f.store.db.prepare("SELECT * FROM experiment_tasks").all()).length,
    0,
  );
  assert.equal(
    (await f.store.db.prepare("SELECT * FROM experiment_events").all()).length,
    0,
  );
});

test("migration 4 preserves a saved recommendation without activating historical tasks", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  await owner.save(example.profiles[2]);
  const prior = await owner.poll(
    await owner.submit({
      message: "Find work pathways.",
      scope: example.scope,
    }),
  );
  assert.equal(prior.state, "succeeded", JSON.stringify(prior.error));
  await f.store.db.exec(`
    DROP TABLE experiment_events;
    DROP TABLE experiment_tasks;
    DELETE FROM migrations WHERE version=4;
  `);
  await f.restart();
  const snapshot = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(snapshot.experiment_task_active, false);
  assert.equal(snapshot.task_completed_at, null);
  assert.equal(snapshot.runs.at(-1).run_id, prior.turn_id);
  assert.equal(snapshot.conversation.messages[0].text, "Find work pathways.");
  assert.deepEqual(
    (
      await f.app.inject({
        url: owner.base + "/turns/" + prior.turn_id,
        headers: owner.headers,
      })
    ).json().data.result,
    prior.result,
  );
  assert.equal((await owner.inspect()).json().data, null);
  const newTurn = await owner.poll(
    await owner.submit({
      message: "Compare current work pathways.",
      scope: example.scope,
    }),
  );
  assert.equal(newTurn.state, "succeeded", JSON.stringify(newTurn.error));
  const active = (
    await f.app.inject({ url: owner.base, headers: owner.headers })
  ).json().data;
  assert.equal(active.experiment_task_active, true);
  assert.equal((await owner.inspect()).json().data.dialogue_turn_count, 1);
});
