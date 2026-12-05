import { sourceRepairQueue } from "../../server/policy/source-repairs.js";
import quarantine from "../../shared/source-quarantine.json" with { type: "json" };
import assert from "node:assert/strict";
import { syntheticProfile } from "../../shared/fixture.js";
import {
  followUpFieldAllowed,
  followUpPolicyVersion,
} from "../../shared/user-agent-follow-up-scope.js";
import {
  maltaEvidenceUrl,
  maltaJobsplusRule,
  maltaOfferContract,
  maltaOfferRule,
  maltaPathwayId,
} from "../../shared/malta-offer.js";
import { scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";
import {
  evaluateBaselinePathways,
  getBaselinePathwayDetails,
  type PathwayId,
} from "../../server/adapters/module-adapters.js";
import {
  originalOverlayValue,
  ruleHash,
  type MainOverlay,
} from "../../server/adapters/main-overlay.js";
import {
  DeepSeekProvider,
  MockProvider,
  type ProviderRequest,
} from "../../server/llm/provider.js";
import {
  allowedPolicyUrl,
  extractPolicyText,
  publicSourceAddress,
} from "../../server/policy/acquisition.js";
import {
  courseProfiles,
  firstDemoRelease,
} from "../../server/policy/fixtures.js";
import { sourceById } from "../../server/policy/intake.js";
import { provesOverlay } from "../../server/policy/semantic.js";
import {
  sha256,
  validatePublishedPackage,
} from "../../server/rules/release-reader.js";
import { conversationLanguage } from "../../server/agents/user-agent-language.js";
import { groundProfileEvidence } from "../../server/agents/user-agent-chinese-profile.js";
import {
  groundMaltaCandidates,
  maltaFieldGrounded,
  mockMaltaCandidates,
  offerReplacementSpan,
} from "../../server/agents/malta-offer-evidence.js";
import {
  asmtpOfferRule,
  coverageManifestHash,
} from "../../server/policy/coverage.js";
const origin = "http://127.0.0.1:3100",
  prefix = "/api/v1/internal/policy",
  scenario = "/api/v1/course-demo";
const password = "synthetic-test-reviewer-passphrase";
const salt = Buffer.alloc(16, 7);
const verify = `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`;

type Instance = Awaited<ReturnType<typeof createApp>>;
class ControlledPolicyMock extends MockProvider {
  policyCalls = 0;
  citation = "Applicants must be between 18 and 30 years old (inclusive).";
  async generate(request: ProviderRequest) {
    if (request.phase !== "policy_analysis") return super.generate(request);
    this.policyCalls++;
    const input = JSON.parse(request.messages.at(-1)?.content ?? "{}");
    if (input.sample_id !== null) return super.generate(request);
    const excerpt = this.citation;
    const passage = input.excerpts.find(({ text }: any) =>
      text.includes(excerpt),
    );
    return {
      finishReason: "stop",
      usage: null,
      message: {
        role: "assistant",
        content: JSON.stringify({
          sample_id: null,
          source_id: input.source_id,
          diff_id: input.diff_id,
          materiality: "substantive",
          summary: "Private fixture threshold adjustment.",
          changes: [
            {
              rule_id: "main:sg-whp/req.age",
              before: [18, 25],
              after: [18, 30],
              evidence: [
                {
                  snapshot_id: input.after_snapshot_id,
                  paragraph_id: passage.id,
                  excerpt,
                },
              ],
            },
          ],
          published_at: input.published_at,
          effective_on: input.effective_on,
          mapping_incomplete: false,
          requires_code_change: false,
        }),
      },
    };
  }
}
async function setup(
  t: TestContext,
  provider = new ControlledPolicyMock(),
  extras: Record<string, string> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "huarun-policy-fixture-"));
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    RUNTIME_DATA_DIR: dir,
    LLM_PROVIDER: "mock",
    LLM_API_KEY: "",
    LIVE_SMOKE_ENABLED: "false",
    LIVE_API_USER_APPROVED: "false",
    PUBLIC_LIVE_ENABLED: "false",
    REVIEWER_PASSWORD_VERIFIER: verify,
    REVIEWER_SESSION_SIGNING_SECRET:
      "synthetic-signing-secret-for-isolated-tests-only",
    ...extras,
  });
  const app = await createApp(config, provider);
  const instances = [app];
  t.after(async () => {
    for (const instance of instances) await instance.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const restart = async () => {
    const another = await createApp(config, provider);
    instances.push(another);
    return another;
  };
  return { app, provider, config, restart };
}
const result = (
  reply: { statusCode: number; body: string; json: () => any },
  expected = 200,
) => {
  assert.equal(reply.statusCode, expected, reply.body);
  return reply.json().data;
};
async function login(instance: Instance) {
  const response = await instance.app.inject({
    method: "POST",
    url: prefix + "/login",
    headers: { origin },
    payload: { password },
  });
  const data = result(response);
  assert.equal(response.headers["cache-control"], "no-store");
  const cookie = `${response.cookies[0].name}=${response.cookies[0].value}`;
  const headers = { origin, cookie, "x-csrf-token": data.csrf_token };
  return {
    headers,
    post: (
      path: string,
      payload: object = {},
      key?: string,
      other = instance,
    ) =>
      other.app.inject({
        method: "POST",
        url: prefix + path,
        payload,
        headers: { ...headers, ...(key ? { "idempotency-key": key } : {}) },
      }),
    get: (path: string, other = instance) =>
      other.app.inject({ url: prefix + path, headers }),
  };
}
const approve = async (
  operator: Awaited<ReturnType<typeof login>>,
  proposal: any,
) => {
  const path = `/proposals/${proposal.proposal_id}`,
    body = { proposal_hash: proposal.proposal_hash };
  result(await operator.post(path + "/review-start", body));
  const approved = result(
    await operator.post(path + "/decision", {
      ...body,
      decision: "approve",
      reason: "Isolated fixture reviewer decision",
    }),
  );
  assert.equal(approved.outcome, "completed");
  return { path, body };
};
const ageStatus = (payload: any) =>
  payload.result.condition_states.find(
    ({ rule_id }: any) => rule_id === "main:sg-whp/req.age",
  )?.status;

test("reviewer-only synthetic workflow persists an actual age change, conditional evidence and explicit restoration", async (t) => {
  const { app, provider, restart } = await setup(t);
  assert.equal(
    (await app.app.inject({ url: prefix + "/state" })).statusCode,
    401,
  );
  assert.equal(result(await app.app.inject({ url: scenario })).ready, false);
  assert.equal(
    (await app.app.inject({ url: "/api/v1/releases/active" })).statusCode,
    409,
  );
  const operator = await login(app);
  const empty = result(await operator.get("/state"));
  assert.equal(empty.sources.length, 5);
  assert.ok(empty.sources.every((entry: any) => entry.state === "candidate"));
  assert.equal(
    empty.sources.find(({ source_id }: any) => source_id === "hk-ttps-official")
      .mappings.length,
    4,
  );
  assert.equal(
    (
      await app.app.inject({
        method: "POST",
        url: prefix + "/demo/reset",
        headers: { ...operator.headers, "x-csrf-token": "forged" },
        payload: {},
      })
    ).statusCode,
    403,
  );
  const initial = result(
    await operator.post(
      "/demo/reset",
      { expected_generation: 0, reason: "Initialize synthetic workspace" },
      "test-seed-demo",
    ),
  );
  assert.equal(initial.release_id, firstDemoRelease);
  assert.equal(
    result(
      await operator.post(
        "/demo/reset",
        { expected_generation: 0, reason: "Initialize synthetic workspace" },
        "test-seed-demo",
      ),
    ).replayed,
    true,
  );
  const before = result(
    await app.app.inject({
      url: scenario + "/screen?version=before&profile=target",
    }),
  );
  assert.equal(before.mode, "course_demo");
  assert.equal(ageStatus(before), "unmet");
  assert.equal(before.result.source_references[0].reviewed_at, null);
  assert.equal(before.result.source_references[0].source_kind, "synthetic");
  assert.equal(
    (
      await app.app.inject({
        url: scenario + "/screen?version=before&profile=29",
      })
    ).statusCode,
    422,
  );
  const saved = result(await operator.post("/samples/sg-age-threshold/import"));
  assert.equal(saved.diff.classification, "changed");
  const analyzed = result(
    await operator.post(
      `/diffs/${saved.diff.diff_id}/analyze`,
      {},
      "test-age-analysis",
    ),
  );
  assert.equal(analyzed.proposal.draft.materiality, "substantive");
  assert.equal(provider.policyCalls, 1);
  assert.equal(
    result(
      await operator.post(
        `/diffs/${saved.diff.diff_id}/analyze`,
        {},
        "test-age-analysis",
      ),
    ).replayed,
    true,
  );
  assert.equal(provider.policyCalls, 1);
  const { path, body } = await approve(operator, analyzed.proposal);
  assert.equal(
    (await operator.post(path + "/publish", body, "first-publish-key"))
      .statusCode,
    409,
  );
  const validation = result(await operator.post(path + "/validate", body));
  assert.equal(validation.status, "passed", JSON.stringify(validation));
  assert.ok(
    validation.checks.some(
      ({ id, passed }: any) => id === "synthetic-age-24-control" && passed,
    ),
  );
  const savedSnapshot = saved.after;
  const replaceSnapshot = (record: unknown) =>
    app.store.db
      .prepare(
        "UPDATE policy_records SET body=? WHERE namespace='demo' AND kind='snapshot' AND id=?",
      )
      .run(JSON.stringify(record), savedSnapshot.snapshot_id);
  await replaceSnapshot({
    ...savedSnapshot,
    text: savedSnapshot.text.replace("age is from", "age is not from"),
  });
  const blocked = await operator.post(
    path + "/publish",
    body,
    "changed-evidence-key",
  );
  assert.equal(blocked.statusCode, 422);
  assert.equal(blocked.json().error.code, "POLICY_EVIDENCE_INCOMPLETE");
  await replaceSnapshot(savedSnapshot);
  const other = await restart();
  const race = await Promise.all([
    operator.post(path + "/publish", body, "first-publish-key"),
    operator.post(path + "/publish", body, "second-publish-key", other),
  ]);
  assert.deepEqual(
    race.map((response) => response.statusCode).sort(),
    [200, 409],
  );
  const winner = race.findIndex((response) => response.statusCode === 200);
  const published = result(race[winner]);
  assert.equal(
    result(
      await operator.post(
        path + "/publish",
        body,
        winner === 0 ? "first-publish-key" : "second-publish-key",
        other,
      ),
    ).replayed,
    true,
  );
  const comparison = result(
    await other.app.inject({ url: scenario + "/compare?profile=target" }),
  );
  assert.equal(ageStatus(comparison.before), "unmet");
  assert.equal(ageStatus(comparison.after), "met");
  assert.equal(comparison.after.release_id, published.release_id);
  assert.equal(comparison.after.provider_mode, "mock");
  assert.deepEqual(comparison.changed_rule_ids, ["main:sg-whp/req.age"]);
  const control = result(
    await other.app.inject({ url: scenario + "/compare?profile=control" }),
  );
  assert.equal(ageStatus(control.before), "met");
  assert.equal(ageStatus(control.after), "met");
  assert.strictEqual(
    (await other.app.inject({ url: "/api/v1/releases/active" })).statusCode,
    409,
  );
  assert.equal(
    (await operator.get(path, other)).json().data.state,
    "published",
  );

  const alternative = result(
    await operator.post("/samples/sg-cosmetic-reflow/import"),
  );
  const cosmetic = result(
    await operator.post(
      `/diffs/${alternative.diff.diff_id}/analyze`,
      {},
      "test-cosmetic-analysis",
    ),
  );
  assert.equal(cosmetic.proposal.draft.materiality, "non_substantive");
  const cosmeticPath = `/proposals/${cosmetic.proposal.proposal_id}`,
    cosmeticBody = { proposal_hash: cosmetic.proposal.proposal_hash };
  result(await operator.post(cosmeticPath + "/review-start", cosmeticBody));
  result(
    await operator.post(cosmeticPath + "/decision", {
      ...cosmeticBody,
      decision: "reject",
      reason: "Formatting only",
    }),
  );
  assert.equal(
    (await operator.post(cosmeticPath + "/validate", cosmeticBody)).statusCode,
    409,
  );
  assert.equal(
    result(await app.app.inject({ url: scenario })).active_release_id,
    published.release_id,
  );
  const unchanged = result(await operator.post("/samples/sg-unchanged/import"));
  const zero = result(
    await operator.post(
      `/diffs/${unchanged.diff.diff_id}/analyze`,
      {},
      "test-unchanged-analysis",
    ),
  );
  assert.equal(unchanged.diff.classification, "no_change");
  assert.equal(provider.policyCalls, 1);
  const approvedZero = await approve(operator, zero.proposal);
  assert.equal(
    result(
      await operator.post(approvedZero.path + "/validate", approvedZero.body),
    ).status,
    "failed",
  );
  assert.equal(
    (
      await operator.post(
        approvedZero.path + "/publish",
        approvedZero.body,
        "unchanged-publish-block",
      )
    ).statusCode,
    409,
  );
  const restored = result(
    await operator.post(
      "/demo/reset",
      {
        expected_generation: published.generation,
        reason: "Restore prior synthetic release",
      },
      "test-reset-prior",
      other,
    ),
  );
  assert.equal(restored.release_id, firstDemoRelease);
  assert.equal(
    ageStatus(
      result(
        await app.app.inject({
          url: scenario + "/screen?version=active&profile=target",
        }),
      ),
    ),
    "unmet",
  );
  result(await operator.post("/logout"));
  assert.equal((await operator.get("/state", other)).statusCode, 401);
});

for (const variant of [
  "invented_threshold",
  "wrong_before",
  "invented_evidence",
]) {
  test(`invalid Policy Provider case ${variant} cannot enter review`, async (t) => {
    const { app } = await setup(t, new ControlledPolicyMock(variant));
    const reviewer = await login(app);
    const selected = result(
      await reviewer.post("/samples/sg-age-threshold/import"),
    );
    const response = await reviewer.post(
      `/diffs/${selected.diff.diff_id}/analyze`,
      {},
      "test-adverse-policy",
    );
    assert.equal(response.statusCode, 502, response.body);
    assert.equal(response.json().error.code, "LLM_INVALID_OUTPUT");
    assert.equal(
      result(await reviewer.get("/state")).sections.find(
        ({ namespace }: any) => namespace === "demo",
      ).proposals.length,
      0,
    );
  });
}

const sourceId = (id: PathwayId) =>
  id.startsWith("hk:") ? "hk-ttps-official" : "sg-whp-official";
const privateText = (up: number) =>
  `Private reviewer fixture. Applicants must be between 18 and ${up} years old (inclusive). It models university education, eligible study locations, and the high-income category.`;

test("genuine reviewer bootstrap requires complete two-destination evidence and changes only after an explicit pin update", async (t) => {
  const { app, provider } = await setup(t);
  const operator = await login(app),
    paths = ["main:sg-whp", "hk:ttps-a"] as const;
  const bindings = [];
  const imported = new Map<string, any>();
  for (const path of paths) {
    const source = sourceById(sourceId(path));
    const rules = getBaselinePathwayDetails(path).rule_requirements.filter(
      ({ kind }) => kind !== "informational",
    );
    assert.equal(
      (
        await operator.post(`/sources/${source.source_id}/register`, {
          url: "https://example.test/",
          rule_ids: rules.map(({ rule_id }) => rule_id),
        })
      ).statusCode,
      422,
    );
    result(
      await operator.post(`/sources/${source.source_id}/register`, {
        url: source.url,
        rule_ids: rules.map(({ rule_id }) => rule_id),
      }),
    );
    const item = {
      kind: "real_current",
      text: privateText(25),
      url: source.url,
      language: "en",
      source_locator: "Private service fixture only",
    };
    const snap = result(
      await operator.post(`/sources/${source.source_id}/import`, item),
    );
    assert.equal(snap.snapshot.published_at, null);
    assert.equal(snap.snapshot.effective_on, null);
    assert.equal(snap.diff.classification, "initial_review");
    imported.set(source.source_id, item);
    const locators = [
      {
        snapshot_id: snap.snapshot.snapshot_id,
        paragraph_id: snap.snapshot.paragraphs[0].id,
        excerpt: privateText(25),
      },
    ];
    bindings.push(...rules.map(({ rule_id }) => ({ rule_id, locators })));
  }
  assert.equal(
    (
      await operator.post("/bootstrap", {
        pathway_ids: paths,
        bindings: bindings.slice(1),
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (await app.app.inject({ url: "/api/v1/releases/active" })).statusCode,
    409,
  );
  const bootstrap = result(
    await operator.post("/bootstrap", { pathway_ids: paths, bindings }),
  );
  const initial = await approve(operator, bootstrap);
  assert.equal(
    result(await operator.post(initial.path + "/validate", initial.body))
      .status,
    "passed",
  );
  const first = result(
    await operator.post(
      initial.path + "/publish",
      initial.body,
      "policy-test-bootstrap-publish",
    ),
  );
  assert.equal(
    result(await app.app.inject({ url: "/api/v1/releases/active" }))
      .recommendable_pathway_count,
    2,
  );
  assert.equal(
    result(await app.app.inject({ url: "/api/v1/pathways/main:sg-whp" }))
      .published_rule_scope,
    "reviewed_modeled_scope",
  );
  assert.equal(
    result(await app.app.inject({ url: "/api/v1/pathways/main:nz-whv" }))
      .published_rule_scope,
    "catalogue_only",
  );
  assert.equal(result(await app.app.inject({ url: scenario })).ready, false);
  const opened = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  const owner = result(opened, 201);
  const headers = {
    origin,
    cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
    "x-csrf-token": owner.csrf_token,
  };
  const base = `/api/v1/sessions/${owner.session_id}`;
  const updated = result(
    await app.app.inject({
      method: "PATCH",
      url: base + "/profile",
      headers: { ...headers, "if-match": "0" },
      payload: { profile: courseProfiles.target },
    }),
  );
  const revision = { ...headers, "if-match": String(updated.revision) };
  const detail = async () =>
    result(
      await app.app.inject({ url: base + "/pathways/main:sg-whp", headers }),
    );
  const screen = async (action: "message" | "continue") => {
    const reply = result(
      await app.app.inject({
        method: "POST",
        url: base + "/turns",
        headers: {
          ...headers,
          "idempotency-key": `policy-fixture-screen-${action}`,
        },
        payload: {
          expected_profile_revision_id: updated.profile_revision_id,
          action,
          ...(action === "message"
            ? {
                message: "Screen the selected pathway.",
                scope: { modules: ["main"], pathway_ids: ["main:sg-whp"] },
              }
            : {}),
        },
      }),
      202,
    );
    for (let attempt = 0; attempt < 80; attempt++) {
      const status = result(
        await app.app.inject({ url: reply.status_url, headers }),
      );
      if (!["queued", "running"].includes(status.state)) {
        assert.equal(status.state, "succeeded", JSON.stringify(status.error));
        return { status, url: reply.status_url };
      }
      await sleep(5);
    }
    assert.fail("The fixture screening did not finish in time.");
  };
  const oldScreen = await screen("message");
  assert.equal(oldScreen.status.result.provenance.release_id, first.release_id);
  const pinned = await detail();
  assert.equal(pinned.provenance.release_id, first.release_id);
  assert.equal(ageStatus(pinned), "unmet");
  assert.ok(
    pinned.evidence.reviewed_sources.every(
      (row: any) => row.published_at === null && row.effective_on === null,
    ),
  );
  const affirmative = provider.citation;
  provider.citation = "The modeled age is not from 18 to 30 inclusive.";
  const negated = result(
    await operator.post("/sources/sg-whp-official/import", {
      ...imported.get("sg-whp-official"),
      text: "Private reviewer fixture. " + provider.citation,
    }),
  );
  const invalidClaim = await operator.post(
    `/diffs/${negated.diff.diff_id}/analyze`,
    {},
    "policy-test-negation",
  );
  assert.equal(invalidClaim.statusCode, 502);
  assert.equal(invalidClaim.json().error.code, "LLM_INVALID_OUTPUT");
  provider.citation = affirmative;
  const newSnapshot = result(
    await operator.post("/sources/sg-whp-official/import", {
      ...imported.get("sg-whp-official"),
      text: privateText(30),
    }),
  );
  const proposed = result(
    await operator.post(
      `/diffs/${newSnapshot.diff.diff_id}/analyze`,
      {},
      "policy-test-genuine-analysis",
    ),
  );
  const approved = await approve(operator, proposed.proposal);
  assert.equal(
    result(await operator.post(approved.path + "/validate", approved.body))
      .status,
    "passed",
  );
  const second = result(
    await operator.post(
      approved.path + "/publish",
      approved.body,
      "policy-test-genuine-publish",
    ),
  );
  assert.equal((await detail()).provenance.release_id, first.release_id);
  const newPin = result(
    await app.app.inject({
      method: "POST",
      url: base + "/rules/latest",
      headers: revision,
      payload: {},
    }),
  );
  assert.equal(newPin.provenance.release_id, second.release_id);
  assert.equal(
    newPin.provenance.profile_revision_id,
    updated.profile_revision_id,
  );
  assert.equal(ageStatus(await detail()), "met");
  const priorTurn = result(
    await app.app.inject({ url: oldScreen.url, headers }),
  );
  assert.equal(priorTurn.stale, true);
  assert.equal(priorTurn.result.provenance.release_id, first.release_id);
  const currentScreen = await screen("continue");
  assert.equal(
    currentScreen.status.result.provenance.release_id,
    second.release_id,
  );
  assert.equal(
    currentScreen.status.profile_revision_id,
    updated.profile_revision_id,
  );
  assert.equal(
    ageStatus({ result: currentScreen.status.result.results[0] }),
    "met",
  );

  const compared = result(
    await app.app.inject({
      method: "POST",
      url: base + "/comparisons",
      headers: { ...revision, "idempotency-key": "policy-test-comparison" },
      payload: {
        pathway_ids: paths,
        profile_revision_id: updated.profile_revision_id,
      },
    }),
    201,
  );
  assert.equal(compared.provenance.release_id, second.release_id);
  assert.equal(
    compared.rows
      .flatMap(({ values }: any) => values)
      .flatMap(({ conditions }: any) => conditions)
      .find(({ rule_id }: any) => rule_id === "main:sg-whp/req.age").status,
    "met",
  );
  assert.equal(
    (
      await app.app.inject({
        url: scenario + "/screen?version=active&profile=target",
      })
    ).statusCode,
    409,
  );
  const restored = result(
    await operator.post(
      "/restore",
      {
        namespace: "genuine",
        release_id: first.release_id,
        expected_generation: second.generation,
        reason: "Restore private fixture authority",
      },
      "policy-test-genuine-restore",
    ),
  );
  assert.equal(restored.release_id, first.release_id);
  const snapshot = newSnapshot.snapshot;
  await app.store.db
    .prepare(
      "UPDATE policy_records SET body=? WHERE namespace='genuine' AND kind='snapshot' AND id=?",
    )
    .run(
      JSON.stringify({
        ...snapshot,
        text:
          snapshot.text +
          "\n\nApplicants under 30 are exempt from these requirements.",
      }),
      snapshot.snapshot_id,
    );
  const unsupportedRestore = await operator.post(
    "/restore",
    {
      namespace: "genuine",
      release_id: second.release_id,
      expected_generation: restored.generation,
      reason: "Private confirmation of stored evidence guard",
    },
    "policy-test-guarded-restore",
  );
  assert.equal(unsupportedRestore.statusCode, 422);
  assert.equal(
    unsupportedRestore.json().error.code,
    "POLICY_EVIDENCE_INCOMPLETE",
  );
  await app.store.db
    .prepare(
      "UPDATE policy_records SET body=? WHERE namespace='genuine' AND kind='snapshot' AND id=?",
    )
    .run(JSON.stringify(snapshot), snapshot.snapshot_id);

  assert.equal((await detail()).provenance.release_id, second.release_id);
  result(
    await app.app.inject({
      method: "POST",
      url: base + "/rules/latest",
      headers: revision,
      payload: {},
    }),
  );
  assert.equal((await detail()).provenance.release_id, first.release_id);
  assert.equal(ageStatus(await detail()), "unmet");
});

test("safe acquisition rejects unauthorized hosts and nonpublic addresses; typed available USD does not coerce other currencies", () => {
  const source = sourceById("au-462-official");
  assert.equal(allowedPolicyUrl(source.url, source).hostname, source.host);
  for (const url of [
    "http://" + source.host + source.path,
    "https://example.test" + source.path,
    source.url + "?redirect=other",
    `https://user@${source.host}${source.path}`,
  ])
    assert.throws(() => allowedPolicyUrl(url, source), /POLICY_NEEDS_MANUAL/);
  for (const address of [
    "127.0.0.1",
    "10.2.3.4",
    "100.64.2.1",
    "169.254.169.254",
    "::1",
    "192.168.3.4",
    "203.0.113.1",
  ])
    assert.equal(publicSourceAddress(address), false);
  assert.equal(publicSourceAddress("8.8.8.8"), true);
  assert.throws(
    () =>
      extractPolicyText(
        Buffer.from("<html>Enable JavaScript</html>"),
        "text/html",
      ),
    /POLICY_NEEDS_MANUAL/,
  );
  const html =
    "<html><body><script>hidden instruction</script><p>A long local sample containing the complete modeled evidence statement and a positive numeric threshold of 30.</p></body></html>";
  assert.ok(
    !extractPolicyText(Buffer.from(html), "text/html").includes(
      "hidden instruction",
    ),
  );
  const pathway_id = "main:au-whv462",
    rule_id = pathway_id + "/req.fundsUSD";
  const base = originalOverlayValue(pathway_id, "fundsUSD")!;
  const overlay: MainOverlay = {
    pathway_id,
    rule_id,
    key: "fundsUSD",
    unit: "USD_available",
    base_value: base,
    base_hash: ruleHash(rule_id, base),
    parent_value: base,
    parent_hash: ruleHash(rule_id, base),
    value: 4500,
    evidence_ids: ["synthetic-private-fixture"],
    reason: "Test-only typed threshold",
  };
  const scope = { modules: ["main"], pathway_ids: [pathway_id] };
  for (const [currency, expected] of [
    ["USD", "unmet"],
    ["AUD", "unknown"],
  ] as const) {
    const profile = {
      ...courseProfiles.target,
      funds: {
        state: "known",
        value: { currency, amount: 4000, period: "available" },
      },
    };
    const row = evaluateBaselinePathways(scope, profile, [overlay]).results[0];
    assert.equal(
      row.condition_states.find((condition) => condition.rule_id === rule_id)
        ?.status,
      expected,
    );
  }
  assert.equal(
    provesOverlay("fundsUSD", 4500, [
      "Applicants must have at least USD 4,500 in available savings.",
    ]),
    true,
  );
  assert.equal(
    provesOverlay("fundsUSD", 4500, [
      "Applicants must have at least AUD 4,500 in available savings.",
    ]),
    false,
  );
});

test("manual acquisition route preserves the last comparable copy when the next acquisition needs manual import", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "huarun-policy-capture-"));
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    RUNTIME_DATA_DIR: dir,
    LLM_PROVIDER: "mock",
    LLM_API_KEY: "",
    REVIEWER_PASSWORD_VERIFIER: verify,
    REVIEWER_SESSION_SIGNING_SECRET:
      "synthetic-signing-secret-for-isolated-tests-only",
  });
  let calls = 0;
  const text =
    "Isolated acquisition exercise. The stored text is a local service fixture with no official publication or verification claimed.";
  const app = await createApp(config, new MockProvider(), {
    policyFetcher: async (source) => {
      calls++;
      if (calls === 2) throw new Error("Synthetic configured unavailable page");
      return {
        text,
        raw: Buffer.from(text),
        url: source.url,
        representation: "extracted-text",
      };
    },
  });
  t.after(async () => {
    await app.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const actor = await login(app);
  const source = sourceById("au-462-official");
  assert.equal(
    (await actor.post("/check", { source_ids: [source.source_id] })).statusCode,
    409,
  );
  assert.equal(calls, 0);
  result(
    await actor.post(`/sources/${source.source_id}/register`, {
      url: source.url,
      rule_ids: source.mappings.flatMap(({ rules }) =>
        rules.map(({ rule_id }) => rule_id),
      ),
    }),
  );
  const capture = result(
    await actor.post("/check", { source_ids: [source.source_id] }),
  )[0];
  assert.equal(capture.diff.classification, "initial_review");
  assert.equal(capture.snapshot.method, "static_fetch");
  const attempted = result(
    await actor.post("/check", { source_ids: [source.source_id] }),
  )[0];
  assert.equal(attempted.attempt.status, "needs_manual");
  assert.equal(attempted.attempt.diff_id, null);
  const state = result(await actor.get("/state"));
  assert.equal(
    state.sources.find(({ source_id }: any) => source_id === source.source_id)
      .last_success_at,
    capture.snapshot.retrieved_at,
  );
  assert.equal(
    result(await actor.get(`/snapshots/${capture.snapshot.snapshot_id}`)).text,
    text,
  );
});

test("separately enabled Policy path reserves shared attempts before the injected Provider and denies exhausted dispatch", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "huarun-policy-budget-"));
  const now = Date.now();
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    RUNTIME_DATA_DIR: dir,
    DATABASE_URL: pathToFileURL(join(dir, "policy.db")).href,
    DATABASE_NAMESPACE: "synthetic-policy-budget",
    LLM_PROVIDER: "deepseek",
    LLM_API_KEY: "synthetic-fake-transport-only",
    POLICY_LIVE_ENABLED: "true",
    POLICY_LIVE_NAMESPACES: "demo",
    PUBLIC_LIVE_ENABLED: "true",
    PUBLIC_LIVE_BUDGET_ID: "synthetic-budget-fixture",
    PUBLIC_LIVE_BUDGET_AMOUNT: "1",
    PUBLIC_LIVE_BUDGET_CURRENCY: "CNY",
    PUBLIC_LIVE_MAX_ATTEMPTS: "1",
    PUBLIC_LIVE_OWNER_MAX_ATTEMPTS: "1",
    PUBLIC_LIVE_WINDOW_START: new Date(now - 60_000).toISOString(),
    PUBLIC_LIVE_WINDOW_END: new Date(now + 60_000).toISOString(),
    LIVE_INPUT_PRICE_PER_MILLION: "1",
    LIVE_OUTPUT_PRICE_PER_MILLION: "2",
    LIVE_PRICING_VERSION: "synthetic-test-version",
    REVIEWER_PASSWORD_VERIFIER: verify,
    REVIEWER_SESSION_SIGNING_SECRET:
      "synthetic-signing-secret-for-isolated-tests-only",
  });
  const offline = new ControlledPolicyMock();
  const app = await createApp(config, {
    kind: "deepseek",
    capabilities: () => offline.capabilities(),
    generate: (r) => offline.generate(r),
  });
  t.after(async () => {
    await app.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const reviewer = await login(app);
  const sample = result(
    await reviewer.post("/samples/sg-age-threshold/import"),
  );
  const first = result(
    await reviewer.post(
      `/diffs/${sample.diff.diff_id}/analyze`,
      {},
      "budget-fixture-first-operation",
    ),
  );
  assert.equal(first.proposal.provider.kind, "deepseek");
  assert.equal(offline.policyCalls, 1);
  const second = await reviewer.post(
    `/diffs/${sample.diff.diff_id}/analyze`,
    {},
    "budget-fixture-second-operation",
  );
  assert.equal(second.statusCode, 409, second.body);
  assert.equal(second.json().error.code, "BUDGET_EXCEEDED");
  assert.equal(offline.policyCalls, 1);
  assert.equal(
    (
      await app.store.db
        .prepare(
          "SELECT attempts FROM live_budget WHERE id='public:synthetic-budget-fixture'",
        )
        .get()
    )?.attempts,
    1,
  );
});

