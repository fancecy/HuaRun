import { AppError } from "../../shared/types.js";
import { sha256 } from "../rules/release-reader.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import type { SqlDatabase } from "../storage/sql.js";
export type RecordKind =
  | "snapshot"
  | "diff"
  | "attempt"
  | "proposal"
  | "review-start"
  | "decision"
  | "validation"
  | "publication"
  | "restore"
  | "demo-run";
export class PolicyStorage {
  constructor(readonly db: SqlDatabase) {}
  async read<T>(
    namespace: RuleNamespace,
    kind: RecordKind,
    id: string,
  ): Promise<T | undefined> {
    const row = await this.db
      .prepare(
        "SELECT body FROM policy_records WHERE namespace=? AND kind=? AND id=?",
      )
      .get<{ body: string }>(namespace, kind, id);
    return row && (JSON.parse(row.body) as T);
  }
  async entries<T>(
    namespace: RuleNamespace,
    kind: RecordKind,
    sourceId?: string,
    limit = 120,
  ): Promise<T[]> {
    const rows = await this.db
      .prepare(
        `SELECT body FROM policy_records WHERE namespace=? AND kind=?
      AND (? IS NULL OR source_id=?) ORDER BY created_at DESC,rowid DESC LIMIT ?`,
      )
      .all<{ body: string }>(
        namespace,
        kind,
        sourceId ?? null,
        sourceId ?? null,
        limit,
      );
    return rows.map(({ body }) => JSON.parse(body) as T);
  }
  async summaries(
    namespace: RuleNamespace,
    kind: "snapshot" | "diff",
    limit: number,
  ) {
    const projection =
      kind === "snapshot"
        ? `json_set(json_remove(body,'$.text','$.paragraphs'),'$.characters',length(json_extract(body,'$.text')),'$.paragraph_count',json_array_length(body,'$.paragraphs'))`
        : `json_set(json_remove(body,'$.hunks'),'$.hunk_count',json_array_length(body,'$.hunks'))`;
    const rows = await this.db
      .prepare(
        `SELECT ${projection} AS metadata FROM policy_records WHERE namespace=? AND kind=?
      ORDER BY created_at DESC,rowid DESC LIMIT ?`,
      )
      .all<{ metadata: string }>(namespace, kind, limit);
    return rows.map(
      ({ metadata }) => JSON.parse(metadata) as Record<string, unknown>,
    );
  }

  analysisAttempts(namespace: RuleNamespace) {
    return this.db
      .prepare(
        `SELECT diff_id,proposal_id,state,provider_kind,started_at,model_latency_ms,error_code
      FROM policy_analysis_jobs WHERE namespace=? ORDER BY started_at DESC LIMIT 60`,
      )
      .all(namespace);
  }

  async insert(
    namespace: RuleNamespace,
    kind: RecordKind,
    id: string,
    value: unknown,
    sourceId: string | null = null,
  ) {
    const body = JSON.stringify(value);
    const written = await this.db
      .prepare(`INSERT OR IGNORE INTO policy_records VALUES(?,?,?,?,?,?)`)
      .run(namespace, kind, id, sourceId, body, Date.now());
    if (!written.changes) {
      const existing = await this.read(namespace, kind, id);
      if (sha256(JSON.stringify(existing)) !== sha256(body))
        throw new AppError("IDEMPOTENCY_CONFLICT", 409);
    }
  }
  async find<T>(kind: RecordKind, id: string) {
    for (const namespace of ["genuine", "demo"] as const) {
      const data = await this.read<T>(namespace, kind, id);
      if (data) return data;
    }
    throw new AppError("NOT_FOUND", 404);
  }
}
