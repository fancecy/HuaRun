import fs from "node:fs";
import path from "node:path";
import { loadConfig, providerReady } from "../server/config.js";
import { liveFixtures } from "../shared/live-fixtures.js";
import { hash } from "../server/storage/store.js";
import { evaluate } from "../server/adapters/main.js";

// Inspect every non-secret prerequisite before the config loader may access a key.
const required = [
  "LIVE_SMOKE_RUN_ID",
  "LIVE_SMOKE_BUDGET_CURRENCY",
  "LIVE_PRICING_VERSION",
];
const gate =
  process.env.LIVE_SMOKE_ENABLED === "true" &&
  process.env.LIVE_API_USER_APPROVED === "true" &&
  process.env.LLM_PROVIDER === "deepseek" &&
  required.every((k) => Boolean(process.env[k])) &&
  Number(process.env.LIVE_SMOKE_BUDGET_AMOUNT) > 0 &&
  Number(process.env.LIVE_INPUT_PRICE_PER_MILLION) > 0 &&
  Number(process.env.LIVE_OUTPUT_PRICE_PER_MILLION) > 0 &&
  process.env.APP_ENV !== "production" &&
  process.env.DATA_MODE === "baseline_replay" &&
  process.env.ENABLE_BASELINE_REPLAY === "true";
if (!gate) {
  console.log(
    "BLOCKED: explicit user approval, live enablement, DeepSeek provider, persistent run ID, budget/currency/prices and internal replay are required. No key was read and no model request was sent.",
  );
  process.exit(2);
}
const config = loadConfig();
if (!providerReady(config)) {
  console.log(
    "BLOCKED: backend key or provider configuration is missing. No model request was sent.",
  );
  process.exit(2);
}
const { createApp } = await import("../server/app.js");
const { app, store } = await createApp(config);
const evidence: any = {
  status: "RUNNING",
  run_id: process.env.LIVE_SMOKE_RUN_ID,
  model: config.model,
  provider: "deepseek",
  baseline_commit: "29ce96e5cbf0f702e697bf7381fd7d3244fd7194",
  fixtures_manifest_sha256: hash(JSON.stringify(liveFixtures)),
  pricing_version: config.pricingVersion,
  cases: [],
};
let code = 1;
try {
  const address = await app.listen({ host: "127.0.0.1", port: config.port });
  let cookie = "";
  const request = async (
    url: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(address + "/api/v1" + url, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const payload = (await response.json()) as any;
    if (!response.ok)
      throw Error(payload.error?.code || "HTTP_" + response.status);
    return payload.data;
  };
  let session = await request("/sessions", "POST", {});
  for (const fixture of liveFixtures) {
    const saved = await request(
      `/sessions/${session.session_id}/profile`,
      "PATCH",
      { profile: fixture.profile },
      {
        "X-CSRF-Token": session.csrf_token,
        "If-Match": String(session.revision),
      },
    );
    session = { ...session, ...saved };
    const accepted = await request(
      `/sessions/${session.session_id}/turns`,
      "POST",
      {
        message: fixture.message,
        expected_profile_revision_id: session.profile_revision_id,
      },
      {
        "X-CSRF-Token": session.csrf_token,
        "X-Synthetic-Input": "true",
        "X-Live-Fixture-ID": fixture.fixture_id,
        "Idempotency-Key": hash(
          process.env.LIVE_SMOKE_RUN_ID + ":" + fixture.fixture_id,
        ),
      },
    );
    let turn: any;
    for (let i = 0; i < 500; i++) {
      turn = await request(
        `/sessions/${session.session_id}/turns/${accepted.turn_id}?limit=100`,
      );
      if (!["queued", "running"].includes(turn.state)) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    if (turn.state !== "succeeded") throw Error(turn.error?.code || turn.state);
    const trace = turn.trace,
      tools = trace.tools;
    if (
      tools.length !== 1 ||
      JSON.stringify(tools[0].arguments.filters) !==
        JSON.stringify(fixture.expected_filters)
    )
      throw Error("FIXTURE_TOOL_FILTER_MISMATCH");
    const expected = evaluate(fixture.profile, fixture.expected_filters);
    if (
      turn.result.pagination.total !== expected.results.length ||
      turn.result.results.some(
        (p: any, i: number) =>
          p.pathway_id !== expected.results[i].pathway_id ||
          p.native_score !== expected.results[i].native_score,
      )
    )
      throw Error("FIXTURE_RESULT_MISMATCH");
    if (
      trace.invocations.filter(
        (i: any) => i.provider === "deepseek" && i.status === "completed",
      ).length !== 2
    )
      throw Error("REAL_INVOCATIONS_MISSING");
    evidence.cases.push({
      fixture_id: fixture.fixture_id,
      profile_hash: hash(JSON.stringify(fixture.profile)),
      turn_id: turn.turn_id,
      answer: turn.result.answer,
      result_total: turn.result.pagination.total,
      result_hash: hash(JSON.stringify(turn.result.results)),
      trace,
    });
  }
  evidence.status = "PASS";
  code = 0;
} catch (error) {
  const message = error instanceof Error ? error.message : "LIVE_FAILURE";
  evidence.status =
    /PROVIDER_NOT_CONFIGURED|BALANCE|BUDGET|NETWORK|PROVIDER_UNAVAILABLE|ATTEMPT|RATE_LIMIT|TIMEOUT/.test(
      message,
    )
      ? "BLOCKED"
      : "FAIL";
  evidence.error_code = /^[A-Z_]+$/.test(message) ? message : "LIVE_FAILURE";
  code = evidence.status === "BLOCKED" ? 2 : 1;
} finally {
  evidence.shared_budget = await store.db
    .prepare(
      "SELECT attempts,reserved,amount,currency,pricing_version FROM live_budget WHERE id=?",
    )
    .get(process.env.LIVE_SMOKE_RUN_ID!);
  fs.mkdirSync(config.runtimeDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    path.join(config.runtimeDir, "live-verification.json"),
    JSON.stringify(evidence, null, 2),
    { mode: 0o600 },
  );
  await app.close();
}
console.log(
  `${evidence.status}: ${evidence.cases.length}/3 controlled cases. Private redacted evidence: ${path.join(config.runtimeDir, "live-verification.json")}`,
);
process.exit(code);
