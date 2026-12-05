import { catalogueSource, withPrimarySource } from "./rules/primary-source.js";
import type { fetchPolicySource } from "./policy/acquisition.js";
import { installPolicyRoutes } from "./policy/routes.js";
import { versions } from "./provenance.js";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { AppError, safeError } from "../shared/types.js";
import { assertProfile, requireObject } from "../shared/schema.js";
import { liveFixtures } from "../shared/live-fixtures.js";
import { loadConfig, providerReady, type Config } from "./config.js";
import { Store, hash, id, type Turn } from "./storage/store.js";
import { UserAgentSessions } from "./storage/user-agent-sessions.js";
import {
  getBaselinePathwayDetails,
  type PathwayId,
} from "./adapters/module-adapters.js";
import { UserAgentRules } from "./rules/user-agent-rules.js";
import {
  candidateMembersFor,
  legacyTriageVersion,
  projectStoredTriage,
  triageCategories,
  triageVersion,
  type TriageCategory,
} from "./rules/pathway-triage.js";
import {
  recommendationPolicy,
  referenceSummary,
} from "./rules/reference-policy.js";
import type { RuleProvenance } from "./rules/rule-types.js";
import {
  MockProvider,
  DeepSeekProvider,
  type Provider,
} from "./llm/provider.js";
import { Orchestrator } from "./agents/orchestrator.js";
import { UserAgentWorkflow } from "./agents/user-agent-workflow.js";
import {
  parseUserAgentTurn,
  type TurnInput,
} from "./agents/user-agent-tools.js";
import {
  requireUserAgentLiveStep,
  type UserAgentLiveBudget,
} from "./agents/user-agent-live.js";
import type { UserAgentContext } from "./storage/user-agent-sessions.js";
import { canonicalJson, loopback } from "./rules/replay-fixtures.js";
import {
  activityTime,
  parseExperimentActivity,
} from "./storage/experiment-activity.js";

import {
  catalogue,
  catalogueDetail,
  COUNTRY_EN,
  ENGINE_VERSION,
  ADAPTER_VERSION,
} from "./adapters/main.js";
import { baselineIdentity } from "./generated/build-info.js";
import { fileURLToPath } from "node:url";

