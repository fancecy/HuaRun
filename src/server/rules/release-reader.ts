import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ajv } from "../../shared/schema.js";
import {
  maltaEvidenceUrl,
  maltaOfferContract,
  maltaOfferRule,
  maltaPathwayId,
  provesMaltaOfferExcerpt,
} from "../../shared/malta-offer.js";
import { AppError } from "../../shared/types.js";
import {
  baselineRuleIdentity,
  getBaselinePathwayDetails,
  listBaselinePathways,
  type PathwayId,
} from "../adapters/module-adapters.js";
import { ENGINE_VERSION } from "../adapters/main.js";
import {
  assertOverlay,
  overlayDigest,
  overlaySchema,
  overlayVersion,
  type MainOverlay,
} from "../adapters/main-overlay.js";
import { ruleArtifactHashes } from "../generated/build-info.js";
import {
  evidenceAssertionVersion,
  provesOverlay,
} from "../policy/affirmative-evidence.js";
import { coverageManifestHash } from "../policy/coverage-identity.js";
import type { RuleNamespace } from "../storage/rule-packages.js";

export const ruleCompatibility = Object.freeze({
  rule_semantics: "compiled_baseline" as const,
  baseline_commit: baselineRuleIdentity.commit,
  baseline_manifest_sha256: baselineRuleIdentity.hash,
  engine_version: ENGINE_VERSION,
  adapter_versions: baselineRuleIdentity.adapter_versions,
  profile_schema_version: "user-agent-profile-1" as const,
});
export const sha256 = (bytes: NodeJS.ArrayBufferView | string) =>
  createHash("sha256").update(bytes).digest("hex");
export const utcDate = (time: number) =>
  new Date(time).toISOString().slice(0, 10);

const releaseId = { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" };
const objectId = {
  type: "string",
  pattern: "^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,159}$",
};
const digest = { type: "string", pattern: "^[a-f0-9]{64}$" };
const pathwayId = {
  type: "string",
  pattern: "^(main|student|hk):[a-z0-9][a-z0-9-]*$",
  maxLength: 100,
};
const date = { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" };
const timestamp = {
  type: "string",
  pattern:
    "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{3})?Z$",
};
const text = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
});
const object = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items: object, maxItems: number, minItems = 0) => ({
  type: "array",
  items,
  maxItems,
  minItems,
  uniqueItems: true,
});
const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });

type RegistryEntry = {
  release_id: string;
  sha256: string;
  publication_state: "published" | "withdrawn" | "draft";
  verified: boolean;
  test_only: boolean;
};
type Registry = {
  schema_version: "huarun-rule-registry-1";
  active_release_id: string | null;
  releases: RegistryEntry[];
};
export type ReviewedEvidence = {
  evidence_id: string;
  pathway_id: PathwayId;
  title_original: string;
  url: string;
  source_language: string;
  snapshot_id: string;
  snapshot_sha256: string;
  selector: string;
  baseline_candidate_id: string | null;
  retrieved_at: string;
  published_at: string | null;
  effective_on: string | null;
  reviewed_at: string | null;
  source_kind?: "real_current" | "historical" | "synthetic";
  excerpt?: string;
};
export type CoverageItem = {
  pathway_id: PathwayId;
  status: "recommendable" | "catalogue_only";
  bindings: Array<{ rule_id: string; evidence_ids: string[] }>;
};
type BundleFields = {
  release_id: string;
  test_only: boolean;
  published_at: string;
  as_of_from: string;
  as_of_through: string;
  coverage: CoverageItem[];
  evidence: ReviewedEvidence[];
};

type LegacyBundle = BundleFields & {
  schema_version: "huarun-rule-bundle-1";
  compatibility: typeof ruleCompatibility;
};
export type OverlayBundle = BundleFields & {
  schema_version: "huarun-rule-bundle-2";
  compatibility: typeof overlayCompatibility;
  namespace: RuleNamespace;
  overlays: MainOverlay[];
  overlay_sha256: string;
  pathway_contracts?: PathwayContract[];
};
export type PathwayContract = {
  pathway_id: typeof maltaPathwayId;
  rule_id: typeof maltaOfferRule;
  kind: typeof maltaOfferContract;
  registration_hash: string;
  descriptor_sha256: string;
};
type Bundle = LegacyBundle | OverlayBundle;

