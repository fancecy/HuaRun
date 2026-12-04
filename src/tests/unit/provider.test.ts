import { test } from "node:test";
import assert from "node:assert/strict";
import { DeepSeekProvider } from "../../server/llm/provider.js";
import { loadConfig } from "../../server/config.js";
import { Store } from "../../server/storage/store.js";
import {
  WorkflowQueue,
  type PublicBudgetReservation,
} from "../../server/storage/workflow-queue.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const fakeConfig = () =>
  loadConfig({
    LLM_PROVIDER: "deepseek",
    APP_ENV: "test",
    LIVE_SMOKE_ENABLED: "true",
    LIVE_API_USER_APPROVED: "true",
    LLM_API_KEY: "synthetic-contract-key-never-valid",
    LIVE_SMOKE_BUDGET_AMOUNT: "1",
    LIVE_INPUT_PRICE_PER_MILLION: "1",
    LIVE_OUTPUT_PRICE_PER_MILLION: "1",
    LIVE_PRICING_VERSION: "synthetic-contract",
  });
test("DeepSeek standard two phase wire contract through injected local transport only", async () => {
  const bodies: any[] = [];
  const transport: typeof fetch = async (url, options) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    bodies.push(JSON.parse(options!.body as string));
    return new Response(
      JSON.stringify({
        model: "contract-model",
        choices: [
          {
            message: {
              role: "assistant",
              content: "{}",
              reasoning_content: "never expose",
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
      }),
      { status: 200, headers: { "x-request-id": "safe-contract-id" } },
    );
  };
  const p = new DeepSeekProvider(fakeConfig(), transport);
  const signal = new AbortController().signal;
  const first = await p.generate({
    phase: "tool_turn",
    messages: [{ role: "user", content: "synthetic" }],
    signal,
  });
  assert.deepEqual(bodies[0].thinking, { type: "disabled" });
  assert.equal(bodies[0].tool_choice.function.name, "match_pathways");
  assert.equal(bodies[0].tools.length, 1);
  assert.equal(bodies[0].parallel_tool_calls, undefined);
  assert.equal((first.message as any).reasoning_content, undefined);
  await p.generate({
    phase: "final_structured",
    messages: [{ role: "tool", tool_call_id: "call-1", content: "{}" }],
    signal,
  });
  assert.equal(bodies[1].tools, undefined);
  assert.equal(bodies[1].tool_choice, undefined);
  assert.deepEqual(bodies[1].response_format, { type: "json_object" });
  assert.equal(bodies[1].messages[0].tool_call_id, "call-1");
});
test("gates do not read key before explicit approval; no live fallback and replay forbidden in production", async () => {
  const env: any = { LLM_PROVIDER: "deepseek", LIVE_SMOKE_ENABLED: "false" };
  Object.defineProperty(env, "LLM_API_KEY", {
    get() {
      throw Error("key was read");
    },
  });
  const c = loadConfig(env);
  let calls = 0;
  const p = new DeepSeekProvider(c, async () => {
    calls++;
    throw Error("network forbidden");
  });
  await assert.rejects(
    p.generate({
      phase: "tool_turn",
      messages: [],
      signal: new AbortController().signal,
    }),
    /PROVIDER_NOT_CONFIGURED/,
  );
  assert.equal(calls, 0);
  assert.throws(() =>
    loadConfig({
      APP_ENV: "production",
      DATA_MODE: "baseline_replay",
      ENABLE_BASELINE_REPLAY: "true",
    }),
  );
  assert.throws(() => loadConfig({ LLM_BASE_URL: "https://evil.example" }));
});

test("the provider consumes a reservation once and validates its phase and Policy namespace", async () => {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "huarun-reserved-provider-"),
  );
  const store = await Store.open(dir);
  try {
    const now = Date.now();
    const policy = {
      id: "receipt-test",
      amount: 1,
      currency: "USD",
      maxAttempts: 8,
      ownerAttempts: 8,
      opensAt: now - 100,
      closesAt: now + 30_000,
    };
    const config = { ...fakeConfig(), liveApproved: false, publicLive: policy };
    const queue = new WorkflowQueue(store);
    const reserve = async (
      scope: NonNullable<Parameters<WorkflowQueue["reservePublic"]>[4]>,
    ) => {
      const reservation = await store.transaction(() =>
        queue.reservePublic(
          policy,
          "synthetic-owner",
          "fixture-pricing",
          0.01,
          scope,
        ),
      );
      assert.ok(reservation);
      return reservation;
    };
    let calls = 0;
    const provider = new DeepSeekProvider(config, async () => {
      calls++;
      return Response.json({
        choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
      });
    });
    const generate = (
      phase: "user_agent_match" | "tool_turn" | "policy_analysis",
      publicBudgetReservation: PublicBudgetReservation,
    ) =>
      provider.generate({
        phase,
        publicBudgetReservation,
        messages: [],
        signal: AbortSignal.timeout(1000),
      });
    const rejection = { code: "PROVIDER_NOT_CONFIGURED" };
    await assert.rejects(
      generate("user_agent_match", {} as PublicBudgetReservation),
      rejection,
    );
    const wrongPhase = await reserve({ phase: "user_agent_match" });
    await assert.rejects(generate("tool_turn", wrongPhase), rejection);
    await assert.rejects(generate("user_agent_match", wrongPhase), rejection);
    await assert.rejects(
      generate(
        "policy_analysis",
        await reserve({ phase: "policy_analysis", namespace: "demo" }),
      ),
      rejection,
    );
    config.policyLiveEnabled = true;
    await assert.rejects(
      generate(
        "policy_analysis",
        await reserve({ phase: "policy_analysis", namespace: "genuine" }),
      ),
      rejection,
    );
    assert.equal(calls, 0);
    const accepted = await reserve({
      phase: "policy_analysis",
      namespace: "demo",
    });
    await generate("policy_analysis", accepted);
    await assert.rejects(generate("policy_analysis", accepted), rejection);
    assert.equal(calls, 1);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const [status, code] of [
  [401, "PROVIDER_AUTH_ERROR"],
  [402, "PROVIDER_INSUFFICIENT_BALANCE"],
  [429, "RATE_LIMITED"],
  [503, "PROVIDER_UNAVAILABLE"],
] as const)
  test("DeepSeek error mapping " + status, async () => {
    const p = new DeepSeekProvider(
      fakeConfig(),
      async () =>
        new Response("secret provider body discarded", {
          status,
          headers: { "retry-after": "0.01" },
        }),
    );
    await assert.rejects(
      p.generate({
        phase: "tool_turn",
        messages: [],
        signal: new AbortController().signal,
      }),
      (e: any) => e.code === code && !e.message.includes("secret"),
    );
  });
test("SQLite restart interruption, persistent shared attempts and budget", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huarun-db-"));
  let s = await Store.open(dir);
  const session = await s.createSession("owner"),
    turn = await s.createTurn(session, "request");
  await s.budgetInit("shared", 1, "USD", "test-prices");
  assert.equal(await s.reserve("shared", 8, 0.6), true);
  assert.equal(await s.reserve("shared", 8, 0.6), false);
  s.close();
  s = await Store.open(dir);
  assert.equal((await s.turn(turn.id))!.error.code, "RUN_INTERRUPTED");
  assert.equal(
    (await s.budgetInit("shared", 1, "USD", "test-prices")).attempts,
    1,
  );
  assert.equal(await s.reserve("shared", 1, 0.1), false);
  s.close();
});
