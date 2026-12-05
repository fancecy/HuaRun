import { sha256 } from "../rules/release-reader.js";
import { AppError } from "../../shared/types.js";
import type { RuleNamespace } from "../storage/rule-packages.js";
import type { PolicySource } from "./sources.js";
import { allowedPolicyUrl, sourceLimits } from "./acquisition.js";
export const normalizerVersion = "policy-text-normalization-1";
export const extractorVersion = "policy-static-html-text-1";
export type SourceKind = "real_current" | "historical" | "synthetic";
export type SnapshotInput = {
  kind: SourceKind;
  text: string;
  url: string;
  language: string;
  source_locator: string;
  representation: "extracted-text" | "reviewer-text";
  upstream_date: string | null;
  published_at: string | null;
  effective_on: string | null;
  historical_as_of: string | null;
  artifact_sha256: string | null;
};
export type Paragraph = {
  id: string;
  start: number;
  end: number;
  sha256: string;
  text: string;
};
export type Snapshot = SnapshotInput & {
  snapshot_id: string;
  namespace: RuleNamespace;
  source_id: string;
  publisher: string;
  source_title?: string;
  registration_sha256?: string;
  method: "static_fetch" | "reviewer_import" | "fixture";
  retrieved_at: string;
  raw_sha256: string;
  text_sha256: string;
  normalized_sha256: string;
  extractor_version: string;
  normalization_version: string;
  paragraphs: Paragraph[];
};
export const calendarDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const timeStamp = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().replace(".000Z", "Z") ===
    value.replace(".000Z", "Z");
export const normalizedText = (text: string) =>
  text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\s+/gu, " ").trim();

export function snapshot(
  source: PolicySource,
  input: SnapshotInput,
  namespace: RuleNamespace,
  method: Snapshot["method"],
  now: number,
  raw?: Buffer,
  registrationSha256?: string,
): Snapshot {
  const text = input.text;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > sourceLimits.characters ||
    Buffer.byteLength(text) > sourceLimits.bytes ||
    /\x00/u.test(text) ||
    Buffer.from(text).toString() !== text ||
    !/^[a-z]{2,8}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(input.language) ||
    !input.source_locator?.trim() ||
    input.source_locator.length > 240 ||
    !["real_current", "historical", "synthetic"].includes(input.kind) ||
    (namespace === "demo") !== (input.kind === "synthetic") ||
    (input.kind === "synthetic") !== (method === "fixture") ||
    (input.kind === "historical") !== Boolean(input.historical_as_of) ||
    (input.historical_as_of !== null &&
      (!calendarDate(input.historical_as_of) ||
        input.historical_as_of > new Date(now).toISOString().slice(0, 10))) ||
    (input.upstream_date !== null && !calendarDate(input.upstream_date)) ||
    (input.published_at !== null &&
      (!timeStamp(input.published_at) ||
        Date.parse(input.published_at) > now)) ||
    (input.effective_on !== null && !calendarDate(input.effective_on)) ||
    (input.artifact_sha256 !== null &&
      !/^[a-f0-9]{64}$/.test(input.artifact_sha256))
  )
    throw new AppError("VALIDATION_ERROR", 422);
  allowedPolicyUrl(input.url, source);
  const paragraphs: Paragraph[] = [];
  const lineBreak = /\r?\n[\t ]*\r?\n+/gu;
  let start = 0;
  const append = (end: number) => {
    const segment = text.slice(start, end);
    if (!segment.trim()) return;
    const hash = sha256(segment);
    paragraphs.push({
      id: `p${paragraphs.length + 1}-${hash.slice(0, 12)}`,
      start,
      end,
      sha256: hash,
      text: segment,
    });
  };
  for (const match of text.matchAll(lineBreak)) {
    append(match.index);
    start = match.index + match[0].length;
  }
  append(text.length);
  if (paragraphs.length > 600) throw new AppError("POLICY_NEEDS_MANUAL", 422);
  const retrieved_at = new Date(now).toISOString();
  const raw_sha256 = sha256(raw ?? Buffer.from(text));
  const text_sha256 = sha256(text);
  const snapshot_id =
    "s-" +
    sha256(
      JSON.stringify([
        source.source_id,
        namespace,
        method,
        input,
        raw_sha256,
        retrieved_at,
        ...(registrationSha256 ? [registrationSha256] : []),
      ]),
    ).slice(0, 32);
  return {
    ...input,
    snapshot_id,
    namespace,
    source_id: source.source_id,
    publisher: source.publisher,
    ...(registrationSha256
      ? { source_title: source.title, registration_sha256: registrationSha256 }
      : {}),
    method,
    retrieved_at,
    raw_sha256,
    text_sha256,
    normalized_sha256: sha256(normalizedText(text)),
    extractor_version: extractorVersion,
    normalization_version: normalizerVersion,
    paragraphs,
  };
}

