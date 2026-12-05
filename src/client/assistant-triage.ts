import type { ProfileField } from "../shared/user-agent-profile.js";
import type { ConversationLanguage, TriageCategory } from "./assistant-api.js";
import { displayField, nameFor } from "./assistant-profile.js";

export const groups: TriageCategory[] = [
  "ready_now",
  "preparation_needed",
  "not_feasible",
];
export const headings = {
  ready_now: { en: "Ready now", zh: "立即可行" },
  preparation_needed: { en: "Preparation needed", zh: "需要准备" },
  not_feasible: { en: "Not feasible under current rules", zh: "已经不可能" },
};
export const emptyGroups = {
  ready_now: {
    en: "No path is ready on the confirmed facts yet.",
    zh: "根据已确认的背景，暂时没有可立即推进的路径。",
  },
  preparation_needed: {
    en: "No paths need further preparation in this selection.",
    zh: "当前范围内没有需要准备的路径。",
  },
  not_feasible: {
    en: "The evidence does not rule out any paths in this selection.",
    zh: "当前范围内尚无路径被明确证据排除。",
  },
};
export const subreasons: Record<
  string,
  Record<ConversationLanguage, string>
> = {
  actionable_preparation: { en: "Action needed", zh: "需要行动" },
  verification_needed: { en: "Verification needed", zh: "信息或证据待核" },
  temporary_intake_wait: { en: "Awaiting intake", zh: "等待开放" },
  exploratory_research: { en: "Exploratory research", zh: "探索线索" },
  decisive_current_rule: { en: "Confirmed restriction", zh: "存在明确限制" },
  permanently_discontinued: { en: "Discontinued", zh: "已终止受理" },
};
const fields: Record<string, string> = {
  nationality: "国籍",
  currentResidence: "现居地",
  age: "年龄",
  degree: "最高学历",
  fieldOfStudy: "专业",
  graduation: "毕业或在读情况",
  yearsSinceGrad: "毕业年数",
  studyLoc: "就读地点",
  uniRank: "院校排名区间",
  ugRank: "本科院校排名区间",
  occupation: "职业",
  workExp: "工作年数",
  skills: "职业技能",
  english: "英语水平",
  french: "法语水平",
  langs: "其他语言",
  languageQualifications: "语言考试与证书",
  funds: "可用资金",
  incomeType: "收入类型",
  remoteAbroad: "可在海外远程工作",
  activeIncome: "月主动收入区间（美元）",
  passiveIncome: "月被动收入区间（美元）",
  primaryIncomeCountry: "主要收入来源地",
  hasOffer: "工作或培训录用",
  employmentOfferJurisdiction: "当前录用的工作地点",
  employmentOfferFromLocalCompany: "雇主在马耳他注册并经营",
  maltaSinglePermitApplicantCategory: "马耳他单一许可申请身份",
  maltaEmployerJobsplusRegistered: "雇主在 Jobsplus 登记（自报）",
  swedenSignedEmploymentAgreement: "瑞典雇佣合同已由双方签署",
  destinationPreferences: "意向目的地",
  goals: "规划偏好",
  employmentGoal: "海外就业目标",
  visaStatus: "当前签证或居留",
  studentStage: "就读或毕业阶段",
  studentEducation: "学生路径学历",
  studentEnglish: "学生路径英语",
  studentJapanese: "学生路径日语",
  studentGerman: "学生路径德语",
  studentCash: "学生启动资金区间（人民币）",
  studentTuition: "年学费区间（人民币）",
  studentStudy: "学习或培训意愿",
  studentOffer: "学生录用或担保",
  studentGoals: "学生路径偏好",
  studentLimits: "学生路径限制",
  hkDegreeLoc: "香港路径本科学位类别",
  hkFullTime: "全日制本科",
  hkGradYears: "香港路径毕业年限区间",
  hkWorkExp: "近五年全职工作经验",
  hkIncome: "香港高才通 A 类申请前应税就业或经营收入（港币）",
  hkHasOffer: "香港雇主录用",
  hkHadTtps: "曾获香港高才通首次逗留许可",
};
export const fieldName = (field: string, lang: ConversationLanguage) =>
  lang === "zh" ? (fields[field] ?? nameFor(field)) : nameFor(field);
const translations: Record<string, string> = {
  "No formal qualification": "无正式学历",
  "High school": "高中",
  "Associate degree": "专科",
  "Bachelor’s degree": "本科",
  "Master’s degree": "硕士",
  Doctorate: "博士",
  "No confirmed proficiency": "未确认水平",
  Basic: "基础",
  Conversational: "日常交流",
  Professional: "专业",
  Fluent: "流利",
  Intermediate: "中级",
  Advanced: "高级",
  Yes: "是",
  No: "否",
  Unknown: "未知",
  "Prefer not to answer": "不便回答",
  "Not applicable": "不适用",
  "Currently studying": "在读",
  "None selected": "未选择",
  "Third-country worker": "第三国劳动者",
  "Other or exempt category": "其他或豁免身份",
  "EU, EEA or Swiss citizen": "欧盟、欧洲经济区或瑞士公民",
  Work: "工作",
  Study: "留学",
  "Permanent residence": "永久居留",
  "Remote work": "远程工作",
  Technology: "技术",
  Healthcare: "医疗",
  Education: "教育",
  Finance: "金融",
  Other: "其他",
  "Available balance": "可用余额",
  Annual: "每年",
  Monthly: "每月",
  "Rolling 12 months": "滚动 12 个月",
};
const countries = new Intl.DisplayNames(["zh"], { type: "region" });
export function fieldText(
  field: string,
  value: ProfileField,
  lang: ConversationLanguage,
): string {
  if (
    value.state === "known" &&
    field === "destinationPreferences" &&
    Array.isArray(value.value) &&
    !value.value.length
  )
    return lang === "zh" ? "所有目的地" : "All destinations";
  const english = displayField(field, value);
  if (lang === "en") return english;
  if (value.state === "known") {
    if (typeof value.value === "string" && /\p{Script=Han}/u.test(value.value))
      return value.value;
    if (field === "destinationPreferences" && Array.isArray(value.value))
      return value.value.join("、");
    if (
      [
        "nationality",
        "currentResidence",
        "studyLoc",
        "employmentOfferJurisdiction",
      ].includes(field) &&
      typeof value.value === "string" &&
      /^[A-Z]{2}$/i.test(value.value)
    )
      return countries.of(value.value.toUpperCase()) ?? value.value;
  }
  return english
    .split(" · ")
    .map((part) => translations[part] ?? part)
    .join(" · ");
}
