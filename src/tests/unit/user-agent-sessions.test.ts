import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { createApp } from "../../server/app.js";
import {
  UserAgentSessions,
  USER_AGENT_SESSION_LIFETIME_MS,
  type CandidateProposal,
  type UserAgentContext,
} from "../../server/storage/user-agent-sessions.js";
import { Store } from "../../server/storage/store.js";
import { assertUserAgentProfile } from "../../shared/user-agent-profile.js";
import { fixture } from "../fixtures/http.js";

const origin = "http://127.0.0.1:3100";
const known = <T>(value: T) => ({ state: "known" as const, value });

async function useUserAgent(t: TestContext) {
  const foundation = await fixture();
  const response = await foundation.app.inject({
    method: "POST",
    url: "/api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  assert.equal(response.statusCode, 201);
  const initial = response.json().data;
  const cookie = response.cookies[0].name + "=" + response.cookies[0].value;
  const headers = { origin, cookie, "x-csrf-token": initial.csrf_token };
  const path = "/api/v1/sessions/" + initial.session_id;
  const ownerSession = (await foundation.store.session(initial.session_id))!;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await foundation.app.close();
  };
  t.after(async () => {
    await close();
    rmSync(foundation.dir, { recursive: true, force: true });
  });

  async function send(
    text: string,
    revision = initial.profile_revision_id,
    key = crypto.randomUUID(),
  ) {
    const response = await foundation.app.inject({
      method: "POST",
      url: path + "/messages",
      headers: { ...headers, "idempotency-key": key },
      payload: { message: text, expected_profile_revision_id: revision },
    });
    const data = response.json().data;
    const context: UserAgentContext = {
      owner: ownerSession.owner,
      messageId: data?.message_id,
      profileRevisionId: revision,
      sessionId: initial.session_id,
    };
    return { response, data, context };
  }

  return { ...foundation, close, initial, headers, ownerSession, path, send };
}

function candidate(
  field: CandidateProposal["field"],
  proposed: CandidateProposal["proposed"],
  message: string,
  text: string,
): CandidateProposal {
  const start = message.indexOf(text);
  assert.notEqual(start, -1);
  return {
    field,
    proposed,
    reason: "literal",
    span: { start, end: start + text.length, text },
  };
}

test("migration 2 preserves existing sessions and immutable profile rows", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "huarun-ua-migration-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(join(dir, "app.db"));
  db.exec(`
    CREATE TABLE migrations(version INTEGER PRIMARY KEY);
    INSERT INTO migrations VALUES(1);
    CREATE TABLE sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,csrf TEXT NOT NULL,revision INTEGER NOT NULL,profile_id TEXT NOT NULL,profile TEXT NOT NULL);
    CREATE TABLE profiles(id TEXT PRIMARY KEY,session_id TEXT REFERENCES sessions(id),revision INTEGER NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL);
  `);
  const body = JSON.stringify({
    funds: known(0),
    hasOffer: known(false),
    yearsSinceGrad: known(null),
  });
  db.prepare(
    "INSERT INTO sessions VALUES('legacy','owner','csrf',1,'profile',?)",
  ).run(body);
  db.prepare("INSERT INTO profiles VALUES('profile','legacy',1,?,0)").run(body);
  db.close();

  const store = await Store.open(dir);
  const legacy = (await store.session("legacy"))!;
  assert.equal(legacy.workflow, "foundation");
  assert.deepEqual(legacy.profile, JSON.parse(body));
  assert.deepEqual(
    (
      await store.updateProfile(legacy, {
        ...legacy.profile,
        english: known(0),
      })
    ).profile,
    {
      ...JSON.parse(body),
      english: known(0),
    },
  );
  assert.equal(
    (
      await store.db
        .prepare("SELECT body FROM profiles WHERE id='profile'")
        .get()
    )?.body,
    body,
  );
  store.close();

  const reopened = await Store.open(dir);
  assert.equal(
    (
      await reopened.db
        .prepare("SELECT version FROM migrations WHERE version=2")
        .get()
    )?.version,
    2,
  );
  assert.equal((await reopened.session("legacy"))?.revision, 2);
  await assert.rejects(
    () => new UserAgentSessions(reopened).view(legacy),
    /NOT_FOUND/,
  );
  reopened.close();
});

