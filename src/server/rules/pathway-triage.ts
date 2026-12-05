import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import type { PathwayScope } from "../adapters/module-adapters.js";
import { primarySource } from "./primary-source.js";
import type { PublishedRuleSet, ReviewedEvidence } from "./release-reader.js";
import { sha256 } from "./release-reader.js";
import { canonicalJson } from "./replay-fixtures.js";
import type {
  BoundCondition,
  BoundPathway,
  RuleProvenance,
} from "./rule-types.js";

export const triageVersion = "pathway-triage-2";
export const legacyTriageVersion = "pathway-triage-1";
export const triageCategories = [
  "ready_now",
  "preparation_needed",
  "not_feasible",
] as const;
export type TriageCategory = (typeof triageCategories)[number];
type Text = { en: string; zh: string };
export type DecisiveSource = {
  source_url: string;
  section: string;
  observed_on: string | null;
  effective_on: string | null;
  rule_id: string | null;
  evidence_id?: string;
};
export const preparationLevels = [
  "easy",
  "moderate",
  "hard",
  "not_rated",
] as const;
export type PreparationDifficulty = {
  level: (typeof preparationLevels)[number];
  reason: Text;
};
export type PathwayTriage = {
  preparation_difficulty?: PreparationDifficulty;
  category: TriageCategory;
  subreason:
    | "modeled_factors_met"
    | "actionable_preparation"
    | "verification_needed"
    | "temporary_intake_wait"
    | "exploratory_research"
    | "decisive_current_rule"
    | "permanently_discontinued";
  why: Text;
  next_action: Text;
  rule_ids: string[];
  confirmed_fact_fields: UserAgentFieldId[];
  unresolved_fields: UserAgentFieldId[];
  proof: DecisiveSource[];
  branch_id: string | null;
};

type TerminalFinding = {
  pathway_id: BoundPathway["pathway_id"];
  branch_id: string | null;
  why: Text;
  fact_fields: UserAgentFieldId[];
  source: DecisiveSource;
};

const text = (en: string, zh: string): Text => ({ en, zh });
const verifySource = text(
  "Check the issuing authority for the applicable requirements and documents.",
  "向主管机构核实适用条件及所需材料。",
);
const researchDate = "2026-12-05";
const fieldLabels: Partial<Record<UserAgentFieldId, Text>> = {
  age: text("age", "年龄"),
  degree: text("education", "学历"),
  graduation: text("award date", "学位授予日期"),
  workExp: text("work experience", "工作经验"),
  hkWorkExp: text("recent work experience", "近五年工作经验"),
  funds: text("available funds", "可用资金"),
  studentCash: text("available startup funds", "启动资金"),
  studentTuition: text("tuition budget", "学费预算"),
  hasOffer: text("a qualifying offer", "符合要求的录用"),
  hkHasOffer: text("the Hong Kong employer’s offer", "香港雇主录用"),
  swedenSignedEmploymentAgreement: text(
    "the Sweden employment agreement signed by both parties",
    "瑞典雇佣合同是否由双方签署",
  ),
  studentOffer: text(
    "offer, admission or training agreement",
    "录用、录取或培训合同",
  ),
  employmentOfferJurisdiction: text(
    "the current offer’s work location",
    "现有录用的工作地点",
  ),
  employmentOfferFromLocalCompany: text(
    "the Malta company’s registration and operations",
    "马耳他公司的注册及经营情况",
  ),
  maltaEmployerJobsplusRegistered: text(
    "the current employer’s Jobsplus registration",
    "当前雇主的 Jobsplus 登记",
  ),
  maltaSinglePermitApplicantCategory: text(
    "the relevant Malta permit category",
    "适用的马耳他许可类别",
  ),
  studentEducation: text("education status", "教育状态"),
  studentStage: text("current stage of study", "当前学习阶段"),
  studyLoc: text("study location", "就读地点"),
  hkDegreeLoc: text(
    "the qualifying institution or award",
    "符合条件的院校或学历",
  ),
  hkGradYears: text(
    "when the qualifying degree was awarded",
    "符合条件的学位授予时间",
  ),
  hkHadTtps: text(
    "whether you previously received an initial TTPS stay",
    "过去是否获批过高才通首次逗留",
  ),
  hkIncome: text(
    "qualifying income in the preceding year",
    "前一年的合资格收入",
  ),
  studentEnglish: text("your English proficiency", "英语证明"),
  studentJapanese: text("your Japanese proficiency", "日语证明"),
  studentGerman: text("your German proficiency", "德语证明"),
  english: text("your English proficiency", "英语证明"),
  french: text("your French proficiency", "法语证明"),
  langs: text("your language skills", "语言证明"),
};

