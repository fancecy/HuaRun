import { randomUUID } from "node:crypto";
import type { SqlDatabase } from "./sql.js";
import { AppError, messages } from "../../shared/types.js";
import type { ExperimentTarget } from "../../shared/experiment-events.js";
import type { UserAgentTool } from "../agents/user-agent-tools.js";
import type { UserAgentProviderPhase } from "../llm/provider.js";
import type { RulePin, RuleProvenance } from "../rules/rule-types.js";

export const experimentMigration = `
  CREATE TABLE experiment_tasks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE REFERENCES user_agent_sessions(session_id) ON DELETE CASCADE,
    session_pseudonym TEXT NOT NULL UNIQUE,
    started_at INTEGER NOT NULL,
    completed_at INTEGER,
    completed_target TEXT CHECK(completed_target IN ('recommendations','comparison')),
    completed_run_id TEXT
  );
  CREATE TABLE experiment_events (
    task_id TEXT NOT NULL REFERENCES experiment_tasks(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL,
    event_id TEXT NOT NULL UNIQUE,
    event_type TEXT NOT NULL,
    origin TEXT NOT NULL CHECK(origin IN ('server','client')),
    server_received_at INTEGER NOT NULL,
    client_monotonic_ms INTEGER,
    dedupe_key TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(task_id, sequence),
    UNIQUE(task_id, dedupe_key)
  );
  INSERT INTO migrations VALUES(4);
`;

type Task = {
  id: string;
  session_pseudonym: string;
  started_at: number;
  completed_at: number | null;
  completed_target: ExperimentTarget | null;
  completed_run_id: string | null;
};
type Event = {
  event_id: string;
  sequence: number;
  event_type: string;
  origin: "server" | "client";
  server_received_at: number;
  client_monotonic_ms: number | null;
  payload: string;
};
export type DisplayedPathway = {
  pathway_id: string;
  source_traceability: "reviewed" | "unreviewed_baseline" | "missing";
};
type Display = {
  target: ExperimentTarget;
  run_id: string;
  pathways: DisplayedPathway[];
  provenance: RuleProvenance;
};
const stamp = (time: number) => new Date(time).toISOString();
const safeCode = (code: unknown) =>
  typeof code === "string" && Object.hasOwn(messages, code)
    ? code
    : "INTERNAL_ERROR";
const duration = (ms: number) =>
  Math.min(86_400_000, Math.max(0, Math.round(ms)));
const versionOf = (p: RuleProvenance): RulePin => ({
  data_mode: p.data_mode,
  release_id: p.release_id,
  release_hash: p.release_hash,
  ...(p.overlay_sha256
    ? {
        overlay_sha256: p.overlay_sha256,
        rule_semantics: p.rule_semantics,
        engine_sha256: p.engine_sha256,
        adapter_sha256: p.adapter_sha256,
        overlay_schema_sha256: p.overlay_schema_sha256,
      }
    : {}),
  as_of: p.as_of,
  baseline_commit: p.baseline_commit,
  baseline_manifest_sha256: p.baseline_manifest_sha256,
  engine_version: p.engine_version,
  adapter_versions: {
    main: p.adapter_versions.main,
    student: p.adapter_versions.student,
    hk: p.adapter_versions.hk,
  },
});

// Event writes are part of the corresponding operational SQLite transaction.
// This layer receives specific fields and never serializes a request, trace or profile.
export class ExperimentEvents {
  constructor(private readonly db: SqlDatabase) {}

  async task(sessionId: string) {
    return (await this.db
      .prepare(
        `
      SELECT id, session_pseudonym, started_at, completed_at, completed_target, completed_run_id
      FROM experiment_tasks WHERE session_id=?
    `,
      )
      .get(sessionId)) as Task | undefined;
  }

  private async add(
    task: Task,
    type: string,
    key: string,
    payload: object,
    time = Date.now(),
    activity?: { client_monotonic_ms?: number },
  ) {
    if (task.completed_at !== null) return;
    await this.db
      .prepare(
        `
      INSERT INTO experiment_events
      SELECT ?, COALESCE(MAX(sequence),0)+1, ?, ?, ?, ?, ?, ?, ?
      FROM experiment_events WHERE task_id=?
      ON CONFLICT(task_id, dedupe_key) DO NOTHING
    `,
      )
      .run(
        task.id,
        randomUUID(),
        type,
        activity ? "client" : "server",
        time,
        activity?.client_monotonic_ms ?? null,
        key,
        JSON.stringify(payload),
        task.id,
      );
  }

  async acceptedMessage(
    sessionId: string,
    messageId: string,
    time: number,
    clientMs?: number,
    dataMode?: RulePin["data_mode"],
  ) {
    await this.db
      .prepare(
        `
      INSERT INTO experiment_tasks(id,session_id,session_pseudonym,started_at)
      VALUES(?,?,?,?) ON CONFLICT(session_id) DO NOTHING
    `,
      )
      .run(randomUUID(), sessionId, randomUUID(), time);
    const task = (await this.task(sessionId))!;
    const activity = { client_monotonic_ms: clientMs };
    await this.add(
      task,
      "task_started",
      "start",
      { data_mode: dataMode },
      time,
      activity,
    );
    await this.add(
      task,
      "message_accepted",
      "message:" + messageId,
      {},
      time,
      activity,
    );
  }

  async admittedRun(sessionId: string, runId: string, time: number) {
    const task = await this.task(sessionId);
    if (task)
      await this.add(
        task,
        "run_accepted",
        "turn:" + runId,
        { run_id: runId },
        time,
      );
  }

