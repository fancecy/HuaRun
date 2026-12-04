import {
  closeSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

const env = process.env;
const selected = process.argv[2];
if (selected === "--manifest") {
  const { userAgentLiveManifestHash } =
    await import("../server/agents/user-agent-live.js");
  const { userAgentLiveCase } =
    await import("../shared/user-agent-live-fixtures.js");
  console.log(
    JSON.stringify({
      case_id: userAgentLiveCase.case_id,
      version: userAgentLiveCase.version,
      sha256: userAgentLiveManifestHash,
    }),
  );
} else if (
  env.UA04_REAL_ENABLED !== "true" ||
  env.UA04_REAL_USER_APPROVED !== "true" ||
  env.LLM_PROVIDER !== "deepseek" ||
  env.LIVE_SMOKE_ENABLED !== "true" ||
  env.LIVE_API_USER_APPROVED !== "true"
) {
  console.log(
    JSON.stringify({
      status: "blocked",
      code: "USER_AGENT_LIVE_NOT_AUTHORIZED",
      provider_calls: 0,
    }),
  );
  process.exitCode = 2;
} else {
  const { readUserAgentLiveBudget, userAgentLiveManifestHash } =
    await import("../server/agents/user-agent-live.js");
  const budget = readUserAgentLiveBudget(env);
  const runtime = env.UA04_REAL_RUNTIME_DIR;
  if (
    !budget ||
    !runtime ||
    !isAbsolute(runtime) ||
    (selected === "--screen-only" &&
      (budget.currency !== "CNY" ||
        budget.amount > 0.75 ||
        budget.maxAttempts > 7))
  ) {
    console.log(
      JSON.stringify({
        status: "blocked",
        code: "USER_AGENT_LIVE_NOT_AUTHORIZED",
        provider_calls: 0,
      }),
    );
    process.exitCode = 2;
  } else {
    const { userAgentLiveCase: fixture } =
      await import("../shared/user-agent-live-fixtures.js");
    const { loadConfig } = await import("../server/config.js");
    const { createApp } = await import("../server/app.js");
    const temporary = mkdtempSync(join(tmpdir(), "huarun-ua04-replay-"));
    const replayFile = join(temporary, "synthetic-fixtures.json");
    writeFileSync(
      replayFile,
      JSON.stringify({
        schema_version: "huarun-replay-fixtures-1",
        fixtures: fixture.profiles.map((profile, n) => ({
          fixture_id: `synthetic-approved-state-${n + 1}`,
          profile,
        })),
      }),
      { mode: 0o600 },
    );
    const origin = "http://127.0.0.1:3100";
    const config = loadConfig({
      ...env,
      APP_ENV: "test",
      APP_ORIGIN: origin,
      DATA_MODE: "baseline_replay",
      ENABLE_BASELINE_REPLAY: "true",
      RULE_REPLAY_FIXTURES_FILE: replayFile,
      RUNTIME_DATA_DIR: runtime,
    });
    let application: Awaited<ReturnType<typeof createApp>> | undefined;
    const turnIds: string[] = [];
    let status = "failed";
    let safeCode = "USER_AGENT_LIVE_ASSERTION_FAILED";
    const requireStatus = (
      response: { statusCode: number; json(): any },
      expected: number,
    ) => {
      if (response.statusCode !== expected) {
        const code = response.json()?.error?.code;
        if (typeof code === "string" && /^[A-Z_]{1,60}$/.test(code))
          safeCode = code;
        throw new Error(safeCode);
      }
      return response.json().data;
    };
    try {
      application = await createApp(config);
      const { app } = application;
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/sessions",
        headers: { origin },
        payload: { workflow: "user_agent" },
      });
      let current = requireStatus(created, 201);
      const cookie = created.cookies[0].name + "=" + created.cookies[0].value;
      const sessionUrl = "/api/v1/sessions/" + current.session_id;
      const headers = { origin, cookie, "x-csrf-token": current.csrf_token };
      const save = async (profile: object) => {
        current = requireStatus(
          await app.inject({
            method: "PATCH",
            url: sessionUrl + "/profile",
            headers: { ...headers, "if-match": String(current.revision) },
            payload: { profile },
          }),
          200,
        );
      };
      const approve = async (patch: any, field: string, value: unknown) => {
        const candidate = patch?.candidates.find(
          (entry: any) =>
            entry.field === field && entry.proposed?.state === "known",
        );
        if (!candidate) throw new Error(safeCode);
        const { canonicalJson } =
          await import("../server/rules/replay-fixtures.js");
        if (canonicalJson(candidate.proposed.value) !== canonicalJson(value))
          throw new Error(safeCode);
        current = requireStatus(
          await app.inject({
            method: "POST",
            url:
              sessionUrl + "/profile/candidates/" + patch.patch_id + "/resolve",
            headers: { ...headers, "if-match": String(current.revision) },
            payload: {
              decisions: patch.candidates.map((entry: any) => ({
                candidate_id: entry.candidate_id,
                action: entry === candidate ? "accept" : "discard",
              })),
            },
          }),
          200,
        );
      };
      const screenOnly = selected === "--screen-only";
      if (screenOnly) {
        try {
          closeSync(
            openSync(join(runtime, "f03-screen-admitted"), "wx", 0o600),
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST")
            safeCode = "USER_AGENT_LIVE_RUN_ATTEMPTED";
          throw error;
        }
      }
      const finalStep = fixture.steps.find(
        ({ id }) => id === "match-and-evidence",
      )!;
      const steps = screenOnly ? [finalStep] : fixture.steps;
      await save(screenOnly ? finalStep.profile : fixture.profiles[0]);
      if (screenOnly) {
        requireStatus(
          await app.inject({
            method: "POST",
            url: sessionUrl + "/messages",
            headers: {
              ...headers,
              "idempotency-key": fixture.version + "-screen-only-context",
            },
            payload: {
              message: finalStep.message,
              expected_profile_revision_id: current.profile_revision_id,
            },
          }),
          201,
        );
      }
      for (const step of steps) {
        const accepted = requireStatus(
          await app.inject({
            method: "POST",
            url: sessionUrl + "/turns",
            headers: {
              ...headers,
              "idempotency-key": fixture.version + "-" + step.id,
              "x-ua04-live-step": step.id,
            },
            payload: {
              expected_profile_revision_id: current.profile_revision_id,
              action: step.action,
              scope: fixture.scope,
              ...(step.action === "message" ? { message: step.message } : {}),
            },
          }),
          202,
        );
        turnIds.push(accepted.turn_id);
        let turn;
        for (
          const limit = Date.now() + config.deadlineMs + 1000;
          Date.now() < limit;
        ) {
          turn = requireStatus(
            await app.inject({ url: accepted.status_url, headers: { cookie } }),
            200,
          );
          if (!["queued", "running"].includes(turn.state)) break;
          await new Promise((resolve) => setTimeout(resolve, 75));
        }
        if (turn?.state !== "succeeded") {
          if (typeof turn?.error?.code === "string") safeCode = turn.error.code;
          throw new Error(safeCode);
        }
        const result = turn.result;
        if (step.id === "extract-age")
          await approve(result.pending_patch, "age", 28);
        if (
          step.id === "question-funding" &&
          (result.kind !== "follow_up" ||
            !result.questions.some(
              (question: any) => question.field === "funds",
            ))
        )
          throw new Error(safeCode);
        if (step.id === "extract-funding") {
          const field = fixture.profiles[2].funds;
          if (field?.state !== "known") throw new Error(safeCode);
          await approve(result.pending_patch, "funds", field.value);
        }
        if (step.id === "match-and-evidence") {
          if (
            result.results.length !== 2 ||
            !turn.trace.tools.some(
              (tool: any) =>
                tool.tool_name === "match_pathways" &&
                tool.status === "completed",
            ) ||
            !turn.trace.tools.some(
              (tool: any) =>
                tool.tool_name === "get_policy_evidence" &&
                tool.status === "completed",
            )
          )
            throw new Error(safeCode);
          requireStatus(
            await app.inject({
              method: "POST",
              url: sessionUrl + "/comparisons",
              headers: {
                ...headers,
                "if-match": String(current.revision),
                "idempotency-key": "ua04-real-suite-comparison",
              },
              payload: {
                profile_revision_id: current.profile_revision_id,
                pathway_ids: fixture.scope.pathway_ids,
                source_turn_ids: [turn.turn_id],
              },
            }),
            201,
          );
        }
      }
      status = "passed";
    } catch {
      process.exitCode = 1;
    } finally {
      const ledger = await application?.store.db
        .prepare("SELECT attempts,reserved FROM live_budget WHERE id=?")
        .get(budget.runId);
      const traces = await Promise.all(
        turnIds.map(async (id) => ({
          turn_id: id,
          ...(await application!.store.trace(id)),
        })),
      );
      console.log(
        JSON.stringify({
          status,
          ...(status === "passed" ? {} : { code: safeCode }),
          case_id: fixture.case_id,
          fixture_manifest_sha256: userAgentLiveManifestHash,
          currency: budget.currency,
          budget_ceiling: budget.amount,
          attempt_cap: budget.maxAttempts,
          attempts: ledger?.attempts ?? 0,
          reserved_estimate: ledger?.reserved ?? 0,
          traces,
        }),
      );
      await application?.app.close();
      rmSync(temporary, { recursive: true, force: true });
    }
  }
}