const preferences = new Set<UserAgentFieldId>([
  "studentGoals",
  "studentLimits",
  "studentStudy",
  "goals",
  "destinationPreferences",
  "employmentGoal",
]);
const materiallyAssessed = (condition: BoundCondition) =>
  (!!condition.uncertainty_reason || condition.kind !== "informational") &&
  !(
    condition.fields.length &&
    condition.fields.every((field) => preferences.has(field))
  );

function conditionLabel(condition: BoundCondition): Text {
  const named = condition.fields.flatMap((field) => fieldLabels[field] ?? []);
  if (named.length)
    return text(
      named.map(({ en }) => en).join(", "),
      named.map(({ zh }) => zh).join("、"),
    );
  const dimension = condition.dimension;
  if (dimension === "language") return text("language evidence", "语言证明");
  if (dimension === "education")
    return text("qualification or enrollment", "学历或入学条件");
  if (dimension === "experience")
    return text("relevant experience", "相关经验");
  if (dimension === "funding") return text("funding evidence", "资金证明");
  return text("a specific pathway requirement", "该路径的一项具体条件");
}

function sourceForAge(
  source: ReviewedEvidence,
  ruleId: string,
): DecisiveSource {
  return {
    source_url: source.url,
    section: source.selector,
    observed_on: source.retrieved_at.slice(0, 10),
    effective_on: source.effective_on,
    rule_id: ruleId,
    evidence_id: source.evidence_id,
  };
}

function ageFinding(
  row: BoundPathway,
  age: number | null,
  asOf: string,
  release: PublishedRuleSet | null,
): TerminalFinding | null {
  const condition = row.condition_states.find(
    ({ rule_id, status }) =>
      rule_id === `${row.pathway_id}/req.age` && status === "unmet",
  );
  if (!condition || age === null) return null;
  const overlay = release?.overlays.find(
    ({ rule_id, key }) => rule_id === condition.rule_id && key === "age",
  );
  const source = overlay?.evidence_ids
    .map((id) => release?.evidence.get(id))
    .find((candidate) => candidate?.source_kind === "real_current");
  let bound: number;
  let proof: DecisiveSource;
  if (overlay && source && Array.isArray(overlay.value)) {
    bound = overlay.value[1];
    proof = sourceForAge(source, condition.rule_id);
  } else if (
    !overlay &&
    row.pathway_id === "main:sg-whp" &&
    asOf >= researchDate
  ) {
    bound = 25;
    proof = {
      source_url:
        "https://www.mom.gov.sg/passes-and-permits/work-holiday-programme/eligibility",
      section:
        "Work Holiday Programme eligibility · Aged 18 to 25 at the time of application",
      observed_on: researchDate,
      effective_on: null,
      rule_id: condition.rule_id,
    };
  } else return null;
  if (age <= bound) return null;
  return {
    pathway_id: row.pathway_id,
    branch_id: condition.branch_id,
    why: text(
      `Your confirmed age of ${age} is above this route’s maximum application age of ${bound}.`,
      `你确认的年龄为 ${age} 岁，已超过此路径申请年龄上限 ${bound} 岁。`,
    ),
    fact_fields: ["age"],
    source: proof,
  };
}

function ageIn(profile: UserAgentProfile): number | null {
  if (profile.age?.state !== "known") return null;
  const age = profile.age.value;
  return typeof age === "number" ? age : age.min === age.max ? age.min : null;
}

const ttpsInitialPaths = new Set(["hk:ttps-a", "hk:ttps-b", "hk:ttps-c"]);
function ttpsFinding(
  row: BoundPathway,
  profile: UserAgentProfile,
  asOf: string,
): TerminalFinding | null {
  if (!ttpsInitialPaths.has(row.pathway_id) || asOf < researchDate) return null;
  const prior = profile.hkHadTtps;
  const award = profile.graduation;
  const day = asOf.slice(4);
  const fiveYearsAgo = `${Number(asOf.slice(0, 4)) - 5}${day === "-02-29" ? "-02-28" : day}`;
  const awardDate =
    award?.state === "known" && award.value.status === "graduated"
      ? award.value.date
      : null;
  const previouslyGranted = prior?.state === "known" && prior.value === "yes";
  const expiredAward =
    row.pathway_id === "hk:ttps-c" &&
    profile.hkGradYears?.state === "known" &&
    profile.hkGradYears.value === "over5" &&
    profile.hkDegreeLoc?.state === "known" &&
    profile.hkDegreeLoc.value === "listed" &&
    awardDate?.length === 10 &&
    awardDate < fiveYearsAgo;
  if (!previouslyGranted && !expiredAward) return null;
  const field = previouslyGranted ? "hkHadTtps" : "hkGradYears";
  const condition = row.condition_states.find(({ fields }) =>
    fields.includes(field),
  );
  if (!condition) return null;
  const source = {
    source_url: "https://www.immd.gov.hk/eng/services/visas/TTPS.html",
    observed_on: researchDate,
    effective_on: null,
    rule_id: condition.rule_id,
    section: previouslyGranted
      ? "Top Talent Pass Scheme overview · Each applicant can only be granted such initial stay once"
      : "Eligibility Criteria · Category C · Bachelor’s degree from an eligible university in the past five years",
  };
  return {
    pathway_id: row.pathway_id,
    branch_id: condition.branch_id,
    source,
    fact_fields: previouslyGranted
      ? [field]
      : [field, "hkDegreeLoc", "graduation"],
    why: previouslyGranted
      ? text(
          "You confirmed that you previously received an initial TTPS stay. The one-time rule applies to another initial grant. Extensions have separate criteria.",
          "你确认已获批过高才通首次逗留。首次逗留只可获批一次，延期另有条件。",
        )
      : text(
          `The qualifying undergraduate award in your confirmed background (${awardDate}) is outside Category C’s five-year window. Other categories have separate criteria.`,
          `你已确认的合资格本科学位（${awardDate}）已超出 C 类五年时限，其他类别另有条件。`,
        ),
  };
}

