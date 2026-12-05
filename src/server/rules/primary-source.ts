import { sourceAllowed } from "./source-filter.js";
import type { PathwayId } from "../adapters/module-adapters.js";
import { policySources } from "../policy/sources.js";
import research from "./reference-findings.json" with { type: "json" };
import preferred from "./primary-source-links.json" with { type: "json" };
import type { PublishedRuleSet } from "./release-reader.js";

type SourceLabel =
  | "Official checklist"
  | "Policy source"
  | "Official guidance"
  | "Programme source"
  | "Platform source";
export type PrimarySource = {
  url: string;
  label: SourceLabel;
  review_state: "reviewed" | "unreviewed";
};
type Source = {
  url: string | null;
  source_review_state?: string;
  pathway_id?: string;
  source_kind?: string;
};
type Path = {
  pathway_id: string;
  source_references?: readonly Source[];
  sources?: readonly Source[];
};

const labelById: Partial<Record<PathwayId, SourceLabel>> = {
  "main:hu-card": "Official checklist",
  "main:hu-whitecard": "Official checklist",
  "main:us-opt": "Official guidance",
  "main:gr-fip": "Official guidance",
  "main:ge-visafree": "Official guidance",
  "main:be-singlepermit": "Official guidance",
  "main:dk-establishment": "Official guidance",
  "main:dk-positivelist": "Official guidance",
  "main:no-selfemployed": "Official guidance",
  "main:uy-rentista": "Official guidance",
  "main:ca-ee": "Official guidance",
  "main:au-skilled": "Official guidance",
  "main:it-study": "Official guidance",
  "main:jp-language-school": "Official guidance",
  "main:jp-tokutei-katsudo": "Official guidance",
  "main:eu-erasmus": "Programme source",
  "main:ee-startup": "Programme source",
  "main:lt-startup": "Programme source",
  "main:fi-vet": "Official guidance",
  "main:th-dtv": "Official guidance",
  "main:my-derantau": "Programme source",
  "main:eu-seasonal": "Official guidance",
  "main:ro-nomad": "Official guidance",
  "main:ro-work": "Official guidance",
  "main:tr-cbi": "Official guidance",
  "main:my-mm2h": "Programme source",
  "student:jp-language-school": "Official guidance",
  "student:au-vet": "Official guidance",
  "student:us-j1-itp": "Programme source",
  "student:ship-crew": "Official guidance",
  "student:georgia-long-stay": "Official guidance",
  "student:thailand-long-stay": "Official guidance",
  "student:wwoof-global": "Platform source",
  "student:helpx-workaway": "Platform source",
};

function https(url: string | null): url is string {
  return sourceAllowed(url) && url.startsWith("https://");
}

// This index is for outbound navigation. Evidence, snapshots and review
// decisions continue to come from the release pinned to the user's run.
const links = new Map<string, PrimarySource>();
const choose = (id: string, url: string) => {
  if (!https(url)) return;
  links.set(id, {
    url,
    review_state: "unreviewed",
    label: labelById[id as PathwayId] ?? "Policy source",
  });
};
for (const source of policySources)
  for (const id of source.paths) choose(id, source.url);
for (const [id, finding] of Object.entries(research.findings))
  choose(id, finding.sources[0]);
for (const [id, url] of Object.entries(preferred) as [string, string][]) {
  if (!(id in research.findings) && !links.has(id))
    throw new Error("UNKNOWN_PRIMARY_SOURCE_PATHWAY");
  choose(id, url);
}

export function primarySource(path: Path): PrimarySource | null {
  const sources = path.source_references ?? path.sources ?? [];
  if (sources.some((source) => source.source_kind === "synthetic")) return null;
  const selected = sources.find(
    (source) =>
      source.source_review_state === "reviewed" &&
      source.pathway_id === path.pathway_id &&
      https(source.url),
  );
  if (selected?.url)
    return {
      url: selected.url,
      review_state: "reviewed",
      label:
        selected.source_kind === "historical"
          ? "Official guidance"
          : (labelById[path.pathway_id as PathwayId] ?? "Policy source"),
    };
  const fixed = links.get(path.pathway_id);
  return fixed ? { ...fixed } : null;
}

export function withPrimarySource<T extends Path>(row: T) {
  return { ...row, primary_source: primarySource(row) };
}

export function catalogueSource(
  pathway_id: string,
  release?: PublishedRuleSet | null,
) {
  const bindings = release?.recommendable.get(pathway_id as PathwayId);
  if (release && bindings) {
    const ids = new Set([...bindings.values()].flatMap((ids) => [...ids]));
    return primarySource({
      pathway_id,
      source_references: [...release.evidence.values()]
        .filter((e) => e.pathway_id === pathway_id && ids.has(e.evidence_id))
        .map((e) => ({ ...e, source_review_state: "reviewed" })),
    });
  }
  return primarySource({ pathway_id });
}