export type Hunk = {
  hunk_id: string;
  before_id: string | null;
  after_id: string | null;
  before: string;
  after: string;
  deleted_words: string[];
  added_words: string[];
};
export type PolicyDiff = {
  diff_id: string;
  sample_id: string | null;
  source_id: string;
  namespace: RuleNamespace;
  before_id: string | null;
  after_id: string;
  before_hash: string | null;
  after_hash: string;
  classification: "initial_review" | "no_change" | "cosmetic" | "changed";
  normalization_version: string;
  hunks: Hunk[];
};

function wordDelta(before: string, after: string) {
  const words = (value: string) => value.match(/[\p{L}\p{N}]+|[^\s]/gu) ?? [];
  const a = words(before),
    b = words(after);
  let start = 0,
    tail = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    tail < a.length - start &&
    tail < b.length - start &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  return {
    deleted_words: a.slice(start, a.length - tail),
    added_words: b.slice(start, b.length - tail),
  };
}
export function compareSnapshots(
  before: Snapshot | null,
  after: Snapshot,
  sampleId: string | null = null,
): PolicyDiff {
  if (
    before &&
    (before.source_id !== after.source_id ||
      before.namespace !== after.namespace ||
      before.representation !== after.representation ||
      before.language !== after.language ||
      before.normalization_version !== after.normalization_version)
  )
    throw new AppError("POLICY_SNAPSHOTS_INCOMPATIBLE", 409);
  const diff_id =
    "d-" +
    sha256(
      JSON.stringify([
        before?.snapshot_id,
        after.snapshot_id,
        sampleId,
        normalizerVersion,
      ]),
    ).slice(0, 32);
  const classification = !before
    ? "initial_review"
    : before.text_sha256 === after.text_sha256
      ? "no_change"
      : before.normalized_sha256 === after.normalized_sha256
        ? "cosmetic"
        : "changed";
  const hunks: Hunk[] = [];
  const left = before?.paragraphs ?? [],
    right = after.paragraphs;
  if (classification !== "no_change" && before) {
    let prefix = 0,
      suffix = 0;
    while (
      prefix < left.length &&
      prefix < right.length &&
      left[prefix].text === right[prefix].text
    )
      prefix++;
    while (
      suffix < left.length - prefix &&
      suffix < right.length - prefix &&
      left[left.length - 1 - suffix].text ===
        right[right.length - 1 - suffix].text
    )
      suffix++;
    for (
      let i = prefix;
      i < Math.max(left.length, right.length) - suffix;
      i++
    ) {
      const a = i < left.length - suffix ? left[i] : undefined,
        b = i < right.length - suffix ? right[i] : undefined;
      if (a?.text === b?.text) continue;
      const previous = a?.text ?? "",
        next = b?.text ?? "";
      hunks.push({
        hunk_id: `${diff_id}/h${hunks.length + 1}`,
        before_id: a?.id ?? null,
        after_id: b?.id ?? null,
        before: previous,
        after: next,
        ...wordDelta(previous, next),
      });
    }
  }
  return {
    diff_id,
    sample_id: sampleId,
    source_id: after.source_id,
    namespace: after.namespace,
    before_id: before?.snapshot_id ?? null,
    after_id: after.snapshot_id,
    before_hash: before?.text_sha256 ?? null,
    after_hash: after.text_sha256,
    classification,
    normalization_version: normalizerVersion,
    hunks,
  };
}