const blockingReferenceConflict = new Set<BoundPathway["pathway_id"]>([
  "main:uk-hpi",
  "main:jp-jfind",
  "main:nl-orientation",
  "main:de-chancenkarte",
  "main:us-opt",
  "main:ie-critical",
  "main:hr-work",
  "main:cz-employeecard",
  "main:pl-work",
  "main:sg-whp",
  "main:th-dtv",
  "main:kr-d10",
  "main:uk-graduate",
  "main:ca-pgwp",
  "main:au-skilled",
  "main:hk-ttps",
  "hk:ttps-b",
  "hk:ttps-c",
  "hk:iang",
  "hk:asmtp",
]);

function nextFor(row: BoundPathway): Text {
  if (["education", "training"].includes(row.opportunity_kind))
    return text(
      "Confirm the provider, enrollment or training documents and the separate immigration requirements.",
      "向院校或培训机构确认申请材料，并核实适用的移民条件。",
    );
  if (
    ["work", "skilled", "talent", "employment"].includes(row.type) ||
    row.opportunity_kind === "employment"
  )
    return text(
      "Confirm the employer, agreement and current application documents for this route.",
      "确认雇主、合同以及此路径当前所需的申请材料。",
    );
  return verifySource;
}

function triageBase(branch_id: string | null = null) {
  return {
    branch_id,
    rule_ids: [],
    confirmed_fact_fields: [],
    unresolved_fields: [],
    proof: [],
  };
}

function readinessEn(row: BoundPathway, condition: Text) {
  return row.reference
    ? `Your confirmed details meet the baseline factors, including ${condition.en}.`
    : `Your confirmed details meet the assessed factors, including ${condition.en}.`;
}

