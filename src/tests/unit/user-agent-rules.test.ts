import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
} from "../../server/adapters/module-adapters.js";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  RuleReleaseReader,
  ruleCompatibility,
  sha256,
  utcDate,
} from "../../server/rules/release-reader.js";

const origin = "http://127.0.0.1:3100";
const known = <T>(value: T) => ({ state: "known" as const, value });
const profile = {
  age: known(25),
  degree: known(3),
  english: known(3),
  funds: known(25000),
  skills: known([]),
  goals: known([]),
  hkIncome: known("over250"),
  hkDegreeLoc: known("listed"),
  hkFullTime: known("yes"),
  hkWorkExp: known("over3"),
  studentOffer: known("school"),
  studentCash: known("3to8"),
  studentTuition: known("mid"),
  studentEnglish: known("ielts65"),
  studentStudy: known("degree"),
};
const selection: PathwayId[] = ["hk:ttps-a", "student:ca-coop"];
const catalogue = listBaselinePathways({ modules: ["main", "student", "hk"] });

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "huarun-ua03-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function syntheticPublication(releaseId = "synthetic-qa-release") {
  const paths = ["hk:ttps-a", "student:ca-coop", "main:nz-whv"] as const;
  const evidence = paths.map((pathway_id, index) => ({
    evidence_id: `synthetic.qa.evidence.${index + 1}`,
    pathway_id,
    title_original: "Synthetic policy snapshot for acceptance testing",
    url: `https://example.test/qa/${index + 1}`,
    source_language: "en",
    snapshot_id: `synthetic.qa.snapshot.${index + 1}`,
    snapshot_sha256: sha256(`synthetic-fixture-${index}`),
    selector: "synthetic-fixture",
    baseline_candidate_id: null,
    retrieved_at: "2025-01-02T00:00:00Z",
    published_at: "2025-01-01T00:00:00Z",
    effective_on: "2025-01-01",
    reviewed_at: "2025-01-03T00:00:00Z",
  }));
  return {
    schema_version: "huarun-rule-bundle-1",
    release_id: releaseId,
    // These temp-directory replicas exercise the ordinary reader's published input.
    // They never supply any configured release in the repository or deployment.
    test_only: false,
    compatibility: structuredClone(ruleCompatibility),
    published_at: "2025-01-04T00:00:00Z",
    as_of_from: "2025-01-04",
    as_of_through: "2030-01-01",
    coverage: catalogue.map(({ pathway_id }) => {
      const match = evidence.find((source) => source.pathway_id === pathway_id);
      return {
        pathway_id,
        status: match ? "recommendable" : "catalogue_only",
        bindings: match
          ? getBaselinePathwayDetails(pathway_id)
              .rule_requirements.filter(({ kind }) => kind !== "informational")
              .map(({ rule_id }) => ({
                rule_id,
                evidence_ids: [match.evidence_id],
              }))
          : [],
      };
    }),
    evidence,
  };
}

function writeBundle(
  dir: string,
  bundle: ReturnType<typeof syntheticPublication>,
) {
  mkdirSync(join(dir, "bundles"), { recursive: true });
  const bytes = JSON.stringify(bundle);
  writeFileSync(join(dir, "bundles", bundle.release_id + ".json"), bytes);
  return {
    release_id: bundle.release_id,
    sha256: sha256(bytes),
    publication_state: "published",
    verified: true,
    test_only: false,
  };
}
function writeRegistry(
  dir: string,
  active: string | null,
  releases: ReturnType<typeof writeBundle>[],
) {
  writeFileSync(
    join(dir, "registry.json"),
    JSON.stringify({
      schema_version: "huarun-rule-registry-1",
      active_release_id: active,
      releases,
    }),
  );
}
function fixtureManifest(dir: string) {
  const file = join(dir, "synthetic-replay.json");
  writeFileSync(
    file,
    JSON.stringify({
      schema_version: "huarun-replay-fixtures-1",
      fixtures: [{ fixture_id: "synthetic-qa-profile", profile }],
    }),
  );
  return file;
}