test("extended fields preserve native zero, false, current study, currency and unconverted ranges", () => {
  assert.doesNotThrow(() =>
    assertUserAgentProfile({
      age: known({ min: 25, max: 29 }),
      workExp: known({ min: 2, max: 5 }),
      yearsSinceGrad: known(null),
      graduation: known({ status: "studying", date: "2027-06" }),
      nationality: known(["CN"]),
      currentResidence: known("HK"),
      hasOffer: known(false),
      funds: known({
        amount: { min: 0, max: 120000 },
        currency: "CNY",
        period: "available",
      }),
      studentTuition: known("zero"),
      studentOffer: known("school"),
      hkWorkExp: known("over3"),
      hkHasOffer: known("no"),
      languageQualifications: known([
        { language: "en", test: "TOEFL_IBT", scale: "1_to_6", score: 5.5 },
        { language: "en", test: "TOEFL_IBT", scale: "0_to_120", score: 105 },
      ]),
    }),
  );
  for (const profile of [
    { age: known({ min: 30, max: 22 }) },
    { funds: known({ amount: 0, currency: "CNY" }) },
    { funds: known({ amount: 1, currency: "XXX", period: "annual" }) },
    { graduation: known({ status: "graduated", date: "2024-02-31" }) },
    { graduation: known({ status: "graduated", date: "2099" }) },
    { nationality: known([]) },
    { hasOffer: { state: "declined", value: false } },
    {
      languageQualifications: known([
        { language: "en", test: "TOEFL_IBT", score: 5 },
      ]),
    },
    {
      languageQualifications: known([
        { language: "en", test: "TOEFL_IBT", scale: "1_to_6", score: 105 },
      ]),
    },
    { full_name: known("Synthetic name") },
  ])
    assert.throws(() => assertUserAgentProfile(profile), /VALIDATION_ERROR/);
});

test("new session routes are owner scoped, no-store, CSRF protected and opt-in", async (t) => {
  const f = await useUserAgent(t);
  const { app, path, headers } = f;
  const owner = await app.inject({
    url: path,
    headers: { cookie: headers.cookie },
  });
  assert.equal(owner.headers["cache-control"], "no-store");
  assert.equal(owner.headers.etag, "0");
  assert.equal(owner.json().data.workflow, "user_agent");
  assert.equal(owner.json().data.csrf_token, f.initial.csrf_token);

  const unauthorized = await app.inject({ url: path });
  assert.equal(unauthorized.statusCode, 401);
  assert.equal(unauthorized.json().error.code, "UNAUTHORIZED");
  assert.equal(unauthorized.headers["cache-control"], "no-store");
  assert.equal(
    (await app.inject({ url: path, headers: { cookie: f.cookie } })).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        url: "/api/v1/sessions/" + f.session.session_id,
        headers: { cookie: f.cookie },
      })
    ).statusCode,
    404,
  );

  const profile = await app.inject({ url: path + "/profile", headers });
  assert.equal(
    profile.json().data.profile_revision_id,
    f.initial.profile_revision_id,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: path + "/profile",
        headers: {
          ...headers,
          origin: "http://invalid.local",
          "if-match": "0",
        },
        payload: { profile: { age: known(25) } },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: path + "/profile",
        headers: { origin, cookie: headers.cookie, "if-match": "0" },
        payload: { profile: { age: known(25) } },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: path + "/profile",
        headers,
        payload: { profile: { age: known(25) } },
      })
    ).statusCode,
    428,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: path + "/profile",
        headers: { ...headers, "if-match": "1" },
        payload: { profile: { age: known(25) } },
      })
    ).statusCode,
    412,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: path + "/profile",
        headers: { ...headers, "if-match": "0" },
        payload: { profile: { age: known(25) }, pending_patch: {} },
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: path + "/profile/candidates",
        headers,
        payload: {},
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: path + "/turns",
        headers,
        payload: {},
      })
    ).json().error.code,
    "VALIDATION_ERROR",
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/sessions",
        headers,
        payload: { workflow: "fake" },
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (await f.save({ age: known({ min: 25, max: 29 }) })).statusCode,
    422,
  );
  assert.equal((await f.save({ age: known(25) })).statusCode, 200);
});