function classify(
  row: BoundPathway,
  profile: UserAgentProfile,
  provenance: Pick<RuleProvenance, "as_of">,
  release: PublishedRuleSet | null,
  retainedFindings: readonly TerminalFinding[] = [],
): PathwayTriage {
  const historical = row.reference?.state === "historical_reference";
  const closed = row.reference?.closures[0];
  if (historical && closed) {
    const discontinued =
      row.pathway_id === "main:dk-establishment" &&
      closed.effective_on === "2023-04-01";
    if (discontinued)
      return {
        ...triageBase(),
        category: "not_feasible",
        subreason: "permanently_discontinued",
        why: text(
          "The Establishment Card stopped accepting first applications on 1 April 2023. Extensions for existing holders follow a separate procedure.",
          "丹麦自 2023 年 4 月 1 日起停止接受 Establishment Card 首次申请。现有持卡人续期另有程序。",
        ),
        next_action: text(
          "Check the separate extension procedure if you hold the card. Otherwise explore another graduate or work route.",
          "如已持卡，请查询单独的续期程序；如未持卡，请查看其他毕业生或工作路径。",
        ),
        proof: [
          {
            source_url: closed.source_url,
            section:
              "Abolition of the Establishment Card scheme for first applications",
            observed_on: closed.observed_on,
            effective_on: closed.effective_on,
            rule_id: null,
          },
        ],
      };
    return {
      ...triageBase(),
      category: "preparation_needed",
      subreason: "temporary_intake_wait",
      why: text(
        "The cited intake was closed or paused when checked. A new opening is unconfirmed.",
        "所引用的申请批次在核查时已截止或暂停，下一次开放尚未确认。",
      ),
      next_action: text(
        "Check the issuer’s reopening notice for this intake before you submit an application.",
        "提交申请前，查看主管机构关于该批次重新开放的通知。",
      ),
      proof: [
        {
          source_url: closed.source_url,
          section: closed.scope,
          observed_on: closed.observed_on,
          effective_on: closed.effective_on,
          rule_id: null,
        },
      ],
    };
  }
  if (
    row.evaluation_state === "not_evaluated" ||
    row.opportunity_kind === "platform"
  )
    return {
      ...triageBase(),
      category: "preparation_needed",
      subreason: "exploratory_research",
      why:
        row.opportunity_kind === "platform"
          ? text(
              "This is a platform lead. The screening does not determine permission for the activity.",
              "这是平台线索，初筛无法判定你是否有权限从事相关活动。",
            )
          : text(
              "This pathway has no evaluable eligibility checks in the catalogue.",
              "目录中没有可用于评估此路径申请资格的条件。",
            ),
      next_action:
        row.opportunity_kind === "platform"
          ? text(
              "Check the host terms and the destination’s rules for the specific activity.",
              "核实主办方条款及目的地对该活动的规定。",
            )
          : verifySource,
    };

  const age = ageIn(profile);
  const ageProof = ageFinding(row, age, provenance.as_of, release);
  const findings = [
    ageProof,
    ttpsFinding(row, profile, provenance.as_of),
    ...retainedFindings,
  ].filter((finding): finding is TerminalFinding =>
    Boolean(
      finding &&
      finding.pathway_id === row.pathway_id &&
      finding.fact_fields.every((field) => profile[field]?.state === "known"),
    ),
  );
  const shared = row.condition_states.filter(
    ({ branch_id }) => branch_id === null,
  );
  const branches = row.branches.length
    ? row.branches.map(({ branch_id, conditions }) => ({
        id: branch_id,
        conditions: [...shared, ...conditions],
      }))
    : [{ id: null, conditions: row.condition_states }];
  const classified = branches.map(({ id, conditions }) => {
    const necessary = conditions.filter(materiallyAssessed);
    const known_met = necessary.filter(({ status }) => status === "met");
    const unresolved = necessary.filter(
      ({ status, uncertainty_reason }) =>
        status === "unknown" ||
        status === "not_evaluated" ||
        !!uncertainty_reason,
    );
    const unmet = necessary.filter(({ status }) => status === "unmet");
    return {
      id,
      necessary,
      known_met,
      unresolved,
      unmet,
      terminal: findings.find(
        ({ branch_id }) => branch_id === null || branch_id === id,
      ),
    };
  });
  if (classified.every(({ terminal }) => terminal)) {
    const decisive = [...new Set(classified.map(({ terminal }) => terminal!))];
    return {
      ...triageBase(decisive.length === 1 ? decisive[0].branch_id : null),
      category: "not_feasible",
      subreason: "decisive_current_rule",
      why: text(
        decisive.map(({ why }) => why.en).join(" "),
        decisive.map(({ why }) => why.zh).join(""),
      ),
      next_action: text(
        "Compare another route that does not have this blocker.",
        "比较不存在这项限制的其他路径。",
      ),
      rule_ids: [
        ...new Set(decisive.flatMap(({ source }) => source.rule_id ?? [])),
      ],
      confirmed_fact_fields: [
        ...new Set(decisive.flatMap(({ fact_fields }) => fact_fields)),
      ],
      proof: decisive.map(({ source }) => source),
    };
  }

  const sourceConflict = Boolean(
    row.reference &&
    blockingReferenceConflict.has(row.pathway_id) &&
    provenance.as_of >= researchDate,
  );
  // The Australia notice covers one passport and first-ballot cohort, not all subclass 462 applicants.
  const scopedNotice = Boolean(
    closed &&
    !historical &&
    (profile.nationality?.state !== "known" ||
      profile.nationality.value.includes("CN")),
  );
  const priorStayUnknown =
    ttpsInitialPaths.has(row.pathway_id) &&
    provenance.as_of >= researchDate &&
    profile.hkHadTtps?.state !== "known";
  const scopeOutstanding = row.pathway_id === "hk:asmtp" && !row.reference;
  const options = classified.filter(({ terminal }) => !terminal);
  options.sort((a, b) => {
    const gap = ({ unresolved, unmet }: typeof a) =>
      unresolved.length + unmet.length;
    return gap(a) - gap(b) || b.known_met.length - a.known_met.length;
  });
  const best = options[0];
  const facts = [
    ...new Set(
      best.known_met.flatMap(({ fields }) =>
        fields.filter((field) => profile[field]?.state === "known"),
      ),
    ),
  ];
  const cashOnlyBusiness = Boolean(
    row.reference &&
    row.type === "invest" &&
    best.known_met.some(({ dimension }) => dimension === "funding") &&
    best.known_met.every(
      ({ dimension, fields }) =>
        dimension === "funding" ||
        fields.every((field) => field === "age" || field === "degree"),
    ),
  );
  if (
    best.known_met.length &&
    !best.unmet.length &&
    !best.unresolved.length &&
    !sourceConflict &&
    !scopeOutstanding &&
    !scopedNotice &&
    !priorStayUnknown &&
    !cashOnlyBusiness
  ) {
    const confirmed = conditionLabel(best.known_met[0]);
    return {
      ...triageBase(best.id),
      category: "ready_now",
      subreason: "modeled_factors_met",
      why: row.reference
        ? text(
            readinessEn(row, confirmed),
            `你确认的信息（含${confirmed.zh}）满足基线因素，当前官方申请资格仍未核实。`,
          )
        : text(
            readinessEn(row, confirmed),
            `你确认的信息（含${confirmed.zh}）满足已评估的条件，仍可能有其他要求。`,
          ),
      next_action: nextFor(row),
      rule_ids: best.known_met.map(({ rule_id }) => rule_id),
      confirmed_fact_fields: facts,
    };
  }
  const missing = best.unresolved[0];
  const notMet = best.unmet[0];
  const factor = missing ?? notMet;
  const label = factor ? conditionLabel(factor) : null;
  const underMinimum =
    age !== null &&
    notMet?.fields.includes("age") &&
    Array.isArray(notMet.native_value) &&
    age < notMet.native_value[0];
  const unsupportedMaximum =
    age !== null &&
    best.unmet.some(
      ({ fields, native_value }) =>
        fields.includes("age") &&
        Array.isArray(native_value) &&
        age > native_value[1],
    );
  const unresolvedFields = [
    ...new Set<UserAgentFieldId>([
      ...best.unresolved.flatMap(({ missing_fields }) => missing_fields),
      ...(priorStayUnknown ? ["hkHadTtps" as const] : []),
    ]),
  ];
  const why = cashOnlyBusiness
    ? text(
        "Available funds meet a baseline factor. The proposed business or qualifying investment still needs verification.",
        "可用资金满足一项基线因素，拟开展的业务或符合条件的投资仍需核实。",
      )
    : scopedNotice
      ? text(
          "The published notice covers a specific first-application ballot cohort. Verify whether it applies to your passport and application stage.",
          "公告只适用于特定首次申请抽签批次。请核实它是否适用于你的护照及申请阶段。",
        )
      : unsupportedMaximum
        ? text(
            "Your age is above the baseline’s modeled range. Verify the current official limit for this route.",
            "你的年龄超过基线的建模范围，请核实该路径当前的官方年龄限制。",
          )
        : sourceConflict && !underMinimum
          ? text(
              "The source review found a specific difference from the baseline checks. Current eligibility needs verification.",
              "来源研究发现官方条件与基线筛选存在具体差异，需核实当前资格。",
            )
          : scopeOutstanding
            ? text(
                "The offer check does not establish that the applicant is within this scheme’s legal scope.",
                "录用条件不能确定申请人是否属于此计划的法定适用人群。",
              )
            : priorStayUnknown && !missing && !notMet
              ? text(
                  "Whether you previously received an initial TTPS stay is unconfirmed.",
                  "仍需确认你是否曾获批高才通首次逗留。",
                )
              : missing && label
                ? text(
                    `The following factor is still unconfirmed: ${label.en}.`,
                    `仍待确认的条件：${label.zh}。`,
                  )
                : underMinimum
                  ? text(
                      "Your confirmed age is below the modeled minimum. You can prepare for a later eligible intake.",
                      "你确认的年龄低于基线下限，可为以后达到年龄要求的批次做准备。",
                    )
                  : notMet && label
                    ? text(
                        `A modeled factor still needs work: ${label.en}.`,
                        `仍需准备的一项基线条件：${label.zh}。`,
                      )
                    : text(
                        "The available information is insufficient to confirm the applicable modeled checks.",
                        "现有信息不足以确认适用的基线条件。",
                      );
  const next_action = cashOnlyBusiness
    ? text(
        "Check the issuer’s requirements for the business plan, qualifying investment and supporting documents.",
        "核实主管机构对商业计划、合资格投资及证明材料的要求。",
      )
    : sourceConflict ||
        scopeOutstanding ||
        scopedNotice ||
        unsupportedMaximum ||
        !label ||
        underMinimum
      ? nextFor(row)
      : text(
          `Check the exact requirement and prepare evidence for ${label.en}.`,
          `核实具体要求，并准备${label.zh}的相关证明。`,
        );
  return {
    ...triageBase(best.id),
    category: "preparation_needed",
    subreason:
      (underMinimum && !scopedNotice) ||
      (notMet &&
        !missing &&
        !sourceConflict &&
        !scopeOutstanding &&
        !scopedNotice &&
        !unsupportedMaximum &&
        !priorStayUnknown &&
        !cashOnlyBusiness)
        ? "actionable_preparation"
        : "verification_needed",
    why,
    next_action,
    unresolved_fields: unresolvedFields,
    rule_ids: factor ? [factor.rule_id] : [],
    confirmed_fact_fields: [
      ...new Set([
        ...facts,
        ...(notMet?.fields ?? []).filter(
          (field) => profile[field]?.state === "known",
        ),
      ]),
    ],
  };
}