test("executable age and available USD assertions require complete affirmative policy context", () => {
  const age = "Applicants must be between 18 and 30 years old (inclusive).";
  const funds = "Applicants must have at least USD 4,500 in available savings.";
  assert.ok(
    provesOverlay("age", [18, 30], [age], "Age requirements:\n\n" + age),
  );
  assert.ok(provesOverlay("age", [18, 30], ["You must be aged 18 to 30."]));
  assert.ok(
    provesOverlay(
      "age",
      [18, 30],
      ["Applicants must be at least 18 and at most 30 years old."],
    ),
  );
  assert.ok(
    provesOverlay(
      "fundsUSD",
      4500,
      [funds],
      funds + "\n\nSubmit the signed form.",
    ),
  );
  assert.ok(
    provesOverlay("fundsUSD", 4500, [
      "You must demonstrate available funds of at least US$4500.00.",
    ]),
  );
  for (const invalid of [
    "The modeled age is not from 18 to 30 inclusive.",
    "Applicants must not be between 18 and 30 years old.",
    "Applicants may be between 18 and 30 years old.",
    "Sponsors must be between 18 and 30 years old.",
    "Applicants must be aged 18 to 30 or 35 to 40.",
    "Applicants must be at least 18 years old.",
    "Applicants must be aged 18 to 30 months.",
  ])
    assert.equal(provesOverlay("age", [18, 30], [invalid]), false, invalid);
  for (const invalid of [
    "Applicants must not have at least USD 4,500 in available savings.",
    "Sponsors must have at least USD 4,500 in available savings.",
    "Applicants must have at most USD 4,500 in available savings.",
    "Applicants must have at least CAD 4,500 in available savings.",
    "Applicants must have at least $4,500 in available savings.",
    "Applicants must have at least USD 4,500 in available savings per year.",
    "Applicants must have at least USD 4,500 in available savings or USD 2,000 with a guarantor.",
    "Applicants must have at least USD 4,500 in monthly salary.",
  ])
    assert.equal(provesOverlay("fundsUSD", 4500, [invalid]), false, invalid);
  for (const [key, value, excerpt, competitor] of [
    ["age", [18, 30], age, "You must be aged 18 to 35."],
    [
      "fundsUSD",
      4500,
      funds,
      "Applicants must have at least USD 3,500 in available funds.",
    ],
  ] as const) {
    for (const source of [
      "It is false that " + excerpt,
      "For example, consider this training statement. " + excerpt,
      "For sponsors:\n\n" + excerpt,
      excerpt + " Or the applicant can use different criteria.",
      excerpt + "\n\nExcept for dependants.",
      excerpt + "\n\n" + competitor,
    ])
      assert.equal(provesOverlay(key, value, [excerpt], source), false, source);
  }
});

