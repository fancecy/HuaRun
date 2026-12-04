import { sourceProvenance } from "../generated/source-provenance.js";
import {
  PATHWAYS,
  REGION_OF,
  EU_MEMBERS,
  DEVELOPED,
  EXCLUDES,
  checkPathway,
  bottlenecks,
  INCOME_SOURCE_LOCATIONS,
} from "../generated/main.js";
import {
  STUDENT_PATHWAYS,
  HK_SCHEMES,
  HK_UNCERTAIN,
  STUDENT_SPECIALS,
  STUDENT_DOCUMENT_DETAILS,
  STUDENT_TIMELINE_DETAILS,
  STUDENT_GUIDES,
} from "../generated/catalogue.js";
import { AppError, type Profile, type Filters } from "../../shared/types.js";
import { assertProfile, assertFilters } from "../../shared/schema.js";
export { PATHWAYS, checkPathway };
export const ENGINE_VERSION = "run-abroad-29ce96e-engine";
export const ADAPTER_VERSION = "main-1";
export const COUNTRY_EN: Record<string, string> = {
  中国香港: "Hong Kong",
  丹麦: "Denmark",
  乌拉圭: "Uruguay",
  保加利亚: "Bulgaria",
  克罗地亚: "Croatia",
  加拿大: "Canada",
  匈牙利: "Hungary",
  卢森堡: "Luxembourg",
  厄瓜多尔: "Ecuador",
  土耳其: "Türkiye",
  塞浦路斯: "Cyprus",
  墨西哥: "Mexico",
  奥地利: "Austria",
  安道尔: "Andorra",
  巴拿马: "Panama",
  希腊: "Greece",
  德国: "Germany",
  意大利: "Italy",
  拉脱维亚: "Latvia",
  挪威: "Norway",
  捷克: "Czechia",
  斯洛伐克: "Slovakia",
  斯洛文尼亚: "Slovenia",
  新加坡: "Singapore",
  新西兰: "New Zealand",
  日本: "Japan",
  格鲁吉亚: "Georgia",
  欧盟: "European Union (aggregate)",
  比利时: "Belgium",
  法国: "France",
  波兰: "Poland",
  泰国: "Thailand",
  澳大利亚: "Australia",
  爱尔兰: "Ireland",
  爱沙尼亚: "Estonia",
  瑞典: "Sweden",
  瑞士: "Switzerland",
  立陶宛: "Lithuania",
  罗马尼亚: "Romania",
  美国: "United States",
  芬兰: "Finland",
  英国: "United Kingdom",
  荷兰: "Netherlands",
  菲律宾: "Philippines",
  葡萄牙: "Portugal",
  西班牙: "Spain",
  阿尔巴尼亚: "Albania",
  阿联酋: "United Arab Emirates",
  韩国: "South Korea",
  马来西亚: "Malaysia",
  马耳他: "Malta",
  黑山: "Montenegro",
  "全球 / 多国": "Global / multiple countries",
};
const mainRows = (PATHWAYS as any[]).map((p) => ({
  pathway_id: "main:" + p.id,
  module: "main",
  native_id: p.id,
  title: p.nameEn,
  title_original: p.name,
  destination: p.country,
  destination_label: COUNTRY_EN[p.country] || p.country,
  opportunity_kind:
    p.type === "soft"
      ? "landing_option"
      : p.type === "study"
        ? "education"
        : "visa_or_residence",
  type: p.type,
  region: (REGION_OF as any)[p.country],
  source_references: [
    {
      url: p.official,
      role: "upstream_labelled_official",
      review_state: "unreviewed_baseline",
    },
  ],
  reviewed_at: null,
  evaluation_state: "integrated",
  source_review_state: "unreviewed_baseline",
}));
export const catalogue = [
  ...mainRows,
  ...(STUDENT_PATHWAYS as any[]).map((p) => ({
    pathway_id: "student:" + p.id,
    module: "student",
    native_id: p.id,
    title: p.officialName,
    title_original: p.title,
    destination: p.country,
    destination_label: COUNTRY_EN[p.country] || p.country,
    opportunity_kind: p.legalNature,
    type: p.type,
    region: p.region,
    source_references: p.officialLinks.map((l: any) => ({
      url: l.url,
      role: "upstream_labelled_official",
      review_state: "unreviewed_baseline",
    })),
    reviewed_at: null,
    evaluation_state: "not_integrated",
    source_review_state: "unreviewed_baseline",
  })),
  ...(HK_SCHEMES as any[]).map((p) => ({
    pathway_id: "hk:" + p.id,
    module: "hk",
    native_id: p.id,
    title: p.nameEn,
    title_original: p.name,
    destination: "中国香港",
    destination_label: "Hong Kong",
    opportunity_kind: "visa_or_residence",
    type: p.group,
    region: "asia",
    source_references: [
      {
        url: p.official,
        role: "upstream_labelled_official",
        review_state: "unreviewed_baseline",
      },
    ],
    reviewed_at: null,
    evaluation_state: "not_integrated",
    source_review_state: "unreviewed_baseline",
    uncertain_claims: HK_UNCERTAIN,
  })),
];
// Catalogue-only predicates are serialized as source text; they are never evaluated.
function originalRecord(record: any) {
  return JSON.parse(
    JSON.stringify(record, (_key, value) =>
      typeof value === "function"
        ? {
            predicate_source: value.toString(),
            evaluation_state: "not_integrated",
          }
        : value,
    ),
  );
}
export function catalogueDetail(pathwayId: string) {
  const summary = catalogue.find((p) => p.pathway_id === pathwayId);
  if (!summary) return undefined;
  const records =
    summary.module === "student"
      ? STUDENT_PATHWAYS
      : summary.module === "hk"
        ? HK_SCHEMES
        : PATHWAYS;
  const record = originalRecord(
    (records as any[]).find((p) => p.id === summary.native_id),
  );
  const sourceFile =
    summary.module === "student"
      ? "js/student-data.js"
      : summary.module === "hk"
        ? "js/hk-data.js"
        : "js/data.js";
  const provenance = (sourceProvenance as any)[sourceFile];
  if (summary.module !== "student")
    return { ...summary, ...provenance, native_record: record };
  const key = summary.native_id;
  return {
    ...summary,
    ...provenance,
    native_record: record,
    branches: record.branches,
    requirements: record.requirements,
    supplements: {
      specials: (STUDENT_SPECIALS as any)[key] ?? [],
      document_details: (STUDENT_DOCUMENT_DETAILS as any)[key] ?? [],
      timeline_details: (STUDENT_TIMELINE_DETAILS as any)[key] ?? [],
      guide: (STUDENT_GUIDES as any)[key] ?? null,
      source_files: [
        (sourceProvenance as any)["js/student-data.js"],
        (sourceProvenance as any)["js/student-guides.js"],
      ],
    },
  };
}
export function geographyKeeps(p: any, f: Filters) {
  return (
    (!f.destinations?.length ||
      f.destinations.includes(p.country) ||
      (p.country === "欧盟" &&
        f.destinations.some((c) => EU_MEMBERS.has(c)))) &&
    (!f.regions?.length || f.regions.includes((REGION_OF as any)[p.country])) &&
    (!f.types?.length || f.types.includes(p.type)) &&
    (!f.developed || DEVELOPED.has(p.country))
  );
}
export function nativeProfile(profile: Profile) {
  assertProfile(profile);
  const result: Record<string, any> = {};
  for (const [k, f] of Object.entries(profile))
    if (f.state === "known") result[k] = f.value;
  return result;
}
export function missingDependencies(
  profile: Profile,
  f: Filters = {},
): string[] {
  const p = nativeProfile(profile),
    missing = new Set<string>();
  const known = (k: string) => profile[k]?.state === "known";
  const need = (k: string) => {
    if (!known(k)) missing.add(k);
  };
  if (
    known("primaryIncomeCountry") &&
    !INCOME_SOURCE_LOCATIONS.includes(p.primaryIncomeCountry)
  )
    throw new AppError("VALIDATION_ERROR", 422, false, {
      invalid_fields: ["primaryIncomeCountry"],
    });
  // Preferences and optional skills have an explicit empty-list answer; absence is not silently defaulted.
  need("skills");
  need("goals");
  const scoped = PATHWAYS.filter((row) => geographyKeeps(row, f));
  const pendingAge =
    !known("age") && scoped.some((row) => Boolean(row.req?.age));
  const candidates = pendingAge
    ? scoped.filter((row) => !row.req?.age)
    : scoped;
  for (const row of candidates) {
    const q = row.req || {};
    if (q.minDeg != null) {
      need("degree");
      if (p.degree < q.minDeg && q.degOrWorkExp != null) need("workExp");
      if (p.degree < q.minDeg && q.allowCurrentStudent) need("yearsSinceGrad");
    }
    if (q.uniRank != null) need("uniRank");
    if (q.ugRank != null) {
      need("ugRank");
    }
    if (q.gradWithin != null) need("yearsSinceGrad");
    if (q.minEng != null) need("english");
    if (q.minFrench != null) need("french");
    if (q.otherLang) need("langs");
    if (q.workExp != null) need("workExp");
    if (q.fundsUSD != null) need("funds");
    if (q.studyIn || q.studyInAny) need("studyLoc");
    if (q.jobOffer) need("hasOffer");
    if (q.income) {
      need("incomeType");
      if (
        ["employee", "selfEmployed", "mixed"].includes(p.incomeType) &&
        q.income.mode !== "passive"
      ) {
        need("remoteAbroad");
        if (p.remoteAbroad === "yes") {
          need("activeIncome");
          if (q.income.foreignSource || q.income.sourceIn)
            need("primaryIncomeCountry");
        }
      }
      if (
        ["passive", "mixed"].includes(p.incomeType) &&
        q.income.mode !== "remote"
      )
        need("passiveIncome");
    }
  }
  if (f.excludes?.includes("noLang")) {
    need("english");
    need("french");
    need("langs");
  }
  if (f.excludes?.includes("noStudy")) need("studyLoc");
  if (known("yearsSinceGrad") && p.yearsSinceGrad === null) {
    need("degree");
    if (p.degree < 1)
      throw new AppError("VALIDATION_ERROR", 422, false, {
        invalid_fields: ["yearsSinceGrad"],
      });
  }
  if (pendingAge && !candidates.length) need("age");
  return [...missing].sort();
}
export function evaluate(profile: Profile, filters: Filters = {}) {
  assertProfile(profile);
  assertFilters(filters);
  if (filters.destinations?.some((c) => !Object.keys(COUNTRY_EN).includes(c)))
    throw new AppError("VALIDATION_ERROR", 422, false, {
      invalid_fields: ["destinations"],
    });
  const missing = missingDependencies(profile, filters);
  if (missing.length)
    return {
      kind: "needs_information",
      missing_fields: missing,
      results: [],
      excluded: [],
      warnings: ["PROFILE_FIELD_MISSING"],
    };
  const p = nativeProfile(profile);
  const bucket: Record<string, any[]> = {
    eligible: [],
    close: [],
    stretch: [],
    blocked: [],
  };
  const excluded: any[] = [];
  let agePending = false;
  for (const row of PATHWAYS as any[]) {
    const reasons: string[] = [];
    if (!geographyKeeps(row, filters)) reasons.push("GEOGRAPHY_OR_TYPE_FILTER");
    for (const key of filters.excludes || [])
      if ((EXCLUDES as any)[key].test(row, p)) reasons.push(key);
    if (reasons.length) {
      excluded.push({ pathway_id: "main:" + row.id, reasons });
      continue;
    }
    if (row.req?.age && profile.age?.state !== "known") {
      agePending = true;
      excluded.push({
        pathway_id: "main:" + row.id,
        reasons: ["AGE_INFORMATION_MISSING"],
      });
      continue;
    }
    const r = checkPathway(p, row);
    bucket[r.status].push(r);
  }
  for (const list of Object.values(bucket))
    list.sort(
      (a, b) =>
        b.score - a.score || a.pathway.difficulty - b.pathway.difficulty,
    );
  const results = Object.values(bucket)
    .flat()
    .map((r) => {
      const base = mainRows.find((c) => c.native_id === r.pathway.id)!;
      const gaps = [...r.hardGaps, ...r.softGaps];
      return {
        ...base,
        native_status: r.status,
        native_score: r.score,
        scoring_model: "main-baseline-v1",
        hard_gaps: r.hardGaps,
        soft_gaps: r.softGaps,
        condition_states: conditions(r.pathway.req || {}, gaps),
        unknown_fields: conditions(r.pathway.req || {}, gaps)
          .filter((c) => c.status === "unknown")
          .map((c) => c.field),
        recommendation_state: "not_approved",
        raw_duration: r.pathway.duration,
        raw_cost: r.pathway.cost,
        raw_pr: r.pathway.pr,
        unmodeled_conditions: [
          "Citizenship and all legal requirements have not been independently assessed.",
        ],
        effort: r.effort,
      };
    });
  if (agePending && !results.length)
    return {
      kind: "needs_information",
      missing_fields: ["age"],
      results,
      excluded,
      warnings: ["PROFILE_FIELD_MISSING"],
    };
  return {
    kind: "baseline_replay",
    results,
    excluded,
    missing_fields: agePending ? ["age"] : [],
    counts: Object.fromEntries(
      Object.entries(bucket).map(([k, v]) => [k, v.length]),
    ),
    warnings: ["UNREVIEWED_BASELINE", "NOT_FOR_DECISION"],
    bottlenecks: bottlenecks(bucket),
  };
}

function conditions(req: any, gaps: any[]) {
  const mapping: Record<string, string> = {
    age: "age",
    minDeg: "degree",
    uniRank: "uniRank",
    ugRank: "ugRank",
    gradWithin: "gradWithin",
    minEng: "english",
    minFrench: "french",
    otherLang: "otherLang",
    workExp: "workExp",
    fundsUSD: "funds",
    studyIn: "studyIn",
    studyInAny: "studyIn",
    jobOffer: "jobOffer",
    skills: "skills",
    income: "income",
  };
  const fields = [
    ...new Set(
      Object.keys(req)
        .map((k) => mapping[k])
        .filter(Boolean),
    ),
  ];
  return [
    ...fields.map((field) => ({
      field,
      status: gaps.some((g) => g.field === field)
        ? gaps.some(
            (g) => g.field === field && /无法确认|需补充|需先确认/.test(g.text),
          )
          ? "unknown"
          : "unmet"
        : "met",
      text_original: gaps
        .filter((g) => g.field === field)
        .map((g) => g.text)
        .join("; "),
    })),
    {
      field: "unmodeled_legal_requirements",
      status: "not_evaluated",
      text_original: "",
    },
  ];
}
