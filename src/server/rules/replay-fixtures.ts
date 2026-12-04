import { isIP } from "node:net";
import { ajv } from "../../shared/schema.js";
import {
  assertUserAgentProfile,
  userAgentProfileSchema,
  type UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import { AppError } from "../../shared/types.js";
import type { Config } from "../config.js";
import { readBoundedFile, sha256 } from "./release-reader.js";

export type ReplayAccess = { remoteAddress: string };
type FixtureManifest = {
  schema_version: "huarun-replay-fixtures-1";
  fixtures: Array<{ fixture_id: string; profile: UserAgentProfile }>;
};

const validateManifest = ajv.compile<FixtureManifest>({
  type: "object",
  properties: {
    schema_version: { const: "huarun-replay-fixtures-1" },
    fixtures: {
      type: "array",
      minItems: 1,
      maxItems: 128,
      items: {
        type: "object",
        properties: {
          fixture_id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" },
          profile: userAgentProfileSchema,
        },
        required: ["fixture_id", "profile"],
        additionalProperties: false,
      },
    },
  },
  required: ["schema_version", "fixtures"],
  additionalProperties: false,
});

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => JSON.stringify(key) + ":" + canonicalJson(item))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

export function loopback(address: string) {
  const local = address.replace(/^::ffff:/i, "");
  return local === "::1" || (isIP(local) === 4 && local.startsWith("127."));
}

const rejected = () => new AppError("BASELINE_REPLAY_NOT_ALLOWED", 403);

export function requireReplayFixture(
  config: Config,
  profile: unknown,
  access: ReplayAccess,
) {
  if (
    !config.replay ||
    config.dataMode !== "baseline_replay" ||
    !["development", "test"].includes(config.appEnv) ||
    !loopback(access.remoteAddress) ||
    !config.replayFixtureFile
  )
    throw rejected();
  try {
    const origin = new URL(config.origin);
    if (
      origin.hostname !== "localhost" &&
      !loopback(origin.hostname.replace(/^\[|\]$/g, ""))
    )
      throw rejected();
    const manifest: unknown = JSON.parse(
      readBoundedFile(config.replayFixtureFile, 1024 * 1024).toString(),
    );
    if (!validateManifest(manifest)) throw rejected();
    assertUserAgentProfile(profile);
    const candidates = new Map<string, string>();
    const fixtureIds = new Set<string>();
    for (const fixture of manifest.fixtures) {
      assertUserAgentProfile(fixture.profile);
      const digest = sha256(canonicalJson(fixture.profile));
      if (fixtureIds.has(fixture.fixture_id) || candidates.has(digest))
        throw rejected();
      candidates.set(digest, fixture.fixture_id);
      fixtureIds.add(fixture.fixture_id);
    }
    const fixtureId = candidates.get(sha256(canonicalJson(profile)));
    if (!fixtureId) throw rejected();
    return fixtureId;
  } catch {
    throw rejected();
  }
}