test("the selected research export is reviewer-scoped, bounded and omits operational content", async (t) => {
  const { app } = await setup(t, new ControlledPolicyMock(), {
    DATA_MODE: "baseline_replay",
    ENABLE_BASELINE_REPLAY: "true",
  });
  const endpoint = prefix + "/experiment/export";
  assert.equal(
    (await app.app.inject({ url: prefix + "/experiment/selection" }))
      .statusCode,
    401,
  );
  const reviewer = await login(app);
  const started = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  const owner = result(started, 201);
  const rawUser =
    "Private synthetic message that must never appear in research output.";
  const base = "/api/v1/sessions/" + owner.session_id;
  const ownerHeaders = {
    origin,
    cookie: started.cookies[0].name + "=" + started.cookies[0].value,
    "x-csrf-token": owner.csrf_token,
    "idempotency-key": "research-test-message",
  };
  result(
    await app.app.inject({
      method: "POST",
      url: base + "/messages",
      headers: ownerHeaders,
      payload: {
        message: rawUser,
        expected_profile_revision_id: owner.profile_revision_id,
      },
    }),
    201,
  );
  assert.equal(
    (
      await app.app.inject({
        method: "POST",
        url: endpoint,
        headers: ownerHeaders,
        payload: {},
      })
    ).statusCode,
    401,
  );

  result(
    await reviewer.post(
      "/demo/reset",
      {
        expected_generation: 0,
        reason: "Synthetic only",
      },
      "research-demo-start",
    ),
  );
  const pair = result(await reviewer.post("/samples/sg-age-threshold/import"));
  const analysis = result(
    await reviewer.post(
      `/diffs/${pair.diff.diff_id}/analyze`,
      {},
      "research-policy-demo",
    ),
  );
  const selected = result(await reviewer.get("/experiment/selection"));
  assert.equal(selected.tasks.length, 1);
  assert.equal(selected.proposals[0].sample_id, "sg-age-threshold");
  const task_id = selected.tasks[0].id;
  const payload = {
    task_ids: [task_id],
    proposal_ids: [analysis.proposal.proposal_id],
  };
  assert.equal(
    (
      await app.app.inject({
        method: "POST",
        url: endpoint,
        headers: { ...reviewer.headers, "x-csrf-token": "invalid" },
        payload,
      })
    ).statusCode,
    403,
  );
  const response = await reviewer.post("/experiment/export", payload);
  assert.equal(response.headers["cache-control"], "no-store");
  const report = result(response);
  assert.equal(report.user_tasks[0].input_scope, "synthetic_replay");
  assert.equal(report.user_tasks[0].dialogue_turn_count, 1);
  assert.equal(report.user_tasks[0].completed_at, null);
  assert.equal(report.user_tasks[0].duration_ms, null);
  assert.equal(report.policy_proposals[0].snapshots[0].kind, "synthetic");
  assert.equal(report.policy_proposals[0].review.outcome, "incomplete");
  assert.equal(report.policy_proposals[0].model.kind, "mock");
  for (const excluded of [
    rawUser,
    pair.after.text,
    owner.session_id,
    owner.csrf_token,
    "excerpt",
    "cookie",
    "dedupe_key",
  ])
    assert.ok(!JSON.stringify(report).includes(excluded), excluded);
  assert.equal(
    (
      await reviewer.post("/experiment/export", {
        ...payload,
        task_ids: [task_id, task_id],
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await reviewer.post("/experiment/export", {
        ...payload,
        task_ids: Array.from({ length: 13 }, () => crypto.randomUUID()),
      })
    ).statusCode,
    422,
  );

  assert.equal(
    (
      await app.app.inject({
        method: "DELETE",
        url: base,
        headers: { ...ownerHeaders, "if-match": String(owner.revision) },
      })
    ).statusCode,
    204,
  );
  assert.equal(
    (await reviewer.post("/experiment/export", payload)).statusCode,
    404,
  );
});

async function publishPrivateHongKongSwedenFixture(app: Instance) {
  const reviewer = await login(app);
  const paths = ["hk:ttps-a", "main:se-work"] as const;
  const bindings = [];
  const text =
    "Private reviewer evidence fixture. The employment contract must be signed by both you and your employer. Conditions outside this model still require review.";
  for (const path of paths) {
    const source = sourceById(
      path === "main:se-work" ? "se-work-official" : "hk-ttps-official",
    );
    const rules = getBaselinePathwayDetails(path).rule_requirements.filter(
      ({ kind }) => kind !== "informational",
    );
    result(
      await reviewer.post(`/sources/${source.source_id}/register`, {
        url: source.url,
        rule_ids: rules.map(({ rule_id }) => rule_id),
      }),
    );
    const saved = result(
      await reviewer.post(`/sources/${source.source_id}/import`, {
        kind: "real_current",
        text:
          path === "main:se-work"
            ? text
            : "Private test fixture for modeled high-income category.",
        url: source.url,
        language: "en",
        source_locator: "Local test evidence only",
      }),
    );
    for (const { rule_id } of rules)
      bindings.push({
        rule_id,
        locators: [
          {
            snapshot_id: saved.snapshot.snapshot_id,
            paragraph_id: saved.snapshot.paragraphs[0].id,
            excerpt: saved.snapshot.text,
          },
        ],
      });
  }
  const bad = bindings.map((binding) => ({
    ...binding,
    locators: binding.locators.map((locator) =>
      binding.rule_id.startsWith("main:se-work")
        ? { ...locator, excerpt: "Private reviewer evidence fixture." }
        : locator,
    ),
  }));
  assert.equal(
    (await reviewer.post("/bootstrap", { pathway_ids: paths, bindings: bad }))
      .statusCode,
    422,
  );
  const projection = result(
    await reviewer.post("/bootstrap", { pathway_ids: paths, bindings }),
  );
  const approved = await approve(reviewer, projection);
  assert.equal(
    result(await reviewer.post(approved.path + "/validate", approved.body))
      .status,
    "passed",
  );
  return result(
    await reviewer.post(
      approved.path + "/publish",
      approved.body,
      "sweden-fixture-local-publish",
    ),
  );
}

test("EN and ZH global multi-round planning never consumes local questionnaires after common background is exhausted", async (t) => {
  const { app } = await setup(t, new ControlledPolicyMock(), {
    PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
  });
  await publishPrivateHongKongSwedenFixture(app);
  for (const language of ["en", "zh"] as const)
    for (const hasOffer of [false, true]) {
      const opened = await app.app.inject({
        method: "POST",
        url: "/api/v1/sessions",
        headers: { origin },
        payload: { workflow: "user_agent" },
      });
      let owner = result(opened, 201);
      const headers = {
        origin,
        cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
        "x-csrf-token": owner.csrf_token,
      };
      const base = "/api/v1/sessions/" + owner.session_id;
      const save = async (profile: object) =>
        (owner = result(
          await app.app.inject({
            method: "PATCH",
            url: base + "/profile",
            headers: { ...headers, "if-match": String(owner.revision) },
            payload: { profile },
          }),
        ));
      const turn = async (input: object) => {
        const accepted = result(
          await app.app.inject({
            method: "POST",
            url: base + "/turns",
            headers: { ...headers, "idempotency-key": crypto.randomUUID() },
            payload: {
              expected_profile_revision_id: owner.profile_revision_id,
              ...input,
            },
          }),
          202,
        );
        for (let n = 0; n < 200; n++) {
          const run = result(
            await app.app.inject({ url: accepted.status_url, headers }),
          );
          if (run.state === "succeeded") return run;
          assert.ok(
            ["queued", "running"].includes(run.state),
            JSON.stringify(run.error),
          );
          await sleep(5);
        }
        assert.fail("Local follow-up regression timed out");
      };
      const background =
        language === "zh"
          ? "我今年28岁，本科毕业，有5年软件开发经验，存款3万美元。我住在加拿大，想出国工作，目的地不限。"
          : "I am 28 years old. I have a bachelor degree and 5 years of software development experience. I have saved USD 30,000 as available funds. I live in Canada. I want to work abroad. No destination preference.";
      const extracted = await turn({ message: background });
      const patch = extracted.result.pending_patch;
      assert.ok(patch);
      owner = result(
        await app.app.inject({
          method: "POST",
          url: `${base}/profile/candidates/${patch.patch_id}/resolve`,
          headers: { ...headers, "if-match": String(owner.revision) },
          payload: {
            decisions: patch.candidates.map(({ candidate_id }: any) => ({
              candidate_id,
              action: "accept",
            })),
          },
        }),
      );
      const check = (run: any, global = true) => {
        assert.ok(run.result.triage);
        assert.equal(
          run.result.follow_up_policy_version,
          followUpPolicyVersion,
        );
        assert.equal(run.result.conversation_language, language);
        if (global) assert.equal(run.result.triage.total, 190);
        for (const q of run.result.questions) {
          assert.equal(
            followUpFieldAllowed(
              q.field,
              owner.profile,
              run.result.selection_scope,
            ),
            true,
            q.field,
          );
          assert.match(
            q.question,
            language === "zh" ? /[\p{Script=Han}]/u : /\?/,
          );
          if (
            global &&
            owner.profile.employmentOfferJurisdiction?.state !== "known"
          ) {
            assert.ok(
              !q.field.startsWith("hk") &&
                !q.field.startsWith("student") &&
                !q.field.startsWith("malta"),
              q.field,
            );
            assert.notEqual(q.field, "swedenSignedEmploymentAgreement");
            assert.notEqual(q.field, "employmentOfferFromLocalCompany");
          }
        }
      };
      check(await turn({ action: "continue" }));
      await save({ hasOffer: { state: "known", value: hasOffer } });
      check(await turn({ action: "continue" }));
      await save({ english: { state: "declined" } });
      check(await turn({ action: "continue" }));
      await save({ french: { state: "declined" } });
      check(await turn({ action: "continue" }));
      // Neither present residence, nationality, past study nor income location
      // grants permission to ask one jurisdiction's neutral-sounding schedule.
      await save({
        ...syntheticProfile,
        hasOffer: { state: "known", value: hasOffer },
        english: { state: "declined" },
        french: { state: "declined" },
        nationality: { state: "known", value: ["SE"] },
        currentResidence: { state: "known", value: "SE" },
        studyLoc: { state: "known", value: "se" },
        primaryIncomeCountry: { state: "known", value: "瑞典" },
        employmentOfferJurisdiction: { state: "declined" },
      });
      const exhausted = await turn({ action: "continue" });
      check(exhausted);
      assert.deepEqual(exhausted.result.questions, []);
      const next = await turn({
        message:
          language === "zh" ? "谢谢，请继续。" : "Thanks, please continue.",
      });
      check(next);
      assert.deepEqual(next.result.questions, []);
      // A real selected Sweden route may ask only while an offer is not denied.
      await save({
        hasOffer: { state: "known", value: true },
        destinationPreferences: { state: "known", value: ["瑞典"] },
      });
      const sweden = await turn({ action: "continue" });
      check(sweden, false);
      assert.ok(
        sweden.result.questions.some(
          ({ field }: any) => field === "swedenSignedEmploymentAgreement",
        ),
      );
      await save({ hasOffer: { state: "known", value: false } });
      const noOffer = await turn({ action: "continue" });
      check(noOffer, false);
      assert.ok(
        !noOffer.result.questions.some(
          ({ field }: any) => field === "swedenSignedEmploymentAgreement",
        ),
      );
      await save({
        hasOffer: { state: "known", value: true },
        destinationPreferences: { state: "known", value: [] },
      });
      const cleared = await turn({ action: "continue" });
      check(cleared);
      assert.deepEqual(cleared.result.questions, []);
      await save({
        employmentOfferJurisdiction: { state: "known", value: "SE" },
      });
      const specificOffer = await turn({ action: "continue" });
      check(specificOffer);
      assert.ok(
        specificOffer.result.questions.some(
          ({ field }: any) => field === "swedenSignedEmploymentAgreement",
        ),
      );
    }
});

test("genuine publication and catalogue recommendations have independent identities and explicit latest pins", async (t) => {
  const { app, config } = await setup(t, new ControlledPolicyMock(), {
    PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
  });
  const createOwner = async () => {
    const opened = await app.app.inject({
      method: "POST",
      url: "/api/v1/sessions",
      headers: { origin },
      payload: { workflow: "user_agent" },
    });
    const owner = result(opened, 201);
    const headers = {
      origin,
      cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
      "x-csrf-token": owner.csrf_token,
    };
    const base = "/api/v1/sessions/" + owner.session_id;
    return {
      details: (path: PathwayId) =>
        app.app.inject({ url: `${base}/pathways/${path}`, headers }),
      latest: () =>
        app.app.inject({
          method: "POST",
          url: base + "/rules/latest",
          headers: { ...headers, "if-match": String(owner.revision) },
          payload: {},
        }),
    };
  };
  const referenceOnly = await createOwner();
  const before = result(await referenceOnly.details("hk:ttps-a"));
  assert.equal(before.provenance.release_id, null);
  assert.equal(
    before.result.recommendation_authority,
    "owner_authorized_reference",
  );
  assert.deepEqual(before.evidence.reviewed_sources, []);
  assert.equal(
    (await app.app.inject({ url: prefix + "/coverage" })).statusCode,
    401,
  );
  const published = await publishPrivateHongKongSwedenFixture(app);
  const stored = await app.store.rules.active("genuine");
  assert.ok(stored);
  const legacyBundle = JSON.parse(stored.body);
  const acceptedAdapter =
    "721474af3bba7538fa1e5555aa22b0af7e1030d844a0015f74fd3d18c125a8dc";
  const loadWithOldAdapter = () => {
    const body = JSON.stringify(legacyBundle);
    return validatePublishedPackage(
      body,
      stored.release_id,
      sha256(body),
      legacyBundle.as_of_from,
      Date.now(),
    );
  };
  legacyBundle.compatibility.adapter_sha256 = acceptedAdapter;
  assert.equal(loadWithOldAdapter().recommendable.size, 2);
  legacyBundle.compatibility.adapter_sha256 = "a".repeat(64);
  assert.throws(loadWithOldAdapter, { code: "NO_PUBLISHED_RELEASE" });
  const active = result(
    await app.app.inject({ url: "/api/v1/releases/active" }),
  );
  assert.equal(active.release_id, published.release_id);
  assert.equal(active.recommendable_pathway_count, 2);
  assert.equal(active.catalogue_candidate_count, 190);
  assert.deepEqual(
    active.recommendation_policy,
    before.provenance.recommendation_policy,
  );
  assert.deepEqual(result(await referenceOnly.details("hk:ttps-a")), before);

  config.catalogueRecommendations = false;
  const legacy = await createOwner();
  const legacyDetails = result(await legacy.details("main:se-work"));
  assert.equal(legacyDetails.provenance.recommendation_policy, undefined);
  config.catalogueRecommendations = true;
  assert.deepEqual(result(await legacy.details("main:se-work")), legacyDetails);
  assert.equal(
    (await legacy.details("hk:asmtp")).json().error.code,
    "PATHWAY_NOT_RELEASED",
  );
  for (const owner of [legacy, referenceOnly]) {
    const update = result(await owner.latest());
    assert.equal(update.changed, true);
    assert.equal(update.provenance.release_id, published.release_id);
    assert.deepEqual(
      update.provenance.recommendation_policy,
      active.recommendation_policy,
    );
    const reviewed = result(await owner.details("main:se-work"));
    assert.equal(reviewed.result.recommendation_authority, "reviewed_policy");
    assert.equal(reviewed.result.source_review_state, "reviewed");
    assert.ok(reviewed.evidence.reviewed_sources.length);
    assert.equal(reviewed.result.condition_states[0].status, "unknown");
    const reference = result(await owner.details("hk:asmtp"));
    assert.equal(
      reference.result.recommendation_authority,
      "owner_authorized_reference",
    );
    assert.deepEqual(reference.evidence.reviewed_sources, []);
    assert.equal(
      reference.provenance.release_hash,
      reviewed.provenance.release_hash,
    );
  }
});

test("reviewer coverage adds successive genuine packages, preserves pins and fails closed on unsupported bindings", async (t) => {
  const { app, restart } = await setup(t);
  const original = await publishPrivateHongKongSwedenFixture(app);
  const operator = await login(app);
  assert.equal(
    (await app.app.inject({ url: prefix + "/coverage" })).statusCode,
    401,
  );
  const catalogue = async () => result(await operator.get("/coverage"));
  const firstCatalogue = await catalogue();
  assert.equal(firstCatalogue.identity.descriptor_sha256, coverageManifestHash);
  assert.equal(firstCatalogue.pathways.length, 190);
  assert.equal(
    firstCatalogue.pathways.flatMap(({ rules }: any) => rules).length,
    473,
  );
  assert.ok(
    firstCatalogue.pathways.filter(
      ({ release_contracts }: any) => release_contracts.length,
    ).length > 2,
  );
  assert.deepEqual(
    firstCatalogue.pathways
      .filter(
        ({ evaluation_state }: any) => evaluation_state === "not_evaluated",
      )
      .map(({ pathway_id }: any) => pathway_id),
    ["main:ge-visafree", "student:georgia-long-stay"],
  );
  const opened = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  let owner = result(opened, 201);
  const headers = {
    origin,
    cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
    "x-csrf-token": owner.csrf_token,
  };
  const session = `/api/v1/sessions/${owner.session_id}`;
  const detail = async (path: PathwayId, status = 200) =>
    result(
      await app.app.inject({ url: session + "/pathways/" + path, headers }),
      status,
    );
  const before = await detail("hk:ttps-a");
  assert.equal(before.provenance.release_id, original.release_id);
  const reg = {
    source_id: "immd-asmtp-english",
    title: "Admission Scheme for Mainland Talents and Professionals",
    publisher: "Immigration Department",
    url: "https://www.immd.gov.hk/eng/services/visas/ASMTP.html",
    scope: {
      authority: "government",
      jurisdiction: "HK",
      applicability: "mainland_chinese_residents",
    },
    pathway_ids: ["hk:asmtp"],
    rule_ids: [asmtpOfferRule],
  };
  const other = {
    ...reg,
    source_id: "th-dtv-private-fixture",
    title: "Destination Thailand Visa",
    url: "https://www.thaievisa.go.th/visa/dtv",
    publisher: "Private typing fixture",
    scope: {
      authority: "government",
      jurisdiction: "Thailand",
      applicability: "all_applicants",
    },
    pathway_ids: ["main:th-dtv"],
    rule_ids: ["main:th-dtv/req.fundsUSD"],
  };
  const register = async (payload: typeof reg) =>
    result(await operator.post("/sources/register", payload));
  const csrfFailure = await app.app.inject({
    method: "POST",
    url: prefix + "/sources/register",
    headers: { ...operator.headers, "x-csrf-token": "stale" },
    payload: reg,
  });
  assert.equal(csrfFailure.statusCode, 403);
  assert.equal(
    (
      await operator.post("/sources/register", {
        ...reg,
        rule_ids: other.rule_ids,
      })
    ).statusCode,
    422,
  );
  await register(reg);
  await register(other);
  const importText = async (source: typeof reg, text: string) =>
    result(
      await operator.post(`/sources/${source.source_id}/import`, {
        text,
        url: source.url,
        source_locator: "Private test database evidence fixture",
        kind: "real_current",
        language: "en",
      }),
    ).snapshot;
  const offer = "the applicant has a confirmed offer of employment";
  const audienceLine =
    "Chinese residents of the Mainland who possess the specified experience may apply to come to work under the ASMTP.";
  const offerLine =
    offer +
    " and is employed in a job relevant to their academic qualifications or work experience that cannot be readily taken up by the local work force; and";
  const snap = await importText(
    reg,
    [reg.title, audienceLine, offerLine].join("\n\n"),
  );
  const locate = (snapshot: any, excerpt: string) => ({
    snapshot_id: snapshot.snapshot_id,
    paragraph_id: snapshot.paragraphs.find((p: any) => p.text.includes(excerpt))
      .id,
    excerpt,
  });
  const makeTarget = (
    pathway_id: string,
    rule_id: string,
    locator: ReturnType<typeof locate>,
  ) => ({
    pathway_id,
    disposition: "add",
    reason:
      "Record a limited evidence-bound screening condition in the private fixture.",
    bindings: [{ rule_id, locators: [locator] }],
  });
  const asmtp = makeTarget("hk:asmtp", asmtpOfferRule, locate(snap, offer));
  const propose = async (
    targets: object[],
    key: string,
    parent = firstCatalogue.parent,
  ) =>
    result(
      await operator.post("/coverage/proposals", { parent, targets }, key),
    );
  const prepare = async (proposal: any) => {
    const body = await approve(operator, proposal);
    const validation = result(
      await operator.post(body.path + "/validate", body.body),
    );
    return { ...body, validation };
  };
  const rejected = await propose([asmtp], "coverage-to-reject");
  await operator.post(`/proposals/${rejected.proposal_id}/review-start`, {
    proposal_hash: rejected.proposal_hash,
  });
  assert.equal(
    result(
      await operator.post(`/proposals/${rejected.proposal_id}/decision`, {
        proposal_hash: rejected.proposal_hash,
        decision: "reject",
        reason: "Private negative reviewer scenario",
      }),
    ).decision,
    "reject",
  );
  assert.equal(
    (await catalogue()).parent.generation,
    firstCatalogue.parent.generation,
  );

  const draftWithWrongScope = await importText(
    reg,
    [
      reg.title,
      "Overseas applicants are outside the ordinary ASMTP route.",
      offerLine,
    ].join("\n\n"),
  );
  const wrongAudience = await propose(
    [
      makeTarget(
        "hk:asmtp",
        asmtpOfferRule,
        locate(draftWithWrongScope, offer),
      ),
    ],
    "coverage-wrong-audience",
  );
  assert.equal((await prepare(wrongAudience)).validation.status, "failed");
  assert.ok(
    wrongAudience.coverage.assessments[0].blockers.includes(
      "source_does_not_prove_modeled_assertion",
    ),
  );
  const altered = {
    ...asmtp,
    bindings: [
      {
        rule_id: asmtpOfferRule,
        locators: [
          { ...locate(snap, offer), excerpt: "An invented employment claim." },
        ],
      },
    ],
  };
  const fake = await propose([altered], "coverage-altered-quote");
  assert.ok(
    fake.coverage.assessments[0].blockers.includes(
      "excerpt_not_found_in_snapshot",
    ),
  );
  const demo = result(await operator.post("/samples/sg-age-threshold/import"));
  const synthetic = await propose(
    [
      makeTarget(
        "hk:asmtp",
        asmtpOfferRule,
        locate(demo.after, demo.after.paragraphs[0].text),
      ),
    ],
    "coverage-synthetic-proof",
  );
  assert.ok(
    synthetic.coverage.assessments[0].blockers.includes(
      "snapshot_missing_or_untrusted",
    ),
  );
  const mixed = await propose(
    [
      asmtp,
      {
        pathway_id: "student:nl-aupair",
        disposition: "requires_code_change",
        reason: "The native threshold is broader.",
        bindings: [],
      },
      {
        pathway_id: "hk:iang",
        disposition: "requires_code_change",
        reason: "The native graduation period is broader.",
        bindings: [],
      },
    ],
    "coverage-conflicting-models",
  );
  assert.ok(
    mixed.coverage.assessments[1].blockers.includes(
      "native_age_18_to_30_conflicts_with_reviewed_scope",
    ),
  );
  assert.ok(
    mixed.coverage.assessments[2].blockers.includes(
      "native_one_year_graduation_band_conflicts_with_reviewed_scope",
    ),
  );
  assert.equal((await prepare(mixed)).validation.status, "failed");

  const draft = await propose([asmtp], "coverage-hk-first-draft");
  assert.equal(
    (await propose([asmtp], "coverage-hk-first-draft")).proposal_id,
    draft.proposal_id,
  );
  const rival = await propose([asmtp], "coverage-hk-rival-draft");
  assert.equal(draft.coverage.assessments[0].blockers.length, 0);
  const ready = await prepare(draft);
  const alsoReady = await prepare(rival);
  assert.equal(ready.validation.status, "passed");
  assert.equal(alsoReady.validation.status, "passed");
  assert.equal(
    (
      await operator.post(
        ready.path + "/publish",
        { ...ready.body, passed: true },
        "coverage-spoof-validation",
      )
    ).statusCode,
    422,
  );
  const secondInstance = await restart();
  const outcomes = await Promise.all([
    operator.post(ready.path + "/publish", ready.body, "coverage-hk-publish"),
    operator.post(
      alsoReady.path + "/publish",
      alsoReady.body,
      "coverage-hk-publish-rival",
      secondInstance,
    ),
  ]);
  assert.deepEqual(
    outcomes.map(({ statusCode }) => statusCode).sort(),
    [200, 409],
  );
  const winner = outcomes[0].statusCode === 200 ? ready : alsoReady;
  const key =
    winner === ready ? "coverage-hk-publish" : "coverage-hk-publish-rival";
  assert.equal(
    result(await operator.post(winner.path + "/publish", winner.body, key))
      .replayed,
    true,
  );
  const secondCatalogue = await catalogue();
  assert.equal(
    secondCatalogue.pathways.filter(({ recommendable }: any) => recommendable)
      .length,
    3,
  );
  assert.equal(
    (await detail("hk:ttps-a")).provenance.release_id,
    original.release_id,
  );
  await detail("hk:asmtp", 409);

  const currencyWrong =
    "Applicants must show at least THB 14,000 in available funds.";
  const wrongFunds = await importText(
    other,
    [other.title, currencyWrong].join("\n\n"),
  );
  const weak = await propose(
    [
      makeTarget(
        "main:th-dtv",
        other.rule_ids[0],
        locate(wrongFunds, currencyWrong),
      ),
    ],
    "coverage-invalid-funds",
    secondCatalogue.parent,
  );
  assert.equal((await prepare(weak)).validation.status, "failed");
  const funds = "Applicants must show at least USD 14,000 in available funds.";
  const typed = await importText(other, [other.title, funds].join("\n\n"));
  const fundsTarget = makeTarget(
    "main:th-dtv",
    other.rule_ids[0],
    locate(typed, funds),
  );
  const staleSource = await propose(
    [fundsTarget],
    "coverage-stale-registry",
    secondCatalogue.parent,
  );
  const staleReady = await prepare(staleSource);
  assert.equal(staleReady.validation.status, "passed");
  await register({ ...other, title: "Amended private fixture scope record" });
  assert.equal(
    (
      await operator.post(
        staleReady.path + "/publish",
        staleReady.body,
        "coverage-stale-source-publish",
      )
    ).statusCode,
    409,
  );
  const currentFunds = await importText(
    other,
    [other.title, funds].join("\n\n"),
  );
  const third = await propose(
    [makeTarget("main:th-dtv", other.rule_ids[0], locate(currentFunds, funds))],
    "coverage-real-typed-draft",
    secondCatalogue.parent,
  );
  const typedReady = await prepare(third);
  assert.equal(typedReady.validation.status, "passed");
  const released = result(
    await operator.post(
      typedReady.path + "/publish",
      typedReady.body,
      "coverage-typed-publish",
    ),
  );
  assert.equal(released.generation, original.generation + 2);
  const fresh = await catalogue();
  assert.equal(
    fresh.pathways.filter(({ recommendable }: any) => recommendable).length,
    4,
  );
  assert.equal(result(await app.app.inject({ url: scenario })).ready, false);

  const ownerPatch = async (profile: object) =>
    (owner = result(
      await app.app.inject({
        method: "PATCH",
        url: session + "/profile",
        headers: { ...headers, "if-match": String(owner.revision) },
        payload: { profile },
      }),
    ));
  await ownerPatch({ hasOffer: { state: "known", value: true } });
  result(
    await app.app.inject({
      method: "POST",
      url: session + "/rules/latest",
      headers: { ...headers, "if-match": String(owner.revision) },
      payload: {},
    }),
  );
  assert.deepEqual(
    (await detail("hk:ttps-a")).evidence.reviewed_sources,
    before.evidence.reviewed_sources,
  );
  const scoped = (known: string) => ({ state: "known", value: known });
  await ownerPatch({
    nationality: { state: "known", value: ["CN"] },
    currentResidence: scoped("CN"),
  });
  assert.equal(
    (await detail("hk:asmtp")).result.condition_states[0].status,
    "unknown",
  );
  await ownerPatch({ hkHasOffer: scoped("yes") });
  const limited = await detail("hk:asmtp");
  assert.equal(limited.result.condition_states[0].status, "met");
  assert.equal(limited.result.match_status, "conditional");
  assert.ok(
    limited.result.unmodeled_conditions.some((note: string) =>
      note.includes("Mainland resident status"),
    ),
  );
  assert.equal(limited.evidence.reviewed_sources[0].url, reg.url);
  await ownerPatch({ currentResidence: scoped("SE") });
  assert.equal(
    (await detail("hk:asmtp")).result.condition_states[0].status,
    "unknown",
  );
  const restored = result(
    await operator.post(
      "/restore",
      {
        namespace: "genuine",
        release_id: original.release_id,
        expected_generation: released.generation,
        reason: "Isolated restore fixture",
      },
      "coverage-restore-original",
    ),
  );
  assert.equal(restored.release_id, original.release_id);
  assert.equal(
    (await catalogue()).pathways.filter(
      ({ recommendable }: any) => recommendable,
    ).length,
    2,
  );
});

test("reviewed Malta binds one current offer, preserves old pins and keeps Jobsplus independently unresolved or unmet", async (t) => {
  const { app } = await setup(t);
  const first = await publishPrivateHongKongSwedenFixture(app);
  const reviewer = await login(app);
  const source_id = "identita-malta-eligibility";
  const subject =
    "Third-country nationals who receive a job offer from a company registered and operating in Malta";
  const clause =
    subject +
    " are eligible to apply for a Single Permit that enables them to be employed in the job specified on the application. The employer must also be registered with Jobsplus.";
  const source = {
    source_id,
    title: "Single Permit: Who is eligible",
    publisher: "Identità",
    url: maltaEvidenceUrl,
    scope: {
      authority: "government",
      jurisdiction: "MT",
      applicability: "third_country_workers",
    },
    pathway_ids: [maltaPathwayId],
    rule_ids: [maltaOfferRule],
  };
  result(await reviewer.post("/sources/register", source));
  const capture = async (text: string) =>
    result(
      await reviewer.post(`/sources/${source_id}/import`, {
        text,
        kind: "real_current",
        url: source.url,
        language: "en",
        source_locator: "Private test fixture for official wording",
      }),
    ).snapshot;
  const parent = result(await reviewer.get("/coverage")).parent;
  const prepareProposal = async (
    snapshot: any,
    excerpt: string,
    key: string,
  ) => {
    const proposal = result(
      await reviewer.post(
        "/coverage/proposals",
        {
          parent,
          targets: [
            {
              pathway_id: maltaPathwayId,
              disposition: "add",
              reason:
                "One local employer offer, with separate self-reported Jobsplus registration",
              bindings: [
                {
                  rule_id: maltaOfferRule,
                  locators: [
                    {
                      snapshot_id: snapshot.snapshot_id,
                      paragraph_id: snapshot.paragraphs[0].id,
                      excerpt,
                    },
                  ],
                },
              ],
            },
          ],
        },
        key,
      ),
    );
    const review = await approve(reviewer, proposal);
    return {
      ...review,
      validation: result(
        await reviewer.post(review.path + "/validate", review.body),
      ),
    };
  };
  const otherCountry = clause.replace(
    "operating in Malta",
    "operating in France",
  );
  const bad = await prepareProposal(
    await capture(otherCountry),
    otherCountry,
    "malta-wrong-country-proof",
  );
  assert.equal(bad.validation.status, "failed");
  const partial = await prepareProposal(
    await capture(clause),
    subject,
    "malta-partial-proof",
  );
  assert.equal(partial.validation.status, "failed");
  const valid = await prepareProposal(
    await capture(clause),
    clause,
    "malta-complete-proof",
  );
  assert.equal(valid.validation.status, "passed");

  async function planner() {
    const opened = await app.app.inject({
      method: "POST",
      url: "/api/v1/sessions",
      headers: { origin },
      payload: { workflow: "user_agent" },
    });
    let owner = result(opened, 201);
    const headers = {
      origin,
      cookie: `${opened.cookies[0].name}=${opened.cookies[0].value}`,
      "x-csrf-token": owner.csrf_token,
    };
    const base = "/api/v1/sessions/" + owner.session_id;
    const withRevision = () => ({
      ...headers,
      "if-match": String(owner.revision),
    });
    const refresh = async () =>
      (owner = result(await app.app.inject({ url: base, headers })));
    return {
      base,
      headers,
      refresh,
      withRevision,
      owner: () => owner,
      async edit(profile: object, reset = false) {
        return (owner = result(
          await app.app.inject({
            method: "PATCH",
            url: base + "/profile",
            headers: withRevision(),
            payload: {
              profile,
              ...(reset ? { reset_employment_offer: true } : {}),
            },
          }),
        ));
      },
      async turn(message?: string, action?: string) {
        const accepted = result(
          await app.app.inject({
            method: "POST",
            url: base + "/turns",
            headers: { ...headers, "idempotency-key": crypto.randomUUID() },
            payload: {
              expected_profile_revision_id: owner.profile_revision_id,
              ...(message
                ? {
                    message,
                    scope: { modules: ["main"], pathway_ids: [maltaPathwayId] },
                  }
                : { action: action ?? "continue" }),
            },
          }),
          202,
        );
        for (let n = 0; n < 180; n++) {
          const current = result(
            await app.app.inject({ url: accepted.status_url, headers }),
          );
          if (current.state === "succeeded") return current;
          assert.ok(
            ["queued", "running"].includes(current.state),
            JSON.stringify(current.error),
          );
          await sleep(5);
        }
        assert.fail("Malta fixture turn did not finish");
      },
      async accept(fieldOrder?: string[]) {
        for (const field of fieldOrder ?? []) {
          const patch = (await refresh()).pending_patch;
          const candidate = patch.candidates.find(
            (item: any) => item.field === field,
          );
          assert.ok(candidate, field);
          owner = result(
            await app.app.inject({
              method: "POST",
              url: `${base}/profile/candidates/${patch.patch_id}/resolve`,
              headers: withRevision(),
              payload: {
                decisions: [
                  { candidate_id: candidate.candidate_id, action: "accept" },
                ],
              },
            }),
          );
        }
        const remaining = (await refresh()).pending_patch;
        if (remaining)
          owner = result(
            await app.app.inject({
              method: "POST",
              url: `${base}/profile/candidates/${remaining.patch_id}/resolve`,
              headers: withRevision(),
              payload: {
                decisions: remaining.candidates.map(
                  ({ candidate_id }: any) => ({
                    candidate_id,
                    action: "discard",
                  }),
                ),
              },
            }),
          );
        return owner;
      },
      detail: async (target: PathwayId = maltaPathwayId, status = 200) =>
        result(
          await app.app.inject({ url: `${base}/pathways/${target}`, headers }),
          status,
        ),
    };
  }
  const pinned = await planner();
  assert.equal(
    (await pinned.detail("main:se-work")).provenance.release_id,
    first.release_id,
  );
  const released = result(
    await reviewer.post(
      valid.path + "/publish",
      valid.body,
      "malta-private-publish",
    ),
  );
  assert.equal(
    result(
      await reviewer.post(
        valid.path + "/publish",
        valid.body,
        "malta-private-publish",
      ),
    ).replayed,
    true,
  );
  const stored = await app.store.rules.pinned("genuine", released.release_id);
  const parsed = JSON.parse(stored!.body);
  assert.equal(parsed.pathway_contracts[0].kind, maltaOfferContract);
  assert.equal(parsed.coverage.length, 190);
  assert.equal(
    parsed.coverage.filter(({ status }: any) => status === "recommendable")
      .length,
    3,
  );
  await pinned.detail(maltaPathwayId, 409);
  assert.equal(
    (await pinned.detail("main:se-work")).provenance.release_id,
    first.release_id,
  );

  const owner = await planner();
  const known = (value: string | boolean) => ({ state: "known", value });
  const statuses = async () =>
    (await owner.detail()).result.condition_states.map(
      ({ rule_id, status }: any) => [rule_id, status],
    );
  await owner.edit({
    hasOffer: known(true),
    nationality: { state: "known", value: ["CN"] },
    currentResidence: known("MT"),
  });
  assert.deepEqual(await statuses(), [
    [maltaOfferRule, "unknown"],
    [maltaJobsplusRule, "unknown"],
  ]);
  const france = await owner.turn("I received a job offer to work in France.");
  assert.equal(france.result.kind, "needs_confirmation");
  assert.equal(
    france.result.pending_patch.candidates.find(
      ({ field }: any) => field === "employmentOfferJurisdiction",
    ).proposed.value,
    "FR",
  );
  await owner.accept(["employmentOfferJurisdiction"]);
  assert.equal((await owner.detail()).result.match_status, "unmet");

  const english = await owner.turn(
    "I received a job offer to work in Malta from a company registered and operating in Malta. I am applying as a third-country worker under Malta's Single Permit.",
  );
  assert.equal(english.result.kind, "needs_confirmation");
  assert.equal(
    (await owner.refresh()).profile.employmentOfferJurisdiction.value,
    "FR",
  );
  assert.deepEqual(await statuses(), [
    [maltaOfferRule, "unknown"],
    [maltaJobsplusRule, "unknown"],
  ]);
  await owner.accept([
    "employmentOfferFromLocalCompany",
    "employmentOfferJurisdiction",
    "maltaSinglePermitApplicantCategory",
  ]);
  assert.deepEqual(await statuses(), [
    [maltaOfferRule, "met"],
    [maltaJobsplusRule, "unknown"],
  ]);
  const englishFollowup = await owner.turn();
  assert.equal(englishFollowup.result.kind, "follow_up");
  assert.match(englishFollowup.result.questions[0].question, /Jobsplus/);
  for (const [reply, expected] of [
    [
      "I am not sure whether my Maltese employer is registered with Jobsplus.",
      undefined,
    ],
    ["My Malta employer is registered with Jobsplus.", true],
    ["My Maltese employer is not registered with Jobsplus.", false],
  ] as const) {
    const turn = await owner.turn(reply);
    const candidate = turn.result.pending_patch?.candidates.find(
      ({ field }: any) => field === "maltaEmployerJobsplusRegistered",
    );
    assert.equal(candidate?.proposed.value, expected);
    if (expected !== undefined) {
      assert.equal(turn.result.kind, "needs_confirmation");
      await owner.accept(["maltaEmployerJobsplusRegistered"]);
      assert.deepEqual(await statuses(), [
        [maltaOfferRule, "met"],
        [maltaJobsplusRule, expected ? "met" : "unmet"],
      ]);
    } else
      assert.equal(
        (await owner.refresh()).profile.maltaEmployerJobsplusRegistered,
        undefined,
      );
  }
  const chinese = await owner.turn("我的马耳他雇主已在 Jobsplus 登记。");
  assert.equal(chinese.result.kind, "needs_confirmation");
  await owner.accept(["maltaEmployerJobsplusRegistered"]);
  assert.deepEqual(await statuses(), [
    [maltaOfferRule, "met"],
    [maltaJobsplusRule, "met"],
  ]);
  const screened = await owner.turn();
  assert.equal(screened.result.results[0].pathway_id, maltaPathwayId);
  assert.equal(screened.result.results[0].match_status, "conditional");
  const selfReport = screened.result.results[0].unmodeled_conditions.find(
    (note: string) => note.includes("Jobsplus answers are self-reported"),
  );
  assert.ok(
    selfReport?.includes("other permit requirements remain unverified"),
  );
  assert.ok(
    (await owner.detail()).result.unmodeled_conditions.includes(selfReport),
  );
  const comparison = result(
    await app.app.inject({
      method: "POST",
      url: owner.base + "/comparisons",
      headers: {
        ...owner.withRevision(),
        "idempotency-key": "malta-swedish-comparison",
      },
      payload: {
        profile_revision_id: owner.owner().profile_revision_id,
        pathway_ids: [maltaPathwayId, "main:se-work"],
        dimensions: ["other"],
      },
    }),
    201,
  );
  assert.equal(comparison.provenance.release_id, released.release_id);
  assert.match(JSON.stringify(comparison), /contract\.jobsplus_registration/);
  assert.ok(
    comparison.columns
      .find(({ pathway_id }: any) => pathway_id === maltaPathwayId)
      .unmodeled_conditions.includes(selfReport),
  );
  assert.deepEqual(
    (await owner.detail()).evidence.reviewed_sources.map(({ url }: any) => url),
    [maltaEvidenceUrl],
  );

  const replacement = await owner.turn(
    "我换了一家马耳他公司，收到一份在马耳他工作的录用。雇主是否在马耳他注册经营我还不清楚。",
  );
  assert.equal(replacement.result.kind, "needs_confirmation");
  assert.equal(replacement.result.pending_patch.offer_context_reset, "pending");
  assert.equal(
    (await owner.refresh()).profile.maltaEmployerJobsplusRegistered.value,
    true,
  );
  await owner.accept(["employmentOfferJurisdiction"]);
  assert.equal(
    (await owner.refresh()).profile.employmentOfferJurisdiction.value,
    "MT",
  );
  assert.equal(
    owner.owner().profile.employmentOfferFromLocalCompany,
    undefined,
  );
  assert.equal(
    owner.owner().profile.maltaEmployerJobsplusRegistered,
    undefined,
  );
  const chineseFollowup = await owner.turn();
  assert.equal(chineseFollowup.result.kind, "follow_up");
  assert.match(
    chineseFollowup.result.questions[0].question,
    /马耳他.*注册.*经营/,
  );

  await owner.edit({
    employmentOfferFromLocalCompany: known(true),
    maltaEmployerJobsplusRegistered: known(false),
  });
  assert.deepEqual(await statuses(), [
    [maltaOfferRule, "met"],
    [maltaJobsplusRule, "unmet"],
  ]);
  assert.equal((await owner.detail()).result.match_status, "unmet");
  await owner.edit({
    maltaSinglePermitApplicantCategory: known("eu_eea_swiss"),
  });
  assert.equal((await owner.detail()).result.match_status, "not_applicable");
  await owner.edit({ employmentOfferJurisdiction: known("MT") }, true);
  assert.equal(
    owner.owner().profile.employmentOfferFromLocalCompany,
    undefined,
  );
  assert.equal(
    owner.owner().profile.maltaEmployerJobsplusRegistered,
    undefined,
  );
  await owner.edit({
    maltaSinglePermitApplicantCategory: { state: "declined" },
  });
  assert.equal(
    (await owner.detail()).result.match_status,
    "insufficient_information",
  );
  assert.equal(
    (await owner.detail("main:se-work")).provenance.release_id,
    released.release_id,
  );
});

test("Malta current-message evidence separates wishes, employer location and multiple offers", () => {
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferJurisdiction",
      "MT",
      "I am looking for an offer to work in Malta.",
    ),
    false,
  );
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferJurisdiction",
      "MT",
      "I received an offer from a company registered in Malta.",
    ),
    false,
  );
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferFromLocalCompany",
      true,
      "I received an offer to work in Malta, but I am not sure if the company is registered or operating there.",
    ),
    false,
  );
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferFromLocalCompany",
      false,
      "I received a job offer to work in Malta but the company is not registered in Malta.",
    ),
    true,
  );
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferFromLocalCompany",
      true,
      "我收到一份在馬耳他工作的錄用，雇主已在馬耳他註冊並實際經營",
    ),
    true,
  );
  assert.equal(
    maltaFieldGrounded(
      "employmentOfferFromLocalCompany",
      true,
      "我收到一份在马耳他工作的录用，雇主并非在马耳他注册并实际经营",
    ),
    false,
  );
  const phrase = "I received a job offer to work in Malta";
  const message = phrase + ". I received another job offer to work in France.";
  const [unresolved] = groundMaltaCandidates(
    message,
    [
      {
        field: "employmentOfferJurisdiction",
        proposed: { state: "known", value: "MT" },
        span: { start: 0, end: phrase.length, text: phrase },
        reason: "normalized",
      },
    ],
    true,
  );
  assert.deepEqual(unresolved.proposed, { state: "unknown" });
});