const preparationLabels: Partial<Record<UserAgentFieldId, Text>> = {
  ...fieldLabels,
  uniRank: text("institution ranking", "院校排名"),
  ugRank: text("undergraduate institution ranking", "本科院校排名"),
  yearsSinceGrad: text("time since graduation", "毕业时间"),
  skills: text("professional skills", "职业技能"),
  incomeType: text("qualifying income type", "合资格收入类型"),
  activeIncome: text("earned income", "劳动收入"),
  passiveIncome: text("passive income", "被动收入"),
  primaryIncomeCountry: text("income source location", "收入来源地"),
  remoteAbroad: text("permission to work remotely abroad", "海外远程工作许可"),
  hkFullTime: text("full-time undergraduate study", "全日制本科学习"),
};
const skillsAndLanguage = new Set<UserAgentFieldId>([
  "skills",
  "english",
  "french",
  "langs",
  "studentEnglish",
  "studentGerman",
  "studentJapanese",
  "languageQualifications",
]);
function preparationEstimate(
  row: BoundPathway,
  triage: PathwayTriage,
  profile: UserAgentProfile,
  asOf: string,
): PreparationDifficulty {
  const notRated = (reason = triage.why): PreparationDifficulty => ({
    level: "not_rated",
    reason,
  });
  if (
    triage.subreason === "temporary_intake_wait" ||
    triage.subreason === "exploratory_research" ||
    (row.reference &&
      blockingReferenceConflict.has(row.pathway_id) &&
      asOf >= researchDate) ||
    (row.pathway_id === "hk:asmtp" && !row.reference) ||
    (row.reference?.closures.length &&
      (profile.nationality?.state !== "known" ||
        profile.nationality.value.includes("CN")))
  )
    return notRated();
  const conditions = row.condition_states.filter(
    (c) =>
      (!c.branch_id || c.branch_id === triage.branch_id) &&
      materiallyAssessed(c),
  );
  const unmet = conditions.filter((c) => c.status === "unmet");
  const age = ageIn(profile);
  if (
    age !== null &&
    unmet.some(
      (c) =>
        c.fields.includes("age") &&
        Array.isArray(c.native_value) &&
        age > c.native_value[1],
    )
  )
    return notRated();
  const uncertain = conditions.find(
    (c) =>
      c.uncertainty_reason ||
      c.status === "not_evaluated" ||
      row.mapping_gaps?.some(
        (gap) =>
          (gap.reason === "unsupported_precision" ||
            gap.reason === "unsupported_value") &&
          c.fields.includes(gap.field),
      ),
  );
  if (uncertain) {
    const label = conditionLabel(uncertain);
    return notRated(
      text(
        `The available checks cannot assess ${label.en}.`,
        `现有条件无法评估${label.zh}。`,
      ),
    );
  }

  const gaps = new Set<UserAgentFieldId>();
  const unknown = new Set<UserAgentFieldId>();
  for (const c of conditions) {
    if (c.status !== "unknown" && c.status !== "unmet") continue;
    if (!c.fields.length) return notRated();
    // Separate verified shortfalls from unconfirmed facts in this branch.
    const fields = c.missing_fields.length ? c.missing_fields : c.fields;
    for (const field of fields) {
      if (preferences.has(field)) continue;
      if (c.status === "unmet" && profile[field]?.state === "known")
        gaps.add(field);
      else unknown.add(field);
    }
  }
  for (const field of triage.unresolved_fields)
    if (!preferences.has(field)) unknown.add(field);
  for (const field of gaps) unknown.delete(field);

  const label = (field: UserAgentFieldId) =>
    preparationLabels[field] ??
    text("the remaining requirement", "尚未满足的条件");
  const pair = ([a, b, ...rest]: UserAgentFieldId[]) =>
    rest.length
      ? text(
          `${label(a).en}, ${label(b).en} and ${rest.length} other ${rest.length === 1 ? "factor" : "factors"}`,
          `${label(a).zh}、${label(b).zh}和另外 ${rest.length} 项条件`,
        )
      : text(
          `${label(a).en} and ${label(b).en}`,
          `${label(a).zh}和${label(b).zh}`,
        );
  if (gaps.size > 1) {
    const factors = pair([...gaps]);
    return {
      level: "hard",
      reason: text(
        `Address the gaps in ${factors.en} before applying.`,
        `申请前先补足${factors.zh}。`,
      ),
    };
  }
  if (gaps.size === 1) {
    const [field] = gaps;
    if (field === "hasOffer" || field === "hkHasOffer")
      return {
        level: "hard",
        reason: text(
          "Secure a qualifying offer from an employer.",
          "获得符合条件的雇主录用。",
        ),
      };
    if (field === "swedenSignedEmploymentAgreement")
      return {
        level: "hard",
        reason: text(
          "You and the employer need to sign a qualifying agreement.",
          "你与雇主需要签署符合条件的雇佣合同。",
        ),
      };
    if (field === "age") {
      const c = unmet.find((c) => c.fields.includes("age"));
      if (
        age !== null &&
        Array.isArray(c?.native_value) &&
        age < c.native_value[0]
      )
        return {
          level: "hard",
          reason: text(
            "Wait until you meet the modeled minimum age.",
            "等待达到建模的年龄下限。",
          ),
        };
      return notRated();
    }
    return {
      level: skillsAndLanguage.has(field) ? "moderate" : "hard",
      reason: text(
        skillsAndLanguage.has(field)
          ? `Improve ${label(field).en} to meet the listed requirement.`
          : `Check how to meet the requirement for ${label(field).en}.`,
        `核实如何满足${label(field).zh}的要求。`,
      ),
    };
  }
  if (unknown.size > 1) {
    const factors = pair([...unknown]);
    return {
      level: "moderate",
      reason: text(`Confirm ${factors.en}.`, `确认${factors.zh}。`),
    };
  }
  if (unknown.size === 1) {
    const [field] = unknown;
    if (field === "hasOffer" || field === "hkHasOffer")
      return {
        level: "easy",
        reason: text(
          "Confirm whether you already have a qualifying offer for this destination.",
          "确认你是否已在该目的地获得符合条件的录用。",
        ),
      };
    return {
      level: "easy",
      reason: text(`Confirm ${label(field).en}.`, `确认${label(field).zh}。`),
    };
  }
  return notRated();
}

