import { sourceRepairQueue } from "./source-repairs.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ajv, requireObject } from "../../shared/schema.js";
import { AppError } from "../../shared/types.js";
import type { Config } from "../config.js";
import type { Provider } from "../llm/provider.js";
import type { Store } from "../storage/store.js";
import type { WorkflowQueue } from "../storage/workflow-queue.js";
import type { PathwayId } from "../adapters/module-adapters.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import { ReviewerAccess, type Reviewer } from "./access.js";
import { PolicyIntake, type SourceRegistration } from "./intake.js";
import type { Parent } from "./analysis.js";
import type { CoverageTarget } from "./coverage.js";
import type { fetchPolicySource } from "./acquisition.js";
import { PolicyAnalysis } from "./analysis.js";
import { PolicyReview } from "./review.js";
import { locatorSchema } from "./semantic.js";
import { PolicyStorage } from "./storage.js";
import { ResearchExport } from "./research-export.js";
import type { RuleEvidence } from "./packages.js";
import type { SnapshotInput } from "./snapshots.js";

const invalid = () => new AppError("VALIDATION_ERROR", 422);
const base = "/api/v1/internal/policy";
const text = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
  pattern: "\\S",
});
const shape = (
  properties: Record<string, object>,
  required = Object.keys(properties),
) => ({ type: "object", properties, required, additionalProperties: false });
const pathway = { ...text(100), pattern: "^(main|student|hk):[a-z0-9-]+$" };
const ruleBinding = shape({
  rule_id: text(160),
  locators: { type: "array", minItems: 1, maxItems: 6, items: locatorSchema },
});
const coverageSchema = ajv.compile<{
  parent: Parent;
  targets: CoverageTarget[];
}>(
  shape({
    parent: shape({
      release_id: text(80),
      release_hash: { type: "string", pattern: "^[a-f0-9]{64}$" },
      generation: {
        type: "integer",
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
      },
    }),
    targets: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      items: shape({
        pathway_id: pathway,
        disposition: {
          enum: ["add", "catalogue_only", "requires_code_change"],
        },
        reason: text(600),
        bindings: { type: "array", maxItems: 70, items: ruleBinding },
      }),
    },
  }),
);
const sourceSchema = ajv.compile<SourceRegistration>(
  shape({
    source_id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{2,62}$" },
    title: text(240),
    publisher: text(160),
    url: text(2048),
    scope: shape({
      authority: { enum: ["government", "program_organizer"] },
      jurisdiction: text(40),
      applicability: text(240),
    }),
    pathway_ids: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      uniqueItems: true,
      items: pathway,
    },
    rule_ids: {
      type: "array",
      maxItems: 100,
      uniqueItems: true,
      items: text(160),
    },
  }),
);
const bootSchema = ajv.compile<{
  pathway_ids: PathwayId[];
  bindings: RuleEvidence[];
}>(
  shape({
    pathway_ids: {
      type: "array",
      minItems: 2,
      maxItems: 5,
      uniqueItems: true,
      items: {
        type: "string",
        pattern: "^(main|student|hk):[a-z0-9-]+$",
        maxLength: 100,
      },
    },
    bindings: {
      type: "array",
      minItems: 2,
      maxItems: 100,
      items: shape({
        rule_id: text(160),
        locators: {
          type: "array",
          minItems: 1,
          maxItems: 6,
          items: locatorSchema,
        },
      }),
    },
  }),
);
function namespace(value: unknown): RuleNamespace {
  if (value !== "genuine" && value !== "demo") throw invalid();
  return value;
}
function identifier(value: unknown) {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9:-]{0,80}$/.test(value))
    throw invalid();
  return value;
}
function string(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max || !value.trim())
    throw invalid();
  return value;
}
function nullable(value: unknown, max: number) {
  return value == null ? null : string(value, max);
}
function generation(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw invalid();
  return value;
}
function standardImport(body: unknown): SnapshotInput {
  const fields = requireObject(body, [
    "kind",
    "text",
    "url",
    "language",
    "source_locator",
    "upstream_date",
    "published_at",
    "effective_on",
    "historical_as_of",
    "artifact_sha256",
  ]);
  if (fields.kind !== "real_current" && fields.kind !== "historical")
    throw invalid();
  return {
    kind: fields.kind,
    text: string(fields.text, 100_000),
    url: string(fields.url, 2048),
    language: string(fields.language, 35),
    source_locator: string(fields.source_locator, 240),
    representation: "reviewer-text",
    upstream_date: nullable(fields.upstream_date, 10),
    published_at: nullable(fields.published_at, 35),
    effective_on: nullable(fields.effective_on, 10),
    historical_as_of: nullable(fields.historical_as_of, 10),
    artifact_sha256: nullable(fields.artifact_sha256, 64),
  };
}

