import { isCurrentOfferField } from "../../shared/malta-offer.js";
import type { CandidateProposal } from "../storage/user-agent-sessions.js";

const switchOffer =
  /\b(?:(?:a |my )?(?:new|another|different) (?:job |employment )?offer|(?:a |my )?(?:new|another|different) (?:(?:malta|maltese) )?(?:employer|company)|(?:changed|switched|replaced) (?:my |the |to another )?(?:(?:malta|maltese) )?(?:employer|company|offer))\b|(?:换|換)(?:了|成|到|为|為)?(?:另|别|別)?(?:一家|一份|一个|一個)?(?:马耳他|馬耳他)?(?:雇主|僱主|公司|录用|錄用|工作|offer)|(?:新|另一)(?:家|份|个|個)?(?:马耳他|馬耳他)?(?:雇主|僱主|公司|录用|錄用|offer)/iu;
const multipleOffers =
  /\b(?:two|several|multiple|both|different) (?:job |employment )?offers\b|(?:两|兩|两种|兩種|多个|多個|多份|不同)(?:[家份个個])?(?:录用|錄用|工作邀请|工作邀請|雇主|僱主|公司|offer)/iu;
const offer =
  /\b(?:offer|offered|employment going forward)\b|录用|錄用|聘用|聘书|聘書|工作邀请|工作邀請|(?:新|另[一個个家])(?:雇主|僱主|公司)/iu;
const actualOffer =
  /\b(?:i (?:have|got|received|accepted|was (?:given|offered))|made me an offer|offered me|(?:this|my|the current) (?:job |employment )?offer)\b|(?:我|本人)[^。！？.!?]{0,30}(?:[收得拿]到|已[获獲]|接受了|已有)|(?:这|這|该|該)(?:一)?份|给了我|給了我/iu;
const directReceipt =
  /\b(?:i (?:have|got|received|accepted|was (?:given|offered))|made me an offer|offered me)\b|(?:我|本人)[^。！？.!?]{0,30}(?:[收得拿]到|已[获獲]|接受了|已有)|给了我|給了我/iu;
const malteseCompany =
  /\bregistered (?:in malta )?and (?:actually )?operat(?:ing|es) in malta\b|(?:在|于|於)(?:马耳他|馬耳他)(?:当地|當地)?注册(?:并|並|且|和)(?:实际|實際)?(?:经营|經營|运营|運營)|(?:在|于|於)(?:马耳他|馬耳他)(?:当地|當地)?註冊(?:并|並|且|和)(?:实际|實際)?(?:经营|經營|运营|運營)/iu;
const localRegistration = /regist(?:ered|ration)|注册|註冊|登记|登記/iu;
const localOperation = /operat(?:e[sd]?|ing|ion)|经营|經營|运营|運營/iu;
const englishJobsplusStatement =
  /^(?:my|this|the)\s+(?:(?:malta|maltese)\s+)?(?:employer|company)\s+(?:(?<denied>is not|isn['’]t|has not(?: been)?|hasn['’]t(?: been)?)|is|has been|has)\s+(?:already |currently )?(?<unregistered>un)?registered\s+(?:with|on|in)\s+jobsplus[.!。]?$/iu;
