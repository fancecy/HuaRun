import { AppError } from "../../shared/types.js";
import {
  getBaselinePathwayDetails,
  type PathwayId,
} from "../adapters/module-adapters.js";
import { sha256 } from "../rules/release-reader.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import { id } from "../storage/store.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import {
  describeSource,
  findPolicySource,
  policySources,
  type PolicySource,
} from "./sources.js";
import { allowedPolicyUrl, fetchPolicySource } from "./acquisition.js";
import {
  compareSnapshots,
  snapshot,
  type PolicyDiff,
  type Snapshot,
  type SnapshotInput,
} from "./snapshots.js";
import { courseSamples } from "./fixtures.js";
import type { PolicyStorage } from "./storage.js";
export type Registration = {
  source_id: string;
  url: string;
  rule_ids: string[];
  actor: string;
  registered_at: string;
  added_source?: Omit<PolicySource, "host" | "path" | "mappings">;
};
export const registrationHash = (registration: Registration) =>
  sha256(canonicalJson(registration));
export type SourceRegistration = {
  source_id: string;
  title: string;
  publisher: string;
  url: string;
  scope: NonNullable<PolicySource["scope"]>;
  pathway_ids: PathwayId[];
  rule_ids: string[];
};
type Attempt = {
  attempt_id: string;
  attempted_at: string;
  status: "captured" | "needs_manual" | "imported";
  error_code: string | null;
  snapshot_id: string | null;
  diff_id: string | null;
};
const invalid = () => new AppError("VALIDATION_ERROR", 422);
const notFound = () => new AppError("NOT_FOUND", 404);
export const sourceById = (id: string) => {
  const source = findPolicySource(id);
  if (!source) throw notFound();
  return source;
};

export class PolicyIntake {
  constructor(
    private readonly data: PolicyStorage,
    private readonly acquire = fetchPolicySource,
  ) {}

  async registration(sourceId: string) {
    const row = await this.data.db
      .prepare("SELECT body FROM policy_sources WHERE id=?")
      .get<{ body: string }>(sourceId);
    return row ? (JSON.parse(row.body) as Registration) : null;
  }
  async source(sourceId: string): Promise<PolicySource> {
    const preset = findPolicySource(sourceId);
    if (preset) return preset;
    const existing = await this.registration(sourceId);
    if (!existing?.added_source) throw notFound();
    return describeSource(existing.added_source);
  }

