import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test, type TestContext } from "node:test";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  MockProvider,
  type ProviderRequest,
} from "../../server/llm/provider.js";
import { Store } from "../../server/storage/store.js";
import {
  ruleCompatibility,
  sha256,
} from "../../server/rules/release-reader.js";
import {
  getBaselinePathwayDetails,
  listBaselinePathways,
} from "../../server/adapters/module-adapters.js";
import { userAgentLiveCase as example } from "../../shared/user-agent-live-fixtures.js";

const origin = "http://127.0.0.1:3100";
class ControlledProvider extends MockProvider {
  readonly requests: ProviderRequest[] = [];
  hold?: Promise<void>;
  entered?: () => void;
  async generate(input: ProviderRequest) {
    this.requests.push(input);
    this.entered?.();
    await this.hold;
    return super.generate(input);
  }
}

function setup(t: TestContext, opts: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "huarun-durable-"));
  const path = join(dir, "database.db");
  const fixtures = join(dir, "fixtures.json");
  writeFileSync(
    fixtures,
    JSON.stringify({
      schema_version: "huarun-replay-fixtures-1",
      fixtures: example.profiles.map((profile, index) => ({
        fixture_id: `case-${index}`,
        profile,
      })),
    }),
  );
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    LLM_PROVIDER: "mock",
    LLM_API_KEY: "",
    LIVE_SMOKE_ENABLED: "false",
    LIVE_API_USER_APPROVED: "false",
    DATABASE_URL: pathToFileURL(path).href,
    DATABASE_NAMESPACE: "test-database",
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
    RULE_REPLAY_FIXTURES_FILE: fixtures,
    ...opts,
  });
  const instances: Instance[] = [];
  const create = async (provider?: ControlledProvider) => {
    const instance = await createApp(config, provider);
    instances.push(instance);
    return instance;
  };
  t.after(async () => {
    for (const f of instances) await f.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { create, config };
}
type Instance = Awaited<ReturnType<typeof createApp>>;
async function session(f: Instance) {
  const response = await f.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  assert.equal(response.statusCode, 201, response.body);
  let snapshot = response.json().data;
  const cookie = `${response.cookies[0].name}=${response.cookies[0].value}`;
  const base = "/api/v1/sessions/" + snapshot.session_id;
  const headers = { origin, cookie, "x-csrf-token": snapshot.csrf_token };
  return {
    base,
    headers,
    get snapshot() {
      return snapshot;
    },
    async save(f: Instance, profile: object) {
      const changed = await f.app.inject({
        method: "PATCH",
        url: base + "/profile",
        headers: { ...headers, "if-match": String(snapshot.revision) },
        payload: { profile },
      });
      assert.equal(changed.statusCode, 200, changed.body);
      snapshot = changed.json().data;
    },
    submit(
      f: Instance,
      key: string,
      input: object = {
        action: "message",
        message: "Compare my work pathways.",
        scope: example.scope,
      },
    ) {
      return f.app.inject({
        method: "POST",
        url: base + "/turns",
        headers: { ...headers, "idempotency-key": key },
        payload: {
          ...input,
          expected_profile_revision_id: snapshot.profile_revision_id,
        },
      });
    },
    advance(f: Instance, id: string, override: Record<string, string> = {}) {
      return f.app.inject({
        method: "POST",
        url: base + "/turns/" + id + "/advance",
        headers: { ...headers, ...override },
        payload: {},
      });
    },
    status(f: Instance, id: string) {
      return f.app.inject({ url: base + "/turns/" + id, headers });
    },
  };
}

test("ordinary submit, advance, status and comparison survive separate libSQL clients and one bounded model phase wins a race", async (t) => {
  const { create } = setup(t);
  const provider = new ControlledProvider();
  const [a, b] = await Promise.all([create(provider), create(provider)]);
  const user = await session(a);
  await user.save(a, example.profiles[2]);
  const key = "durable-synthetic-request";
  const both = await Promise.all([user.submit(a, key), user.submit(b, key)]);
  assert.ok(
    both.every((r) => r.statusCode === 202),
    both.map((r) => r.body).join("\n"),
  );
  assert.equal(both[0].json().data.turn_id, both[1].json().data.turn_id);
  assert.equal(both.filter((r) => r.json().data.replayed).length, 1);
  const id = both[0].json().data.turn_id;
  assert.equal((await user.status(b, id)).json().data.state, "queued");
  assert.equal(provider.requests.length, 0);
  assert.equal(
    (await user.advance(b, id, { "x-csrf-token": "wrong" })).statusCode,
    403,
  );
  const outsider = await session(b);
  const stolen = await b.app.inject({
    method: "POST",
    url: user.base + "/turns/" + id + "/advance",
    headers: outsider.headers,
    payload: {},
  });
  assert.equal(stolen.statusCode, 404);
  let unblock!: () => void;
  provider.hold = new Promise((resolve) => {
    unblock = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    provider.entered = resolve;
  });
  const advancing = user.advance(a, id);
  await entered;
  try {
    const raced = await user.advance(b, id);
    assert.equal(raced.statusCode, 202, raced.body);
    assert.equal(provider.requests.length, 1);
    const cold = await create(provider);
    assert.equal((await user.status(cold, id)).json().data.state, "running");
    assert.equal((await user.status(cold, id)).json().data.error, null);
  } finally {
    unblock();
    provider.entered = undefined;
    provider.hold = undefined;
  }
  assert.equal((await advancing).statusCode, 202);
  let before = 1;
  for (const instance of [b, a, b, a]) {
    if (
      !["queued", "running"].includes(
        (await user.status(instance, id)).json().data.state,
      )
    )
      break;
    const next = await user.advance(instance, id);
    assert.ok([200, 202].includes(next.statusCode), next.body);
    assert.ok(provider.requests.length - before <= 1);
    before = provider.requests.length;
  }
  const restored = await create(provider);
  const final = (await user.status(restored, id)).json().data;
  assert.equal(final.state, "succeeded", JSON.stringify(final.error));
  assert.equal(final.result.results.length, 2);
  assert.deepEqual(
    final.trace.tools.map((tool: any) => tool.tool_name),
    ["update_user_profile", "match_pathways"],
  );
  assert.equal(final.trace.invocations.length, provider.requests.length);
  assert.equal(final.trace.invocations.length, 3);
  const comparison = await restored.app.inject({
    method: "POST",
    url: user.base + "/comparisons",
    headers: {
      ...user.headers,
      "if-match": String(user.snapshot.revision),
      "idempotency-key": "durable-comparison",
    },
    payload: {
      pathway_ids: example.scope.pathway_ids,
      profile_revision_id: user.snapshot.profile_revision_id,
      source_turn_ids: [id],
    },
  });
  assert.equal(comparison.statusCode, 201, comparison.body);
  const read = await b.app.inject({
    url: "/api/v1/comparisons/" + comparison.json().data.run_id,
    headers: user.headers,
  });
  assert.equal(read.statusCode, 200, read.body);
  const events = (
    await b.app.inject({
      url: user.base + "/experiment/events",
      headers: user.headers,
    })
  ).json().data;
  assert.equal(events.dialogue_turn_count, 1);
  assert.equal(events.status, "incomplete");
  assert.equal(
    events.events.filter((e: any) => e.event_type === "model_attempt").length,
    3,
  );
});

test("an expired dispatched lease is interrupted, no duplicate call occurs, and stale/cancelled effects cannot commit", async (t) => {
  const { create } = setup(t);
  const provider = new ControlledProvider();
  const [a, b] = await Promise.all([create(provider), create(provider)]);
  const user = await session(a);
  await user.save(a, example.profiles[2]);
  const first = (await user.submit(a, "synthetic-durable-uncertain")).json()
    .data.turn_id;
  const claimed = await a.orchestrator.durable.acquire(first, 10000);
  assert.ok(claimed);
  await a.orchestrator.durable.markDispatched(claimed, async () => undefined);
  await a.store.transaction(async () => {
    await a.store.db
      .prepare("UPDATE workflow_jobs SET claim_until=1 WHERE id=?")
      .run(first);
    await a.store.db
      .prepare("UPDATE provider_claim SET expires_at=1 WHERE job_id=?")
      .run(first);
  });
  assert.equal((await user.advance(b, first)).statusCode, 200);
  assert.equal(
    (await user.status(a, first)).json().data.error.code,
    "RUN_INTERRUPTED",
  );
  assert.equal(provider.requests.length, 0);
  await assert.rejects(
    a.orchestrator.durable.observe(
      claimed,
      { phase: "user_agent_extract", requestHash: "ignored" },
      async () => undefined,
    ),
    /WORKFLOW_LEASE_LOST/,
  );
  const second = (await user.submit(b, "synthetic-durable-stale")).json().data
    .turn_id;
  const work = await b.orchestrator.durable.acquire(second, 10000);
  assert.ok(work);
  await user.save(a, { age: { state: "known", value: 29 } });
  await assert.rejects(
    b.orchestrator.durable.markDispatched(work, async () => undefined),
    /STALE_PROFILE/,
  );
  await b.orchestrator.durable.failCurrent(work, new Error("lease fenced"));
  await b.orchestrator.durable.release(work);
  const third = (await user.submit(a, "synthetic-durable-cancel")).json().data
    .turn_id;
  const cancelled = await b.app.inject({
    method: "POST",
    url: user.base + "/turns/" + third + "/cancel",
    headers: user.headers,
    payload: {},
  });
  assert.equal(cancelled.statusCode, 200, cancelled.body);
  assert.equal((await user.advance(a, third)).json().data.state, "cancelled");
  assert.equal(provider.requests.length, 0);
});

function policyBundle(release_id: string) {
  const pathway_id = "main:nz-whv";
  const evidence_id = "synthetic.hosting.fixture";
  return JSON.stringify({
    schema_version: "huarun-rule-bundle-1",
    release_id,
    test_only: false,
    compatibility: ruleCompatibility,
    published_at: "2025-01-03T00:00:00Z",
    as_of_from: "2025-01-03",
    as_of_through: "2030-01-01",
    coverage: listBaselinePathways({ modules: ["main", "student", "hk"] }).map(
      (row) => ({
        pathway_id: row.pathway_id,
        status:
          row.pathway_id === pathway_id ? "recommendable" : "catalogue_only",
        bindings:
          row.pathway_id === pathway_id
            ? getBaselinePathwayDetails(pathway_id)
                .rule_requirements.filter(
                  (rule) => rule.kind !== "informational",
                )
                .map(({ rule_id }) => ({
                  rule_id,
                  evidence_ids: [evidence_id],
                }))
            : [],
      }),
    ),
    evidence: [
      {
        evidence_id,
        pathway_id,
        title_original: "Synthetic database fixture",
        url: "https://example.test/fixture",
        source_language: "en",
        snapshot_id: "synthetic-hosting-fixture",
        snapshot_sha256: sha256("test-only-local-fixture"),
        selector: "paragraph-1",
        baseline_candidate_id: null,
        retrieved_at: "2025-01-02T00:00:00Z",
        published_at: "2025-01-01T00:00:00Z",
        effective_on: "2025-01-01",
        reviewed_at: "2025-01-02T00:00:00Z",
      },
    ],
  });
}

test("database rule packages expose an atomic active pointer, preserve pins, and isolate namespaces and budget controls", async (t) => {
  const { create, config } = setup(t, {
    DATA_MODE: "published_only",
    ENABLE_BASELINE_REPLAY: "false",
  });
  const a = await create(),
    b = await create();
  await assert.rejects(
    Store.open(config.runtimeDir, {
      ...config.database!,
      namespace: "another-environment",
    }),
    /DATABASE_NAMESPACE_MISMATCH/,
  );
  const publish = (
    f: Instance,
    id: string,
    expectedGeneration: number,
    namespace: "genuine" | "demo" = "genuine",
  ) => {
    const body = policyBundle(id);
    return f.store.rules.activate({
      namespace,
      id,
      body,
      hash: sha256(body),
      expectedGeneration,
      operationKey: sha256(id),
      requestHash: sha256(body),
    });
  };
  await publish(a, "synthetic-demo", 0, "demo");
  assert.equal(
    (await b.app.inject({ url: "/api/v1/releases/active" })).statusCode,
    409,
  );
  const published = await publish(a, "synthetic-a", 0);
  assert.equal(published.replayed, false);
  assert.equal((await publish(b, "synthetic-a", 0)).replayed, true);
  const user = await session(a);
  await user.save(a, example.profiles[2]);
  const detail = () =>
    b.app.inject({
      url: user.base + "/pathways/main:nz-whv",
      headers: user.headers,
    });
  const original = await detail();
  assert.equal(original.statusCode, 200, original.body);
  assert.equal(original.json().data.provenance.release_id, "synthetic-a");
  const race = await Promise.allSettled([
    publish(a, "synthetic-b", 1),
    publish(b, "synthetic-c", 1),
  ]);
  assert.equal(race.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(race.filter((item) => item.status === "rejected").length, 1);
  const active = (await b.app.inject({ url: "/api/v1/releases/active" })).json()
    .data.release_id;
  assert.notEqual(active, "synthetic-a");
  const pinned = await detail();
  assert.equal(pinned.statusCode, 200, pinned.body);
  assert.equal(pinned.json().data.provenance.release_id, "synthetic-a");
  await b.store.rules.activate({
    namespace: "genuine",
    id: "synthetic-a",
    hash: published.release_hash,
    expectedGeneration: 2,
    operationKey: sha256("restore"),
    requestHash: sha256("restore-a"),
  });
  assert.equal(
    (await a.app.inject({ url: "/api/v1/releases/active" })).json().data
      .release_id,
    "synthetic-a",
  );
  const now = Date.now();
  const policy = {
    id: "synthetic-budget",
    amount: 1,
    currency: "CNY",
    maxAttempts: 2,
    ownerAttempts: 1,
    opensAt: now - 10_000,
    closesAt: now + 60_000,
  };
  const reserve = (f: Instance, owner: string) =>
    f.store.transaction(() =>
      f.orchestrator.durable.reservePublic(
        policy,
        owner,
        "synthetic-pricing",
        0.3,
      ),
    );
  await reserve(a, "owner-a");
  await assert.rejects(reserve(b, "owner-a"), /BUDGET_EXCEEDED/);
  await reserve(b, "owner-b");
  await assert.rejects(reserve(a, "owner-c"), /BUDGET_EXCEEDED/);
  const ledger = await b.store.db
    .prepare(
      "SELECT attempts,reserved FROM live_budget WHERE id='public:synthetic-budget'",
    )
    .get();
  assert.equal(ledger?.attempts, 2);
  assert.equal(ledger?.reserved, 0.6);
});

test("durable admission shares a five-turn waiting limit and rolls back an over-capacity message", async (t) => {
  const { create } = setup(t);
  const [a, b] = await Promise.all([create(), create()]);
  const owners = [];
  for (let n = 0; n < 6; n++) owners.push(await session(n % 2 ? a : b));
  for (let n = 0; n < 5; n++) {
    const response = await owners[n].submit(
      n % 2 ? a : b,
      "queue-synthetic-" + n,
    );
    assert.equal(response.statusCode, 202, response.body);
  }
  const rejected = await owners[5].submit(a, "queue-synthetic-5");
  assert.equal(rejected.statusCode, 429, rejected.body);
  const untouched = (
    await b.app.inject({ url: owners[5].base, headers: owners[5].headers })
  ).json().data;
  assert.equal(untouched.experiment_task_active, false);
  assert.equal(untouched.conversation.messages.length, 0);
  assert.equal(untouched.runs.length, 0);
});

test("cloud configuration refuses local files, wrong database namespace and non-HTTPS origins without connecting", () => {
  const env = {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    APP_ENV: "production",
    APP_ORIGIN: "https://preview.example.test",
    DATABASE_URL: "libsql://preview-db.example.test",
    DATABASE_AUTH_TOKEN: "synthetic-in-memory-configuration-placeholder",
    DATABASE_NAMESPACE: "preview-course",
    LLM_PROVIDER: "mock",
    PUBLIC_LIVE_ENABLED: "false",
  };
  const config = loadConfig(env);
  assert.equal(config.cloud, true);
  assert.equal(config.durableExecution, true);
  assert.equal(config.publicLive, undefined);
  assert.throws(
    () => loadConfig({ ...env, DATABASE_URL: "file:/tmp/disallowed.db" }),
    /DATABASE_NOT_CONFIGURED/,
  );
  assert.throws(
    () => loadConfig({ ...env, DATABASE_NAMESPACE: "production-course" }),
    /DATABASE_NOT_CONFIGURED/,
  );
  assert.throws(
    () => loadConfig({ ...env, APP_ORIGIN: "http://127.0.0.1:3100" }),
    /PROVIDER_NOT_CONFIGURED/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...env,
        DATA_MODE: "baseline_replay",
        ENABLE_BASELINE_REPLAY: "true",
      }),
    /PROVIDER_NOT_CONFIGURED/,
  );
});

