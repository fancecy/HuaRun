import type { UserAgentFieldId } from "../../shared/user-agent-profile.js";

export type ConversationLanguage = "en" | "zh";

export function conversationLanguage(
  messages: readonly { role: string; text: string }[],
): ConversationLanguage {
  let inferred: ConversationLanguage | undefined;
  for (const { role, text } of messages.toReversed()) {
    if (role !== "user") continue;
    const language = text
      .match(
        /(?:请|請)(?:你)?(?:用|使用|改用|以)\s*(中文|普通话|普通話|汉语|漢語|英文|英语|英語)|(?:改用|换成|換成|继续用|繼續用)\s*(中文|英文|英语|英語)|(?:用|使用)?\s*(中文|英文|英语|英語)\s*(?:回复|回覆|回答|作答|交流|沟通|溝通|就好|就行)|\b(?:answer|reply|respond|continue)\s+in\s+(Chinese|Mandarin|English)\b|\bplease use\s+(Chinese|Mandarin|English)\b/gi,
      )
      ?.at(-1);
    if (language)
      return /英文|英语|英語|\bEnglish\b/i.test(language) ? "en" : "zh";

    // Keep scanning for explicit language preferences. Otherwise use the
    // latest linguistic reply, carrying the language across amounts and codes.
    if (inferred) continue;
    if (/\p{Script=Han}/u.test(text)) inferred = "zh";
    else if (
      (text.match(/\b[a-z]{2,}\b/gi)?.length ?? 0) >= 2 ||
      /\b[a-z]{2,}\s*\?|^\s*(?:yes|no|more|next|continue|why|how|skip)[.!\s]*$/i.test(
        text,
      )
    )
      inferred = "en";
  }
  return inferred ?? "en";
}

export const chineseQuestionLabels: Partial<Record<UserAgentFieldId, string>> =
  {
    age: "您的年龄（周岁）",
    destinationPreferences: "您想探索哪些国家或地区",
    employmentGoal: "您希望实现什么海外就业目标",
    degree: "您已完成的最高学历",
    uniRank: "您所在院校的排名区间",
    ugRank: "您本科院校的排名区间",
    studyLoc: "您就读的国家或地区",
    yearsSinceGrad: "您已经毕业多少年，或是否仍在读",
    english: "您目前的英语水平",
    french: "您目前的法语水平",
    workExp: "您的相关工作经验年数",
    funds: "您目前可动用的资金金额和币种",
    incomeType: "您有哪类持续性收入",
    remoteAbroad: "您目前的工作是否允许在海外远程进行",
    activeIncome: "您能确认的月度主动收入区间",
    passiveIncome: "您能确认的月度被动收入区间",
    primaryIncomeCountry: "您的主要收入来自哪个国家或地区",
    hasOffer: "您是否已有相关的录用通知或合同",
    employmentOfferJurisdiction: "这份录用实际约定在哪个国家或地区工作",
    employmentOfferFromLocalCompany:
      "就这份马耳他录用而言，雇主是否在马耳他注册并实际经营；如果不清楚任一情况，请说明",
    maltaSinglePermitApplicantCategory:
      "您是否以第三国雇员申请马耳他 Single Permit，还是属于欧盟、欧洲经济区、瑞士公民或其他豁免情形",
    maltaEmployerJobsplusRegistered:
      "这份录用的雇主是否已在 Jobsplus 登记；不确定也可以",
    nationality: "您的国籍是什么",
    currentResidence: "您目前在哪个国家或地区居住",
    swedenSignedEmploymentAgreement: "您和雇主是否都已签署在瑞典工作的雇佣合同",
    langs: "您能确认的相关语言能力",
    skills: "您能确认的相关职业技能",
    studentStage: "您目前的在读或毕业阶段",
    studentEducation: "您目前或预计完成的学历",
    studentEnglish: "学生路径所需核对的英语水平",
    studentGerman: "学生路径所需核对的德语水平",
    studentJapanese: "学生路径所需核对的日语水平",
    studentCash: "学生路径下您可动用的启动资金区间",
    studentTuition: "您每年可承担的学费预算",
    studentStudy: "您愿意考虑的学习或培训方式",
    studentOffer: "您已有哪类录用通知、录取通知或担保",
    studentLimits: "您考虑学生路径时有哪些限制",
    hkDegreeLoc: "您的本科就读地点，或院校是否属于适用名单",
    hkFullTime: "您的本科课程是否为全日制",
    hkGradYears: "您完成本科课程已有多少年",
    hkWorkExp: "您过去五年的全职工作年数",
    hkIncome: "您申请香港高才通 A 类前一年的应税就业或经营收入总额及币种",
    hkHasOffer: "您是否已有香港雇主的录用通知",
  };