function withPreparation(
  row: BoundPathway,
  triage: PathwayTriage,
  profile: UserAgentProfile,
  asOf: string,
): PathwayTriage {
  if (triage.category !== "preparation_needed") return triage;
  const difficulty = preparationEstimate(row, triage, profile, asOf);
  return {
    ...triage,
    preparation_difficulty: difficulty,
    next_action:
      difficulty.level === "not_rated" ? triage.next_action : difficulty.reason,
  };
}

export function classifyPathway(
  row: BoundPathway,
  profile: UserAgentProfile,
  provenance: Pick<RuleProvenance, "as_of">,
  release: PublishedRuleSet | null,
  retainedFindings: readonly TerminalFinding[] = [],
): PathwayTriage {
  return withPreparation(
    row,
    classify(row, profile, provenance, release, retainedFindings),
    profile,
    provenance.as_of,
  );
}

function effortOrder(rows: BoundPathway[]) {
  const rank = (row: BoundPathway) =>
    preparationLevels.indexOf(
      row.triage!.preparation_difficulty?.level ?? "not_rated",
    );
  return rows.sort(
    (a, b) =>
      triageCategories.indexOf(a.triage!.category) -
        triageCategories.indexOf(b.triage!.category) || rank(a) - rank(b),
  );
}

// Re-project the completed v1 snapshot using its frozen branch, factors and
// profile revision. Do not run screening, change a pin or write a new turn.
export function projectStoredTriage(
  rows: BoundPathway[],
  profile: UserAgentProfile,
  scope: PathwayScope,
  provenance: RuleProvenance,
) {
  const results = effortOrder(
    rows.map((row) => {
      const triage = withPreparation(
        row,
        row.triage!,
        profile,
        provenance.as_of,
      );
      const confirmed =
        triage.category === "ready_now" &&
        row.condition_states.find((c) => c.rule_id === triage.rule_ids[0]);
      return {
        ...row,
        primary_source: primarySource(row),
        triage: confirmed
          ? {
              ...triage,
              why: {
                ...triage.why,
                en: readinessEn(row, conditionLabel(confirmed)),
              },
            }
          : triage,
      };
    }),
  );
  return { results, triage: summarizeTriage(scope, provenance, results) };
}