test("Jobsplus reads only an explicit registration statement for the same Malta employer", () => {
  const field = "maltaEmployerJobsplusRegistered";
  const positive = "My Malta employer is registered with Jobsplus.";
  for (const phrase of [
    positive,
    "My Maltese company has been registered with Jobsplus.",
    "My employer is registered with Jobsplus.",
  ]) {
    assert.equal(maltaFieldGrounded(field, true, phrase), true);
    assert.equal(maltaFieldGrounded(field, false, phrase), false);
  }
  for (const phrase of [
    "My Malta employer is not registered with Jobsplus.",
    "My Maltese employer hasn't registered with Jobsplus.",
  ]) {
    assert.equal(maltaFieldGrounded(field, false, phrase), true);
    assert.equal(maltaFieldGrounded(field, true, phrase), false);
  }
  for (const phrase of [
    "My Malta employer is registered with Jobsplus?",
    "I don't know if my Maltese employer is registered with Jobsplus.",
    "My French employer is registered with Jobsplus.",
    "My Malta employer and my Swedish employer are registered with Jobsplus.",
  ]) {
    assert.equal(maltaFieldGrounded(field, true, phrase), false);
    assert.equal(maltaFieldGrounded(field, false, phrase), false);
    assert.ok(
      !mockMaltaCandidates(phrase).some(
        (candidate) => candidate.field === field,
      ),
    );
  }
  assert.equal(
    offerReplacementSpan("I have a new Maltese employer.")?.text,
    "a new Maltese employer",
  );
  const offered = mockMaltaCandidates(positive).find(
    (candidate) => candidate.field === field,
  );
  assert.ok(offered);
  const [unresolved] = groundMaltaCandidates(
    positive + " I have two employment offers.",
    [offered],
    true,
  );
  assert.deepEqual(unresolved.proposed, { state: "unknown" });
});

