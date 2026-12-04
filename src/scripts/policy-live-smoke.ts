import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const env = process.env;
const runId = env.F03_POLICY_REAL_RUN_ID;
const runtime = env.F03_POLICY_REAL_RUNTIME_DIR;
if (
  env.F03_POLICY_REAL_ENABLED !== "true" ||
  env.LLM_PROVIDER !== "deepseek" ||
  env.LIVE_SMOKE_ENABLED !== "true" ||
  env.LIVE_API_USER_APPROVED !== "true" ||
  !runId ||
  !/^[a-z0-9-]{8,55}$/.test(runId) ||
  !runtime ||
  !path.isAbsolute(runtime) ||
  /(?:^|\/)(?:dist|client|public)(?:\/|$)/.test(runtime)
) {
  console.log(
    JSON.stringify({
      status: "blocked",
      code: "POLICY_LIVE_NOT_AUTHORIZED",
      provider_calls: 0,
    }),
  );
  process.exitCode = 2;
} else {
  const { loadConfig } = await import("../server/config.js");
  const { createApp } = await import("../server/app.js");
  const { AppError } = await import("../shared/types.js");
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16);
  const namespace = "f03-policy-check";
  const origin = "http://127.0.0.1:3100";
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let outcome: Record<string, unknown> = {};
  try {
    mkdirSync(runtime, { recursive: true, mode: 0o700 });
    const config = loadConfig({
      ...env,
      VERCEL: "0",
      APP_ENV: "test",
      APP_ORIGIN: origin,
      RUNTIME_DATA_DIR: runtime,
      DATABASE_URL: pathToFileURL(path.join(runtime, "policy-check.sqlite"))
        .href,
      DATABASE_AUTH_TOKEN: "",
      DATABASE_NAMESPACE: namespace,
      RULE_REGISTRY_DIR: "",
      DATA_MODE: "published_only",
      ENABLE_BASELINE_REPLAY: "false",
      REVIEWER_PASSWORD_VERIFIER: `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`,
      REVIEWER_SESSION_SIGNING_SECRET: randomBytes(32).toString("hex"),
      POLICY_LIVE_ENABLED: "true",
      POLICY_LIVE_NAMESPACES: "demo",
      PUBLIC_LIVE_ENABLED: "true",
      PUBLIC_LIVE_BUDGET_ID: runId,
      PUBLIC_LIVE_BUDGET_AMOUNT: "0.25",
      PUBLIC_LIVE_BUDGET_CURRENCY: "CNY",
      PUBLIC_LIVE_MAX_ATTEMPTS: "1",
      PUBLIC_LIVE_OWNER_MAX_ATTEMPTS: "1",
      LLM_MAX_RETRIES: "0",
    });
    app = await createApp(config);
    const prefix = "/api/v1/internal/policy";
    const requireOk = (response: {
      statusCode: number;
      json(): Record<string, any>;
    }) => {
      const body = response.json();
      if (response.statusCode !== 200 || !body.data)
        throw new AppError(
          body.error?.code || "POLICY_LIVE_CHECK_FAILED",
          response.statusCode,
        );
      return body.data;
    };
    const auth = await app.app.inject({
      method: "POST",
      url: prefix + "/login",
      headers: { origin },
      payload: { password },
    });
    const actor = requireOk(auth),
      session = auth.cookies[0];
    const headers = {
      origin,
      cookie: session.name + "=" + session.value,
      "x-csrf-token": actor.csrf_token,
    };
    const call = (endpoint: string, value: object, key?: string) =>
      app!.app.inject({
        method: "POST",
        url: prefix + endpoint,
        payload: value,
        headers: {
          ...headers,
          ...(key ? { "idempotency-key": runId + "-" + key } : {}),
        },
      });
    requireOk(
      await call(
        "/demo/reset",
        {
          expected_generation: 0,
          reason: "Initialize the isolated synthetic test fixture.",
        },
        "seed",
      ),
    );
    const pair = requireOk(await call("/samples/sg-age-threshold/import", {}));
    const analyzed = requireOk(
      await call("/diffs/" + pair.diff.diff_id + "/analyze", {}, "analysis"),
    );
    const proposal = analyzed.proposal;
    if (
      proposal?.provider?.kind !== "deepseek" ||
      proposal.draft?.materiality !== "substantive" ||
      !proposal.draft.changes.some(
        (change: { rule_id: string; after: unknown }) =>
          change.rule_id === "main:sg-whp/req.age" &&
          JSON.stringify(change.after) === "[18,30]",
      )
    )
      throw new AppError("POLICY_LIVE_CHECK_FAILED", 409);
    outcome = {
      status: "passed",
      mode: "synthetic",
      sample_id: "sg-age-threshold",
      proposal_id: proposal.proposal_id,
      analysis_provider: proposal.provider.kind,
      analysis_latency_ms: proposal.provider.latency_ms,
      usage: proposal.provider.usage,
    };
  } catch (error) {
    const code =
      error instanceof AppError && /^[A-Z0-9_]{2,60}$/.test(error.code)
        ? error.code
        : "POLICY_LIVE_CHECK_FAILED";
    outcome = { status: "failed", code };
    process.exitCode = 1;
  } finally {
    let ledger;
    try {
      ledger = await app?.store.db
        .prepare("SELECT attempts,reserved FROM live_budget WHERE id=?")
        .get("public:" + runId);
    } finally {
      console.log(
        JSON.stringify({
          ...outcome,
          budget_ceiling: 0.25,
          currency: "CNY",
          attempt_cap: 1,
          ledger: ledger ?? null,
        }),
      );
      await app?.app.close();
    }
  }
}