export function comparisonMetadataFor(rows: BoundPathway[]) {
  const members: Record<PreparationDifficulty["level"] | "other", string[]> = {
    easy: [],
    moderate: [],
    hard: [],
    not_rated: [],
    other: [],
  };
  const destinations: Record<string, { code: string; label: string }> = {};
  for (const { pathway_id, triage, destination, destination_label } of rows) {
    const level =
      triage?.category === "preparation_needed"
        ? (triage.preparation_difficulty?.level ?? "not_rated")
        : "other";
    members[level].push(pathway_id);
    destinations[pathway_id] = { code: destination, label: destination_label };
  }
  return { comparison_members: members, comparison_destinations: destinations };
}

export function summarizeTriage(
  scope: PathwayScope,
  provenance: RuleProvenance,
  rows: BoundPathway[],
) {
  const totals: Record<TriageCategory, number> = {
    ready_now: 0,
    preparation_needed: 0,
    not_feasible: 0,
  };
  const membership = rows.map(({ pathway_id, triage }) => {
    if (triage) totals[triage.category]++;
    return [
      pathway_id,
      triage?.category,
      triage?.preparation_difficulty?.level ?? null,
    ];
  });
  return {
    schema_version: triageVersion,
    scope,
    totals,
    total: rows.length,
    pagination_identity: sha256(
      canonicalJson([triageVersion, scope, provenance, membership]),
    ),
  };
}

