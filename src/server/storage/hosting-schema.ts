export const hostingMigration = `
  CREATE TABLE storage_identity (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    namespace TEXT NOT NULL
  );
  CREATE TABLE workflow_jobs (
    id TEXT PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,
    input TEXT NOT NULL,
    deadline INTEGER NOT NULL,
    claim_token TEXT,
    claim_until INTEGER,
    dispatched INTEGER NOT NULL DEFAULT 0,
    checkpoints TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX workflow_job_expiry ON workflow_jobs(deadline, claim_until);
  CREATE INDEX session_owner ON sessions(owner);
  CREATE INDEX turn_session_state ON turns(session_id,state);
  CREATE TABLE provider_claim (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    job_id TEXT NOT NULL,
    token TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE request_buckets (
    scope TEXT NOT NULL, subject TEXT NOT NULL, window_start INTEGER NOT NULL,
    count INTEGER NOT NULL, PRIMARY KEY(scope,subject,window_start)
  );
  CREATE TABLE stored_rule_packages (
    namespace TEXT NOT NULL CHECK(namespace IN ('genuine','demo')),
    release_id TEXT NOT NULL,
    release_hash TEXT NOT NULL,
    body TEXT NOT NULL,
    withdrawn INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(namespace,release_id),
    UNIQUE(namespace,release_id,release_hash)
  );
  CREATE TABLE stored_rule_active (
    namespace TEXT PRIMARY KEY CHECK(namespace IN ('genuine','demo')),
    release_id TEXT NOT NULL,
    release_hash TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK(generation>0),
    FOREIGN KEY(namespace,release_id,release_hash)
      REFERENCES stored_rule_packages(namespace,release_id,release_hash)
  );
  CREATE TABLE stored_rule_transitions (
    namespace TEXT NOT NULL, operation_key TEXT NOT NULL, request_hash TEXT NOT NULL,
    release_id TEXT NOT NULL, release_hash TEXT NOT NULL, generation INTEGER NOT NULL,
    PRIMARY KEY(namespace,operation_key)
  );
  CREATE TABLE public_live_policy (
    id TEXT PRIMARY KEY, policy_hash TEXT NOT NULL,
    closes_at INTEGER NOT NULL
  );
  CREATE TABLE public_live_owner_attempts (
    policy_id TEXT NOT NULL REFERENCES public_live_policy(id),
    owner_key TEXT NOT NULL, attempts INTEGER NOT NULL,
    PRIMARY KEY(policy_id,owner_key)
  );
  INSERT INTO migrations VALUES(5);
`;