export async function createApp(
  config: Config = loadConfig(),
  provider?: Provider,
  options: {
    serveStatic?: boolean;
    policyFetcher?: typeof fetchPolicySource;
  } = {},
) {
  const baseline = baselineIdentity;
  const store = await Store.open(config.runtimeDir, config.database);
  const userAgentSessions = new UserAgentSessions(
    store,
    Date.now,
    config.replay ? "baseline_replay" : "published_only",
  );
  const userAgentRules = new UserAgentRules(store, userAgentSessions, config);
  await userAgentSessions.purgeExpired();
  const providerInstance =
    provider ??
    (config.provider === "mock"
      ? new MockProvider(config.scenario)
      : new DeepSeekProvider(config));
  const orchestrator = new Orchestrator(store, providerInstance, config);
  const userAgentWorkflow = new UserAgentWorkflow(
    store,
    userAgentSessions,
    userAgentRules,
    providerInstance,
    config,
  );
  const app = Fastify({
    logger: false,
    bodyLimit: 65536,
    genReqId: () => id(),
  });
  await app.register(cookie);
  const meta = async (
    request: any,
    context?: { id?: string; profileId: string; createdAt?: number },
  ) => {
    const trace = context?.id
      ? await store.trace(context.id)
      : { invocations: [], tools: [] };
    return {
      ...versions,
      request_id: request.id,
      data_mode: config.dataMode,
      baseline_commit: baseline.commit,
      baseline_hash: baseline.hash,
      release_id: null,
      release_hash: null,
      engine_version: ENGINE_VERSION,
      adapter_versions: {
        main: ADAPTER_VERSION,
        student: "catalogue-1",
        hk: "catalogue-1",
      },
      provider_kind: config.provider,
      model: config.model,
      execution_mode: config.provider === "mock" ? "mock" : "live",
      profile_revision_id: context?.profileId ?? null,
      as_of: new Date(context?.createdAt ?? Date.now()).toISOString(),
      invocation_ids: trace.invocations.map((i: any) => i.invocation_id),
      tool_call_ids: trace.tools.map((t: any) => t.tool_call_id),
      // Retain earlier aliases for existing clients; canonical fields above follow SPEC 6.2.
      provider: config.provider,
      baseline_manifest_sha256: baseline.hash,
      rule_release_id: null,
      adapter_version: ADAPTER_VERSION,
    };
  };
  app.setErrorHandler(async (error: any, request, reply) => {
    reply
      .code(
        error instanceof AppError
          ? error.status
          : error.statusCode === 413
            ? 413
            : error.statusCode === 400
              ? 400
              : 500,
      )
      .send({
        error: safeError(
          error instanceof AppError
            ? error
            : new AppError(
                error.statusCode === 413 || error.statusCode === 400
                  ? "VALIDATION_ERROR"
                  : "INTERNAL_ERROR",
                error.statusCode || 500,
              ),
        ),
        meta: await meta(request),
      });
  });
  const owner = (request: any) => {
    const value = request.cookies.hu_owner;
    if (typeof value !== "string" || value.length < 32)
      throw new AppError("UNAUTHORIZED", 401);
    return hash(value);
  };
  const session = async (request: any) => {
    const authenticatedOwner = owner(request);
    const s = await store.session(request.params.id);
    if (!s || s.owner !== authenticatedOwner)
      throw new AppError("NOT_FOUND", 404);
    await userAgentSessions.requireActive(s);
    return s;
  };
  const userAgentSession = async (request: any) => {
    const current = await session(request);
    if (current.workflow !== "user_agent") throw new AppError("NOT_FOUND", 404);
    return current;
  };
  const protect = (request: any, s?: any) => {
    if (request.headers.origin !== config.origin)
      throw new AppError("FORBIDDEN", 403);
    if (s && request.headers["x-csrf-token"] !== s.csrf)
      throw new AppError("FORBIDDEN", 403);
  };
  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Request-Id", request.id);
    if (
      /^\/api\/v1\/(?:sessions|comparisons|internal)(?:[/?]|$)/.test(
        request.url,
      )
    )
      reply.header("Cache-Control", "no-store");
    if (
      /^\/(?:api|health)\//.test(request.url) &&
      !(await orchestrator.durable.countRequest("http", request.ip, 240))
    ) {
      reply.header("retry-after", "60");
      throw new AppError("RATE_LIMITED", 429, true);
    }
  });
  app.get("/health/live", async (request) => ({
    data: { status: "live", runtime_node_version: process.version },
    meta: await meta(request),
  }));
  app.get("/health/ready", async (request, reply) => {
    let dataReady = config.replay;
    if (!dataReady) {
      try {
        await userAgentRules.activeRelease();
        dataReady = true;
      } catch {
        dataReady = false;
      }
    }
    const ready = providerReady(config) && dataReady;
    if (!ready) reply.code(503);
    return {
      data: {
        status: ready ? "ready" : "blocked",
        provider_ready: ready,
        data_ready: dataReady,
        provider_calls: 0,
      },
      meta: await meta(request),
    };
  });
  app.get("/api/v1/config", async (request) => ({
    data: {
      mode: config.dataMode,
      provider: config.provider,
      replay: config.replay,
      durable_execution: config.durableExecution,
      destinations: Object.entries(COUNTRY_EN).map(([value, label]) => ({
        value,
        label,
      })),
      catalogue_counts: { main: 171, student: 14, hk: 5 },
      ...(config.catalogueRecommendations
        ? {
            recommendation_policy: recommendationPolicy,
            pathway_triage: { schema_version: triageVersion },
          }
        : {}),
      warning:
        "Unreviewed baseline. Native engine states are not immigration eligibility.",
    },
    meta: await meta(request),
  }));
  app.post("/api/v1/sessions", async (request, reply) => {
    protect(request);
    const body = requireObject(request.body ?? {}, ["workflow"]);
    if (body.workflow !== undefined && body.workflow !== "user_agent")
      throw new AppError("VALIDATION_ERROR", 422);
    let secret = request.cookies.hu_owner;
    if (!secret || secret.length < 32) secret = randomBytes(32).toString("hex");
    reply.setCookie("hu_owner", secret, {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: config.origin.startsWith("https:"),
      maxAge: 86400,
    });
    reply.code(201);
    if (body.workflow === "user_agent") {
      const data = await userAgentSessions.create(hash(secret));
      reply.header("etag", String(data.revision));
      return {
        data,
        meta: await meta(request, { profileId: data.profile_revision_id }),
      };
    }
    const s = await store.createSession(hash(secret));
    return {
      data: {
        session_id: s.id,
        csrf_token: s.csrf,
        profile_revision_id: s.profileId,
        revision: s.revision,
        profile: s.profile,
      },
      meta: await meta(request, { profileId: s.profileId }),
    };
  });
  app.get("/api/v1/sessions/:id", async (request, reply) => {
    const data = await userAgentSessions.view(await userAgentSession(request));
    reply.header("etag", String(data.revision));
    return {
      data,
      meta: await meta(request, { profileId: data.profile_revision_id }),
    };
  });
  app.get("/api/v1/sessions/:id/profile", async (request, reply) => {
    const {
      profile,
      revision,
      profile_revision_id,
      profile_provenance,
      pending_patch,
    } = await userAgentSessions.view(await userAgentSession(request));
    reply.header("etag", String(revision));
    return {
      data: {
        profile,
        revision,
        profile_revision_id,
        profile_provenance,
        pending_patch,
      },
      meta: await meta(request, { profileId: profile_revision_id }),
    };
  });
  app.delete("/api/v1/sessions/:id", async (request, reply) => {
    const current = await userAgentSession(request);
    protect(request, current);
    requireObject(request.body ?? {}, []);
    for (const turnId of await userAgentSessions.clear(
      current,
      request.headers["if-match"],
    ))
      await orchestrator.cancel(turnId);
    return reply.code(204).send();
  });
  app.post("/api/v1/sessions/:id/messages", async (request, reply) => {
    const current = await userAgentSession(request);
    protect(request, current);
    const body = requireObject(request.body, [
      "message",
      "expected_profile_revision_id",
      "client_monotonic_ms",
    ]);
    const data = await userAgentSessions.appendMessage(
      current,
      body.expected_profile_revision_id,
      body.message,
      request.headers["idempotency-key"],
      activityTime(body.client_monotonic_ms),
    );
    reply.code(data.replayed ? 200 : 201);
    return {
      data,
      meta: await meta(request, {
        profileId: data.session.profile_revision_id,
      }),
    };
  });
  app.post<{ Params: { id: string; patchId: string } }>(
    "/api/v1/sessions/:id/profile/candidates/:patchId/resolve",
    async (request, reply) => {
      const current = await userAgentSession(request);
      protect(request, current);
      const body = requireObject(request.body, ["decisions"]);
      const data = await userAgentSessions.resolvePatch(
        current,
        request.headers["if-match"],
        request.params.patchId,
        body.decisions,
      );
      reply.header("etag", String(data.revision));
      return {
        data,
        meta: await meta(request, { profileId: data.profile_revision_id }),
      };
    },
  );
  app.patch("/api/v1/sessions/:id/profile", async (request, reply) => {
    const s = await session(request);
    protect(request, s);
    if (s.workflow === "user_agent") {
      const body = requireObject(request.body, [
        "profile",
        "reset_employment_offer",
      ]);
      if (
        body.reset_employment_offer !== undefined &&
        typeof body.reset_employment_offer !== "boolean"
      )
        throw new AppError("VALIDATION_ERROR", 422);
      const data = await userAgentSessions.editProfile(
        s,
        request.headers["if-match"],
        body.profile,
        body.reset_employment_offer,
      );
      reply.header("etag", String(data.revision));
      return {
        data,
        meta: await meta(request, { profileId: data.profile_revision_id }),
      };
    }
    const revision = request.headers["if-match"];
    if (!revision) throw new AppError("PRECONDITION_REQUIRED", 428);
    if (revision !== String(s.revision))
      throw new AppError("REVISION_MISMATCH", 412);
    const body = requireObject(request.body, ["profile"]);
    assertProfile(body.profile);
    const next = await store.updateProfile(s, {
      ...s.profile,
      ...body.profile,
    });
    reply.header("etag", String(next.revision));
    return {
      data: {
        profile: next.profile,
        revision: next.revision,
        profile_revision_id: next.profileId,
      },
      meta: await meta(request, { profileId: next.profileId }),
    };
  });
  const configuredPublic = (budgetId: string) => {
    const policy = config.publicLive;
    if (!policy || policy.id !== budgetId || !providerReady(config))
      throw new AppError("USER_AGENT_LIVE_NOT_AUTHORIZED", 403);
    if (Date.now() < policy.opensAt || Date.now() >= policy.closesAt)
      throw new AppError("BUDGET_EXCEEDED", 409);
  };
  const userJob = (
    turn: Turn,
    context: UserAgentContext,
    message: string,
    input: Pick<TurnInput, "scope"> & {
      action: NonNullable<TurnInput["action"]>;
    },
    remoteAddress: string,
    stepId?: string | string[],
    liveBudget?: UserAgentLiveBudget,
    publicBudgetId?: string,
  ) => ({
    liveBudget,
    publicBudgetOwner: publicBudgetId ? context.owner : undefined,
    async guard() {
      await userAgentSessions.screeningProfile(context);
      if (providerInstance.kind !== "deepseek") return;
      if (publicBudgetId) {
        configuredPublic(publicBudgetId);
        return;
      }
      const current = (await store.session(context.sessionId))!;
      const approved = requireUserAgentLiveStep(
        config,
        remoteAddress,
        current,
        input,
        message,
        stepId,
      );
      if (canonicalJson(approved) !== canonicalJson(liveBudget))
        throw new AppError("USER_AGENT_LIVE_NOT_AUTHORIZED", 403);
    },
    async verifyResult(result: Record<string, unknown>) {
      if (result.provenance)
        await userAgentRules.assertResultProvenance(
          context.sessionId,
          context.owner,
          { remoteAddress },
          result.provenance as RuleProvenance,
        );
    },
    run: (
      invoke: import("./agents/orchestrator.js").AgentInvoke,
      current: () => Promise<void>,
    ) =>
      userAgentWorkflow.run(
        {
          turn,
          context,
          message,
          remoteAddress,
          action: input.action,
          scope: input.scope,
          durable: config.durableExecution,
        },
        invoke,
        current,
      ),
  });
  app.post("/api/v1/sessions/:id/turns", async (request, reply) => {
    const s = await session(request);
    protect(request, s);
    if (s.workflow === "user_agent") {
      const input = parseUserAgentTurn(request.body);
      const key = request.headers["idempotency-key"];
      if (typeof key !== "string" || key.length < 8 || key.length > 128)
        throw new AppError("VALIDATION_ERROR", 422);
      const remoteAddress = request.ip;
      const stepId = request.headers["x-ua04-live-step"];
      let budget: UserAgentLiveBudget | undefined;
      const publicBudgetId =
        providerInstance.kind === "deepseek"
          ? config.publicLive?.id
          : undefined;
      const admitted = await userAgentSessions.acceptAgentTurn(
        s,
        {
          revision: input.expected_profile_revision_id,
          newMessage: input.message,
          clientMs: input.client_monotonic_ms,
          requestId: request.id,
          key,
          bodyHash: hash(canonicalJson(input)),
        },
        (current, actualMessage) => {
          if (!config.durableExecution) orchestrator.assertQueueCapacity();
          if (providerInstance.kind !== "deepseek") return;
          if (publicBudgetId) configuredPublic(publicBudgetId);
          else
            budget = requireUserAgentLiveStep(
              config,
              remoteAddress,
              current,
              input,
              actualMessage,
              stepId,
            );
        },
        config.durableExecution
          ? (turn, context) =>
              orchestrator.durable.admit(
                turn,
                {
                  kind: "user_agent",
                  context,
                  input: { action: input.action, scope: input.scope },
                  liveStep:
                    typeof stepId === "string" && budget ? stepId : undefined,
                  liveBudget: budget,
                  publicBudgetId,
                },
                config.deadlineMs,
                config.queueLimit,
              )
          : undefined,
        config.durableExecution
          ? (owner) => orchestrator.durable.reapOwner(owner)
          : undefined,
      );
      if (!admitted.replayed && !config.durableExecution) {
        const { turn, context, message } = admitted;
        orchestrator.enqueueUserAgent(
          turn,
          userJob(turn, context, message, input, remoteAddress, stepId, budget),
        );
      }
      reply.code(202);
      return {
        data: {
          turn_id: admitted.turn.id,
          status_url: `/api/v1/sessions/${s.id}/turns/${admitted.turn.id}`,
          replayed: admitted.replayed,
        },
        meta: await meta(request, admitted.turn),
      };
    }
    const body = requireObject(request.body, [
      "message",
      "expected_profile_revision_id",
    ]);
    if (request.headers["x-synthetic-input"] !== "true")
      throw new AppError("VALIDATION_ERROR", 422, false, {
        required: "synthetic_input_declaration",
      });
    if (
      typeof body.message !== "string" ||
      !body.message.trim() ||
      body.message.length > 8000
    )
      throw new AppError("VALIDATION_ERROR", 422);
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || key.length < 8 || key.length > 128)
      throw new AppError("VALIDATION_ERROR", 422);
    const message = body.message;
    const outcome = await store.transaction(async () => {
      const current = await store.session(s.id);
      if (!current || current.owner !== s.owner)
        throw new AppError("NOT_FOUND", 404);
      const route = "/sessions/" + s.id + "/turns";
      const bodyHash = hash(JSON.stringify(body));
      const old = await store.idem(current.owner, route, key);
      if (old) {
        if (old.body_hash !== bodyHash)
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        const turn = await store.turn(old.turn_id);
        if (!turn) throw new AppError("NOT_FOUND", 404);
        return { turn, replayed: true, profile: current.profile };
      }
      if (body.expected_profile_revision_id !== current.profileId)
        throw new AppError("STALE_PROFILE", 409);
      if (!providerReady(config))
        throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
      if (config.provider === "deepseek") {
        const fixture = liveFixtures.find(
          (f) => f.fixture_id === request.headers["x-live-fixture-id"],
        );
        if (
          !config.liveApproved ||
          !fixture ||
          hash(JSON.stringify(fixture.profile)) !==
            hash(JSON.stringify(current.profile)) ||
          fixture.message !== message
        )
          throw new AppError("FORBIDDEN", 403);
      }
      if (config.durableExecution)
        await orchestrator.durable.reapOwner(current.owner);
      if (await store.busyOwner(current.owner))
        throw new AppError("SESSION_BUSY", 409);
      if (!config.replay) throw new AppError("NO_PUBLISHED_RELEASE", 409);
      if (!config.durableExecution) orchestrator.assertQueueCapacity();
      const turn = await store.createTurn(current, request.id);
      if (config.durableExecution)
        await orchestrator.durable.admit(
          turn,
          { kind: "foundation", message },
          config.deadlineMs,
          config.queueLimit,
        );
      await store.saveIdem(current.owner, route, key, bodyHash, turn.id);
      return { turn, replayed: false, profile: current.profile };
    });
    if (!outcome.replayed && !config.durableExecution)
      orchestrator.enqueue(outcome.turn, outcome.profile, message);
    reply.code(202);
    return {
      data: {
        turn_id: outcome.turn.id,
        status_url: `/api/v1/sessions/${s.id}/turns/${outcome.turn.id}`,
        replayed: outcome.replayed,
      },
      meta: await meta(request, outcome.turn),
    };
  });

  const turnFor = async (request: any) => {
    const s = await session(request),
      t = await store.turn(request.params.tid);
    if (!t || t.sessionId !== s.id) throw new AppError("NOT_FOUND", 404);
    return t;
  };
  app.get("/api/v1/sessions/:id/turns/:tid", async (request) => {
    const t = await turnFor(request),
      query = request.query as any;
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20)),
      offset = Number(query.cursor || 0);
    if (!Number.isInteger(offset) || offset < 0)
      throw new AppError("VALIDATION_ERROR", 422);
    let result = t.result;
    if (
      result?.triage?.schema_version === legacyTriageVersion &&
      result.provenance?.profile_revision_id === t.profileId &&
      Array.isArray(result.results)
    ) {
      const pinned = await store.profileAtRevision(t.sessionId, t.profileId);
      if (pinned)
        result = {
          ...result,
          ...projectStoredTriage(
            result.results,
            pinned,
            result.triage.scope,
            result.provenance,
          ),
        };
    }
    const group = query.group as TriageCategory | undefined;
    if (
      group !== undefined &&
      (!triageCategories.includes(group) || !Number.isInteger(limit))
    )
      throw new AppError("VALIDATION_ERROR", 422);
    if (
      query.pagination_identity !== undefined &&
      (typeof query.pagination_identity !== "string" ||
        !/^[a-f0-9]{64}$/.test(query.pagination_identity))
    )
      throw new AppError("VALIDATION_ERROR", 422);
    if (
      (group !== undefined && !result?.triage) ||
      (query.pagination_identity !== undefined &&
        query.pagination_identity !== result?.triage?.pagination_identity)
    )
      throw new AppError("VERSION_CONFLICT", 409);
    if (result?.results) {
      const membership = group
        ? result.results.filter((row: any) => row.triage?.category === group)
        : result.results;
      const total = membership.length;
      const rows = membership.slice(offset, offset + limit);
      result = {
        ...result,
        ...(result.triage && {
          triage: {
            ...result.triage,
            candidate_members: candidateMembersFor(result.results),
          },
        }),
        results: result.schema_version === "user-agent-result-1" ? rows.map(withPrimarySource) : rows,
        pagination: {
          total,
          next_cursor: offset + limit < total ? String(offset + limit) : null,
        },
      };
    }
    return {
      data: {
        turn_id: t.id,
        state: t.state,
        stage: t.stage,
        stale: t.stale,
        profile_revision_id: t.profileId,
        result,
        error: t.error,
        trace: await store.trace(t.id),
      },
      meta:
        result?.schema_version === "user-agent-result-1"
          ? {
              ...(await meta(request, t)),
              ...result.provenance,
              schema_version: result.schema_version,
              prompt_version: result.prompt_version,
              toolset_version: result.toolset_version,
              rule_release_id: result.provenance?.release_id ?? null,
            }
          : await meta(request, t),
    };
  });
  app.post(
    "/api/v1/sessions/:id/turns/:tid/advance",
    async (request, reply) => {
      const ownerSession = await session(request);
      protect(request, ownerSession);
      requireObject(request.body ?? {}, []);
      const turn = await turnFor(request);
      if (!config.durableExecution) throw new AppError("NOT_FOUND", 404);
      await orchestrator.advance(turn.id, async ({ input }) => {
        const current = await store.session(ownerSession.id);
        if (!current || current.owner !== ownerSession.owner)
          throw new AppError("NOT_FOUND", 404);
        await userAgentSessions.requireActive(current);
        if (current.profileId !== turn.profileId)
          throw new AppError("STALE_PROFILE", 409);
        if (input.kind === "foundation")
          return { profile: current.profile, message: input.message };
        const message = await userAgentSessions.turnMessage(input.context);
        return {
          profile: current.profile,
          message,
          agent: userJob(
            turn,
            input.context,
            message,
            input.input,
            request.ip,
            input.liveStep,
            input.liveBudget,
            input.publicBudgetId,
          ),
        };
      });
      const current = await turnFor(request);
      const pending = current.state === "queued" || current.state === "running";
      return reply.code(pending ? 202 : 200).send({
        data: {
          turn_id: current.id,
          state: current.state,
          stage: current.stage,
        },
        meta: await meta(request, current),
      });
    },
  );
  app.post("/api/v1/sessions/:id/turns/:tid/cancel", async (request) => {
    const s = await session(request);
    protect(request, s);
    const t = await turnFor(request);
    requireObject(request.body ?? {}, []);
    await orchestrator.cancel(t.id);
    return {
      data: { turn_id: t.id, state: (await store.turn(t.id))!.state },
      meta: await meta(request, t),
    };
  });
  const ruleMeta = async (request: unknown, provenance: RuleProvenance) => ({
    ...(await meta(request, { profileId: provenance.profile_revision_id })),
    ...provenance,
    schema_version: "rule-evidence-1",
    rule_release_id: provenance.release_id,
    adapter_version: provenance.adapter_versions.main,
  });
  app.get<{ Params: { id: string; pathway_id: string } }>(
    "/api/v1/sessions/:id/pathways/:pathway_id",
    async (request) => {
      const current = await userAgentSession(request);
      const query = requireObject(request.query ?? {}, ["branch_id"]);
      if (
        query.branch_id !== undefined &&
        (typeof query.branch_id !== "string" ||
          !query.branch_id.length ||
          query.branch_id.length > 160)
      )
        throw new AppError("VALIDATION_ERROR", 422);
      const context = await userAgentRules.bind(current, {
        remoteAddress: request.ip,
      });
      const data = await userAgentRules.getPathwayDetails(
        context,
        request.params.pathway_id,
        query.branch_id,
      );
      return { data, meta: await ruleMeta(request, data.provenance) };
    },
  );
  app.get<{ Params: { id: string; pathway_id: string } }>(
    "/api/v1/sessions/:id/pathways/:pathway_id/evidence",
    async (request) => {
      const current = await userAgentSession(request);
      const query = requireObject(request.query ?? {}, [
        "rule_id",
        "evidence_id",
      ]);
      const selected = (value: unknown) =>
        typeof value === "string" ? [value] : value;
      const context = await userAgentRules.bind(current, {
        remoteAddress: request.ip,
      });
      const data = await userAgentRules.getPolicyEvidence(context, {
        pathway_id: request.params.pathway_id,
        rule_ids: selected(query.rule_id),
        evidence_ids: selected(query.evidence_id),
      });
      return { data, meta: await ruleMeta(request, data.provenance) };
    },
  );
  app.post("/api/v1/sessions/:id/comparisons", async (request, reply) => {
    const current = await userAgentSession(request);
    protect(request, current);
    const { data, replayed } = await userAgentRules.createComparison(
      current,
      { remoteAddress: request.ip },
      request.body,
      request.headers["if-match"],
      request.headers["idempotency-key"],
    );
    reply.code(replayed ? 200 : 201);
    return {
      data: { ...data, replayed },
      meta: await ruleMeta(request, data.provenance),
    };
  });
  app.get<{ Params: { run_id: string } }>(
    "/api/v1/comparisons/:run_id",
    async (request) => {
      requireObject(request.query ?? {}, []);
      const data = await userAgentRules.getComparison(
        owner(request),
        request.params.run_id,
        { remoteAddress: request.ip },
      );
      return { data, meta: await ruleMeta(request, data.provenance) };
    },
  );
  app.post("/api/v1/sessions/:id/experiment/events", async (request) => {
    const current = await userAgentSession(request);
    protect(request, current);
    const data = await userAgentRules.recordExperimentActivity(
      current,
      { remoteAddress: request.ip },
      parseExperimentActivity(request.body),
      request.headers["if-match"],
    );
    return { data, meta: await meta(request) };
  });
  app.get("/api/v1/sessions/:id/experiment/events", async (request) => {
    if (config.appEnv === "production" || !loopback(request.ip))
      throw new AppError("NOT_FOUND", 404);
    requireObject(request.query ?? {}, []);
    const data = await store.transaction(async () => {
      const current = await userAgentSession(request);
      if (request.headers["x-csrf-token"] !== current.csrf)
        throw new AppError("FORBIDDEN", 403);
      return await store.experiments.inspect(current.id);
    }, "read");
    return { data, meta: await meta(request) };
  });
  const cataloguePublication = (
    release: Awaited<ReturnType<UserAgentRules["catalogueReview"]>>,
    pathId: string,
  ) => ({
    primary_source: catalogueSource(pathId, release),
    published_rule_scope: release?.recommendable.has(pathId as PathwayId)
      ? "reviewed_modeled_scope"
      : "catalogue_only",
    published_rule_release_id: release?.release_id ?? null,
    ...(config.catalogueRecommendations
      ? release?.recommendable.has(pathId as PathwayId)
        ? { recommendation_authority: "reviewed_policy" }
        : {
            recommendation_authority: "owner_authorized_reference",
            reference: referenceSummary(
              getBaselinePathwayDetails(pathId as PathwayId),
              new Date().toISOString().slice(0, 10),
            ),
          }
      : {}),
  });
  app.get("/api/v1/pathways", async (request) => {
    const q = request.query as any;
    if (q.module && !["main", "student", "hk"].includes(q.module))
      throw new AppError("VALIDATION_ERROR", 422);
    if (q.destination && !Object.keys(COUNTRY_EN).includes(q.destination))
      throw new AppError("VALIDATION_ERROR", 422);
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 20)),
      offset = Number(q.cursor || 0);
    if (!Number.isInteger(offset) || offset < 0)
      throw new AppError("VALIDATION_ERROR", 422);
    const rows = catalogue.filter(
      (p: any) =>
        (!q.module || p.module === q.module) &&
        (!q.destination || p.destination === q.destination),
    );
    const release = await userAgentRules.catalogueReview();
    return {
      data: {
        items: rows.slice(offset, offset + limit).map((row) => ({
          ...row,
          ...cataloguePublication(release, row.pathway_id),
        })),
        total: rows.length,
        next_cursor:
          offset + limit < rows.length ? String(offset + limit) : null,
      },
      meta: await meta(request),
    };
  });
  app.get("/api/v1/pathways/:pathway_id", async (request) => {
    const p = catalogueDetail((request.params as any).pathway_id);
    if (!p) throw new AppError("NOT_FOUND", 404);
    const release = await userAgentRules.catalogueReview();
    return {
      data: { ...p, ...cataloguePublication(release, p.pathway_id) },
      meta: await meta(request),
    };
  });
  app.get("/api/v1/releases/active", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    requireObject(request.query ?? {}, []);
    const data = await userAgentRules.activeRelease();
    return {
      data,
      meta: {
        ...(await meta(request)),
        release_id: data.release_id,
        rule_release_id: data.release_id,
        release_hash: data.release_hash,
      },
    };
  });
  app.post("/api/v1/sessions/:id/rules/latest", async (request) => {
    const current = await userAgentSession(request);
    protect(request, current);
    requireObject(request.body ?? {}, []);
    const data = await userAgentRules.useLatest(
      current,
      { remoteAddress: request.ip },
      request.headers["if-match"],
    );
    return { data, meta: await ruleMeta(request, data.provenance) };
  });
  installPolicyRoutes(
    app,
    store,
    config,
    providerInstance,
    orchestrator.durable,
    options.policyFetcher,
  );
  const staticRoot = fileURLToPath(new URL("../../client/", import.meta.url));
  if (
    !config.cloud &&
    options.serveStatic !== false &&
    fs.existsSync(path.join(staticRoot, "index.html"))
  ) {
    const { default: staticFiles } = await import("@fastify/static");
    await app.register(staticFiles, { root: staticRoot, prefix: "/" });
    for (const route of ["/course-demo", "/course-demo/", "/course-demo.html"])
      app.get(route, async (_request, reply) =>
        reply.redirect("/assistant", 307),
      );
    for (const page of ["assistant", "policy", "credits"])
      for (const route of ["/" + page, "/" + page + "/"])
        app.get(route, async (_request, reply) =>
          reply.sendFile(page + ".html"),
        );
  }
  const sessionRetirement = config.cloud
    ? undefined
    : setInterval(async () => await userAgentSessions.purgeExpired(), 60_000);
  sessionRetirement?.unref();
  app.addHook("onClose", async () => {
    if (sessionRetirement) clearInterval(sessionRetirement);
    await orchestrator.shutdown();
    store.close();
  });
  return { app, store, orchestrator, userAgentSessions, userAgentRules };
}