const validateRegistry = ajv.compile<Registry>(
  object({
    schema_version: { const: "huarun-rule-registry-1" },
    active_release_id: nullable(releaseId),
    releases: list(
      object({
        release_id: releaseId,
        sha256: digest,
        publication_state: { enum: ["published", "withdrawn", "draft"] },
        verified: { type: "boolean" },
        test_only: { type: "boolean" },
      }),
      256,
    ),
  }),
);
const coverageSchema = list(
  object({
    pathway_id: pathwayId,
    status: { enum: ["recommendable", "catalogue_only"] },
    bindings: list(
      object({ rule_id: objectId, evidence_ids: list(objectId, 20, 1) }),
      70,
    ),
  }),
  190,
  190,
);
const evidenceProperties = {
  evidence_id: objectId,
  pathway_id: pathwayId,
  title_original: text(240),
  url: text(2048),
  source_language: text(35),
  snapshot_id: objectId,
  snapshot_sha256: digest,
  selector: text(240),
  baseline_candidate_id: nullable(objectId),
  retrieved_at: timestamp,
  published_at: nullable(timestamp),
  effective_on: nullable(date),
  reviewed_at: timestamp,
};
const baseFields = {
  release_id: releaseId,
  test_only: { type: "boolean" },
  published_at: timestamp,
  as_of_from: date,
  as_of_through: date,
  coverage: coverageSchema,
};
export const overlayCompatibility = Object.freeze({
  ...ruleCompatibility,
  rule_semantics: overlayVersion,
  evidence_assertion_version: evidenceAssertionVersion,
  ...ruleArtifactHashes,
  overlay_schema_sha256: sha256(
    JSON.stringify([
      overlaySchema,
      coverageSchema,
      evidenceProperties,
      baseFields,
    ]),
  ),
});
// Published before the Malta adapter was added. Every other artifact fingerprint and evidence check still applies.
const compatibleOverlayFingerprints = [
  overlayCompatibility,
  {
    ...overlayCompatibility,
    adapter_sha256:
      "721474af3bba7538fa1e5555aa22b0af7e1030d844a0015f74fd3d18c125a8dc",
  },
];
const validateBundle = ajv.compile<LegacyBundle>(
  object({
    ...baseFields,
    schema_version: { const: "huarun-rule-bundle-1" },
    compatibility: { const: ruleCompatibility },
    evidence: list(object(evidenceProperties), 2000, 1),
  }),
);
const validateOverlayBundle = ajv.compile<OverlayBundle>({
  ...object({
    ...baseFields,
    schema_version: { const: "huarun-rule-bundle-2" },
    compatibility: { enum: compatibleOverlayFingerprints },
    namespace: { enum: ["genuine", "demo"] },
    overlays: list(overlaySchema, 190),
    overlay_sha256: digest,
    pathway_contracts: list(
      object({
        pathway_id: { const: maltaPathwayId },
        rule_id: { const: maltaOfferRule },
        kind: { const: maltaOfferContract },
        registration_hash: digest,
        descriptor_sha256: { const: coverageManifestHash },
      }),
      1,
      1,
    ),
    evidence: list(
      object({
        ...evidenceProperties,
        reviewed_at: nullable(timestamp),
        source_kind: { enum: ["real_current", "historical", "synthetic"] },
        excerpt: text(1000),
      }),
      2000,
      1,
    ),
  }),
  required: [
    ...Object.keys(baseFields),
    "schema_version",
    "compatibility",
    "namespace",
    "overlays",
    "overlay_sha256",
    "evidence",
  ],
});

export type PublishedRuleSet = {
  release_id: string;
  release_hash: string;
  namespace: RuleNamespace;
  compatibility: typeof ruleCompatibility | typeof overlayCompatibility;
  overlays: readonly MainOverlay[];
  overlay_sha256?: string;
  pathway_contracts?: readonly PathwayContract[];
  coverage: readonly CoverageItem[];
  published_at: string;
  as_of_from: string;
  as_of_through: string;
  recommendable: ReadonlyMap<PathwayId, ReadonlyMap<string, readonly string[]>>;
  evidence: ReadonlyMap<string, ReviewedEvidence>;
};

const unavailable = () => new AppError("NO_PUBLISHED_RELEASE", 409);
const catalogue = listBaselinePathways({ modules: ["main", "student", "hk"] });
const byId = new Map(catalogue.map((row) => [row.pathway_id, row]));
function uniqueIdMap<T>(entries: T[], key: (entry: T) => string) {
  const values = new Map(entries.map((entry) => [key(entry), entry]));
  if (values.size !== entries.length) throw unavailable();
  return values;
}