async function setup(t: TestContext, env: Record<string, string> = {}) {
  const dir = temp(t);
  const instance = await createApp(
    loadConfig({
      APP_ENV: "test",
      APP_ORIGIN: origin,
      LLM_PROVIDER: "mock",
      LIVE_SMOKE_ENABLED: "false",
      LIVE_API_USER_APPROVED: "false",
      LLM_API_KEY: "",
      RUNTIME_DATA_DIR: join(dir, "runtime"),
      ...env,
    }),
  );
  t.after(() => instance.app.close());
  const open = async () => {
    const response = await instance.app.inject({
      method: "POST",
      url: "/api/v1/sessions",
      headers: { origin },
      payload: { workflow: "user_agent" },
    });
    assert.equal(response.statusCode, 201);
    const data = response.json().data;
    const cookie = response.cookies[0].name + "=" + response.cookies[0].value;
    const headers = { origin, cookie, "x-csrf-token": data.csrf_token };
    const path = "/api/v1/sessions/" + data.session_id;
    return {
      data,
      headers,
      path,
      async save(p: object = profile) {
        const response = await instance.app.inject({
          method: "PATCH",
          url: path + "/profile",
          headers: { ...headers, "if-match": String(data.revision) },
          payload: { profile: p },
        });
        assert.equal(response.statusCode, 200);
        Object.assign(data, response.json().data);
      },
      compare(
        options: Record<string, unknown> = {},
        extraHeaders: Record<string, string> = {},
      ) {
        return instance.app.inject({
          method: "POST",
          url: path + "/comparisons",
          headers: {
            ...headers,
            "if-match": String(data.revision),
            "idempotency-key": "synthetic-compare",
            ...extraHeaders,
          },
          payload: {
            profile_revision_id: data.profile_revision_id,
            pathway_ids: selection,
            ...options,
          },
        });
      },
    };
  };
  return { ...instance, open };
}

test("trusted reader validates a sandbox replica and fails closed on tampering, coverage, evidence, and incompatible states", (t) => {
  const dir = temp(t);
  const now = Date.parse("2026-03-01T12:00:00Z");
  const reader = new RuleReleaseReader(dir, () => now);
  const first = syntheticPublication();
  const entry = writeBundle(dir, first);
  writeRegistry(dir, entry.release_id, [entry]);
  const valid = reader.active("2026-03-01");
  assert.equal(valid.release_hash, entry.sha256);
  assert.equal(
    valid.evidence.get("synthetic.qa.evidence.1")?.reviewed_at,
    "2025-01-03T00:00:00Z",
  );
  assert.equal(valid.recommendable.size, 3);

  for (const invalid of [
    { ...entry, verified: false },
    { ...entry, test_only: true },
    { ...entry, publication_state: "withdrawn" },
    { ...entry, publication_state: "draft" },
    { ...entry, sha256: sha256("different bytes") },
  ]) {
    writeRegistry(dir, entry.release_id, [invalid]);
    assert.throws(() => reader.active("2026-03-01"), /NO_PUBLISHED_RELEASE/);
  }
  writeRegistry(dir, entry.release_id, [entry, entry]);
  assert.throws(() => reader.active("2026-03-01"), /NO_PUBLISHED_RELEASE/);
  writeRegistry(dir, entry.release_id, [entry]);
  for (const malformed of [
    { ...first, test_only: true },
    {
      ...first,
      compatibility: { ...first.compatibility, engine_version: "incompatible" },
    },
    { ...first, coverage: first.coverage.slice(1) },
    {
      ...first,
      evidence: first.evidence.map((source) => ({
        ...source,
        url: "file:///synthetic",
      })),
    },
    {
      ...first,
      evidence: first.evidence.map((source) => ({
        ...source,
        effective_on: "2025-02-31",
      })),
    },
    {
      ...first,
      evidence: first.evidence.map((source) => ({
        ...source,
        reviewed_at: "2035-02-01T00:00:00Z",
      })),
    },
    {
      ...first,
      evidence: first.evidence.map((source) => ({
        ...source,
        evidence_id: "unbound",
      })),
    },
    {
      ...first,
      evidence: first.evidence.map((source) => ({
        ...source,
        effective_on: "2028-01-01",
      })),
    },
  ]) {
    const wrong = writeBundle(dir, malformed);
    writeRegistry(dir, wrong.release_id, [wrong]);
    assert.throws(() => reader.active("2026-03-01"), /NO_PUBLISHED_RELEASE/);
  }

  const original = writeBundle(dir, first);
  const next = writeBundle(
    dir,
    syntheticPublication("synthetic-qa-release-next"),
  );
  writeRegistry(dir, next.release_id, [original, next]);
  assert.equal(reader.active("2026-03-01").release_id, next.release_id);
  assert.equal(
    reader.pinned(original.release_id, original.sha256, "2026-03-01")
      .release_id,
    original.release_id,
  );
  assert.throws(
    () => reader.pinned(original.release_id, original.sha256, "2026-03-02"),
    /NO_PUBLISHED_RELEASE/,
  );
  writeRegistry(dir, next.release_id, [
    { ...original, publication_state: "withdrawn" },
    next,
  ]);
  assert.throws(
    () => reader.pinned(original.release_id, original.sha256, "2026-03-01"),
    /RELEASE_REVOKED/,
  );
  writeRegistry(dir, next.release_id, [
    { ...original, sha256: next.sha256 },
    next,
  ]);
  assert.throws(
    () => reader.pinned(original.release_id, original.sha256, "2026-03-01"),
    /VERSION_CONFLICT/,
  );
});

