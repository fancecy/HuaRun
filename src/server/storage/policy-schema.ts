export const policyMigration = `
  CREATE TABLE policy_reviewer_sessions (
    id TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE TABLE policy_sources (
    id TEXT PRIMARY KEY, body TEXT NOT NULL, registered_at INTEGER NOT NULL
  );
  CREATE TABLE policy_records (
    namespace TEXT NOT NULL CHECK(namespace IN ('genuine','demo')),
    kind TEXT NOT NULL, id TEXT NOT NULL, source_id TEXT,
    body TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY(namespace,kind,id)
  );
  CREATE INDEX policy_records_source ON policy_records(namespace,kind,source_id,created_at);
  CREATE TABLE policy_analysis_jobs (
    operation_key TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
    proposal_id TEXT, state TEXT NOT NULL, token TEXT NOT NULL,
    expires_at INTEGER NOT NULL, error_code TEXT, diff_id TEXT NOT NULL,
    namespace TEXT NOT NULL CHECK(namespace IN ('genuine','demo')),
    provider_kind TEXT NOT NULL, started_at INTEGER NOT NULL, model_latency_ms INTEGER
  );
  INSERT INTO migrations VALUES(6);
`;