function calendarDate(value: string) {
  const parsed = new Date(value + "T00:00:00.000Z");
  return (
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
function exactTimestamp(value: string) {
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString() ===
      (value.length === 20 ? value.replace("Z", ".000Z") : value)
  );
}
function httpUrl(value: string) {
  const parsed = URL.parse(value);
  return (
    parsed &&
    ["http:", "https:"].includes(parsed.protocol) &&
    !parsed.username &&
    !parsed.password
  );
}

// Read only regular local files, with no trailing symlink or network resolution.
export function readBoundedFile(file: string, limit: number): Buffer {
  const fd = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size > limit)
      throw unavailable();
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (offset !== stat.size) throw unavailable();
    return bytes.subarray(0, offset);
  } finally {
    closeSync(fd);
  }
}

function validatedEvidence(bundle: Bundle) {
  const evidence = uniqueIdMap(bundle.evidence, (source) => source.evidence_id);
  const demo =
    bundle.schema_version === "huarun-rule-bundle-2" &&
    bundle.namespace === "demo";
  for (const source of evidence.values()) {
    const row = byId.get(source.pathway_id);
    if (
      !row ||
      row.source_references.some(
        (ref) => ref.evidence_id === source.evidence_id,
      ) ||
      !httpUrl(source.url) ||
      !exactTimestamp(source.retrieved_at) ||
      (demo
        ? source.reviewed_at !== null ||
          source.source_kind !== "synthetic" ||
          source.published_at !== null ||
          source.effective_on !== null
        : source.reviewed_at === null ||
          !exactTimestamp(source.reviewed_at) ||
          source.source_kind === "synthetic") ||
      (source.published_at !== null && !exactTimestamp(source.published_at)) ||
      (source.effective_on !== null && !calendarDate(source.effective_on)) ||
      (source.reviewed_at !== null &&
        (Date.parse(source.retrieved_at) > Date.parse(source.reviewed_at) ||
          Date.parse(source.reviewed_at) > Date.parse(bundle.published_at))) ||
      (source.published_at !== null &&
        Date.parse(source.published_at) > Date.parse(source.retrieved_at)) ||
      (source.baseline_candidate_id !== null &&
        !row.source_references.some(
          (ref) =>
            ref.evidence_id === source.baseline_candidate_id &&
            ref.url === source.url,
        ))
    )
      throw unavailable();
  }
  return evidence;
}

function validatedCoverage(
  bundle: Bundle,
  evidence: ReadonlyMap<string, ReviewedEvidence>,
  asOf: string,
) {
  const coverage = uniqueIdMap(bundle.coverage, (entry) => entry.pathway_id);
  const recommendable = new Map<
    PathwayId,
    ReadonlyMap<string, readonly string[]>
  >();
  const bound = new Set<string>();
  for (const row of catalogue) {
    const entry = coverage.get(row.pathway_id);
    if (!entry) throw unavailable();
    if (entry.status === "catalogue_only") {
      if (entry.bindings.length) throw unavailable();
      continue;
    }
    const rules = getBaselinePathwayDetails(
      entry.pathway_id,
    ).rule_requirements.filter(({ kind }) => kind !== "informational");
    const bindings = uniqueIdMap(entry.bindings, (binding) => binding.rule_id);
    if (
      row.evaluation_state !== "integrated" ||
      !rules.length ||
      bindings.size !== rules.length
    )
      throw unavailable();
    const attached = new Map<string, readonly string[]>();
    for (const rule of rules) {
      const binding = bindings.get(rule.rule_id);
      if (!binding) throw unavailable();
      for (const id of binding.evidence_ids) {
        const source = evidence.get(id);
        if (
          !source ||
          source.pathway_id !== row.pathway_id ||
          (source.effective_on !== null && source.effective_on > asOf)
        )
          throw unavailable();
        bound.add(id);
      }
      attached.set(rule.rule_id, binding.evidence_ids);
    }
    recommendable.set(row.pathway_id, attached);
  }
  if (!recommendable.size || bound.size !== evidence.size) throw unavailable();
  return recommendable;
}