test("candidate confirmation is per field, refresh safe, revision checked and separate from screening", async (t) => {
  const f = await useUserAgent(t);
  const { app, path, headers, userAgentSessions } = f;
  const message =
    "🧭 I am 27, studied engineering, and might have a student visa.";
  const { response, context } = await f.send(message);
  assert.equal(response.statusCode, 201);
  const age = candidate("age", known(27), message, "27");
  const fieldOfStudy = candidate(
    "fieldOfStudy",
    known("engineering"),
    message,
    "engineering",
  );
  const visaStatus = {
    ...candidate(
      "visaStatus",
      { state: "unknown" },
      message,
      "might have a student visa",
    ),
    reason: "needs_clarification" as const,
  };
  await assert.rejects(
    async () =>
      await userAgentSessions.proposePatch(context, [
        { ...age, span: { ...age.span, text: "23" } },
      ]),
    /VALIDATION_ERROR/,
  );
  await assert.rejects(
    async () =>
      await userAgentSessions.proposePatch(context, [
        { ...age, proposed: known("27") },
      ]),
    /VALIDATION_ERROR/,
  );
  await assert.rejects(
    async () => await userAgentSessions.proposePatch(context, [age, age]),
    /VALIDATION_ERROR/,
  );
  await assert.rejects(
    async () =>
      await userAgentSessions.proposePatch({ ...context, owner: "another" }, [
        age,
      ]),
    /NOT_FOUND/,
  );

  const pending = await userAgentSessions.proposePatch(context, [
    age,
    fieldOfStudy,
    visaStatus,
  ]);
  assert.deepEqual(await userAgentSessions.screeningProfile(context), {});
  assert.deepEqual(
    await userAgentSessions.proposePatch(context, [
      age,
      fieldOfStudy,
      visaStatus,
    ]),
    pending,
  );
  const refreshed = await app.inject({ url: path, headers });
  assert.equal(refreshed.json().data.conversation.messages[0].text, message);
  assert.deepEqual(refreshed.json().data.pending_patch, pending);

  const resolve = (decisions: unknown[], revision?: string) =>
    app.inject({
      method: "POST",
      url: path + "/profile/candidates/" + pending.patch_id + "/resolve",
      headers:
        revision === undefined ? headers : { ...headers, "if-match": revision },
      payload: { decisions },
    });
  const [ageId, fieldId, visaId] = pending.candidates.map(
    (entry) => entry.candidate_id,
  );
  assert.equal(
    (await resolve([{ candidate_id: ageId, action: "accept" }])).statusCode,
    428,
  );
  assert.equal(
    (await resolve([{ candidate_id: ageId, action: "accept" }], "1"))
      .statusCode,
    412,
  );
  const first = await resolve([{ candidate_id: ageId, action: "accept" }], "0");
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json().data.profile, { age: known(27) });
  assert.equal(first.json().data.pending_patch.candidates.length, 2);
  assert.equal(first.json().data.profile_provenance.age.span.text, "27");
  await assert.rejects(
    async () => await userAgentSessions.screeningProfile(context),
    /STALE_PROFILE/,
  );

  const second = await resolve(
    [
      {
        candidate_id: fieldId,
        action: "edit",
        field_value: known("mechanical engineering"),
      },
      { candidate_id: visaId, action: "discard" },
    ],
    "1",
  );
  assert.equal(second.statusCode, 200);
  const next = second.json().data;
  assert.equal(next.pending_patch, null);
  assert.equal(next.revision, 2);
  assert.deepEqual(next.profile, {
    age: known(27),
    fieldOfStudy: known("mechanical engineering"),
  });
  assert.equal(next.profile_provenance.fieldOfStudy.source, "candidate_edit");
  assert.equal(
    (
      await f.store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_profile_provenance")
        .get()
    )?.count,
    3,
  );

  await f.close();
  const reopened = await createApp(f.config, f.provider);
  t.after(() => reopened.app.close());
  const persisted = await reopened.app.inject({ url: path, headers });
  assert.deepEqual(persisted.json().data.profile, next.profile);
  assert.equal(persisted.json().data.conversation.messages[0].text, message);
});