export function installPolicyRoutes(
  app: FastifyInstance,
  store: Store,
  config: Config,
  provider: Provider,
  queue: WorkflowQueue,
  acquire?: typeof fetchPolicySource,
) {
  const data = new PolicyStorage(store.db),
    access = new ReviewerAccess(data, config, queue);
  const intake = new PolicyIntake(data, acquire),
    review = new PolicyReview(store, data, intake);
  const research = new ResearchExport(store, review);
  const analysis = new PolicyAnalysis(
    store,
    data,
    intake,
    provider,
    config,
    queue,
  );
  const envelope = (request: FastifyRequest, data: unknown) => ({
    data,
    meta: { request_id: request.id },
  });
  const keyed = (request: FastifyRequest) => request.headers["idempotency-key"];
  const param = (r: FastifyRequest) => (r.params as { id?: unknown }).id;
  type Action = (
    r: FastifyRequest,
    actor: Reviewer,
    reply: FastifyReply,
  ) => Promise<unknown>;
  const internal = (method: "GET" | "POST", route: string, action: Action) =>
    app.route({
      method,
      url: base + route,
      ...(route.endsWith("/import") ? { bodyLimit: 1_048_576 } : {}),
      handler: async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const actor = await access.authorize(request, method === "POST");
        return envelope(request, await action(request, actor, reply));
      },
    });
  app.post(base + "/login", async (request, reply) => {
    const body = requireObject(request.body, ["password"]);
    return envelope(request, await access.login(request, reply, body.password));
  });
  internal("POST", "/logout", async (r, _, reply) => {
    requireObject(r.body ?? {}, []);
    await access.logout(r, reply);
    return { authenticated: false };
  });
  internal("GET", "/me", async (_, actor) => ({
    authenticated: true,
    csrf_token: actor.csrf,
    expires_at: new Date(actor.expires_at).toISOString(),
  }));
  internal("GET", "/state", async () => review.state());
  internal("GET", "/source-repairs", async (r) => {
    requireObject(r.query ?? {}, []);
    return sourceRepairQueue();
  });
  internal("GET", "/coverage", async (r) => {
    requireObject(r.query ?? {}, []);
    return review.coverageCatalogue();
  });
  internal("POST", "/coverage/proposals", async (r, actor) => {
    if (!coverageSchema(r.body)) throw invalid();
    return review.proposeCoverage(
      actor,
      r.body.parent,
      r.body.targets,
      keyed(r),
    );
  });
  internal("POST", "/sources/register", async (r, actor) => {
    if (!sourceSchema(r.body)) throw invalid();
    return intake.registerSource(r.body, actor.access_actor);
  });
  internal("GET", "/experiment/selection", async (r) => {
    requireObject(r.query ?? {}, []);
    return research.selection();
  });
  internal("POST", "/experiment/export", async (r) => research.export(r.body));
  internal("POST", "/sources/:id/register", async (r, actor) => {
    const body = requireObject(r.body, ["url", "rule_ids"]);
    return intake.register(
      identifier(param(r)),
      body.url,
      body.rule_ids,
      actor.access_actor,
    );
  });
  internal("POST", "/sources/:id/import", async (r) =>
    intake.import(identifier(param(r)), standardImport(r.body)),
  );
  internal("POST", "/check", async (r) =>
    intake.check(requireObject(r.body, ["source_ids"]).source_ids),
  );
  internal("POST", "/samples/:id/import", async (r) => {
    requireObject(r.body ?? {}, []);
    return intake.sample(identifier(param(r)));
  });
  internal("GET", "/snapshots/:id", async (r) =>
    data.find("snapshot", identifier(param(r))),
  );
  internal("GET", "/diffs/:id", async (r) =>
    intake.context(identifier(param(r))),
  );
  internal("POST", "/diffs", async (r) => {
    const body = requireObject(r.body, ["namespace", "before_id", "after_id"]);
    return intake.compare(
      namespace(body.namespace),
      identifier(body.before_id),
      identifier(body.after_id),
    );
  });
  internal("POST", "/diffs/:id/analyze", async (r, actor, reply) => {
    requireObject(r.body ?? {}, []);
    const result = await analysis.analyze(
      identifier(param(r)),
      keyed(r),
      actor,
    );
    if (result.state === "running") reply.code(202);
    return result;
  });
  internal("POST", "/bootstrap", async (r, actor) => {
    if (!bootSchema(r.body)) throw invalid();
    return review.bootstrap(actor, r.body.pathway_ids, r.body.bindings);
  });
  internal("GET", "/proposals/:id", async (r) =>
    review.inspect(identifier(param(r))),
  );
  internal("POST", "/proposals/:id/review-start", async (r, actor) => {
    const body = requireObject(r.body, ["proposal_hash"]);
    return review.start(actor, identifier(param(r)), body.proposal_hash);
  });
  internal("POST", "/proposals/:id/decision", async (r, actor) => {
    const body = requireObject(r.body, ["proposal_hash", "decision", "reason"]);
    return review.decide(
      actor,
      identifier(param(r)),
      body.proposal_hash,
      body.decision,
      body.reason,
    );
  });
  internal("POST", "/proposals/:id/validate", async (r, actor) => {
    const body = requireObject(r.body, ["proposal_hash"]);
    return review.validate(actor, identifier(param(r)), body.proposal_hash);
  });
  internal("POST", "/proposals/:id/publish", async (r, actor) => {
    const body = requireObject(r.body, ["proposal_hash"]);
    return review.publish(
      actor,
      identifier(param(r)),
      body.proposal_hash,
      keyed(r),
    );
  });
  internal("POST", "/restore", async (r, actor) => {
    const body = requireObject(r.body, [
      "namespace",
      "release_id",
      "expected_generation",
      "reason",
    ]);
    return review.restore(
      actor,
      namespace(body.namespace),
      identifier(body.release_id),
      generation(body.expected_generation),
      string(body.reason, 600),
      keyed(r),
    );
  });
  internal("POST", "/demo/reset", async (r, actor) => {
    const body = requireObject(r.body, ["expected_generation", "reason"]);
    return review.resetDemo(
      actor,
      generation(body.expected_generation),
      string(body.reason, 600),
      keyed(r),
    );
  });
  app.get("/api/v1/course-demo", async (r, reply) => {
    reply.header("Cache-Control", "no-store");
    requireObject(r.query ?? {}, []);
    return envelope(r, await review.course());
  });
  app.get("/api/v1/course-demo/screen", async (r, reply) => {
    reply.header("Cache-Control", "no-store");
    const q = requireObject(r.query ?? {}, [
      "version",
      "profile",
      "release_id",
    ]);
    if (
      (q.version !== "before" && q.version !== "active") ||
      (q.profile !== "target" && q.profile !== "control")
    )
      throw invalid();
    return envelope(
      r,
      await review.screenCourse(
        q.version,
        q.profile,
        q.release_id === undefined ? undefined : identifier(q.release_id),
      ),
    );
  });
  app.get("/api/v1/course-demo/compare", async (r, reply) => {
    reply.header("Cache-Control", "no-store");
    const q = requireObject(r.query ?? {}, ["profile", "release_id"]);
    if (q.profile !== "target" && q.profile !== "control") throw invalid();
    const [before, after] = await Promise.all([
      review.screenCourse("before", q.profile),
      review.screenCourse(
        "active",
        q.profile,
        q.release_id === undefined ? undefined : identifier(q.release_id),
      ),
    ]);
    const changed = after.result.condition_states
      .filter((rule) =>
        before.result.condition_states.some(
          (old) => old.rule_id === rule.rule_id && old.status !== rule.status,
        ),
      )
      .map(({ rule_id }) => rule_id);
    return envelope(r, {
      mode: "course_demo",
      labels: after.labels,
      before,
      after,
      changed_rule_ids: changed,
    });
  });
}
