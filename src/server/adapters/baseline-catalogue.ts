import { baselineIdentity } from "../generated/build-info.js";
import { PATHWAYS, REGION_OF } from "../generated/main.js";
import { HK_SCHEMES, STUDENT_PATHWAYS } from "../generated/catalogue.js";
import { sourceProvenance } from "../generated/source-provenance.js";
import { COUNTRY_EN } from "./main.js";
import type {
  BaselinePathway,
  OpportunityKind,
  PathwayId,
  PathwayModule,
  PathwaySource,
  SourceLocator,
} from "./pathway-types.js";

export const baselineRuleIdentity = Object.freeze({
  ...baselineIdentity,
  adapter_versions: Object.freeze({
    main: "main-ua-1",
    student: "student-ua-1",
    hk: "hk-ua-1",
  }),
});

type UpstreamFile = keyof typeof sourceProvenance;
export function sourceLocator(
  file: UpstreamFile,
  selector: string,
): SourceLocator {
  return Object.freeze({ ...sourceProvenance[file], selector });
}

type CandidateInput = {
  url?: string | null;
  title?: string | null;
  role: PathwaySource["attribution"];
  selector: string;
};

function candidateUrl(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return raw;
  } catch {}
  return null;
}

function sourceReferences(
  pathwayId: PathwayId,
  file: UpstreamFile,
  refs: CandidateInput[],
): PathwaySource[] {
  const categories = {
    upstream_labelled_official: "official",
    upstream_labelled_secondary: "secondary",
    upstream_attribution: "attribution",
    upstream_detail_link: "detail",
  } as const;
  const positions = { official: 0, secondary: 0, attribution: 0, detail: 0 };
  return refs.map(({ url: raw, title, role, selector }) => {
    const url = candidateUrl(raw);
    const category = categories[role];
    return Object.freeze({
      evidence_id: `${pathwayId}/source.${category}.${++positions[category]}`,
      title_original: title ?? null,
      url,
      attribution: role,
      source_review_state: url ? "unreviewed_baseline" : "missing",
      reviewed_at: null,
      source: sourceLocator(file, selector),
    });
  });
}

const studentRegion: Record<string, string> = {
  asia: "asia",
  northAmerica: "na",
  europe: "eu",
  oceania: "oc",
  global: "other",
};

function makeRow(
  module: PathwayModule,
  input: Omit<
    BaselinePathway,
    | "pathway_id"
    | "module"
    | "destination_label"
    | "adapter_version"
    | "evaluation_state"
    | "evaluation_limit_reason"
    | "reviewed_at"
    | "source_review_state"
    | "source_references"
    | "origin"
  >,
  file: UpstreamFile,
  selector: string,
  sources: CandidateInput[],
  hasExecutableRules = true,
): BaselinePathway {
  const pathwayId: PathwayId = `${module}:${input.native_id}`;
  const refs = sourceReferences(pathwayId, file, sources);
  return Object.freeze({
    ...input,
    pathway_id: pathwayId,
    module,
    destination_label: COUNTRY_EN[input.destination] ?? input.destination,
    adapter_version: baselineRuleIdentity.adapter_versions[module],
    evaluation_state: hasExecutableRules ? "integrated" : "not_evaluated",
    evaluation_limit_reason: hasExecutableRules
      ? null
      : "NO_EXECUTABLE_NATIVE_CHECKS",
    reviewed_at: null,
    origin: sourceLocator(file, selector),
    source_review_state: refs.some((ref) => ref.url)
      ? "unreviewed_baseline"
      : "missing",
    source_references: Object.freeze(refs),
  });
}

const mainRegions: Readonly<Record<string, string | undefined>> = REGION_OF;
export const baselineCatalogue: readonly BaselinePathway[] = [
  ...PATHWAYS.map((pathway) => {
    const region = mainRegions[pathway.country] ?? null;
    const selector = `PATHWAYS[${pathway.id}]`;
    return makeRow(
      "main",
      {
        native_id: pathway.id,
        title: pathway.nameEn,
        title_original: pathway.name,
        destination: pathway.country,
        native_region: region,
        region,
        type: pathway.type,
        opportunity_kind:
          pathway.type === "soft"
            ? "landing_option"
            : pathway.type === "study"
              ? "education"
              : "visa_or_residence",
        upstream_date_label: null,
      },
      "js/data.js",
      selector,
      [
        {
          url: pathway.official,
          role: "upstream_labelled_official",
          selector: selector + ".official",
        },
        ...(pathway.detail?.links ?? []).map(
          ({ t, u }, index): CandidateInput => ({
            title: t,
            url: u,
            role: "upstream_detail_link",
            selector: `${selector}.detail.links[${index}].u`,
          }),
        ),
      ],
      Object.keys(pathway.req ?? {}).length > 0,
    );
  }),
  ...STUDENT_PATHWAYS.map((pathway) => {
    const selector = `STUDENT_PATHWAYS[${pathway.id}]`;
    const links = (
      entries: { url: string; label: string }[],
      key: string,
      role: CandidateInput["role"],
    ) =>
      entries.map(({ url, label }, index) => ({
        url,
        title: label,
        role,
        selector: `${selector}.${key}[${index}]`,
      }));
    return makeRow(
      "student",
      {
        native_id: pathway.id,
        title: pathway.officialName,
        title_original: pathway.title,
        destination: pathway.country,
        native_region: pathway.region,
        region: studentRegion[pathway.region] ?? null,
        opportunity_kind: pathway.legalNature as OpportunityKind,
        type: pathway.type,
        upstream_date_label: { field: "verifiedAt", value: pathway.verifiedAt },
      },
      "js/student-data.js",
      selector,
      [
        ...links(
          pathway.officialLinks,
          "officialLinks",
          "upstream_labelled_official",
        ),
        ...links(
          pathway.secondaryLinks,
          "secondaryLinks",
          "upstream_labelled_secondary",
        ),
        {
          url: pathway.attribution?.inspirationSource,
          role: "upstream_attribution",
          selector: `${selector}.attribution.inspirationSource`,
        },
      ],
      pathway.branches.some((branch) =>
        branch.checks.some((check) => /\bp\./.test(check.test.toString())),
      ),
    );
  }),
  ...HK_SCHEMES.map((scheme) => {
    const selector = `HK_SCHEMES[${scheme.id}]`;
    return makeRow(
      "hk",
      {
        native_id: scheme.id,
        title: scheme.nameEn,
        title_original: scheme.name,
        destination: "中国香港",
        native_region: "asia",
        region: "asia",
        opportunity_kind: "visa_or_residence",
        type: scheme.group,
        upstream_date_label: { field: "verified", value: scheme.verified },
      },
      "js/hk-data.js",
      selector,
      [
        {
          url: scheme.official,
          role: "upstream_labelled_official",
          selector: selector + ".official",
        },
      ],
    );
  }),
];

const pathways = new Map(baselineCatalogue.map((row) => [row.pathway_id, row]));
export const baselinePathway = (id: PathwayId): BaselinePathway | undefined =>
  pathways.get(id);
