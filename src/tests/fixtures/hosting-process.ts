import { createApp } from "../../server/app.js";
import { loadConfig, type PublicLivePolicy } from "../../server/config.js";
import { hash } from "../../server/storage/store.js";
import type { InjectOptions } from "fastify";

type Command = { id: number } & (
  | {
      kind: "start";
      database: string;
      namespace: string;
      fixtures: string;
      origin: string;
    }
  | { kind: "inject"; request: InjectOptions }
  | { kind: "seed-bucket"; source: string }
  | { kind: "reserve"; owner: string; policy: PublicLivePolicy }
  | { kind: "budget"; idPrefix: string }
  | { kind: "close" }
);
let instance: Awaited<ReturnType<typeof createApp>> | undefined;

async function run(command: Command) {
  if (command.kind === "start") {
    instance = await createApp(
      loadConfig({
        APP_ENV: "test",
        APP_ORIGIN: command.origin,
        DATABASE_URL: command.database,
        DATABASE_NAMESPACE: command.namespace,
        RULE_REPLAY_FIXTURES_FILE: command.fixtures,
        DATA_MODE: "baseline_replay",
        ENABLE_BASELINE_REPLAY: "true",
        LLM_PROVIDER: "mock",
        LLM_API_KEY: "",
        LIVE_SMOKE_ENABLED: "false",
        LIVE_API_USER_APPROVED: "false",
        PUBLIC_LIVE_ENABLED: "false",
      }),
    );
    return { pid: process.pid };
  }
  if (!instance) throw new Error("Test instance has not started");
  const { app, store, orchestrator } = instance;
  switch (command.kind) {
    case "inject": {
      const response = await app.inject(command.request);
      return {
        statusCode: response.statusCode,
        headers: response.headers,
        json: response.body ? response.json() : null,
      };
    }
    case "seed-bucket": {
      const windowStart = Math.floor(Date.now() / 60_000) * 60_000;
      await store.transaction(async () => {
        for (const window of [windowStart, windowStart + 60_000])
          await store.db
            .prepare("INSERT INTO request_buckets VALUES('http',?,?,239)")
            .run(hash(command.source), window);
      });
      return null;
    }
    case "reserve":
      return store.transaction(() =>
        orchestrator.durable.reservePublic(
          command.policy,
          command.owner,
          "synthetic-cross-process-pricing",
          0.3,
        ),
      );
    case "budget":
      return store.db
        .prepare("SELECT attempts,reserved FROM live_budget WHERE id=?")
        .get("public:" + command.idPrefix);
    case "close":
      await app.close();
      instance = undefined;
      return null;
  }
}

process.on("message", (command: Command) => {
  void run(command).then(
    (data) => process.send?.({ id: command.id, data }),
    (error: unknown) =>
      process.send?.({
        id: command.id,
        error: error instanceof Error ? error.message : String(error),
      }),
  );
});
process.send?.({ ready: true });
