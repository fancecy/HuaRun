import { pathToFileURL } from "node:url";
import { SqlDatabase } from "./sql.js";
import { hostingMigration } from "./hosting-schema.js";
import { RulePackages } from "./rule-packages.js";
import { policyMigration } from "./policy-schema.js";
import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { AppError, type Profile } from "../../shared/types.js";
import { ExperimentEvents, experimentMigration } from "./experiment-events.js";
import type { UserAgentProviderPhase } from "../llm/provider.js";
import type { UserAgentTool } from "../agents/user-agent-tools.js";
export const STORAGE_MIGRATION_VERSION = 6;
export const id = () => randomUUID();
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export type Session = {
  id: string;
  owner: string;
  csrf: string;
  revision: number;
  profileId: string;
  profile: Profile;
  workflow: "foundation" | "user_agent";
};
export type Turn = {
  id: string;
  sessionId: string;
  profileId: string;
  state: string;
  stage: string;
  result: any;
  error: any;
  createdAt: number;
  requestId: string;
  stale: boolean;
};
export class Store {
  readonly db: SqlDatabase;
  readonly experiments: ExperimentEvents;
  readonly rules: RulePackages;

  private constructor(db: SqlDatabase) {
    this.db = db;
    this.experiments = new ExperimentEvents(db);
    this.rules = new RulePackages(db);
  }

  static async open(
    dir: string,
    database?: { url: string; authToken?: string; namespace: string },
  ) {
    if (!database) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const remote = database && !database.url.startsWith("file:");
    const { createClient } = remote
      ? await import("@libsql/client/web")
      : await import("@libsql/client");
    const url =
      database?.url ??
      pathToFileURL(path.join(path.resolve(dir), "app.db")).href;
    const client = createClient({
      url,
      ...(!remote ? { timeout: 1000 } : {}),
      ...(database?.authToken ? { authToken: database.authToken } : {}),
    });
    const store = new Store(new SqlDatabase(client, remote ? undefined : url));
    try {
      await store.migrate(database?.namespace ?? "local");
      return store;
    } catch (error) {
      store.close();
      throw error;
    }
  }

  private async migrate(namespace: string) {
    await this.transaction(async () => {
      await this.db.exec(`
 CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY);INSERT OR IGNORE INTO migrations VALUES(1);
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,csrf TEXT NOT NULL,revision INTEGER NOT NULL,profile_id TEXT NOT NULL,profile TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,session_id TEXT REFERENCES sessions(id),revision INTEGER NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS turns(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id),profile_id TEXT NOT NULL,state TEXT NOT NULL,stage TEXT NOT NULL,result TEXT,error TEXT,created_at INTEGER NOT NULL,request_id TEXT NOT NULL,stale INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS idempotency(owner TEXT,route TEXT,key_hash TEXT,body_hash TEXT,turn_id TEXT REFERENCES turns(id),expires_at INTEGER,PRIMARY KEY(owner,route,key_hash));
 CREATE TABLE IF NOT EXISTS invocations(id TEXT PRIMARY KEY,turn_id TEXT REFERENCES turns(id),body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tool_traces(id TEXT PRIMARY KEY,turn_id TEXT REFERENCES turns(id),body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS live_budget(id TEXT PRIMARY KEY,attempts INTEGER NOT NULL,reserved REAL NOT NULL,amount REAL NOT NULL,currency TEXT NOT NULL,pricing_version TEXT NOT NULL);
 `);
    });
    await this.transaction(async () => {
      if (
        await this.db
          .prepare("SELECT version FROM migrations WHERE version=2")
          .get()
      )
        return;
      await this.db.exec(`
        CREATE TABLE user_agent_sessions (
          session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
          expires_at INTEGER NOT NULL,
          body TEXT NOT NULL
        );
        CREATE INDEX user_agent_session_expiry ON user_agent_sessions(expires_at);
        CREATE TABLE user_agent_profile_provenance (
          profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
          body TEXT NOT NULL
        );
        INSERT INTO migrations VALUES(2);
      `);
    });
    await this.transaction(async () => {
      if (
        await this.db
          .prepare("SELECT version FROM migrations WHERE version=3")
          .get()
      )
        return;
      await this.db.exec(`
        CREATE TABLE user_agent_rule_pins (
          session_id TEXT PRIMARY KEY REFERENCES user_agent_sessions(session_id) ON DELETE CASCADE,
          body TEXT NOT NULL
        );
        CREATE TABLE user_agent_comparisons (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES user_agent_sessions(session_id) ON DELETE CASCADE,
          profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
          key_hash TEXT NOT NULL,
          request_hash TEXT NOT NULL,
          body TEXT NOT NULL,
          UNIQUE(session_id, key_hash)
        );
        INSERT INTO migrations VALUES(3);
      `);
    });
    await this.transaction(async () => {
      if (
        !(await this.db
          .prepare("SELECT version FROM migrations WHERE version=4")
          .get())
      )
        await this.db.exec(experimentMigration);
    });
    await this.transaction(async () => {
      if (
        !(await this.db
          .prepare("SELECT version FROM migrations WHERE version=5")
          .get())
      )
        await this.db.exec(hostingMigration);
      await this.db
        .prepare("INSERT OR IGNORE INTO storage_identity VALUES(1,?)")
        .run(namespace);
      const identity = await this.db
        .prepare("SELECT namespace FROM storage_identity WHERE singleton=1")
        .get();
      if (identity?.namespace !== namespace)
        throw new Error("DATABASE_NAMESPACE_MISMATCH");
      const interrupted = (await this.db
        .prepare(
          `
        UPDATE turns SET state='failed',stage='interrupted',error=?
        WHERE state IN ('queued','running')
          AND NOT EXISTS(SELECT 1 FROM workflow_jobs WHERE workflow_jobs.id=turns.id) RETURNING id
      `,
        )
        .all(
          JSON.stringify({
            code: "RUN_INTERRUPTED",
            message: "The server restarted before this run completed.",
            retryable: false,
            details: {},
          }),
        )) as { id: string }[];
      for (const turn of interrupted)
        await this.experiments.finishedRun(
          turn.id,
          "failed",
          "RUN_INTERRUPTED",
          0,
        );
    });
    await this.transaction(async () => {
      if (
        !(await this.db
          .prepare("SELECT version FROM migrations WHERE version=6")
          .get())
      )
        await this.db.exec(policyMigration);
    });
  }
  transaction<T>(work: () => T | Promise<T>, mode: "read" | "write" = "write") {
    return this.db.transaction(work, mode);
  }

