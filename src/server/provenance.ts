import {
  baselineIdentity,
  buildNode,
  codeSha,
} from "./generated/build-info.js";
import { hash } from "./storage/store.js";
import type { Config } from "./config.js";
export const versions = {
  code_sha: codeSha,
  baseline_manifest_sha256: baselineIdentity.hash,
  build_node_version: buildNode,
  schema_version: "profile-1/final-1",
  prompt_version: "main-tool-turn-1",
  toolset_version: "match-pathways-1",
};
export const configFingerprint = (c: Config) =>
  hash(
    JSON.stringify({
      provider: c.provider,
      model: c.model,
      baseUrl: c.baseUrl,
      timeout: c.timeoutMs,
      deadline: c.deadlineMs,
      retries: c.retries,
      maxTokens: c.maxTokens,
      dataMode: c.dataMode,
    }),
  );