  async registerSource(input: SourceRegistration, actor: string) {
    if (findPolicySource(input.source_id)) throw invalid();
    const url = URL.parse(input.url);
    if (
      !url ||
      !url.hostname.includes(".") ||
      /^\d+(?:\.\d+){3}$/.test(url.hostname)
    )
      throw invalid();
    const paths = input.pathway_ids.map((path) =>
      getBaselinePathwayDetails(path),
    );
    const sources = describeSource({
      source_id: input.source_id,
      destination: [
        ...new Set(paths.map(({ destination_label }) => destination_label)),
      ].join(", "),
      title: input.title.trim(),
      publisher: input.publisher.trim(),
      url: url.href,
      scope: {
        authority: input.scope.authority,
        jurisdiction: input.scope.jurisdiction.trim(),
        applicability: input.scope.applicability.trim(),
      },
      paths: input.pathway_ids,
    });
    const allowed = new Set(
      sources.mappings.flatMap(({ rules }) =>
        rules.map(({ rule_id }) => rule_id),
      ),
    );
    if (
      input.rule_ids.some((rule) => !allowed.has(rule)) ||
      (!input.rule_ids.length && allowed.size)
    )
      throw invalid();
    const matched = allowedPolicyUrl(input.url, sources);
    const {
      host: _host,
      path: _path,
      mappings: _mappings,
      ...added_source
    } = sources;
    return this.saveRegistration(
      input.source_id,
      matched.href,
      input.rule_ids,
      actor,
      added_source,
    );
  }
  async register(
    sourceId: string,
    url: unknown,
    ruleIds: unknown,
    actor: string,
  ) {
    const source = sourceById(sourceId);
    if (
      typeof url !== "string" ||
      !Array.isArray(ruleIds) ||
      !ruleIds.length ||
      new Set(ruleIds).size !== ruleIds.length
    )
      throw invalid();
    const allowed = new Set(
      source.mappings.flatMap(({ rules }) =>
        rules.map(({ rule_id }) => rule_id),
      ),
    );
    if (ruleIds.some((key) => typeof key !== "string" || !allowed.has(key)))
      throw invalid();
    const matched = allowedPolicyUrl(url, source);
    return this.saveRegistration(sourceId, matched.href, ruleIds, actor);
  }
  private saveRegistration(
    sourceId: string,
    url: string,
    ruleIds: string[],
    actor: string,
    added_source?: Registration["added_source"],
  ) {
    const at = Date.now();
    const registration: Registration = {
      source_id: sourceId,
      url,
      rule_ids: [...ruleIds].sort(),
      actor,
      registered_at: new Date(at).toISOString(),
      ...(added_source ? { added_source } : {}),
    };
    return this.data.db.transaction(async () => {
      const existing = await this.registration(sourceId);
      if (
        existing &&
        existing.url === registration.url &&
        canonicalJson(existing.rule_ids) ===
          canonicalJson(registration.rule_ids) &&
        canonicalJson(existing.added_source ?? null) ===
          canonicalJson(added_source ?? null)
      )
        return existing;
      if (
        existing?.added_source &&
        (existing.url !== registration.url ||
          existing.added_source.publisher !== added_source?.publisher)
      )
        throw new AppError("VERSION_CONFLICT", 409);
      await this.data.db
        .prepare(
          `INSERT INTO policy_sources VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET
        body=excluded.body,registered_at=excluded.registered_at`,
        )
        .run(sourceId, JSON.stringify(registration), at);
      return registration;
    });
  }
  async requireRegistration(sourceId: string) {
    const current = await this.registration(sourceId);
    if (!current) throw new AppError("POLICY_SOURCE_NOT_REGISTERED", 409);
    return current;
  }
  async sources() {
    const extra = await this.data.db
      .prepare(
        "SELECT body FROM policy_sources WHERE json_type(body,'$.added_source')='object' ORDER BY id",
      )
      .all<{ body: string }>();
    const dynamic = extra.map(({ body }) =>
      describeSource((JSON.parse(body) as Registration).added_source!),
    );
    return Promise.all(
      [...policySources, ...dynamic].map(async (source) => {
        const registration = await this.registration(source.source_id);
        const [lastAttempt] = await this.data.entries<Attempt>(
          "genuine",
          "attempt",
          source.source_id,
          1,
        );
        const [latest] = await this.data.entries<Snapshot>(
          "genuine",
          "snapshot",
          source.source_id,
          1,
        );
        return {
          ...source,
          state: registration ? "registered" : "candidate",
          registration,
          last_attempt: lastAttempt ?? null,
          last_success_at: latest?.retrieved_at ?? null,
        };
      }),
    );
  }