test("published-only default exposes catalogue and profile while refusing screening and fallback", async (t) => {
  const f = await setup(t);
  const owner = await f.open();
  await owner.save();
  assert.equal(
    (await f.app.inject({ url: "/api/v1/pathways" })).statusCode,
    200,
  );
  assert.equal(
    (
      await f.app.inject({
        url: owner.path + "/profile",
        headers: owner.headers,
      })
    ).statusCode,
    200,
  );
  const noRelease = await owner.compare({}, { "x-synthetic-input": "true" });
  assert.equal(noRelease.statusCode, 409);
  assert.equal(noRelease.json().error.code, "NO_PUBLISHED_RELEASE");
  assert.equal(noRelease.headers["cache-control"], "no-store");
  assert.equal(
    (await f.app.inject({ url: "/api/v1/releases/active" })).json().error.code,
    "NO_PUBLISHED_RELEASE",
  );
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_rule_pins")
        .get()
    )?.count,
    0,
  );
});

test("replay needs the exact trusted fixture and local transport, then returns server-owned evidence and comparison", async (t) => {
  const dir = temp(t);
  const replayConfig = {
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
    RULE_REPLAY_FIXTURES_FILE: fixtureManifest(dir),
  };
  const f = await setup(t, replayConfig);
  const owner = await f.open();
  const outsider = await f.open();
  await owner.save();
  await outsider.save({ ...profile, age: known(23) });
  const spoofed = await outsider.compare(
    {},
    { "x-synthetic-input": "true", "x-fixture-id": "synthetic-qa-profile" },
  );
  assert.equal(spoofed.json().error.code, "BASELINE_REPLAY_NOT_ALLOWED");
  const remote = await f.app.inject({
    method: "POST",
    url: owner.path + "/comparisons",
    remoteAddress: "192.0.2.15",
    headers: {
      ...owner.headers,
      "if-match": "1",
      "idempotency-key": "synthetic-remote",
    },
    payload: {
      profile_revision_id: owner.data.profile_revision_id,
      pathway_ids: selection,
    },
  });
  assert.equal(remote.json().error.code, "BASELINE_REPLAY_NOT_ALLOWED");
  const absentFixture = await setup(t, {
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
  });
  const cannotReplay = await absentFixture.open();
  await cannotReplay.save();
  assert.equal(
    (await cannotReplay.compare({}, { "x-synthetic-input": "true" })).json()
      .error.code,
    "BASELINE_REPLAY_NOT_ALLOWED",
  );
  assert.equal(
    (await owner.compare({}, { "x-csrf-token": "wrong" })).statusCode,
    403,
  );
  assert.equal((await owner.compare({}, { "if-match": "0" })).statusCode, 412);
  assert.equal((await owner.compare({ as_of: "2025-01-01" })).statusCode, 422);
  assert.equal(
    (await owner.compare({ pathway_ids: [...selection, selection[0]] }))
      .statusCode,
    422,
  );

  const created = await owner.compare();
  assert.equal(created.statusCode, 201);
  const { data, meta } = created.json();
  assert.equal(meta.profile_revision_id, owner.data.profile_revision_id);
  assert.equal(meta.release_id, null);
  assert.equal(meta.release_hash, null);
  assert.equal(data.recommendation_state, "not_approved");
  assert.deepEqual(data.warnings, [
    "UNREVIEWED_BASELINE",
    "FOR_EVALUATION_ONLY",
  ]);
  const funding = data.rows.find((row: any) => row.dimension === "funding");
  assert.deepEqual(
    funding.values.map((cell: any) => cell.state),
    ["incomparable", "incomparable"],
  );
  assert.ok(
    data.rows.find((row: any) => row.dimension === "work_rights").values[1].fact
      .text_original,
  );
  const runUrl = "/api/v1/comparisons/" + data.run_id;
  assert.equal(
    (await f.app.inject({ url: runUrl, headers: owner.headers })).statusCode,
    200,
  );
  assert.equal(
    (await f.app.inject({ url: runUrl, headers: outsider.headers })).statusCode,
    404,
  );
  assert.equal((await f.app.inject({ url: runUrl })).statusCode, 401);
  assert.equal((await owner.compare()).json().data.run_id, data.run_id);
  assert.equal(
    (await owner.compare({ dimensions: ["education"] })).json().error.code,
    "IDEMPOTENCY_CONFLICT",
  );

  const url = owner.path + "/pathways/hk:ttps-a";
  const detail = await f.app.inject({
    url: url + "?branch_id=hk:ttps-a%2Fbranch.eligibility",
    headers: owner.headers,
  });
  assert.equal(detail.statusCode, 200);
  assert.equal(
    detail.json().data.branch.branch_id,
    "hk:ttps-a/branch.eligibility",
  );
  assert.equal(
    detail.json().data.evidence.candidate_sources[0].reviewed_at,
    null,
  );
  const evidence = await f.app.inject({
    url:
      url + "/evidence?rule_id=hk:ttps-a%2Fbranch.eligibility%2Fcheck.income",
    headers: owner.headers,
  });
  assert.equal(evidence.json().data.rules[0].source_review_state, "unmapped");
  assert.deepEqual(evidence.json().data.reviewed_sources, []);
  assert.equal(
    (
      await f.app.inject({
        url: url + "/evidence?url=https%3A%2F%2Fexample.test",
        headers: owner.headers,
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await f.app.inject({
        url: url + "/evidence?evidence_id=main:nz-whv%2Fsource.official.1",
        headers: owner.headers,
      })
    ).statusCode,
    404,
  );

  await owner.save({ age: known(26) });
  assert.equal(
    (await f.app.inject({ url: runUrl, headers: owner.headers })).json().error
      .code,
    "STALE_PROFILE",
  );
  const cleared = await f.app.inject({
    method: "DELETE",
    url: owner.path,
    headers: { ...owner.headers, "if-match": String(owner.data.revision) },
  });
  assert.equal(cleared.statusCode, 204);
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_comparisons")
        .get()
    )?.count,
    0,
  );
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_rule_pins")
        .get()
    )?.count,
    0,
  );
});