  private async forRun(runId: string) {
    return (await this.db
      .prepare(
        `
      SELECT task.id, task.session_pseudonym, task.started_at, task.completed_at,
        task.completed_target, task.completed_run_id
      FROM turns AS turn JOIN experiment_tasks AS task ON task.session_id=turn.session_id
      JOIN experiment_events AS event ON event.task_id=task.id AND event.dedupe_key=?
      WHERE turn.id=? AND task.completed_at IS NULL
    `,
      )
      .get("turn:" + runId, runId)) as Task | undefined;
  }

  async rulesBound(runId: string, provenance: RuleProvenance) {
    const task = await this.forRun(runId);
    if (task)
      await this.add(task, "rules_bound", "rules:" + runId, {
        run_id: runId,
        rule_version: versionOf(provenance),
      });
  }

  async model(
    runId: string,
    invocationId: string,
    phase: UserAgentProviderPhase,
    provider: "mock" | "deepseek",
    latencyMs: number,
    errorCode: string | null,
  ) {
    const task = await this.forRun(runId);
    if (task)
      await this.add(task, "model_attempt", "model:" + invocationId, {
        run_id: runId,
        invocation_id: invocationId,
        phase,
        provider,
        latency_ms: duration(latencyMs),
        status: errorCode ? "failed" : "completed",
        error_code: errorCode === null ? null : safeCode(errorCode),
      });
  }

  async tool(
    runId: string,
    toolId: string,
    name: UserAgentTool,
    latencyMs: number,
    errorCode: string | null,
  ) {
    const task = await this.forRun(runId);
    if (task)
      await this.add(task, "tool_call", "tool:" + toolId, {
        run_id: runId,
        tool_id: toolId,
        tool_name: name,
        latency_ms: duration(latencyMs),
        status: errorCode ? "failed" : "completed",
        error_code: errorCode === null ? null : safeCode(errorCode),
      });
  }

  async finishedRun(
    runId: string,
    status: "succeeded" | "failed" | "cancelled",
    errorCode: unknown,
    questionCount: number,
  ) {
    const task = await this.forRun(runId);
    if (!task) return;
    if (status === "succeeded" && questionCount > 0)
      await this.add(task, "follow_up_asked", "questions:" + runId, {
        run_id: runId,
        question_count: questionCount,
      });
    await this.add(task, "run_finished", "finish:" + runId, {
      run_id: runId,
      status,
      error_code: status === "failed" ? safeCode(errorCode) : null,
    });
  }

  async shown(task: Task, display: Display, clientMs?: number) {
    const kind =
      display.target === "comparison"
        ? "comparison_shown"
        : "recommendations_shown";
    const version = versionOf(display.provenance);
    const time = Date.now();
    const activity = { client_monotonic_ms: clientMs };
    const key = `shown:${display.target}:${display.run_id}:`;
    const payload = { run_id: display.run_id, rule_version: version };
    if (display.target === "comparison" || !display.pathways.length) {
      await this.add(
        task,
        kind,
        key + "all",
        { ...payload, pathways: display.pathways },
        time,
        activity,
      );
    } else {
      for (const pathway of display.pathways) {
        await this.add(
          task,
          kind,
          key + pathway.pathway_id,
          { ...payload, pathways: [pathway] },
          time,
          activity,
        );
      }
    }
  }

  async complete(task: Task, display: Display, clientMs?: number) {
    const prefix = `shown:${display.target}:${display.run_id}:`;
    const seen = await this.db
      .prepare(
        `
      SELECT 1 FROM experiment_events WHERE task_id=? AND dedupe_key GLOB ? LIMIT 1
    `,
      )
      .get(task.id, prefix + "*");
    if (!seen) throw new AppError("EXPERIMENT_RESULT_NOT_SHOWN", 409);
    const time = Date.now();
    await this.add(
      task,
      "task_completed",
      "complete",
      {
        run_id: display.run_id,
        target: display.target,
        rule_version: versionOf(display.provenance),
      },
      time,
      { client_monotonic_ms: clientMs },
    );
    await this.db
      .prepare(
        `
      UPDATE experiment_tasks SET completed_at=?,completed_target=?,completed_run_id=?
      WHERE id=? AND completed_at IS NULL
    `,
      )
      .run(time, display.target, display.run_id, task.id);
    return { task_id: task.id, completed_at: stamp(time) };
  }

  async inspect(sessionId: string) {
    const task = await this.task(sessionId);
    if (!task) return null;
    const rows = (await this.db
      .prepare(
        `
      SELECT event_id, sequence, event_type, origin, server_received_at, client_monotonic_ms, payload
      FROM experiment_events WHERE task_id=? ORDER BY sequence
    `,
      )
      .all(task.id)) as Event[];
    let dialogueTurns = 0;
    let followUps = 0;
    const events = rows.map((row) => {
      const payload = JSON.parse(row.payload);
      if (row.event_type === "message_accepted") dialogueTurns++;
      if (row.event_type === "follow_up_asked")
        followUps += payload.question_count;
      return {
        ...row,
        server_received_at: stamp(row.server_received_at),
        payload,
      };
    });
    return {
      schema_version: "experiment-events-1",
      task_id: task.id,
      session_pseudonym: task.session_pseudonym,
      status: task.completed_at === null ? "incomplete" : "completed",
      started_at: stamp(task.started_at),
      completed_at:
        task.completed_at === null ? null : stamp(task.completed_at),
      dialogue_turn_count: dialogueTurns,
      follow_up_count: followUps,
      events,
    };
  }
}