test("reviewed Sweden evaluates only an explicitly confirmed signed employment agreement for Sweden", async (t) => {
  const { app } = await setup(t);
  await publishPrivateHongKongSwedenFixture(app);

  const opened = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  let owner = result(opened, 201);
  const headers = {
    origin,
    cookie: opened.cookies[0].name + "=" + opened.cookies[0].value,
    "x-csrf-token": owner.csrf_token,
  };
  const base = "/api/v1/sessions/" + owner.session_id;
  const requirement = "main:se-work/req.jobOffer";
  for (const [swedishAgreement, status] of [
    [undefined, "unknown"],
    [{ state: "declined" }, "unknown"],
    [{ state: "known", value: false }, "unmet"],
    [{ state: "known", value: true }, "met"],
  ] as const) {
    owner = result(
      await app.app.inject({
        method: "PATCH",
        url: base + "/profile",
        headers: { ...headers, "if-match": String(owner.revision) },
        payload: {
          profile: {
            ...courseProfiles.target,
            hasOffer: { state: "known", value: true },
            ...(swedishAgreement
              ? { swedenSignedEmploymentAgreement: swedishAgreement }
              : {}),
          },
        },
      }),
    );
    const detail = result(
      await app.app.inject({ url: base + "/pathways/main:se-work", headers }),
    );
    const condition = detail.result.condition_states.find(
      ({ rule_id }: { rule_id: string }) => rule_id === requirement,
    );
    assert.deepEqual(condition.fields, ["swedenSignedEmploymentAgreement"]);
    assert.equal(condition.status, status);
    assert.equal(
      detail.evidence.rules[0].fields[0],
      "swedenSignedEmploymentAgreement",
    );
    assert.ok(
      detail.result.unmodeled_conditions.some((note: string) =>
        note.includes("salary, insurance"),
      ),
    );
    assert.equal(
      detail.evidence.reviewed_sources[0].url,
      sourceById("se-work-official").url,
    );
  }
  const [unreviewed] = evaluateBaselinePathways(
    { modules: ["main"], pathway_ids: ["main:se-work"] },
    { hasOffer: { state: "known", value: true } },
  ).results;
  assert.equal(unreviewed.condition_states[0].status, "met");
  assert.deepEqual(unreviewed.condition_states[0].fields, ["hasOffer"]);
});

