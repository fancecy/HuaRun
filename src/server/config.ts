import path from "node:path";
import { AppError } from "../shared/types.js";
export type PublicLivePolicy = {
  id: string;
  amount: number;
  currency: string;
  maxAttempts: number;
  ownerAttempts: number;
  opensAt: number;
  closesAt: number;
};
export type Config = {
  appEnv: string;
  dataMode: string;
  replay: boolean;
  catalogueRecommendations: boolean;
  provider: "mock" | "deepseek";
  baseUrl: string;
  model: string;
  apiKey?: string;
  liveApproved: boolean;
  runtimeDir: string;
  database?: { url: string; authToken?: string; namespace: string };
  durableExecution: boolean;
  cloud: boolean;
  publicLive?: PublicLivePolicy;
  reviewerVerifier?: string;
  reviewerSigningSecret?: string;
  policyLiveEnabled: boolean;
  policyLiveNamespaces: readonly ("genuine" | "demo")[];
  ruleRegistryDir?: string;
  replayFixtureFile?: string;
  port: number;
  origin: string;
  timeoutMs: number;
  deadlineMs: number;
  retries: number;
  concurrency: number;
  queueLimit: number;
  attemptLimit: number;
  maxTokens: number;
  scenario: string;
  budgetAmount: number;
  inputPrice: number;
  outputPrice: number;
  pricingVersion: string;
  liveMaxAttempts: number;
};
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Config {
  const num = (key: string, d: number, min = 1, max = 1e7) => {
    const n = Number(env[key] ?? d);
    if (!Number.isInteger(n) || n < min || n > max)
      throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
    return n;
  };
  const cloud = env.VERCEL === "1";
  const appEnv = env.APP_ENV || (cloud ? "production" : "development"),
    dataMode = env.DATA_MODE || "published_only",
    provider = env.LLM_PROVIDER || "mock";
  if (
    !["development", "test", "production"].includes(appEnv) ||
    !["published_only", "baseline_replay"].includes(dataMode) ||
    !["mock", "deepseek"].includes(provider)
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  if (
    dataMode === "baseline_replay" &&
    (cloud || appEnv === "production" || env.ENABLE_BASELINE_REPLAY !== "true")
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  if (
    env.PUBLIC_CATALOGUE_RECOMMENDATIONS !== undefined &&
    !["true", "false"].includes(env.PUBLIC_CATALOGUE_RECOMMENDATIONS)
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  const baseUrl = env.LLM_BASE_URL || "https://api.deepseek.com";
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "api.deepseek.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["", "/"].includes(url.pathname)
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  const liveApproved =
    env.LIVE_SMOKE_ENABLED === "true" && env.LIVE_API_USER_APPROVED === "true";
  if (cloud && appEnv !== "production")
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  const explicitDatabase = Boolean(env.DATABASE_URL || env.DATABASE_AUTH_TOKEN);
  const rawDatabase = explicitDatabase
    ? env.DATABASE_URL
    : env.TURSO_DATABASE_URL;
  const databaseAuthToken = explicitDatabase
    ? env.DATABASE_AUTH_TOKEN
    : env.TURSO_AUTH_TOKEN;
  const namespace = env.DATABASE_NAMESPACE;
  let database: Config["database"];
  if (rawDatabase) {
    try {
      const target = new URL(rawDatabase);
      const remote = ["libsql:", "https:"].includes(target.protocol);
      const offline =
        target.protocol === "file:" && appEnv === "test" && !cloud;
      if (
        (!remote && !offline) ||
        target.username ||
        target.password ||
        target.search ||
        target.hash ||
        !namespace ||
        !/^[a-z][a-z0-9-]{2,62}$/.test(namespace) ||
        (remote && !databaseAuthToken)
      )
        throw new Error("database");
      database = {
        url: rawDatabase,
        authToken: databaseAuthToken,
        namespace,
      };
    } catch {
      throw new AppError("DATABASE_NOT_CONFIGURED", 503);
    }
  }
  if ((cloud || appEnv === "production" || databaseAuthToken) && !database)
    throw new AppError("DATABASE_NOT_CONFIGURED", 503);
  if (
    cloud &&
    (!["preview", "production"].includes(env.VERCEL_ENV ?? "") ||
      !database?.namespace.startsWith(env.VERCEL_ENV + "-"))
  )
    throw new AppError("DATABASE_NOT_CONFIGURED", 503);
  const origin = env.APP_ORIGIN || "http://127.0.0.1:5173";
  if (cloud || appEnv === "production") {
    try {
      const publicOrigin = new URL(origin);
      if (
        publicOrigin.protocol !== "https:" ||
        publicOrigin.origin !== origin ||
        !publicOrigin.hostname.includes(".") ||
        publicOrigin.hostname === "127.0.0.1"
      )
        throw new Error("origin");
    } catch {
      throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
    }
  }
  const policyLiveNamespaces = (env.POLICY_LIVE_NAMESPACES || "demo").split(
    ",",
  );
  if (
    policyLiveNamespaces.some(
      (item) => item !== "demo" && item !== "genuine",
    ) ||
    new Set(policyLiveNamespaces).size !== policyLiveNamespaces.length
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  let publicLive: PublicLivePolicy | undefined;
  if (env.PUBLIC_LIVE_ENABLED === "true") {
    const id = env.PUBLIC_LIVE_BUDGET_ID ?? "";
    const currency = env.PUBLIC_LIVE_BUDGET_CURRENCY ?? "";
    const amount = Number(env.PUBLIC_LIVE_BUDGET_AMOUNT);
    const opensAt = Date.parse(env.PUBLIC_LIVE_WINDOW_START ?? "");
    const closesAt = Date.parse(env.PUBLIC_LIVE_WINDOW_END ?? "");
    const maxAttempts = num("PUBLIC_LIVE_MAX_ATTEMPTS", 0, 1, 10000);
    const ownerAttempts = num(
      "PUBLIC_LIVE_OWNER_MAX_ATTEMPTS",
      0,
      1,
      maxAttempts,
    );
    if (
      !database ||
      provider !== "deepseek" ||
      !/^[a-z0-9-]{3,63}$/.test(id) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !Number.isFinite(opensAt) ||
      !Number.isFinite(closesAt) ||
      opensAt >= closesAt
    )
      throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
    publicLive = {
      id,
      amount,
      currency,
      maxAttempts,
      ownerAttempts,
      opensAt,
      closesAt,
    };
  }
  // Read credentials only for an explicitly authorized server operating mode.
  const apiKey =
    provider === "deepseek" && (liveApproved || publicLive)
      ? env.LLM_API_KEY
      : undefined;
  const runtimeDir = path.resolve(env.RUNTIME_DATA_DIR || ".runtime");
  if (/(?:^|\/)(?:client|public|dist)(?:\/|$)/.test(runtimeDir))
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  return {
    appEnv,
    dataMode,
    replay: dataMode === "baseline_replay",
    catalogueRecommendations:
      dataMode === "published_only" &&
      (env.PUBLIC_CATALOGUE_RECOMMENDATIONS === undefined
        ? appEnv !== "test"
        : env.PUBLIC_CATALOGUE_RECOMMENDATIONS === "true"),
    provider: provider as Config["provider"],
    baseUrl: url.origin,
    model: env.LLM_MODEL || "deepseek-flash",
    apiKey,
    liveApproved,
    runtimeDir,
    database,
    cloud,
    publicLive,
    reviewerVerifier: env.REVIEWER_PASSWORD_VERIFIER || undefined,
    reviewerSigningSecret: env.REVIEWER_SESSION_SIGNING_SECRET || undefined,
    policyLiveEnabled: env.POLICY_LIVE_ENABLED === "true",
    policyLiveNamespaces: policyLiveNamespaces as ("genuine" | "demo")[],
    durableExecution: Boolean(database) || env.EXECUTION_MODE === "durable",
    ruleRegistryDir: env.RULE_REGISTRY_DIR
      ? path.resolve(env.RULE_REGISTRY_DIR)
      : undefined,
    replayFixtureFile: env.RULE_REPLAY_FIXTURES_FILE
      ? path.resolve(env.RULE_REPLAY_FIXTURES_FILE)
      : undefined,
    port: num("PORT", 3100, 1024, 65535),
    origin,
    timeoutMs: num("LLM_TIMEOUT_MS", 30000, 1, 30000),
    deadlineMs: num("TURN_DEADLINE_MS", 120000, 1, 120000),
    retries: num("LLM_MAX_RETRIES", 1, 0, 1),
    concurrency: num("LLM_MAX_CONCURRENCY", 1, 1, 1),
    queueLimit: 5,
    attemptLimit: num("TURN_MAX_HTTP_ATTEMPTS", 4, 1, 4),
    maxTokens: num("TURN_MAX_OUTPUT_TOKENS", 2048, 1, 2048),
    scenario: appEnv === "test" ? env.MOCK_SCENARIO || "success" : "success",
    budgetAmount: Number(env.LIVE_SMOKE_BUDGET_AMOUNT || 0),
    inputPrice: Number(env.LIVE_INPUT_PRICE_PER_MILLION || 0),
    outputPrice: Number(env.LIVE_OUTPUT_PRICE_PER_MILLION || 0),
    pricingVersion: env.LIVE_PRICING_VERSION || "",
    liveMaxAttempts: num("LIVE_SMOKE_MAX_HTTP_ATTEMPTS", 8, 1, 8),
  };
}
export function providerReady(c: Config) {
  return (
    c.provider === "mock" ||
    Boolean(
      (c.liveApproved || c.publicLive) &&
      c.apiKey &&
      c.model &&
      Number.isFinite(c.publicLive?.amount ?? c.budgetAmount) &&
      (c.publicLive?.amount ?? c.budgetAmount) > 0 &&
      Number.isFinite(c.inputPrice) &&
      c.inputPrice > 0 &&
      Number.isFinite(c.outputPrice) &&
      c.outputPrice > 0 &&
      c.pricingVersion,
    )
  );
}
