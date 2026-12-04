import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../fixtures/http.js";
import { catalogueDetail } from "../../server/adapters/main.js";

test("specified response headers, async status URL, immutable execution metadata and stale precondition", async () => {
  const f = await fixture();
  try {
    const saved = await f.save();
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.headers["cache-control"], "no-store");
    assert.equal(saved.headers["x-request-id"], saved.json().meta.request_id);
    const stale = await f.app.inject({
      method: "PATCH",
      url: `/api/v1/sessions/${f.session.session_id}/profile`,
      headers: { ...f.headers, "if-match": "0" },
      payload: { profile: f.session.profile },
    });
    assert.equal(stale.statusCode, 412);
    assert.equal(stale.headers["cache-control"], "no-store");
    assert.equal(stale.headers["x-request-id"], stale.json().meta.request_id);
    const key = crypto.randomUUID(),
      accepted = await f.submit(key);
    assert.equal(accepted.statusCode, 202);
    const a = accepted.json();
    assert.equal(
      a.data.status_url,
      `/api/v1/sessions/${f.session.session_id}/turns/${a.data.turn_id}`,
    );
    assert.equal(accepted.headers["x-request-id"], a.meta.request_id);
    assert.equal(accepted.headers["cache-control"], "no-store");
    const retry = await f.submit(key);
    assert.equal(retry.json().data.status_url, a.data.status_url);
    await f.poll(a.data.turn_id);
    const response = await f.app.inject({
      url: a.data.status_url,
      headers: { cookie: f.cookie },
    });
    const { data, meta } = response.json();
    assert.equal(response.headers["cache-control"], "no-store");
    assert.equal(response.headers["x-request-id"], meta.request_id);
    for (const field of [
      "baseline_hash",
      "release_id",
      "release_hash",
      "adapter_versions",
      "provider_kind",
      "model",
      "execution_mode",
      "profile_revision_id",
      "as_of",
      "invocation_ids",
      "tool_call_ids",
    ])
      assert.ok(Object.hasOwn(meta, field), field);
    assert.equal(
      meta.baseline_hash,
      "23fcde5f2b60b49d5a9261034dd54d473f115b858f8f4bec7983a11b51887f83",
    );
    assert.equal(meta.release_id, null);
    assert.equal(meta.release_hash, null);
    assert.equal(meta.profile_revision_id, f.session.profile_revision_id);
    assert.equal(meta.provider_kind, "mock");
    assert.equal(meta.execution_mode, "mock");
    assert.equal(meta.data_mode, "baseline_replay");
    assert.equal(meta.adapter_versions.main, "main-1");
    assert.equal(meta.model, "deepseek-flash");
    assert.equal(meta.as_of, a.meta.as_of);
    assert.deepEqual(
      meta.invocation_ids,
      data.trace.invocations.map((i: any) => i.invocation_id),
    );
    assert.deepEqual(
      meta.tool_call_ids,
      data.trace.tools.map((t: any) => t.tool_call_id),
    );
    assert.equal(meta.invocation_ids.length, 2);
    assert.equal(meta.tool_call_ids.length, 1);
  } finally {
    await f.app.close();
  }
});
test("message contract accepts 4001 and 8000 characters, rejects 8001", async () => {
  const f = await fixture();
  try {
    for (const length of [4001, 8000]) {
      const r = await f.submit(crypto.randomUUID(), "x".repeat(length));
      assert.equal(r.statusCode, 202);
      await f.poll(r.json().data.turn_id);
    }
    assert.equal(
      (await f.submit(crypto.randomUUID(), "x".repeat(8001))).statusCode,
      422,
    );
    assert.equal(f.provider.calls, 0);
  } finally {
    await f.app.close();
  }
});
test("all 14 student records retain 15 branches, raw requirements and associated unreviewed supplements", async () => {
  const f = await fixture();
  try {
    const list = (
      await f.app.inject({ url: "/api/v1/pathways?module=student&limit=100" })
    ).json().data.items;
    assert.equal(list.length, 14);
    let branches = 0;
    for (const row of list) {
      const response = await f.app.inject({
        url: "/api/v1/pathways/" + encodeURIComponent(row.pathway_id),
      });
      assert.equal(response.statusCode, 200);
      const d = response.json().data;
      branches += d.branches.length;
      assert.equal(d.evaluation_state, "not_integrated");
      assert.equal(d.source_review_state, "unreviewed_baseline");
      assert.equal(d.reviewed_at, null);
      assert.deepEqual(d.requirements, d.native_record.requirements);
      assert.deepEqual(d.branches, d.native_record.branches);
      assert.ok(d.supplements.specials.length);
      assert.ok(d.supplements.document_details.length);
      assert.ok(d.supplements.timeline_details.length);
      assert.equal(d.source_file, "js/student-data.js");
      assert.match(d.source_blob, /^[a-f0-9]{40}$/);
      assert.equal(
        d.baseline_commit,
        "29ce96e5cbf0f702e697bf7381fd7d3244fd7194",
      );
      for (const branch of d.branches)
        for (const check of branch.checks)
          assert.equal(typeof check.test.predicate_source, "string");
    }
    assert.equal(branches, 15);
    const de = catalogueDetail("student:de-ausbildung")! as any;
    assert.ok(de.supplements.guide.requirements.length);
    assert.equal(de.native_record.type, "training");
  } finally {
    await f.app.close();
  }
});

// Both metadata modes are configuration facts; checking readiness must never call a provider.
test("execution mode is mock or live independently of data mode, without live transport", async () => {
  const f = await fixture("success", {
    LLM_PROVIDER: "deepseek",
    LIVE_SMOKE_ENABLED: "false",
    DATA_MODE: "published_only",
  });
  try {
    const r = await f.app.inject({ url: "/health/ready" });
    const body = r.json();
    assert.equal(r.statusCode, 503);
    assert.equal(body.meta.execution_mode, "live");
    assert.equal(body.meta.data_mode, "published_only");
    assert.equal(body.meta.provider_kind, "deepseek");
    assert.equal(f.provider.calls, 0);
  } finally {
    await f.app.close();
  }
});
