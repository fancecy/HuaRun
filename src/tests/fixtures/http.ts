import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import { MockProvider } from "../../server/llm/provider.js";
import { syntheticProfile } from "../../shared/fixture.js";
const origin = "http://127.0.0.1:3100";
export async function fixture(
  scenario = "success",
  overrides: Record<string, string> = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huarun-unit-"));
  const config = loadConfig({
    APP_ENV: "test",
    LLM_PROVIDER: "mock",
    LIVE_SMOKE_ENABLED: "false",
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
    APP_ORIGIN: origin,
    RUNTIME_DATA_DIR: dir,
    ...overrides,
  });
  const provider = new MockProvider(scenario);
  const app = await createApp(config, provider);
  const response = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: {},
  });
  assert.equal(response.statusCode, 201);
  const session = response.json().data;
  const cookie = response.cookies[0].name + "=" + response.cookies[0].value;
  const headers = {
    origin,
    cookie,
    "x-csrf-token": session.csrf_token,
    "x-synthetic-input": "true",
  };
  const save = async (profile: any = syntheticProfile) => {
    const r = await app.app.inject({
      method: "PATCH",
      url: `/api/v1/sessions/${session.session_id}/profile`,
      headers: { ...headers, "if-match": String(session.revision) },
      payload: { profile },
    });
    if (r.statusCode === 200) Object.assign(session, r.json().data);
    return r;
  };
  const submit = async (
    key = crypto.randomUUID(),
    message = "Explore synthetic pathways",
  ) =>
    app.app.inject({
      method: "POST",
      url: `/api/v1/sessions/${session.session_id}/turns`,
      headers: { ...headers, "idempotency-key": key },
      payload: {
        message,
        expected_profile_revision_id: session.profile_revision_id,
      },
    });
  const poll = async (tid: string) => {
    for (let i = 0; i < 100; i++) {
      const r = await app.app.inject({
        method: "GET",
        url: `/api/v1/sessions/${session.session_id}/turns/${tid}`,
        headers: { cookie },
      });
      const t = r.json().data;
      if (!["queued", "running"].includes(t.state)) return t;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("poll timeout");
  };
  return {
    ...app,
    config,
    provider,
    session,
    cookie,
    headers,
    save,
    submit,
    poll,
    dir,
  };
}