const marketplaceEnv = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  APP_ENV: "production",
  APP_ORIGIN: "https://preview.example.test",
  LLM_PROVIDER: "mock",
  DATABASE_NAMESPACE: "preview-course",
  TURSO_DATABASE_URL: "libsql://marketplace.example.test",
  TURSO_AUTH_TOKEN: "synthetic-marketplace-token",
};

test("cloud configuration accepts the Turso Marketplace pair on its own", () => {
  assert.deepEqual(loadConfig(marketplaceEnv).database, {
    url: marketplaceEnv.TURSO_DATABASE_URL,
    authToken: marketplaceEnv.TURSO_AUTH_TOKEN,
    namespace: marketplaceEnv.DATABASE_NAMESPACE,
  });
});

test("explicit database credentials take priority as a pair", () => {
  const explicit = {
    DATABASE_URL: "https://explicit-db.example.test",
    DATABASE_AUTH_TOKEN: "synthetic-explicit-token",
  };
  assert.deepEqual(loadConfig({ ...marketplaceEnv, ...explicit }).database, {
    url: explicit.DATABASE_URL,
    authToken: explicit.DATABASE_AUTH_TOKEN,
    namespace: marketplaceEnv.DATABASE_NAMESPACE,
  });
});

test("Preview fails closed on mixed or incomplete pairs and applies the same hosted checks to Marketplace credentials", () => {
  for (const change of [
    { DATABASE_URL: "libsql://explicit-db.example.test" },
    { DATABASE_AUTH_TOKEN: "synthetic-explicit-token" },
    { TURSO_DATABASE_URL: "" },
    { TURSO_AUTH_TOKEN: "" },
    { TURSO_DATABASE_URL: "http://marketplace.example.test" },
    { TURSO_DATABASE_URL: "file:/tmp/disallowed.db" },
    { DATABASE_NAMESPACE: "production-course" },
  ]) {
    assert.throws(() => loadConfig({ ...marketplaceEnv, ...change }), {
      code: "DATABASE_NOT_CONFIGURED",
    });
  }
});

