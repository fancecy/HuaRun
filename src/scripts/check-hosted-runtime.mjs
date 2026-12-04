import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import handler from "../../api/handler.mjs";
import { createApp } from "../dist/server/server/app.js";
import { loadConfig } from "../dist/server/server/config.js";

Object.assign(process.env, {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  APP_ENV: "production",
  APP_ORIGIN: "https://preview.example.test",
  DATA_MODE: "published_only",
  ENABLE_BASELINE_REPLAY: "false",
  LLM_PROVIDER: "mock",
  LLM_BASE_URL: "https://api.deepseek.com",
  LLM_API_KEY: "",
  LIVE_SMOKE_ENABLED: "false",
  LIVE_API_USER_APPROVED: "false",
  PUBLIC_LIVE_ENABLED: "false",
  POLICY_LIVE_ENABLED: "false",
  DATABASE_URL: "",
  DATABASE_AUTH_TOKEN: "",
  TURSO_DATABASE_URL: "",
  TURSO_AUTH_TOKEN: "",
  DATABASE_NAMESPACE: "preview-built-artifact",
  RULE_REGISTRY_DIR: "",
});

assert.throws(() => loadConfig(), { code: "DATABASE_NOT_CONFIGURED" });
for (const route of ["health/ready", "api/v1/config"]) {
  let head;
  let body;
  await handler(
    { url: "/api/handler?__huarun_route=" + route },
    {
      headersSent: false,
      writeHead(status, headers) {
        head = { status, headers };
      },
      end(text) {
        body = JSON.parse(text);
      },
    },
  );
  assert.equal(head?.status, 503);
  assert.equal(head.headers["cache-control"], "no-store");
  assert.match(head.headers["x-request-id"], /^[a-f0-9-]{36}$/);
  assert.deepEqual(body, {
    error: { code: "APPLICATION_NOT_READY", retryable: true },
    meta: { request_id: head.headers["x-request-id"] },
  });
}

const dir = mkdtempSync(join(tmpdir(), "huarun-hosted-runtime-"));
let app;
try {
  const config = loadConfig({
    VERCEL: "0",
    APP_ENV: "test",
    APP_ORIGIN: "http://127.0.0.1:3100",
    LLM_PROVIDER: "mock",
    DATABASE_URL: pathToFileURL(join(dir, "runtime.db")).href,
    DATABASE_NAMESPACE: "hosted-runtime-smoke",
  });
  ({ app } = await createApp(config, undefined, { serveStatic: false }));
  await app.ready();
  assert.ok(app.hasRoute({ method: "GET", url: "/api/v1/config" }));
  assert.equal(app.hasRoute({ method: "GET", url: "/assistant" }), false);
  console.log(
    "Hosted entry returned controlled 503s and API-only Fastify started with ESM require disabled.",
  );
} finally {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
}