test("idempotent messages and new turns do not allow older proposals or conflicting values to overwrite saved fields", async (t) => {
  const f = await useUserAgent(t);
  const { app, path, headers, userAgentSessions } = f;
  const edited = await app.inject({
    method: "PATCH",
    url: path + "/profile",
    headers: { ...headers, "if-match": "0" },
    payload: { profile: { age: known(31) } },
  });
  const revision = edited.json().data.profile_revision_id;
  const message = "I am 28.";
  const first = await f.send(message, revision, "synthetic-message");
  const duplicate = await f.send(message, revision, "synthetic-message");
  assert.equal(duplicate.response.statusCode, 200);
  assert.equal(first.data.message_id, duplicate.data.message_id);
  assert.equal(duplicate.data.session.conversation.messages.length, 1);
  assert.equal(
    (await f.send("Changed", revision, "synthetic-message")).response
      .statusCode,
    409,
  );
  assert.equal(
    (await f.send("Old", f.initial.profile_revision_id)).response.json().error
      .code,
    "STALE_PROFILE",
  );
  const age = candidate("age", known(28), message, "28");
  const patch = await userAgentSessions.proposePatch(first.context, [age]);
  assert.equal(patch.candidates[0].conflict, true);
  assert.deepEqual(
    (await userAgentSessions.screeningProfile(first.context)).age,
    known(31),
  );

  const next = await f.send("Consider paths", revision);
  assert.equal(next.data.session.pending_patch, null);
  await assert.rejects(
    async () => await userAgentSessions.proposePatch(first.context, [age]),
    /STALE_MESSAGE/,
  );
});

test("follow-up history survives refresh and linked older runs stay stale after a revision", async (t) => {
  const f = await useUserAgent(t);
  const { app, path, headers, store, userAgentSessions } = f;
  const first = await f.send("Explore a pathway.");
  await userAgentSessions.recordProgress(first.context, {
    reply: "Can you estimate your funding?",
    questions: [{ field: "funds", question: "Can you estimate your funding?" }],
    unresolved: true,
  });
  await assert.rejects(
    async () =>
      await userAgentSessions.recordProgress(first.context, {
        questions: [],
        unresolved: true,
      }),
    /MESSAGE_ALREADY_PROCESSED/,
  );
  const second = await f.send("Please continue.");
  await assert.rejects(
    async () =>
      await userAgentSessions.recordProgress(second.context, {
        questions: [{ field: "funds", question: "What is your funding?" }],
        unresolved: true,
      }),
    /QUESTION_NOT_ELIGIBLE/,
  );
  await userAgentSessions.recordProgress(second.context, {
    questions: [],
    unresolved: true,
  });
  const third = await f.send("Still unsure.");
  const progress = await userAgentSessions.recordProgress(third.context, {
    questions: [],
    unresolved: true,
  });
  assert.equal(progress.conversation.show_conditional_option, true);

  const run = await store.createTurn(f.ownerSession, "synthetic-original-run");
  await userAgentSessions.linkRun(third.context, run.id);
  const edit = await app.inject({
    method: "PATCH",
    url: path + "/profile",
    headers: { ...headers, "if-match": "0" },
    payload: { profile: { funds: { state: "declined" } } },
  });
  const next = edit.json().data;
  assert.equal(next.current_run_id, null);
  assert.equal(next.runs[0].stale, true);
  assert.equal(next.recalculation_required, true);
  assert.equal(next.conversation.refusals[0].field, "funds");
  await store.finish(run.id, "succeeded", { fixture: "late" }, null);
  await assert.rejects(
    async () => await userAgentSessions.linkRun(third.context, run.id),
    /STALE_PROFILE/,
  );
  const historical = await app.inject({
    url: path + "/turns/" + run.id,
    headers,
  });
  assert.equal(historical.json().data.stale, true);

  const refreshed = await app.inject({ url: path, headers });
  assert.equal(refreshed.json().data.conversation.questions.length, 1);
  assert.equal(refreshed.json().data.current_run_id, null);
  const fourth = await f.send(
    "Show conditional results.",
    next.profile_revision_id,
  );
  await assert.rejects(
    async () =>
      await userAgentSessions.recordProgress(fourth.context, {
        questions: [{ field: "funds", question: "What is your funding?" }],
        unresolved: true,
      }),
    /QUESTION_NOT_ELIGIBLE/,
  );
  const replacement = await store.createTurn(
    (await store.session(f.initial.session_id))!,
    "synthetic-new-run",
  );
  assert.equal(
    (await userAgentSessions.linkRun(fourth.context, replacement.id))
      .recalculation_required,
    true,
  );
  await store.finish(replacement.id, "succeeded", { fixture: "current" }, null);
  const ready = await app.inject({ url: path, headers });
  assert.equal(ready.json().data.current_run_id, replacement.id);
  assert.equal(ready.json().data.recalculation_required, false);
});

