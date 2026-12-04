import { AppError } from "../../shared/types.js";
import { userAgentLiveCase } from "../../shared/user-agent-live-fixtures.js";
import type { Session } from "../storage/store.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import { sha256 } from "../rules/release-reader.js";
import type { Config } from "../config.js";
import type { parseUserAgentTurn } from "./user-agent-tools.js";

export type UserAgentLiveBudget = {
  runId: string;
  currency: string;
  amount: number;
  maxAttempts: number;
  settingsIdentity?: string;
};
export const userAgentLiveManifestHash = sha256(
  canonicalJson(userAgentLiveCase),
);
export function readUserAgentLiveBudget(
  env: Record<string, string | undefined>,
): UserAgentLiveBudget | undefined {
  const run = env.UA04_REAL_RUN_ID;
  const amount = Number(env.UA04_REAL_BUDGET_AMOUNT);
  const maxAttempts = Number(env.UA04_REAL_MAX_ATTEMPTS);
  const currency = env.UA04_REAL_CURRENCY;
  if (
    env.UA04_REAL_ENABLED !== "true" ||
    env.UA04_REAL_USER_APPROVED !== "true" ||
    env.LIVE_SMOKE_ENABLED !== "true" ||
    env.LIVE_API_USER_APPROVED !== "true" ||
    env.UA04_REAL_FIXTURES_SHA256 !== userAgentLiveManifestHash ||
    !run ||
    !/^[a-zA-Z0-9._-]{8,100}$/.test(run) ||
    !currency ||
    !/^[A-Z]{3}$/.test(currency) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > 64
  )
    return undefined;
  return { runId: "v020-user-agent:" + run, currency, amount, maxAttempts };
}

export function requireUserAgentLiveStep(
  config: Config,
  remoteAddress: string,
  session: Session,
  input: Pick<ReturnType<typeof parseUserAgentTurn>, "action" | "scope">,
  actualMessage: string,
  stepId: unknown,
) {
  const budget = readUserAgentLiveBudget(process.env);
  if (
    !budget ||
    config.appEnv !== "test" ||
    !config.replay ||
    config.provider !== "deepseek"
  )
    throw new AppError("USER_AGENT_LIVE_NOT_AUTHORIZED", 403);
  const origin = new URL(config.origin);
  if (
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress) ||
    !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)
  )
    throw new AppError("USER_AGENT_LIVE_NOT_AUTHORIZED", 403);
  const step = userAgentLiveCase.steps.find(({ id }) => id === stepId);
  if (
    !step ||
    step.action !== input.action ||
    step.message !== actualMessage ||
    canonicalJson(userAgentLiveCase.scope) !== canonicalJson(input.scope) ||
    canonicalJson(step.profile) !== canonicalJson(session.profile)
  )
    throw new AppError("USER_AGENT_LIVE_NOT_AUTHORIZED", 403);
  if (
    !config.liveApproved ||
    !config.apiKey ||
    !config.model ||
    !config.pricingVersion ||
    !Number.isFinite(config.inputPrice) ||
    config.inputPrice <= 0 ||
    !Number.isFinite(config.outputPrice) ||
    config.outputPrice <= 0
  )
    throw new AppError("PROVIDER_NOT_CONFIGURED", 503);
  return {
    ...budget,
    settingsIdentity: sha256(
      canonicalJson({
        fixture_manifest_sha256: userAgentLiveManifestHash,
        pricing_version: config.pricingVersion,
        model: config.model,
        base_url: config.baseUrl,
        input_price: config.inputPrice,
        output_price: config.outputPrice,
        request_limit: config.attemptLimit,
        output_limit: config.maxTokens,
      }),
    ),
  };
}