  async saveSnapshot(
    source: PolicySource,
    input: SnapshotInput,
    registration: Registration,
    method: "static_fetch" | "reviewer_import",
    raw?: Buffer,
  ) {
    const captured = snapshot(
      source,
      input,
      "genuine",
      method,
      Date.now(),
      raw,
      registration.added_source ? registrationHash(registration) : undefined,
    );
    return this.data.db.transaction(async () => {
      const current = await this.requireRegistration(source.source_id);
      if (JSON.stringify(current) !== JSON.stringify(registration))
        throw new AppError("VERSION_CONFLICT", 409);
      const previous = await this.data.db
        .prepare(
          `SELECT body FROM policy_records WHERE namespace='genuine' AND kind='snapshot'
        AND source_id=? AND json_extract(body,'$.representation')=? AND json_extract(body,'$.language')=?
        ORDER BY created_at DESC,rowid DESC LIMIT 1`,
        )
        .get<{ body: string }>(
          captured.source_id,
          captured.representation,
          captured.language,
        );
      const before = previous ? (JSON.parse(previous.body) as Snapshot) : null;
      const diff = compareSnapshots(before, captured);
      await this.data.insert(
        "genuine",
        "snapshot",
        captured.snapshot_id,
        captured,
        source.source_id,
      );
      await this.data.insert(
        "genuine",
        "diff",
        diff.diff_id,
        diff,
        source.source_id,
      );
      await this.attempt(source.source_id, {
        status: method === "static_fetch" ? "captured" : "imported",
        error_code: null,
        snapshot_id: captured.snapshot_id,
        diff_id: diff.diff_id,
      });
      return { snapshot: captured, diff };
    });
  }
  private attempt(
    sourceId: string,
    input: Omit<Attempt, "attempt_id" | "attempted_at">,
  ) {
    const entry = {
      ...input,
      attempt_id: id(),
      attempted_at: new Date().toISOString(),
    };
    return this.data
      .insert("genuine", "attempt", entry.attempt_id, entry, sourceId)
      .then(() => entry);
  }
  async check(ids: unknown) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 5 ||
      new Set(ids).size !== ids.length ||
      ids.some((v) => typeof v !== "string")
    )
      throw invalid();
    const sources = await Promise.all(
      ids.map(async (id) => ({
        source: await this.source(id),
        registration: await this.requireRegistration(id),
      })),
    );
    return Promise.all(
      sources.map(async ({ source, registration }) => {
        let obtained;
        try {
          obtained = await this.acquire({ ...source, url: registration.url });
        } catch {
          return {
            source_id: source.source_id,
            attempt: await this.attempt(source.source_id, {
              status: "needs_manual",
              error_code: "POLICY_NEEDS_MANUAL",
              snapshot_id: null,
              diff_id: null,
            }),
          };
        }
        const saved = await this.saveSnapshot(
          source,
          {
            kind: "real_current",
            text: obtained.text,
            url: obtained.url,
            language: "en",
            source_locator: "Static document text",
            representation: obtained.representation,
            upstream_date: null,
            published_at: null,
            effective_on: null,
            historical_as_of: null,
            artifact_sha256: null,
          },
          registration,
          "static_fetch",
          obtained.raw,
        );
        return { source_id: source.source_id, ...saved };
      }),
    );
  }
  async import(sourceId: string, input: SnapshotInput) {
    const source = await this.source(sourceId);
    const registration = await this.requireRegistration(sourceId);
    if (
      input.kind === "synthetic" ||
      input.representation !== "reviewer-text" ||
      allowedPolicyUrl(input.url, source).href !== registration.url
    )
      throw invalid();
    return this.saveSnapshot(source, input, registration, "reviewer_import");
  }
  async compare(namespace: RuleNamespace, beforeId: string, afterId: string) {
    const before = await this.data.read<Snapshot>(
      namespace,
      "snapshot",
      beforeId,
    );
    const after = await this.data.read<Snapshot>(
      namespace,
      "snapshot",
      afterId,
    );
    if (!before || !after) throw notFound();
    const diff = compareSnapshots(before, after);
    await this.data.insert(
      namespace,
      "diff",
      diff.diff_id,
      diff,
      diff.source_id,
    );
    return diff;
  }
  async sample(sampleId: string) {
    const sample = courseSamples.find(({ id }) => id === sampleId);
    if (!sample) throw notFound();
    const source = sourceById(sample.source_id);
    const init = (text: string, time: string) =>
      snapshot(
        source,
        {
          text,
          kind: "synthetic",
          url: source.url,
          language: "en",
          source_locator: `Synthetic course sample ${sample.id}`,
          representation: "reviewer-text",
          upstream_date: null,
          published_at: null,
          effective_on: null,
          historical_as_of: null,
          artifact_sha256: null,
        },
        "demo",
        "fixture",
        Date.parse(time),
      );
    const before = init(sample.before, "2025-01-01T00:00:00Z"),
      after = init(sample.after, "2025-01-02T00:00:00Z");
    const diff = compareSnapshots(before, after, sample.id);
    if (diff.classification !== sample.expected)
      throw new Error("POLICY_FIXTURE_MISMATCH");
    return this.data.db.transaction(async () => {
      await this.data.insert(
        "demo",
        "snapshot",
        before.snapshot_id,
        before,
        source.source_id,
      );
      await this.data.insert(
        "demo",
        "snapshot",
        after.snapshot_id,
        after,
        source.source_id,
      );
      await this.data.insert(
        "demo",
        "diff",
        diff.diff_id,
        diff,
        source.source_id,
      );
      return { before, after, diff };
    });
  }
  async context(diffId: string) {
    const diff = await this.data.find<PolicyDiff>("diff", diffId);
    const after = await this.data.read<Snapshot>(
      diff.namespace,
      "snapshot",
      diff.after_id,
    );
    if (!after) throw notFound();
    const before = diff.before_id
      ? await this.data.read<Snapshot>(
          diff.namespace,
          "snapshot",
          diff.before_id,
        )
      : undefined;
    if (diff.before_id && !before) throw notFound();
    return { diff, after, before };
  }
}