async function openProcess(t: TestContext) {
  const fixture = fileURLToPath(
    new URL("../fixtures/hosting-process.ts", import.meta.url),
  );
  const child = fork(fixture, [], {
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  let sequence = 0;
  const pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  child.on(
    "message",
    (message: { id?: number; data?: any; error?: string }) => {
      if (message.id === undefined) return;
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request?.reject(new Error(message.error));
      else request?.resolve(message.data);
    },
  );
  child.on("exit", () => {
    for (const request of pending.values())
      request.reject(new Error("Test child exited"));
    pending.clear();
  });
  t.after(() => {
    if (child.connected) child.disconnect();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  });
  const [message] = await once(child, "message");
  assert.deepEqual(message, { ready: true });
  return (command: Record<string, unknown>) =>
    new Promise<any>((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      child.send({ ...command, id }, (error) => {
        if (!error) return;
        pending.delete(id);
        reject(error);
      });
    });
}

test(
  "separate Node processes start together and safely share durable HTTP turns, rate buckets and spend",
  { timeout: 15_000 },
  async (t) => {
    const { config } = setup(t);
    const [a, b] = await Promise.all([openProcess(t), openProcess(t)]);
    const start = {
      kind: "start",
      database: config.database!.url,
      namespace: config.database!.namespace,
      fixtures: config.replayFixtureFile!,
      origin,
    };
    const [left, right] = await Promise.all([a(start), b(start)]);
    assert.notEqual(left.pid, right.pid);
    const created = await a({
      kind: "inject",
      request: {
        method: "POST",
        url: "/api/v1/sessions",
        headers: { origin },
        payload: { workflow: "user_agent" },
      },
    });
    assert.equal(created.statusCode, 201, JSON.stringify(created.json.error));
    const profile = created.json.data;
    const cookie = String(created.headers["set-cookie"]).split(";", 1)[0];
    const headers = { origin, cookie, "x-csrf-token": profile.csrf_token };
    const base = "/api/v1/sessions/" + profile.session_id;
    const saved = await b({
      kind: "inject",
      request: {
        method: "PATCH",
        url: base + "/profile",
        headers: { ...headers, "if-match": String(profile.revision) },
        payload: { profile: example.profiles[2] },
      },
    });
    assert.equal(saved.statusCode, 200, JSON.stringify(saved.json.error));
    const submit = {
      kind: "inject",
      request: {
        method: "POST",
        url: base + "/turns",
        headers: { ...headers, "idempotency-key": "cross-process-recovery" },
        payload: {
          action: "message",
          message: "Compare my work pathways.",
          scope: example.scope,
          expected_profile_revision_id: saved.json.data.profile_revision_id,
        },
      },
    };
    const admitted = await Promise.all([a(submit), b(submit)]);
    assert.deepEqual(
      admitted.map((response) => response.statusCode),
      [202, 202],
    );
    assert.equal(
      admitted.filter((response) => response.json.data.replayed).length,
      1,
    );
    const url = admitted[0].json.data.status_url;
    assert.equal(url, admitted[1].json.data.status_url);
    const advance = {
      kind: "inject",
      request: { method: "POST", url: url + "/advance", headers, payload: {} },
    };
    for (const process of [a, b, a]) {
      const step = await process(advance);
      assert.ok(
        [200, 202].includes(step.statusCode),
        JSON.stringify(step.json.error),
      );
    }
    const finished = await b({ kind: "inject", request: { url, headers } });
    assert.equal(
      finished.json.data.state,
      "succeeded",
      JSON.stringify(finished.json.data.error),
    );
    assert.equal(finished.json.data.result.results.length, 2);
    assert.equal(finished.json.data.trace.invocations.length, 3);
    assert.equal(
      new Set(
        finished.json.data.trace.tools.map((tool: any) => tool.tool_call_id),
      ).size,
      2,
    );

    const source = "192.0.2.31";
    await a({ kind: "seed-bucket", source });
    const limited = {
      kind: "inject",
      request: { url: "/health/live", remoteAddress: source },
    };
    const allowances = await Promise.all([a(limited), b(limited)]);
    assert.deepEqual(
      allowances.map((response) => response.statusCode).sort(),
      [200, 429],
    );

    const now = Date.now();
    const policy = {
      id: "cross-process-test",
      amount: 1,
      currency: "CNY",
      maxAttempts: 2,
      ownerAttempts: 1,
      opensAt: now - 10_000,
      closesAt: now + 60_000,
    };
    const reserve = { kind: "reserve", owner: "synthetic-one", policy };
    const reservations = await Promise.allSettled([a(reserve), b(reserve)]);
    assert.equal(
      reservations.filter((result) => result.status === "fulfilled").length,
      1,
    );
    const rejected = reservations.find(
      (result) => result.status === "rejected",
    );
    assert.match(String(rejected?.reason), /BUDGET_EXCEEDED/);
    await b({ ...reserve, owner: "synthetic-two" });
    await assert.rejects(
      a({ ...reserve, owner: "synthetic-three" }),
      /BUDGET_EXCEEDED/,
    );
    assert.deepEqual(await a({ kind: "budget", idPrefix: policy.id }), {
      attempts: 2,
      reserved: 0.6,
    });
    const globalPolicy = { ...policy, id: "cross-process-global-test" };
    const [ownerSecret] = cookie.slice(cookie.indexOf("=") + 1).split(";");
    const globalRace = await Promise.allSettled([
      a({ ...reserve, owner: sha256(ownerSecret), policy: globalPolicy }),
      b({ ...reserve, owner: "synthetic-second", policy: globalPolicy }),
      a({ ...reserve, owner: "synthetic-third", policy: globalPolicy }),
    ]);
    assert.equal(
      globalRace.filter((result) => result.status === "fulfilled").length,
      2,
    );
    for (const result of globalRace)
      if (result.status === "rejected")
        assert.match(String(result.reason), /BUDGET_EXCEEDED/);
    const cleared = await b({
      kind: "inject",
      request: {
        method: "DELETE",
        url: base,
        headers: { ...headers, "if-match": String(saved.json.data.revision) },
      },
    });
    assert.equal(cleared.statusCode, 204, JSON.stringify(cleared.json?.error));
    assert.deepEqual(await a({ kind: "budget", idPrefix: globalPolicy.id }), {
      attempts: 2,
      reserved: 0.6,
    });
    await Promise.all([a({ kind: "close" }), b({ kind: "close" })]);
  },
);