const jobsplusField = "maltaEmployerJobsplusRegistered";
const uncertainty =
  /\b(?:unsure|not sure|uncertain|unknown|might|maybe|unconfirmed|if|whether|do not know|don't know)\b|不清楚|不確定|不确定|不知道|还没核实|還沒核實|不晓得|不曉得|可能|如果|是否/iu;
const negative =
  /\b(?:not|never|unregistered|without)\b|并非|並非|不是|未(?:在|註冊|注册|登記|登记|經營|经营)|没(?:有|在)|沒(?:有|在)|不(?:在|註冊|注册|登記|登记|經營|经营)/iu;
const affirmativeCategory =
  /\b(?:i (?:am|will be|plan to)|applying as)\b|我(?:是|将|將|以|准备|準備)|本人(?:是|以)/iu;
const thirdCountry =
  /\bthird[- ]country (?:worker|employee|national)\b|第三[国國](?:雇[员員]|僱[员員]|[劳勞]工|公民)/iu;
const eu =
  /\b(?:eu|eea|swiss) (?:citizen|national)\b|[欧歐]盟|[欧歐]洲[经經][济濟][区區]|瑞士/iu;
const exempt = /\b(?:exempt|exemption)\b|豁免/u;
const countries: Record<string, RegExp> = {
  MT: /\b(?:malta|maltese)\b|马耳他|馬耳他/iu,
  FR: /\b(?:france|french)\b|法国|法國/iu,
  SE: /\b(?:sweden|swedish)\b|瑞典/iu,
  HK: /\bhong kong\b|香港/iu,
};
const localeNames = ["en", "zh-Hans", "zh-Hant"].map(
  (locale) =>
    new Intl.DisplayNames([locale], { type: "region", fallback: "none" }),
);

export function offerReplacementSpan(message: string) {
  const found = switchOffer.exec(message) ?? multipleOffers.exec(message);
  return (
    found && {
      start: found.index,
      end: found.index + found[0].length,
      text: found[0],
    }
  );
}

function mentionsJurisdiction(text: string, value: string) {
  if (!/^[A-Z]{2}$/.test(value)) return false;
  return (
    countries[value]?.test(text) ||
    localeNames.some((reader) => {
      const name = reader.of(value);
      return name && text.toLowerCase().includes(name.toLowerCase());
    })
  );
}

function offerWorkLocation(text: string, value: string) {
  const locations = localeNames.flatMap((reader) => {
    const name = reader.of(value);
    return name ? [name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")] : [];
  });
  if (!locations.length) return false;
  const names = `(?:${[...new Set(locations)].join("|")})`;
  return new RegExp(
    `\\b(?:work(?:ing)?|job|employment|offer|position) (?:is )?in ${names}(?![a-z])|(?:在|到|去)${names}(?:实际|實際)?(?:工作|就业|就業|任职|任職)|${names}(?:的)?(?:工作录用|工作錄用|工作邀请|工作邀請|工作聘用)`,
    "iu",
  ).test(text);
}

function entireClause(message: string, span: CandidateProposal["span"]) {
  const boundary = /[。！？.!?；;\n]/u;
  const before = message.slice(0, span.start).split(boundary).at(-1) ?? "";
  const after = message.slice(span.end).split(boundary)[0];
  return {
    start: span.start - before.length,
    end: span.end + after.length,
    text: before + span.text + after,
  };
}

export function maltaFieldGrounded(
  field: string,
  value: unknown,
  text: string,
) {
  if (uncertainty.test(text)) return false;
  if (field === "employmentOfferJurisdiction") {
    const country =
      typeof value === "string" && mentionsJurisdiction(text, value);
    return (
      country &&
      typeof value === "string" &&
      offer.test(text) &&
      actualOffer.test(text) &&
      offerWorkLocation(text, value) &&
      !negative.test(text) &&
      !Object.entries(countries).some(
        ([code, pattern]) => code !== value && pattern.test(text),
      )
    );
  }
  if (field === "employmentOfferFromLocalCompany") {
    if (
      !offer.test(text) ||
      !actualOffer.test(text) ||
      !countries.MT.test(text) ||
      [countries.FR, countries.SE, countries.HK].some((country) =>
        country.test(text),
      )
    )
      return false;
    const registered = localRegistration.test(text);
    const operates = localOperation.test(text);
    if (value === true)
      return malteseCompany.test(text) && !negative.test(text);
    return value === false && (registered || operates) && negative.test(text);
  }
  if (field === jobsplusField) {
    if (typeof value !== "boolean" || /[?？]|[吗嗎][。.]?\s*$/u.test(text))
      return false;
    const english = englishJobsplusStatement.exec(text.trim());
    if (english)
      return (
        !(english.groups?.denied && english.groups.unregistered) &&
        value ===
          !Boolean(english.groups?.denied || english.groups?.unregistered)
      );
    return (
      /\bJobsplus\b/i.test(text) &&
      localRegistration.test(text) &&
      /(?:雇主|僱主|公司)/u.test(text) &&
      ![countries.FR, countries.SE, countries.HK].some((country) =>
        country.test(text),
      ) &&
      value !== negative.test(text)
    );
  }
  if (
    field === "maltaSinglePermitApplicantCategory" &&
    affirmativeCategory.test(text) &&
    !negative.test(text)
  ) {
    if (value === "third_country_worker")
      return thirdCountry.test(text) && !eu.test(text) && !exempt.test(text);
    if (value === "eu_eea_swiss")
      return eu.test(text) && !thirdCountry.test(text) && !exempt.test(text);
    return (
      value === "other_or_exempt" &&
      exempt.test(text) &&
      !thirdCountry.test(text) &&
      !eu.test(text)
    );
  }
  return false;
}

export function groundMaltaCandidates(
  message: string,
  suggestions: CandidateProposal[],
  hasOfferContext: boolean,
) {
  const competingOffers =
    multipleOffers.test(message) ||
    message
      .split(/[。！？.!?；;\n]/u)
      .filter((part) => offer.test(part) && directReceipt.test(part)).length >
      1;
  const grounded = suggestions.map((item) => {
    if (
      !(
        isCurrentOfferField(item.field) ||
        item.field === "maltaSinglePermitApplicantCategory"
      ) ||
      item.proposed.state !== "known"
    )
      return item;
    const clause = entireClause(message, item.span);
    if (
      (isCurrentOfferField(item.field) && competingOffers) ||
      (item.field === jobsplusField &&
        /^[?？]/u.test(message.slice(clause.end))) ||
      !maltaFieldGrounded(item.field, item.proposed.value, clause.text)
    )
      return {
        ...item,
        proposed: { state: "unknown" } as const,
        reason: "needs_clarification" as const,
      };
    if (maltaFieldGrounded(item.field, item.proposed.value, item.span.text))
      return item;
    if (clause.text.length > 160)
      return {
        ...item,
        proposed: { state: "unknown" } as const,
        reason: "needs_clarification" as const,
      };
    return { ...item, span: clause };
  });
  const replacement = offerReplacementSpan(message);
  if (
    replacement &&
    (hasOfferContext || countries.MT.test(message)) &&
    !grounded.some(({ field }) => field === "employmentOfferJurisdiction")
  )
    return [
      {
        field: "employmentOfferJurisdiction",
        proposed: { state: "unknown" },
        reason: "needs_clarification",
        span: replacement,
      } as const,
      ...grounded.slice(0, 11),
    ];
  return grounded;
}

export function mockMaltaCandidates(message: string) {
  if (
    !/马耳他|馬耳他|\bmalta\b|\bjobsplus\b/iu.test(message) &&
    !offer.test(message) &&
    !offerReplacementSpan(message)
  )
    return [];
  const entries = [];
  const fields = {
    employmentOfferJurisdiction: Object.keys(countries),
    employmentOfferFromLocalCompany: [true, false],
    maltaSinglePermitApplicantCategory: [
      "third_country_worker",
      "eu_eea_swiss",
      "other_or_exempt",
    ],
    maltaEmployerJobsplusRegistered: [true, false],
  } as const;
  for (const [field, values] of Object.entries(fields)) {
    for (const match of message.matchAll(/[^。！？.!?；;\n]+/gu)) {
      const text = match[0];
      if (
        field === jobsplusField &&
        /^[?？]/u.test(message.slice(match.index + text.length))
      )
        continue;
      const value = values.find((candidate) =>
        maltaFieldGrounded(field, candidate, text),
      );
      if (value === undefined || text.length > 160) continue;
      entries.push({
        field: field as keyof typeof fields,
        proposed: { state: "known", value } as const,
        reason: "normalized" as const,
        span: { start: match.index, end: match.index + text.length, text },
      });
      break;
    }
  }
  return entries;
}