test("reviewed pin, source dates and exact recommendations cannot be replaced by mixed or withdrawn results", async (t) => {
  const dir = temp(t);
  const first = writeBundle(dir, syntheticPublication());
  writeRegistry(dir, first.release_id, [first]);
  const f = await setup(t, { RULE_REGISTRY_DIR: dir });
  const owner = await f.open();
  const outsider = await f.open();
  await owner.save();
  await outsider.save();
  const active = await f.app.inject({ url: "/api/v1/releases/active" });
  assert.equal(active.statusCode, 200);
  assert.equal(active.json().data.release_hash, first.sha256);
  assert.equal((await f.app.inject({ url: "/health/ready" })).statusCode, 200);

  const session = (await f.store.session(owner.data.session_id))!;
  const context = await f.userAgentRules.bind(session, {
    remoteAddress: "127.0.0.1",
  });
  const available = await f.userAgentRules.evaluatePathways(context, {
    modules: ["main", "student", "hk"],
  });
  assert.equal(available.results.length, 3);
  assert.equal(available.provenance.release_hash, first.sha256);
  assert.equal(available.provenance.as_of, utcDate(Date.now()));
  await assert.rejects(
    async () =>
      await f.userAgentRules.getPolicyEvidence(
        { ...context },
        { pathway_id: "hk:ttps-a" },
      ),
    /NOT_FOUND/,
  );
  const detail = await f.userAgentRules.getPathwayDetails(context, "hk:ttps-a");
  assert.equal(
    detail.evidence.reviewed_sources[0].reviewed_at,
    "2025-01-03T00:00:00Z",
  );
  assert.equal(
    detail.evidence.reviewed_sources[0].source_review_state,
    "reviewed",
  );
  assert.equal(
    detail.evidence.candidate_sources[0].source_review_state,
    "unreviewed_baseline",
  );
  assert.equal(detail.facts, null);
  await assert.rejects(
    async () =>
      await f.userAgentRules.getPathwayDetails(context, "main:ge-visafree"),
    /PATHWAY_NOT_RELEASED/,
  );

  const turn = await f.store.createTurn(session, "synthetic-test-request");
  await f.store.finish(
    turn.id,
    "succeeded",
    {
      rule_selection: {
        provenance: context.provenance,
        pathway_ids: selection,
      },
    },
    null,
  );
  const otherSession = (await f.store.session(outsider.data.session_id))!;
  const foreign = await f.store.createTurn(
    otherSession,
    "synthetic-test-other",
  );
  assert.equal(
    (await owner.compare({ source_turn_ids: [foreign.id] })).statusCode,
    404,
  );
  const wrong = await f.store.createTurn(session, "synthetic-test-mismatch");
  await f.store.finish(
    wrong.id,
    "succeeded",
    {
      rule_selection: {
        provenance: { ...context.provenance, as_of: "2025-01-04" },
        pathway_ids: selection,
      },
    },
    null,
  );
  assert.equal(
    (await owner.compare({ source_turn_ids: [turn.id, wrong.id] })).json().error
      .code,
    "VERSION_CONFLICT",
  );

  const next = writeBundle(
    dir,
    syntheticPublication("synthetic-qa-release-next"),
  );
  writeRegistry(dir, next.release_id, [first, next]);
  const comparison = await owner.compare({ source_turn_ids: [turn.id] });
  assert.equal(comparison.statusCode, 201);
  assert.equal(comparison.json().data.provenance.release_hash, first.sha256);
  assert.equal(
    (await outsider.compare()).json().data.provenance.release_hash,
    next.sha256,
  );
  writeRegistry(dir, next.release_id, [
    next,
    { ...first, publication_state: "withdrawn" },
  ]);
  assert.equal(
    (await owner.compare({ source_turn_ids: [turn.id] })).json().error.code,
    "RELEASE_REVOKED",
  );
  assert.equal(
    (
      await f.app.inject({
        url: "/api/v1/comparisons/" + comparison.json().data.run_id,
        headers: owner.headers,
      })
    ).json().error.code,
    "RELEASE_REVOKED",
  );
});

test("expiry retires comparison rows and rule pins without affecting another owner", async (t) => {
  const dir = temp(t);
  const f = await setup(t, {
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
    RULE_REPLAY_FIXTURES_FILE: fixtureManifest(dir),
  });
  const first = await f.open();
  const second = await f.open();
  await first.save();
  await second.save();
  const firstRun = (await first.compare()).json().data.run_id;
  const secondRun = (await second.compare()).json().data.run_id;
  await f.store.db
    .prepare("UPDATE user_agent_sessions SET expires_at=? WHERE session_id=?")
    .run(Date.now() - 1, first.data.session_id);
  assert.equal(
    (
      await f.app.inject({
        url: "/api/v1/comparisons/" + firstRun,
        headers: first.headers,
      })
    ).statusCode,
    404,
  );
  assert.equal(await f.userAgentSessions.purgeExpired(), 1);
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_comparisons")
        .get()
    )?.count,
    1,
  );
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_rule_pins")
        .get()
    )?.count,
    1,
  );
  assert.equal(
    (
      await f.app.inject({
        url: "/api/v1/comparisons/" + secondRun,
        headers: second.headers,
      })
    ).statusCode,
    200,
  );
});
