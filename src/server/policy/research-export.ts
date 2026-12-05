import { requireObject } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import type { PolicyReview } from "./review.js";
import type { Store } from "../storage/store.js";

const maxSelection = 12;
const maxEvents = 250;
const invalid = () => new AppError("VALIDATION_ERROR", 422);
const date = (timestamp: number) => new Date(timestamp).toISOString();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const proposalId = /^p-[a-z0-9-]{10,48}$/;
const lists = (value: unknown, pattern: RegExp): string[] => {
  if (
    !Array.isArray(value) ||
    value.length > maxSelection ||
    value.some((entry) => typeof entry !== "string" || !pattern.test(entry)) ||
    new Set(value).size !== value.length
  )
    throw invalid();
  return value;
};
type Task = {
  id: string;
  session_pseudonym: string;
  started_at: number;
  completed_at: number | null;
  completed_target: string | null;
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

const eventFields: Record<string, readonly string[]> = {
  task_started: ["data_mode"],
  message_accepted: [],
  run_accepted: ["run_id"],
  rules_bound: ["run_id", "rule_version"],
  model_attempt: [
    "run_id",
    "phase",
    "provider",
    "latency_ms",
    "status",
    "error_code",
  ],
  tool_call: ["run_id", "tool_name", "latency_ms", "status", "error_code"],
  follow_up_asked: ["run_id", "question_count"],
  run_finished: ["run_id", "status", "error_code"],
  recommendations_shown: ["run_id", "rule_version", "pathways"],
  comparison_shown: ["run_id", "rule_version", "pathways"],
  task_completed: ["run_id", "target", "rule_version"],
};
const ruleFields = [
  "data_mode",
  "release_id",
  "release_hash",
  "overlay_sha256",
  "rule_semantics",
  "engine_sha256",
  "adapter_sha256",
  "overlay_schema_sha256",
  "as_of",
  "baseline_commit",
  "baseline_manifest_sha256",
  "engine_version",
];
const select = (value: Record<string, unknown>, fields: readonly string[]) =>
  Object.fromEntries(
    fields
      .filter((key) => Object.hasOwn(value, key))
      .map((key) => [key, value[key]]),
  );

function safeEvent(row: Event) {
  const { payload, server_received_at, ...event } = row;
  const parsed = JSON.parse(payload);
  const fields = select(parsed, eventFields[row.event_type]);
  if (parsed.rule_version) {
    fields.rule_version = {
      ...select(parsed.rule_version, ruleFields),
      adapter_versions: select(parsed.rule_version.adapter_versions ?? {}, [
        "main",
        "student",
        "hk",
      ]),
    };
  }
  if (Array.isArray(parsed.pathways)) {
    fields.pathways = parsed.pathways.map((pathway: Record<string, unknown>) =>
      select(pathway, ["pathway_id", "source_traceability"]),
    );
  }
  return {
    ...event,
    server_received_at: date(server_received_at),
    payload: fields,
  };
}

export class ResearchExport {
  constructor(
    private readonly store: Store,
    private readonly review: PolicyReview,
  ) {}

  async selection() {
    const [tasks, proposals] = await Promise.all([
      this.store.db
        .prepare(
          `SELECT task.id, task.started_at, task.completed_at
         FROM experiment_tasks task JOIN user_agent_sessions session ON session.session_id=task.session_id
         WHERE session.expires_at>? ORDER BY task.started_at DESC LIMIT 40`,
        )
        .all<Pick<Task, "id" | "started_at" | "completed_at">>(Date.now()),
      this.store.db
        .prepare(
          `SELECT namespace, id, created_at, json_extract(body,'$.draft.sample_id') AS sample_id
         FROM policy_records WHERE kind='proposal' ORDER BY created_at DESC LIMIT 40`,
        )
        .all<{
          namespace: RuleNamespace;
          id: string;
          created_at: number;
          sample_id: string | null;
        }>(),
    ]);
    return {
      tasks: tasks.map(({ id, started_at, completed_at }) => ({
        id,
        started_at: date(started_at),
        status: completed_at === null ? "incomplete" : "completed",
      })),
      proposals: proposals.map(({ created_at, ...proposal }) => ({
        ...proposal,
        created_at: date(created_at),
      })),
      max_selection: maxSelection,
    };
  }

  private async task(id: string) {
    const task = await this.store.db
      .prepare(
        `SELECT task.id, task.session_pseudonym, task.started_at, task.completed_at, task.completed_target
       FROM experiment_tasks task JOIN user_agent_sessions session ON session.session_id=task.session_id
       WHERE task.id=? AND session.expires_at>?`,
      )
      .get<Task>(id, Date.now());
    if (!task) throw new AppError("NOT_FOUND", 404);
    const total = await this.store.db
      .prepare(
        `SELECT COUNT(*) AS events,
         SUM(event_type='message_accepted') AS messages,
         SUM(event_type='run_accepted') AS turns,
         SUM(CASE WHEN event_type='follow_up_asked' THEN json_extract(payload,'$.question_count') ELSE 0 END) AS questions,
         MAX(CASE WHEN event_type='task_started' THEN json_extract(payload,'$.data_mode') END) AS start_mode,
         MAX(CASE WHEN event_type='rules_bound' THEN json_extract(payload,'$.rule_version.data_mode') END) AS rule_mode
       FROM experiment_events WHERE task_id=?`,
      )
      .get<{
        events: number;
        messages: number;
        turns: number;
        questions: number;
        start_mode: string | null;
        rule_mode: string | null;
      }>(id);
    const eventRows = await this.store.db
      .prepare(
        `SELECT event_id, sequence, event_type, origin, server_received_at, client_monotonic_ms, payload
       FROM experiment_events WHERE task_id=? ORDER BY sequence DESC LIMIT ?`,
      )
      .all<Event>(id, maxEvents);
    const dataMode = total?.start_mode ?? total?.rule_mode ?? null;
    return {
      task_id: task.id,
      session_pseudonym: task.session_pseudonym,
      input_scope:
        dataMode === "baseline_replay"
          ? "synthetic_replay"
          : dataMode === "published_only"
            ? "published_scope"
            : "unknown",
      status: task.completed_at === null ? "incomplete" : "completed",
      started_at: date(task.started_at),
      completed_at: task.completed_at === null ? null : date(task.completed_at),
      completion_target: task.completed_target,
      duration_ms:
        task.completed_at === null ? null : task.completed_at - task.started_at,
      dialogue_turn_count: total?.messages ?? 0,
      run_count: total?.turns ?? 0,
      follow_up_count: total?.questions ?? 0,
      event_count: total?.events ?? 0,
      events_truncated: (total?.events ?? 0) > maxEvents,
      events: eventRows
        .reverse()
        .filter((row) => Object.hasOwn(eventFields, row.event_type))
        .map(safeEvent),
    };
  }

  private async proposal(id: string) {
    const {
      proposal,
      state,
      review,
      decision,
      validation,
      publication,
      inspection,
      bootstrap_snapshots,
    } = await this.review.inspect(id);
    const captures = inspection
      ? [inspection.before, inspection.after]
      : bootstrap_snapshots;
    return {
      proposal_id: proposal.proposal_id,
      proposal_hash: proposal.proposal_hash,
      type: proposal.kind,
      namespace: proposal.namespace,
      state,
      sample_id: proposal.draft?.sample_id ?? null,
      created_at: proposal.created_at,
      materiality: proposal.draft?.materiality ?? null,
      mapping_incomplete: proposal.draft?.mapping_incomplete ?? null,
      requires_code_change: proposal.draft?.requires_code_change ?? null,
      parent_release_id: proposal.parent.release_id,
      ...(proposal.coverage
        ? {
            parent_release_hash: proposal.parent.release_hash,
            parent_generation: proposal.parent.generation,
            baseline_descriptor_sha256:
              proposal.coverage.identity.descriptor_sha256,
            coverage_targets: proposal.coverage.targets.map(
              ({ pathway_id, disposition, bindings }) => ({
                pathway_id,
                disposition,
                rule_ids: bindings.map(({ rule_id }) => rule_id),
                blockers:
                  proposal.coverage!.assessments.find(
                    (item) => item.pathway_id === pathway_id,
                  )?.blockers ?? [],
              }),
            ),
          }
        : {}),
      proposed_changes: (proposal.draft?.changes ?? []).map(
        ({ rule_id, before, after }) => ({
          rule_id,
          ...(/\/req\.(?:age|fundsUSD)$/.test(rule_id)
            ? { before, after }
            : {}),
        }),
      ),
      snapshots: captures.flatMap((source) =>
        source
          ? [
              {
                snapshot_id: source.snapshot_id,
                source_id: source.source_id,
                kind: source.kind,
                content_sha256: source.text_sha256,
                retrieved_at: source.retrieved_at,
                published_at: source.published_at,
                effective_on: source.effective_on,
              },
            ]
          : [],
      ),
      review: {
        started_at: review?.started_at ?? null,
        ended_at: decision?.ended_at ?? null,
        duration_ms: decision?.duration_ms ?? null,
        decision: decision?.decision ?? null,
        outcome: decision?.outcome ?? "incomplete",
      },
      model: proposal.provider
        ? select(proposal.provider, [
            "kind",
            "prompt_version",
            "latency_ms",
            "attempts",
            "usage",
          ])
        : null,
      validation: validation
        ? {
            validation_id: validation.validation_id,
            validated_at: validation.validated_at,
            status: validation.status,
          }
        : null,
      publication: publication
        ? {
            release_id: publication.release_id,
            release_hash: publication.release_hash,
            published_at: publication.active_at,
          }
        : null,
    };
  }

  export(value: unknown) {
    const input = requireObject(value, ["task_ids", "proposal_ids"]);
    const tasks = lists(input.task_ids, uuid);
    const proposals = lists(input.proposal_ids, proposalId);
    if (!tasks.length && !proposals.length) throw invalid();
    return this.store.db.transaction(
      async () => ({
        schema_version: "huarun-research-export-1",
        exported_at: new Date().toISOString(),
        user_tasks: await Promise.all(tasks.map((id) => this.task(id))),
        policy_proposals: await Promise.all(
          proposals.map((id) => this.proposal(id)),
        ),
      }),
      "read",
    );
  }
}