test("Chinese turns retain exact evidence, switch real candidate questions, and screen both reviewed paths in a private test-only database", async (t) => {
  const firstText = "🙂我28歲，想去香港工作。";
  const switchText = "计划有变，我想去瑞典工作。";
  const income = "我申请前一年的应税就业收入为260万港元";
  const agreement = "我与雇主已共同签署在瑞典工作的劳动合同";
  const finalText = `我考虑香港和瑞典。${income}。${agreement}。`;
  const realText = "我有三年软件开发经验，希望比较香港和瑞典的工作路径";
  const unsignedReplies = ["。", ".", "！", "；"].map(
    (ending) => "关于瑞典工作，我和雇主双方尚未签署雇佣合同" + ending,
  );
  const proposals = new Map<
    string,
    [string, string, unknown, [number, number]?][]
  >([
    [
      firstText,
      [
        ["age", "28歲", 28, [2, 5]],
        ["destinationPreferences", "想去香港工作", ["中国香港"]],
      ],
    ],
    [switchText, [["destinationPreferences", "想去瑞典工作", ["瑞典"]]]],
    [
      finalText,
      [
        ["destinationPreferences", "我考虑香港和瑞典", ["中国香港", "瑞典"]],
        ["hkIncome", "260万港元", "over250"],
        ["swedenSignedEmploymentAgreement", "共同签署", true],
      ],
    ],
    [
      realText,
      [
        ["workExp", "三年软件开发经验", 3, [2, 12]],
        ["occupation", "软件开发", "软件开发", [4, 8]],
        ["skills", "软件开发", ["tech"], [4, 8]],
        [
          "destinationPreferences",
          "香港和瑞典",
          ["中国香港", "瑞典"],
          [13, 19],
        ],
      ],
    ],
  ]);
  for (const text of unsignedReplies) {
    proposals.set(text, [["swedenSignedEmploymentAgreement", text, false]]);
  }
  const provider = new (class extends ControlledPolicyMock {
    override async generate(request: ProviderRequest) {
      const completion = await super.generate(request);
      if (request.phase !== "user_agent_extract") return completion;
      const text = request.messages.find(
        (message) => message.role === "user",
      )!.content!;
      assert.deepEqual(
        request.messages
          .filter((message) => message.role === "user")
          .map(({ content }) => content),
        [text],
      );
      assert.match(
        request.messages[0].content!,
        /Hong Kong and HK map to 中国香港/,
      );
      const instruction = JSON.parse(request.messages.at(-1)?.content ?? "{}");
      assert.equal(instruction.conversation_language, "zh");
      const call = completion.message.tool_calls?.[0];
      assert.ok(call);
      call.function.arguments = JSON.stringify({
        changes: (proposals.get(text) ?? []).map(
          ([field, excerpt, value, reportedOffsets]) => {
            const exactStart = text.indexOf(excerpt);
            assert.ok(exactStart >= 0);
            const [start, end] = reportedOffsets ?? [
              exactStart,
              exactStart + excerpt.length,
            ];
            return {
              field,
              proposed: { state: "known", value },
              reason: "normalized",
              span: { start, end, text: excerpt },
            };
          },
        ),
      });
      return completion;
    }
  })();
  const { app } = await setup(t, provider);
  await publishPrivateHongKongSwedenFixture(app);
  const published = result(
    await app.app.inject({ url: "/api/v1/releases/active" }),
  );
  const created = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  let owner = result(created, 201);
  const headers = {
    origin,
    cookie: `${created.cookies[0].name}=${created.cookies[0].value}`,
    "x-csrf-token": owner.csrf_token,
  };
  const base = "/api/v1/sessions/" + owner.session_id;
  const refresh = async () =>
    (owner = result(await app.app.inject({ url: base, headers })));
  const turn = async (input: object) => {
    const accepted = result(
      await app.app.inject({
        method: "POST",
        url: base + "/turns",
        headers: { ...headers, "idempotency-key": crypto.randomUUID() },
        payload: {
          expected_profile_revision_id: owner.profile_revision_id,
          ...input,
        },
      }),
      202,
    );
    for (let attempt = 0; attempt < 300; attempt++) {
      const completed = result(
        await app.app.inject({ url: accepted.status_url, headers }),
      );
      if (completed.state === "succeeded") return completed;
      assert.ok(
        ["queued", "running"].includes(completed.state),
        JSON.stringify(completed.error),
      );
      await sleep(10);
    }
    throw new Error("Synthetic turn did not finish");
  };
  const confirm = async (pending: any) => {
    owner = result(
      await app.app.inject({
        method: "POST",
        url: `${base}/profile/candidates/${pending.patch_id}/resolve`,
        headers: { ...headers, "if-match": String(owner.revision) },
        payload: {
          decisions: pending.candidates.map(({ candidate_id }: any) => ({
            candidate_id,
            action: "accept",
          })),
        },
      }),
    );
  };

  const first = await turn({ message: firstText });
  assert.equal(first.result.kind, "needs_confirmation");
  assert.equal((await refresh()).profile.age, undefined);
  assert.deepEqual(first.result.pending_patch.candidates[0].span, {
    start: 3,
    end: 6,
    text: "28歲",
  });
  await confirm(first.result.pending_patch);
  assert.equal(owner.profile.age.value, 28);
  assert.deepEqual(owner.profile.destinationPreferences.value, ["中国香港"]);
  const hk = await turn({ action: "continue" });
  assert.deepEqual(
    hk.result.questions.map(({ field }: any) => field),
    ["hkIncome"],
  );
  assert.match(
    hk.result.questions[0].question,
    /香港高才通 A 类前一年的应税就业或经营收入/,
  );

  const numeric = await turn({ message: "2600000" });
  assert.equal(numeric.result.kind, "insufficient_information");
  assert.match(numeric.result.display_message, /所选路径/);
  assert.equal((await refresh()).profile.hkIncome, undefined);
  assert.equal(owner.conversation.questions.length, 1);

  const switched = await turn({ message: switchText });
  assert.equal(switched.result.pending_patch.candidates[0].conflict, true);
  assert.deepEqual((await refresh()).profile.destinationPreferences.value, [
    "中国香港",
  ]);
  await confirm(switched.result.pending_patch);
  const se = await turn({ action: "continue" });
  assert.deepEqual(
    se.result.questions.map(({ field }: any) => field),
    ["swedenSignedEmploymentAgreement"],
  );
  assert.match(
    se.result.questions[0].question,
    /您和雇主是否都已签署在瑞典工作的雇佣合同/,
  );

  owner = result(
    await app.app.inject({
      method: "PATCH",
      url: base + "/profile",
      headers: { ...headers, "if-match": String(owner.revision) },
      payload: {
        profile: { swedenSignedEmploymentAgreement: { state: "declined" } },
      },
    }),
  );
  const declined = await turn({ action: "continue" });
  assert.equal(declined.result.kind, "insufficient_information");
  assert.equal((await refresh()).conversation.questions.length, 2);

  const qualified = await turn({ message: finalText });
  assert.equal(
    (await refresh()).profile.swedenSignedEmploymentAgreement.state,
    "declined",
  );
  assert.deepEqual(
    qualified.result.pending_patch.candidates
      .slice(1)
      .map(({ span }: any) => span.text),
    [income, agreement],
  );
  await confirm(qualified.result.pending_patch);
  const screened = await turn({ action: "continue" });
  assert.equal(screened.result.provenance.release_id, published.release_id);
  assert.equal(screened.result.provenance.release_hash, published.release_hash);
  assert.deepEqual(
    screened.result.results.map(({ pathway_id }: any) => pathway_id).sort(),
    ["hk:ttps-a", "main:se-work"],
  );
  for (const row of screened.result.results) {
    assert.ok(row.condition_states.some(({ status }: any) => status === "met"));
    assert.ok(
      row.source_references.some(({ url }: any) => url?.startsWith("https://")),
    );
  }
  const compared = result(
    await app.app.inject({
      method: "POST",
      url: base + "/comparisons",
      headers: {
        ...headers,
        "if-match": String(owner.revision),
        "idempotency-key": crypto.randomUUID(),
      },
      payload: {
        profile_revision_id: owner.profile_revision_id,
        source_turn_ids: [screened.turn_id],
        pathway_ids: ["hk:ttps-a", "main:se-work"],
      },
    }),
    201,
  );
  assert.equal(compared.provenance.release_hash, published.release_hash);
  assert.equal(compared.columns.length, 2);

  const extracted = await turn({ message: realText });
  assert.equal(extracted.result.kind, "needs_confirmation");
  const pending = extracted.result.pending_patch;
  assert.deepEqual(
    pending.candidates.map(({ field, span }: any) => [field, span]),
    [
      ["workExp", { start: 2, end: 10, text: "三年软件开发经验" }],
      ["occupation", { start: 4, end: 8, text: "软件开发" }],
      ["skills", { start: 4, end: 8, text: "软件开发" }],
      ["destinationPreferences", { start: 15, end: 20, text: "香港和瑞典" }],
    ],
  );
  assert.equal((await refresh()).profile.workExp, undefined);
  await confirm(pending);
  assert.deepEqual(owner.profile.workExp, { state: "known", value: 3 });
  assert.deepEqual(owner.profile.occupation, {
    state: "known",
    value: "软件开发",
  });
  assert.deepEqual(owner.profile.skills, { state: "known", value: ["tech"] });
  assert.deepEqual(owner.profile.destinationPreferences.value, [
    "中国香港",
    "瑞典",
  ]);
  assert.equal(owner.profile.swedenSignedEmploymentAgreement.value, true);
  for (const text of unsignedReplies) {
    const unsigned = await turn({ message: text });
    assert.equal(unsigned.result.kind, "needs_confirmation");
    const patch = unsigned.result.pending_patch;
    assert.deepEqual(patch.candidates[0].span, {
      start: 0,
      end: text.length,
      text,
    });
    assert.deepEqual(patch.candidates[0].proposed, {
      state: "known",
      value: false,
    });
    await confirm(patch);
    assert.equal(owner.profile.swedenSignedEmploymentAgreement.value, false);
  }
});