// Database and file-backed releases use the same compatibility and evidence boundary.
export function validatePublishedPackage(
  bytes: string,
  id: string,
  hash: string,
  asOf: string,
  now: number,
  namespace: RuleNamespace = "genuine",
): PublishedRuleSet {
  if (
    !calendarDate(asOf) ||
    asOf > utcDate(now) ||
    Buffer.byteLength(bytes) > 4 * 1024 * 1024
  )
    throw unavailable();
  try {
    if (sha256(bytes) !== hash) throw unavailable();
    const bundle: unknown = JSON.parse(bytes.toString());
    if (!validateBundle(bundle) && !validateOverlayBundle(bundle))
      throw unavailable();
    const typed = bundle.schema_version === "huarun-rule-bundle-2";
    if (
      (typed ? bundle.namespace : "genuine") !== namespace ||
      bundle.test_only ||
      bundle.release_id !== id ||
      !exactTimestamp(bundle.published_at) ||
      Date.parse(bundle.published_at) > now ||
      !calendarDate(bundle.as_of_from) ||
      !calendarDate(bundle.as_of_through) ||
      asOf < bundle.as_of_from ||
      asOf > bundle.as_of_through ||
      asOf < bundle.published_at.slice(0, 10)
    )
      throw unavailable();
    const evidence = validatedEvidence(bundle);
    const recommendable = validatedCoverage(bundle, evidence, asOf);
    const overlays = typed ? bundle.overlays : [];
    const contracts = typed ? (bundle.pathway_contracts ?? []) : [];
    for (const contract of contracts) {
      const identifiers = recommendable
        .get(contract.pathway_id)
        ?.get(contract.rule_id);
      if (
        namespace !== "genuine" ||
        !identifiers?.length ||
        identifiers.some((id) => {
          const source = evidence.get(id);
          return (
            source?.url !== maltaEvidenceUrl ||
            source.source_kind !== "real_current" ||
            source.source_language.split("-")[0] !== "en" ||
            !provesMaltaOfferExcerpt(source.excerpt ?? "")
          );
        })
      )
        throw unavailable();
    }
    if (typed) {
      if (
        overlayDigest(overlays) !== bundle.overlay_sha256 ||
        new Set(overlays.map(({ rule_id }) => rule_id)).size !== overlays.length
      )
        throw unavailable();
      for (const overlay of overlays) {
        assertOverlay(overlay);
        const binding = recommendable
          .get(overlay.pathway_id)
          ?.get(overlay.rule_id);
        if (
          !binding ||
          overlay.evidence_ids.some((id) => !binding.includes(id)) ||
          !provesOverlay(
            overlay.key,
            overlay.value,
            overlay.evidence_ids.map((id) => evidence.get(id)?.excerpt ?? ""),
            undefined,
            namespace === "demo",
          )
        )
          throw unavailable();
      }
    }
    return {
      release_id: bundle.release_id,
      release_hash: hash,
      namespace,
      compatibility: bundle.compatibility,
      overlays,
      overlay_sha256: typed ? bundle.overlay_sha256 : undefined,
      ...(contracts.length ? { pathway_contracts: contracts } : {}),
      coverage: bundle.coverage,
      published_at: bundle.published_at,
      as_of_from: bundle.as_of_from,
      as_of_through: bundle.as_of_through,
      evidence,
      recommendable,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unavailable();
  }
}

export class RuleReleaseReader {
  constructor(
    private readonly directory: string | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  active(asOf: string) {
    return this.read(asOf);
  }

  pinned(id: string, hash: string, asOf: string) {
    return this.read(asOf, { id, hash });
  }

  private read(
    asOf: string,
    pin?: { id: string; hash: string },
  ): PublishedRuleSet {
    try {
      if (!this.directory || !calendarDate(asOf) || asOf > utcDate(this.now()))
        throw unavailable();
      const registry: unknown = JSON.parse(
        readBoundedFile(
          path.join(this.directory, "registry.json"),
          256 * 1024,
        ).toString(),
      );
      if (!validateRegistry(registry)) throw unavailable();
      const entries = uniqueIdMap(
        registry.releases,
        (entry) => entry.release_id,
      );
      if (
        registry.active_release_id !== null &&
        !entries.has(registry.active_release_id)
      )
        throw unavailable();
      const selectedId = pin?.id ?? registry.active_release_id;
      const selected =
        selectedId === null ? undefined : entries.get(selectedId);
      if (
        !selected ||
        !selected.verified ||
        selected.test_only ||
        selected.publication_state === "draft"
      )
        throw unavailable();
      if (selected.publication_state === "withdrawn")
        throw pin ? new AppError("RELEASE_REVOKED", 409) : unavailable();
      if (pin && pin.hash !== selected.sha256)
        throw new AppError("VERSION_CONFLICT", 409);
      const bytes = readBoundedFile(
        path.join(this.directory, "bundles", selected.release_id + ".json"),
        4 * 1024 * 1024,
      );
      return validatePublishedPackage(
        bytes.toString(),
        selected.release_id,
        selected.sha256,
        asOf,
        this.now(),
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw unavailable();
    }
  }
}