test("owner clear removes revisions, history, candidates, and run metadata and rejects late writes", async (t) => {
  const f = await useUserAgent(t);
  const { app, path, headers, store, userAgentSessions } = f;
  const message = "I am 27.";
  const { context } = await f.send(message);
  await userAgentSessions.proposePatch(context, [
    candidate("age", known(27), message, "27"),
  ]);
  const turn = await store.createTurn(f.ownerSession, "synthetic-clear-run");
  await userAgentSessions.linkRun(context, turn.id);
  await store.invocation(turn.id, { invocation_id: "existing" });
  await store.tool(turn.id, { tool_call_id: "existing" });
  await store.saveIdem(f.ownerSession.owner, path, "same-key", "hash", turn.id);
  await store.budgetInit("unrelated-budget", 1, "CNY", "synthetic");

  assert.equal(
    (await app.inject({ method: "DELETE", url: path, headers })).statusCode,
    428,
  );
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: path,
        headers: { ...headers, "if-match": "2" },
      })
    ).statusCode,
    412,
  );
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: path,
        headers: { ...headers, "x-csrf-token": "bad", "if-match": "0" },
      })
    ).statusCode,
    403,
  );
  const clear = await app.inject({
    method: "DELETE",
    url: path,
    headers: { ...headers, "if-match": "0" },
  });
  assert.equal(clear.statusCode, 204);
  assert.equal(clear.headers["cache-control"], "no-store");
  assert.equal((await app.inject({ url: path, headers })).statusCode, 404);
  assert.equal(
    (await app.inject({ url: path + "/turns/" + turn.id, headers })).statusCode,
    404,
  );
  await assert.rejects(
    async () => await userAgentSessions.screeningProfile(context),
    /NOT_FOUND/,
  );
  await assert.rejects(
    async () =>
      await userAgentSessions.proposePatch(context, [
        candidate("age", known(27), message, "27"),
      ]),
    /NOT_FOUND/,
  );
  await assert.rejects(
    async () => await userAgentSessions.linkRun(context, turn.id),
    /NOT_FOUND/,
  );
  await store.finish(turn.id, "succeeded", { fixture: "late" }, null);
  await store.invocation(turn.id, { invocation_id: "late" });
  await store.tool(turn.id, { tool_call_id: "late" });
  await store.saveIdem(
    f.ownerSession.owner,
    path,
    "same-key",
    "late-hash",
    turn.id,
  );
  assert.deepEqual(await store.trace(turn.id), { invocations: [], tools: [] });
  assert.equal(await store.turn(turn.id), undefined);
  assert.equal(
    (
      await store.db
        .prepare("SELECT COUNT(*) AS count FROM user_agent_profile_provenance")
        .get()
    )?.count,
    0,
  );
  assert.equal(
    (await store.db.prepare("SELECT COUNT(*) AS count FROM idempotency").get())
      ?.count,
    0,
  );
  assert.equal(
    (await store.db.prepare("SELECT COUNT(*) AS count FROM live_budget").get())
      ?.count,
    1,
  );
  assert.equal(
    (await store.session(f.session.session_id))?.workflow,
    "foundation",
  );
});

test("session expiry uses a fixed 24 hours and the retirement pass removes expired records", async (t) => {
  const f = await useUserAgent(t);
  const { store } = f;
  let now = Date.parse("2026-12-01T10:00:00Z");
  const sessions = new UserAgentSessions(store, () => now);
  const short = await sessions.create("expiry-owner");
  const owner = { id: short.session_id, owner: "expiry-owner" };
  assert.equal(
    Date.parse(short.expires_at),
    now + USER_AGENT_SESSION_LIFETIME_MS,
  );
  now += USER_AGENT_SESSION_LIFETIME_MS - 1;
  assert.equal((await sessions.view(owner)).session_id, short.session_id);
  now++;
  await assert.rejects(async () => await sessions.view(owner), /NOT_FOUND/);
  assert.equal(await sessions.purgeExpired(), 1);
  assert.equal(await store.session(short.session_id), undefined);
});