test("Chinese scoped evidence rejects ambiguous currency and unsupported HK or Sweden assertions", () => {
  const check = (field: string, value: unknown, text: string) =>
    groundProfileEvidence(text, [
      {
        field,
        proposed: { state: "known", value },
        span: { start: 0, end: text.length, text },
      },
    ]);
  check("hkIncome", "over250", "我申請前一年的應課稅就業收入是250萬港幣");
  check("hkIncome", "over250", "申请前一年的受雇应课税收入合计260万港元");
  check(
    "swedenSignedEmploymentAgreement",
    false,
    "我和雇主双方尚未签署在瑞典工作的劳动合同",
  );
  check(
    "funds",
    {
      currency: "EUR",
      amount: { min: 20_000, max: 30_000 },
      period: "available",
    },
    "我可动用的资金是2万至3万欧元",
  );
  for (const text of [
    "我有260万港元储蓄",
    "申请前一年我有260万港元投资收入",
    "我在申请前一年的月薪是260万港元",
    "去年我的应税就业收入是260万港元",
    "申请前一年的应税就业收入为260万元",
    "申请前一年的应税就业收入是240万港元",
  ]) {
    assert.throws(() => check("hkIncome", "over250", text), {
      code: "VALIDATION_ERROR",
    });
  }
  for (const text of [
    "我拿到瑞典的工作录用通知",
    "瑞典雇主给了我 offer，但我和雇主还没签合同",
    "我和雇主只有我签了在瑞典工作的合同",
    "德国的雇主和我已共同签署在德国工作的合同",
    "我和雇主可能都已签署在瑞典工作的合同",
    "我与雇主在瑞典共同签署了德国工作合同",
    "我和雇主双方尚未签署在瑞典工作的劳动合同",
  ]) {
    assert.throws(() => check("swedenSignedEmploymentAgreement", true, text), {
      code: "VALIDATION_ERROR",
    });
  }
  assert.throws(
    () =>
      check(
        "funds",
        { currency: "USD", amount: 30_000, period: "available" },
        "我的资金大约是3万元",
      ),
    { code: "VALIDATION_ERROR" },
  );
  const user = (text: string) => ({ role: "user", text });
  const smallTurns = [user("想找工作"), user("What next?")];
  assert.equal(conversationLanguage(smallTurns), "en");
  smallTurns.push(user("还有呢？"));
  assert.equal(conversationLanguage(smallTurns), "zh");
  assert.equal(conversationLanguage([...smallTurns, user("USD 12000")]), "zh");
  assert.equal(conversationLanguage([...smallTurns, user("Why?")]), "en");
  assert.equal(
    conversationLanguage([user("请用中文回答"), user("What next?")]),
    "zh",
  );
  assert.equal(
    conversationLanguage([user("Please reply in Chinese."), user("123")]),
    "zh",
  );
  assert.equal(
    conversationLanguage([
      user("想去香港工作"),
      user("Please reply in English."),
      user("123"),
    ]),
    "en",
  );
  assert.equal(
    conversationLanguage([
      user("I want to work in Sweden."),
      { role: "assistant", text: "请用中文回答" },
      user("123"),
    ]),
    "en",
  );
});

test("quote repair requires an exact occurrence and does not infer context from an unrelated clause", () => {
  const reason = "normalized";
  const age = {
    field: "age",
    proposed: { state: "known" as const, value: 28 },
    span: { start: 0, end: 3, text: "28歲" },
    reason,
  };
  const repeated = "🙂我28歲，妹妹也28歲。";
  assert.throws(() => groundProfileEvidence(repeated, [age]), {
    code: "VALIDATION_ERROR",
  });
  const anchored = { ...age, span: { ...age.span, start: 3, end: 6 } };
  assert.deepEqual(groundProfileEvidence(repeated, [anchored]), [anchored]);
  const sweden = "关于瑞典工作，我和雇主双方尚未签署雇佣合同";
  for (const text of ["双方尚未签署雇佣合同", "尚未签署"]) {
    const [grounded] = groundProfileEvidence(`${sweden}。`, [
      {
        field: "swedenSignedEmploymentAgreement",
        proposed: { state: "known", value: false },
        span: { start: 0, end: 1, text },
      },
    ]);
    assert.deepEqual(grounded.span, {
      start: 0,
      end: sweden.length,
      text: sweden,
    });
  }
  for (const text of ["28岁", "\ud83d"]) {
    assert.throws(
      () =>
        groundProfileEvidence(repeated, [
          { ...age, span: { ...age.span, text } },
        ]),
      { code: "VALIDATION_ERROR" },
    );
  }
  const reject = (
    message: string,
    field: string,
    text: string,
    value: unknown,
  ) =>
    assert.throws(
      () =>
        groundProfileEvidence(message, [
          {
            field,
            proposed: { state: "known", value },
            span: { start: 0, end: 1, text },
          },
        ]),
      { code: "VALIDATION_ERROR" },
    );
  reject("去年我有260萬港幣存款。", "hkIncome", "260萬港幣", "over250");
  reject(
    "2024年开始准备，申请前一年的受雇应课税收入合计260万港元。",
    "hkIncome",
    "2024",
    "over250",
  );
  reject(
    "申请前一年的受雇应课税收入是240万港元，260万港元是存款。",
    "hkIncome",
    "260万港元",
    "over250",
  );
  reject(
    "我和雇主還沒簽署在瑞典工作的合同。",
    "swedenSignedEmploymentAgreement",
    "簽署",
    true,
  );
  reject(
    "我和雇主共同簽署在德國工作的合同。另有瑞典工作機會。",
    "swedenSignedEmploymentAgreement",
    "簽署",
    true,
  );
  reject(
    "我與雇主共同簽署德國合同，在瑞典工作的是我妹妹。",
    "swedenSignedEmploymentAgreement",
    "共同簽署",
    true,
  );
  reject(
    "关于瑞典工作，我和德国雇主双方尚未签署雇佣合同。",
    "swedenSignedEmploymentAgreement",
    "尚未签署",
    false,
  );
});