const directEmploymentTypes = new Set([
  "work",
  "skilled",
  "talent",
  "jobseek",
  "employment",
  "asmtp",
  "ttps",
  "iang",
]);
const employmentAfterStudy = new Set<BoundPathway["pathway_id"]>([
  "main:us-opt",
  "main:sg-ltvp",
  "main:uk-graduate",
  "main:ca-pgwp",
  "main:nz-psw",
  "main:ie-graduate",
  "main:hk-iang",
  "main:jp-ssw",
]);
const relatedWorkTypes = new Set([
  "internship",
  "workholiday",
  "nomad",
  "training",
  "vocational",
]);

export function orderTriage(
  rows: BoundPathway[],
  profile: UserAgentProfile,
  forQuestions = false,
) {
  const goal = profile.employmentGoal;
  const work =
    goal?.state === "known" &&
    /\b(?:work|employment|job)\b|工作|就[业業]/iu.test(goal.value);
  const preparationPriority = (row: BoundPathway) => {
    const triage = row.triage!;
    if (row.reference?.baseline_alignment === "baseline_conflict") return -1;
    if (triage.subreason === "actionable_preparation") return 4;
    if (
      triage.subreason === "verification_needed" &&
      triage.unresolved_fields.length
    )
      return 2;
    return triage.subreason === "verification_needed" ? 1 : 0;
  };
  const ranked = rows.map((row) => {
    const triage = row.triage!;
    const category = triageCategories.indexOf(triage.category);
    const preparation =
      triage.category === "preparation_needed" ? preparationPriority(row) : 0;
    const conflict =
      row.reference?.baseline_alignment === "baseline_conflict" ? 1 : 0;
    if (!work)
      return {
        row,
        category,
        preparation,
        topic: 0,
        conflict: 0,
        overlap: 0,
        gaps: 0,
      };

    const direct =
      directEmploymentTypes.has(row.type) ||
      row.opportunity_kind === "employment" ||
      employmentAfterStudy.has(row.pathway_id);
    const topic = direct ? 2 : relatedWorkTypes.has(row.type) ? 1 : 0;
    const applicable = row.condition_states.filter(
      (condition) =>
        (!triage.branch_id ||
          !condition.branch_id ||
          condition.branch_id === triage.branch_id) &&
        materiallyAssessed(condition),
    );
    const confirmedMatches = new Set(
      applicable.flatMap(({ fields, status, uncertainty_reason }) =>
        status === "met" && !uncertainty_reason
          ? fields.filter((field) => profile[field]?.state === "known")
          : [],
      ),
    );
    const gaps = applicable.filter(
      ({ status, uncertainty_reason }) =>
        Boolean(uncertainty_reason) ||
        !["met", "not_applicable"].includes(status),
    ).length;
    return {
      row,
      category,
      preparation,
      topic,
      conflict,
      overlap: confirmedMatches.size,
      gaps: Math.max(gaps, triage.unresolved_fields.length),
    };
  });
  const relevance = ranked
    .sort(
      (a, b) =>
        a.category - b.category ||
        b.topic - a.topic ||
        a.conflict - b.conflict ||
        b.overlap - a.overlap ||
        a.gaps - b.gaps ||
        b.preparation - a.preparation,
    )
    .map(({ row }) => row);
  return forQuestions ? relevance : effortOrder(relevance);
}