  async createSession(
    owner: string,
    initializeUserAgent?: (session: Session) => void | Promise<void>,
    now = Date.now(),
  ) {
    return await this.transaction(async () => {
      const session: Session = {
        id: id(),
        owner,
        csrf: id(),
        revision: 0,
        profileId: id(),
        profile: {},
        workflow: initializeUserAgent ? "user_agent" : "foundation",
      };
      await this.db
        .prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)")
        .run(
          session.id,
          session.owner,
          session.csrf,
          session.revision,
          session.profileId,
          "{}",
        );
      await this.db
        .prepare("INSERT INTO profiles VALUES(?,?,?,?,?)")
        .run(session.profileId, session.id, 0, "{}", now);
      await initializeUserAgent?.(session);
      return session;
    });
  }

  async session(sid: string): Promise<Session | undefined> {
    const row = (await this.db
      .prepare(
        `SELECT sessions.*, user_agent_sessions.session_id AS user_agent_id
        FROM sessions LEFT JOIN user_agent_sessions ON user_agent_sessions.session_id = sessions.id
        WHERE sessions.id=?`,
      )
      .get(sid)) as
      | {
          id: string;
          owner: string;
          csrf: string;
          revision: number;
          profile_id: string;
          profile: string;
          user_agent_id: string | null;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      owner: row.owner,
      csrf: row.csrf,
      revision: row.revision,
      profileId: row.profile_id,
      profile: JSON.parse(row.profile),
      workflow: row.user_agent_id ? "user_agent" : "foundation",
    };
  }

  async profileAtRevision(
    sessionId: string,
    profileId: string,
  ): Promise<Profile | undefined> {
    const row = (await this.db
      .prepare("SELECT body FROM profiles WHERE id=? AND session_id=?")
      .get(profileId, sessionId)) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : undefined;
  }

  async updateProfile(session: Session, profile: Profile) {
    return await this.transaction(
      async () => await this.persistProfileRevision(session, profile),
    );
  }

  // The caller already holds a write transaction.
  async persistProfileRevision(
    session: Session,
    profile: Profile,
    now = Date.now(),
  ) {
    const profileId = id();
    const revision = session.revision + 1;
    const body = JSON.stringify(profile);
    const result = await this.db
      .prepare(
        "UPDATE sessions SET profile=?,profile_id=?,revision=? WHERE id=? AND revision=?",
      )
      .run(body, profileId, revision, session.id, session.revision);
    if (result.changes !== 1) throw new AppError("REVISION_MISMATCH", 412);
    await this.db
      .prepare("INSERT INTO profiles VALUES(?,?,?,?,?)")
      .run(profileId, session.id, revision, body, now);
    await this.db
      .prepare("UPDATE turns SET stale=1 WHERE session_id=?")
      .run(session.id);
    return { ...session, profile, profileId, revision };
  }

  // The caller already holds a write transaction and has checked scope.
  async deleteUserAgentSession(sid: string) {
    const turns = "SELECT id FROM turns WHERE session_id=?";
    await this.db
      .prepare(`DELETE FROM invocations WHERE turn_id IN (${turns})`)
      .run(sid);
    await this.db
      .prepare(`DELETE FROM tool_traces WHERE turn_id IN (${turns})`)
      .run(sid);
    await this.db
      .prepare(`DELETE FROM idempotency WHERE turn_id IN (${turns})`)
      .run(sid);
    await this.db.prepare("DELETE FROM turns WHERE session_id=?").run(sid);
    await this.db.prepare("DELETE FROM profiles WHERE session_id=?").run(sid);
    await this.db.prepare("DELETE FROM sessions WHERE id=?").run(sid);
  }

  async createTurn(s: Session, requestId: string) {
    const t: Turn = {
      id: id(),
      sessionId: s.id,
      profileId: s.profileId,
      state: "queued",
      stage: "queued",
      result: null,
      error: null,
      createdAt: Date.now(),
      requestId,
      stale: false,
    };
    await this.db
      .prepare(
        "INSERT INTO turns(id,session_id,profile_id,state,stage,created_at,request_id) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        t.id,
        t.sessionId,
        t.profileId,
        t.state,
        t.stage,
        t.createdAt,
        t.requestId,
      );
    return t;
  }
  async turn(tid: string): Promise<Turn | undefined> {
    const r = (await this.db
      .prepare("SELECT * FROM turns WHERE id=?")
      .get(tid)) as any;
    return (
      r && {
        id: r.id,
        sessionId: r.session_id,
        profileId: r.profile_id,
        state: r.state,
        stage: r.stage,
        result: r.result ? JSON.parse(r.result) : null,
        error: r.error ? JSON.parse(r.error) : null,
        createdAt: r.created_at,
        requestId: r.request_id,
        stale: Boolean(r.stale),
      }
    );
  }
  async turnSummary(tid: string) {
    const row = (await this.db
      .prepare(
        "SELECT id,session_id,profile_id,state,stale FROM turns WHERE id=?",
      )
      .get(tid)) as
      | {
          id: string;
          session_id: string;
          profile_id: string;
          state: string;
          stale: number;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      sessionId: row.session_id,
      profileId: row.profile_id,
      state: row.state,
      stale: Boolean(row.stale),
    };
  }
  async busy(sid: string) {
    return Boolean(
      await this.db
        .prepare(
          "SELECT id FROM turns WHERE session_id=? AND state IN ('queued','running')",
        )
        .get(sid),
    );
  }
  async busyOwner(owner: string, userAgentOnly = false) {
    return Boolean(
      await this.db
        .prepare(
          `
      SELECT turns.id FROM turns JOIN sessions ON sessions.id=turns.session_id
      WHERE sessions.owner=? AND turns.state IN ('queued','running')
      AND (?=0 OR EXISTS (SELECT 1 FROM user_agent_sessions WHERE session_id=sessions.id))
      LIMIT 1
    `,
        )
        .get(owner, userAgentOnly ? 1 : 0),
    );
  }
  async stage(tid: string, stage: string) {
    await this.transaction(async () => {
      await this.db
        .prepare(
          "UPDATE turns SET state='running',stage=? WHERE id=? AND state IN ('queued','running')",
        )
        .run(stage, tid);
    });
  }
  async finish(
    tid: string,
    state: "succeeded" | "failed" | "cancelled",
    result: any,
    error: any,
  ) {
    await this.transaction(async () => {
      const updated = await this.db
        .prepare(
          "UPDATE turns SET state=?,stage=?,result=?,error=? WHERE id=? AND state IN ('queued','running')",
        )
        .run(
          state,
          state,
          result ? JSON.stringify(result) : null,
          error ? JSON.stringify(error) : null,
          tid,
        );
      if (updated.changes)
        await this.experiments.finishedRun(
          tid,
          state,
          error?.code,
          result?.kind === "follow_up" && Array.isArray(result.questions)
            ? result.questions.length
            : 0,
        );
    });
  }
  async cancel(tid: string) {
    await this.finish(tid, "cancelled", null, null);
  }
  async idem(owner: string, route: string, key: string) {
    return (await this.db
      .prepare(
        "SELECT * FROM idempotency WHERE owner=? AND route=? AND key_hash=? AND expires_at>?",
      )
      .get(owner, route, hash(key), Date.now())) as any;
  }
  async saveIdem(
    owner: string,
    route: string,
    key: string,
    bodyHash: string,
    tid: string,
  ) {
    await this.db
      .prepare(
        "INSERT OR REPLACE INTO idempotency SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT id FROM turns WHERE id=?)",
      )
      .run(owner, route, hash(key), bodyHash, tid, Date.now() + 86400000, tid);
  }
  async invocation(turnId: string, body: any, phase?: UserAgentProviderPhase) {
    await this.transaction(async () => {
      const recorded = await this.db
        .prepare(
          "INSERT INTO invocations SELECT ?,?,? WHERE EXISTS (SELECT id FROM turns WHERE id=?)",
        )
        .run(body.invocation_id, turnId, JSON.stringify(body), turnId);
      if (phase && recorded.changes)
        await this.experiments.model(
          turnId,
          body.invocation_id,
          phase,
          body.provider,
          body.duration_ms,
          body.error_code,
        );
    });
  }
  async tool(turnId: string, body: any, name?: UserAgentTool, durable = false) {
    await this.transaction(async () => {
      // Replaying a checkpoint can reapply a deterministic tool. Keep its original trace.
      const digest = hash(
        JSON.stringify([turnId, body.tool_call_id, body.tool_name]),
      );
      const toolId = durable
        ? [
            digest.slice(0, 8),
            digest.slice(8, 12),
            digest.slice(12, 16),
            digest.slice(16, 20),
            digest.slice(20, 32),
          ].join("-")
        : id();
      const recorded = await this.db
        .prepare(
          "INSERT OR IGNORE INTO tool_traces SELECT ?,?,? WHERE EXISTS (SELECT id FROM turns WHERE id=?)",
        )
        .run(toolId, turnId, JSON.stringify(body), turnId);
      if (name && recorded.changes)
        await this.experiments.tool(
          turnId,
          toolId,
          name,
          body.duration_ms,
          body.error_code ?? null,
        );
    });
  }
  async trace(turnId: string) {
    return {
      invocations: (
        await this.db
          .prepare(
            "SELECT body FROM invocations WHERE turn_id=? ORDER BY rowid",
          )
          .all(turnId)
      ).map((r: any) => JSON.parse(r.body)),
      tools: (
        await this.db
          .prepare(
            "SELECT body FROM tool_traces WHERE turn_id=? ORDER BY rowid",
          )
          .all(turnId)
      ).map((r: any) => JSON.parse(r.body)),
    };
  }
  async budgetInit(
    runId: string,
    amount: number,
    currency: string,
    version: string,
  ) {
    await this.db
      .prepare("INSERT OR IGNORE INTO live_budget VALUES(?,0,0,?,?,?)")
      .run(runId, amount, currency, version);
    const row = (await this.db
      .prepare("SELECT * FROM live_budget WHERE id=?")
      .get(runId)) as any;
    if (
      row.amount !== amount ||
      row.currency !== currency ||
      row.pricing_version !== version
    )
      throw new Error("BUDGET_CONFIG_MISMATCH");
    return row;
  }
  async reserve(runId: string, maxAttempts: number, reserve: number) {
    if (!Number.isFinite(reserve) || reserve < 0) return false;
    const result = await this.db
      .prepare(
        "UPDATE live_budget SET attempts=attempts+1,reserved=reserved+? WHERE id=? AND attempts<? AND reserved+?<=amount",
      )
      .run(reserve, runId, maxAttempts, reserve);
    return result.changes === 1;
  }

  close() {
    this.db.close();
  }
}