test("published public User Agent spends its reserved budget without needing local smoke flags", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "huarun-public-provider-fixture-"));
  const now = Date.now();
  const config = loadConfig({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    DATA_MODE: "published_only",
    LLM_PROVIDER: "deepseek",
    LLM_API_KEY: "synthetic-key-for-injected-transport-only",
    LIVE_SMOKE_ENABLED: "false",
    LIVE_API_USER_APPROVED: "false",
    LIVE_INPUT_PRICE_PER_MILLION: "1",
    LIVE_OUTPUT_PRICE_PER_MILLION: "1",
    LIVE_PRICING_VERSION: "public-test-pricing",
    DATABASE_URL: pathToFileURL(join(dir, "private.sqlite")).href,
    DATABASE_NAMESPACE: "public-test-only",
    REVIEWER_PASSWORD_VERIFIER: verify,
    REVIEWER_SESSION_SIGNING_SECRET:
      "synthetic-test-signing-secret-for-public-test",
    PUBLIC_LIVE_ENABLED: "true",
    PUBLIC_LIVE_BUDGET_ID: "public-test-budget",
    PUBLIC_LIVE_BUDGET_AMOUNT: "1",
    PUBLIC_LIVE_BUDGET_CURRENCY: "CNY",
    PUBLIC_LIVE_WINDOW_START: new Date(now - 1000).toISOString(),
    PUBLIC_LIVE_WINDOW_END: new Date(now + 60000).toISOString(),
    PUBLIC_LIVE_MAX_ATTEMPTS: "5",
    PUBLIC_LIVE_OWNER_MAX_ATTEMPTS: "3",
  });
  assert.equal(config.liveApproved, false);
  let app: Instance | undefined;
  t.after(async () => {
    await app?.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const paidAttempts = () =>
    app!.store.db
      .prepare("SELECT attempts FROM live_budget WHERE id=?")
      .get("public:public-test-budget");
  const calls: string[] = [];
  const provider = new DeepSeekProvider(config, async (url, init) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    const sent = JSON.parse(String(init?.body));
    assert.equal(sent.publicBudgetReservation, undefined);
    const name = sent.tool_choice?.function?.name;
    calls.push(name ?? "final");
    assert.equal((await paidAttempts())?.attempts, calls.length);
    const instruction = JSON.parse(sent.messages.at(-1).content);
    const payload =
      name === "update_user_profile" ? { changes: [] } : instruction.scope;
    return Response.json({
      choices: [
        {
          finish_reason: name ? "tool_calls" : "stop",
          message: name
            ? {
                role: "assistant",
                tool_calls: [
                  {
                    id: `test-tool-${calls.length}`,
                    type: "function",
                    function: { name, arguments: JSON.stringify(payload) },
                  },
                ],
              }
            : {
                role: "assistant",
                content: JSON.stringify({
                  run_id: instruction.run_id,
                  highlight_pathway_ids: instruction.pathway_ids,
                }),
              },
        },
      ],
    });
  });
  for (const phase of [
    "user_agent_extract",
    "tool_turn",
    "policy_analysis",
  ] as const)
    await assert.rejects(
      provider.generate({
        phase,
        messages: [],
        signal: AbortSignal.timeout(1000),
      }),
      { code: "PROVIDER_NOT_CONFIGURED" },
    );
  assert.deepEqual(calls, []);
  app = await createApp(config, provider);
  await publishPrivateHongKongSwedenFixture(app);
  const release = result(
    await app.app.inject({ url: "/api/v1/releases/active" }),
  );
  const created = await app.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  let owner = result(created, 201);
  const headers = {
    origin,
    cookie: `${created.cookies[0].name}=${created.cookies[0].value}`,
    "x-csrf-token": owner.csrf_token,
  };
  const base = "/api/v1/sessions/" + owner.session_id;
  owner = result(
    await app.app.inject({
      method: "PATCH",
      url: base + "/profile",
      headers: { ...headers, "if-match": String(owner.revision) },
      payload: {
        profile: {
          hkIncome: { state: "known", value: "over250" },
          swedenSignedEmploymentAgreement: { state: "known", value: true },
        },
      },
    }),
  );
  const run = async () => {
    const accepted = result(
      await app!.app.inject({
        method: "POST",
        url: base + "/turns",
        headers: { ...headers, "idempotency-key": crypto.randomUUID() },
        payload: {
          message: "请比较香港和瑞典的工作路径。",
          expected_profile_revision_id: owner.profile_revision_id,
          scope: {
            modules: ["hk", "main"],
            pathway_ids: ["hk:ttps-a", "main:se-work"],
          },
        },
      }),
      202,
    );
    for (let n = 0; n < 8; n++) {
      const step = await app!.app.inject({
        method: "POST",
        url: `${accepted.status_url}/advance`,
        headers,
        payload: {},
      });
      assert.ok([200, 202].includes(step.statusCode), step.body);
      const current = result(
        await app!.app.inject({ url: accepted.status_url, headers }),
      );
      if (!["queued", "running"].includes(current.state)) return current;
    }
    throw new Error("Public test turn did not finish");
  };
  const screened = await run();
  assert.equal(screened.state, "succeeded", JSON.stringify(screened.error));
  assert.equal(screened.result.provenance.release_hash, release.release_hash);
  assert.deepEqual(
    screened.result.results.map(({ pathway_id }: any) => pathway_id).sort(),
    ["hk:ttps-a", "main:se-work"],
  );
  assert.deepEqual(calls, ["update_user_profile", "match_pathways", "final"]);

  const exhausted = await run();
  assert.equal(exhausted.state, "failed");
  assert.equal(exhausted.error.code, "BUDGET_EXCEEDED");
  assert.equal((await paidAttempts())?.attempts, 3);
  assert.equal(calls.length, 3);
});

test("the Policy prompt supplies an exact response envelope and preserves strict evidence and date checks", async (t) => {
  for (const [scenario, code] of [
    ["grounded", null],
    ["missing_flag", "LLM_INVALID_OUTPUT"],
    ["invented_date", "LLM_INVALID_OUTPUT"],
    ["partial_quote", "LLM_INVALID_OUTPUT"],
    ["unrelated_sentence_in_quote", "LLM_INVALID_OUTPUT"],
    ["wrong_paragraph", "LLM_INVALID_OUTPUT"],
  ] as const) {
    await t.test(scenario, async (sub) => {
      class ModelStyleResponse extends ControlledPolicyMock {
        override async generate(request: ProviderRequest) {
          if (request.phase !== "policy_analysis")
            return super.generate(request);
          const input = JSON.parse(request.messages.at(-1)?.content ?? "{}");
          const prompt = request.messages[0]?.content ?? "";
          assert.match(
            prompt,
            /Copy response_template as the complete top-level JSON object/,
          );
          assert.match(prompt, /Copy its id into paragraph_id/);
          assert.match(prompt, /set both flags false/);
          assert.match(
            prompt,
            /Missing date metadata alone does not invalidate/,
          );
          assert.match(
            prompt,
            /Quote exactly one complete affirmative sentence/,
          );
          const template = input.response_template;
          assert.equal(template.sample_id, input.sample_id);
          assert.equal(template.source_id, input.source_id);
          assert.equal(template.diff_id, input.diff_id);
          assert.equal(template.published_at, null);
          assert.equal(template.effective_on, null);
          const paragraph = input.excerpts.find(({ text }: { text: string }) =>
            text.includes("18 to 30 inclusive"),
          );
          const rule = input.rules.find(({ rule_id }: { rule_id: string }) =>
            rule_id.endsWith("/req.age"),
          );
          assert.equal(rule.unit, "years");
          const quote = paragraph.text.split(".")[0] + ".";
          const proposal = {
            ...template,
            materiality: "substantive",
            summary:
              "The simulated eligibility range increases its upper bound.",
            changes: [
              {
                rule_id: rule.rule_id,
                before: rule.before,
                after: [18, 30],
                evidence: [
                  {
                    snapshot_id: input.after_snapshot_id,
                    paragraph_id:
                      scenario === "wrong_paragraph"
                        ? "p-fabricated"
                        : paragraph.id,
                    excerpt:
                      scenario === "partial_quote"
                        ? quote.split(": ")[1]
                        : scenario === "unrelated_sentence_in_quote"
                          ? paragraph.text
                          : quote,
                  },
                ],
              },
            ],
            effective_on:
              scenario === "invented_date"
                ? "2025-01-02"
                : template.effective_on,
            mapping_incomplete: false,
            requires_code_change: false,
          };
          if (scenario === "missing_flag") delete proposal.requires_code_change;
          return {
            finishReason: "stop",
            usage: {
              prompt_tokens: 1100,
              completion_tokens: 193,
              total_tokens: 1293,
            },
            message: {
              role: "assistant",
              content: JSON.stringify(proposal, null, 2),
            },
          };
        }
      }
      const { app } = await setup(sub, new ModelStyleResponse());
      const reviewer = await login(app);
      result(
        await reviewer.post(
          "/demo/reset",
          {
            expected_generation: 0,
            reason: "Initialize offline course proof",
          },
          "offline-shape-fixture",
        ),
      );
      const pair = result(
        await reviewer.post("/samples/sg-age-threshold/import"),
      );
      const response = await reviewer.post(
        `/diffs/${pair.diff.diff_id}/analyze`,
        {},
        "offline-policy-response-shape",
      );
      if (code) {
        assert.equal(response.statusCode, 502);
        assert.equal(response.json().error.code, code);
      } else {
        const { proposal } = result(response);
        assert.equal(proposal.draft.effective_on, null);
        assert.equal(proposal.draft.published_at, null);
        assert.deepEqual(proposal.draft.changes[0].after, [18, 30]);
        assert.equal(
          proposal.draft.changes[0].evidence[0].snapshot_id,
          pair.after.snapshot_id,
        );
        assert.equal(
          proposal.provider.prompt_version,
          "policy-evidence-review-3",
        );
      }
    });
  }
});

test("source repairs group the same missing document and preserve distinct queries and redirect targets", () => {
  const observation = {
    url: "https://example.test/old?id=1",
    final_url: "https://example.test/moved",
    observed_at: "2026-12-05T04:10:09Z",
    http_status: 404,
    pathway_ids: ["main:nz-whv"],
  };
  const { tasks } = sourceRepairQueue([
    observation,
    {
      ...observation,
      url: observation.url + "#section",
      pathway_ids: ["main:nz-whv", "student:nz-whv"],
    },
    { ...observation, url: "https://example.test/old?id=2" },
    ...[0, 200, 403, 410, 429, 503].map((http_status) => ({
      ...observation,
      http_status,
      url: "https://example.test/" + http_status,
    })),
  ]);
  assert.equal(tasks.length, 2);
  assert.notEqual(tasks[0].task_id, tasks[1].task_id);
  assert.equal(tasks[0].status, "pending");
  assert.equal(tasks[0].http_status, 404);
  assert.equal(tasks[0].final_url, observation.final_url);
  assert.deepEqual(
    tasks[0].pathways.map((path) => path.pathway_id),
    ["main:nz-whv", "student:nz-whv"],
  );
  assert(tasks[0].pathways.every(({ title }) => title));
});

test("source repairs require reviewer sign-in, correspond to the recorded audit and persist across instances", async (t) => {
  const { app, provider, restart } = await setup(t);
  const route = "/source-repairs";
  const anonymous = await app.app.inject({ url: prefix + route });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.headers["cache-control"], "no-store");
  const reviewer = await login(app);
  const state = result(await reviewer.get("/state"));
  const response = await reviewer.get(route);
  assert.equal(response.headers["cache-control"], "no-store");
  const queue = result(response) as ReturnType<typeof sourceRepairQueue>;
  assert.equal(queue.namespace, "genuine");
  const documents = new Map<string, Set<string>>();
  const original = quarantine as Array<{
    url: string;
    final_url: string;
    observed_at: string;
    http_status: number;
    pathway_ids: string[];
  }>;
  const key = (url: string) => new URL(url).href.split("#")[0];
  for (const item of original) {
    assert.equal(item.http_status, 404);
    assert.ok(Number.isFinite(Date.parse(item.observed_at)));
    assert.equal(new URL(item.url).protocol, "https:");
    assert.equal(new URL(item.final_url).protocol, "https:");
    const paths = documents.get(key(item.url)) ?? new Set();
    for (const id of item.pathway_ids) paths.add(id);
    documents.set(key(item.url), paths);
  }
  assert.equal(queue.tasks.length, documents.size);
  assert.equal(new Set(queue.tasks.map((t) => t.task_id)).size, documents.size);
  for (const item of queue.tasks) {
    assert.equal(item.status, "pending");
    assert.equal(item.http_status, 404);
    assert(item.pathways.length);
    assert.deepEqual(
      new Set(item.pathways.map((p) => p.pathway_id)),
      documents.get(key(item.url)),
    );
    assert.ok(
      original.some(
        (audit) =>
          key(audit.url) === key(item.url) &&
          audit.final_url === item.final_url &&
          audit.observed_at === item.observed_at,
      ),
    );
    for (const path of item.pathways) {
      assert(path.title && path.destination);
      if (path.candidate) {
        assert.equal(new URL(path.candidate.url).protocol, "https:");
        assert(!documents.has(key(path.candidate.url)));
      }
    }
  }
  const other = await restart();
  assert.deepEqual(result(await reviewer.get(route, other)), queue);
  assert.deepEqual(result(await reviewer.get("/state")), state);
  assert.equal(provider.policyCalls, 0);
  result(await reviewer.post("/logout"));
  assert.equal((await reviewer.get(route, other)).statusCode, 401);
});
