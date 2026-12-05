import { AppError } from "../../shared/types.js";
import { destinationIntent } from "./user-agent-destination-intent.js";

type Suggestion = {
  field: string;
  proposed: { state: "known" | "unknown"; value?: unknown };
  span: { start: number; end: number; text: string };
};

const han = /\p{Script=Han}/u;
const sentenceEnd = /[。！？!?；;\n]/u;
const uncertain =
  /可能|或许|或許|大概|不确定|不確定|如果|假如|假設|假设|预计|預計|计划|計劃|尚不清楚|听说|聽說/u;
const chineseCurrency = new Intl.DisplayNames(["zh-Hans"], {
  type: "currency",
});
const traditionalCurrency = new Intl.DisplayNames(["zh-Hant"], {
  type: "currency",
});
const extraCurrencyNames: Record<string, string[]> = {
  CNY: ["人民币", "人民幣", "RMB"],
  HKD: ["港币", "港幣"],
  USD: ["美金"],
};

function containingSpan(
  message: string,
  span: Suggestion["span"],
  boundary: RegExp,
) {
  const before = message.slice(0, span.start).split(boundary).at(-1) ?? "";
  const after = message.slice(span.end).split(boundary)[0];
  return {
    start: span.start - before.length,
    end: span.end + after.length,
    text: before + span.text + after,
  };
}

function locateQuote(message: string, span: Suggestion["span"]) {
  if (!span.text.trim() || Buffer.from(span.text).toString() !== span.text) {
    throw new AppError("VALIDATION_ERROR", 422);
  }
  if (message.slice(span.start, span.end) === span.text) return span;
  const start = message.indexOf(span.text);
  if (start < 0 || message.indexOf(span.text, start + 1) !== -1) {
    throw new AppError("VALIDATION_ERROR", 422);
  }
  return { start, end: start + span.text.length, text: span.text };
}

function hasExplicitCurrency(text: string, value: unknown) {
  if (!value || typeof value !== "object" || !("currency" in value))
    return false;
  const { currency } = value;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency))
    return false;
  if (new RegExp(`(?<![A-Z])${currency}(?![A-Z])`, "i").test(text)) return true;
  return [
    chineseCurrency.of(currency),
    traditionalCurrency.of(currency),
    ...(extraCurrencyNames[currency] ?? []),
  ].some((name) => name && text.includes(name));
}

function hongKongIncome(text: string, sentence: string) {
  if (
    uncertain.test(sentence) ||
    /并非|並非|不是|未达|未達|不到|不超过|不超過|低于|低於|少于|少於|(?:没有|沒有)(?:这|這|该|該|取得|收到|获得|獲得)?(?:笔|筆)?收入/u.test(
      sentence,
    ) ||
    /非[应應][税稅]|不属|不屬|不含税|不含稅|免税|免稅|税后|稅後|税款|稅款|税额|稅額|每月|月薪|投资|投資|股息|存款|储蓄|儲蓄|折合|换算|換算|[约約](?=\s*\d)|左右|[0-9]\s*[万萬]?\s*[-–－~～至到]\s*[0-9]/u.test(
      text,
    ) ||
    !/(?:申[请請]|[递遞]交|提交)[^。！？；;]{0,20}?前(?:的)?(?:一|1)年|(?:申[请請]|[递遞]交|提交)[^。！？；;]{0,20}?前(?:的)?(?:12|十二)\s*(?:个|個)?月/u.test(
      text,
    ) ||
    !/(?:应|應|须|須|需)?[课課][税稅]|[应應纳納][税稅]/u.test(text) ||
    !/就业|就業|工作(?:收入|所得)|受[雇僱]|[雇僱]佣|[雇僱]傭|工资|工資|薪[俸酬资資金]|经营|經營|营商|營商|商业|商業/u.test(
      text,
    )
  )
    return undefined;

  const amounts = [
    ...text.matchAll(
      /(?:HKD|港[元圆圓币幣])\s*(\d[\d,，]*(?:\.\d+)?)\s*([万萬亿億])?|(?<![0-9.,，])(\d[\d,，]*(?:\.\d+)?)\s*([万萬亿億])?\s*(?:HKD|港[元圆圓币幣])/dgiu,
    ),
  ];
  if (amounts.length !== 1) return undefined;
  const [match] = amounts;
  const [, leading, leadingScale, trailing, trailingScale] = match;
  const amountSpan = match.indices?.[leading ? 1 : 3];
  if (!amountSpan) return undefined;
  const [amountStart, amountEnd] = amountSpan;
  const scale = leadingScale ?? trailingScale ?? "";
  const raw = leading ?? trailing;
  const amount =
    Number(raw.replaceAll(/[,，]/g, "")) *
    (/[万萬]/u.test(scale) ? 10_000 : /[亿億]/u.test(scale) ? 100_000_000 : 1);
  if (!Number.isFinite(amount)) return undefined;
  const band =
    amount >= 2_500_000
      ? "over250"
      : amount >= 2_000_000
        ? "200to250"
        : amount >= 1_000_000
          ? "100to200"
          : "under100";
  return { band, amountStart, amountEnd };
}

const swedishContract =
  /瑞典(?:当地|當地)?(?:工作|就业|就業|任[职職]|[岗崗]位|[职職]位)(?:的|之)?(?:正式|书面|書面)?(?:[雇僱][佣傭]|[劳勞][动動]|就业|就業|工作)?(?:合同|合[约約]|[协協][议議])/u;
const swedishTopic =
  /^\s*[关關][于於]瑞典工作\s*[，,]\s*(?:我|本人)(?:与|與|和|及|跟)(?:我的|本人的)?[雇僱]主(?:双方|雙方|共同|都|均|各自)?\s*(?:已经|已經|已|尚未|还没|還沒|没有|沒有|未曾|未)?\s*[签簽](?:署|订|訂|字|了|下)(?:该|該|这份|這份)?(?:正式|书面|書面)?(?:[雇僱][佣傭]|[劳勞][动動]|就业|就業|工作)?(?:合同|合[约約]|[协協][议議])\s*[。．.!！；;]*\s*$/u;

function swedishAgreement(text: string, sentence: string) {
  if (
    uncertain.test(sentence) ||
    /单方|單方|一方|只有|仅|僅|取消|撤销|撤銷|[失无無]效|解除/u.test(
      sentence,
    ) ||
    (!swedishContract.test(text) && !swedishTopic.test(text)) ||
    !/[雇僱]主|用人单位|用人單位/u.test(text) ||
    !/双方|雙方|共同|都|均|各自|(?:我|本人)(?:与|與|和|及|跟)(?:我的|本人的)?[雇僱]主|[雇僱]主(?:与|與|和|及|跟)(?:我|本人)/u.test(
      text,
    ) ||
    !/合同|合[约約]|[协協]议|協議|合約/u.test(text) ||
    !/[签簽](?:署|订|訂|字|了|下)/u.test(text)
  )
    return undefined;

  const denied =
    /(?:并[未沒没]|並[未沒没]|尚未|还没|還沒|没有|沒有|未曾|未能|[未没沒])\s*(?:由|双方|雙方|共同|都|均|各自|完成|已经|已經|已){0,4}\s*[签簽]/u;
  if (denied.test(text)) return false;
  if (
    denied.test(sentence) ||
    /未|[没沒]|不(?:是|愿|願|会|會)|未签|未簽/u.test(text)
  )
    return undefined;
  return true;
}

function hongKongOffer(text: string, sentence: string) {
  const hkEmployer =
    /香港(?:的)?(?:雇主|僱主|公司)|(?:hong kong|hk) (?:employer|company)|employer (?:based |located )?in hong kong/iu;
  const offer = /录用|錄用|聘用|聘书|聘書|\boffer(?:ed)?\b/iu;
  const personal =
    /(?:我|本人)[^，,。.!?]{0,20}(?:收到|拿到|获得|獲得|接受|(?:已)?有|被录用|被錄用|被聘用)|(?:给|給|发给|發給|录用了|錄用了|聘用了)我|\bi (?:have|got|received|accepted|was given|don't have|do not have|haven't received|have not received)\b|\boffered me\b/iu;
  const tentative =
    /\b(?:if|might|may|planning|interview|pending|possible|unconfirmed)\b|面试|面試|未确认|未確認/iu;
  const denied =
    /尚未|还没|還沒|没有|沒有|\b(?:do not|don't|did not|didn't|no|never)\b/iu;
  if (
    !hkEmployer.test(text) ||
    !offer.test(text) ||
    !personal.test(text) ||
    uncertain.test(sentence) ||
    tentative.test(sentence)
  )
    return undefined;
  if (denied.test(text)) return "no";
  return denied.test(sentence) ? undefined : "yes";
}

export function groundProfileEvidence<T extends Suggestion>(
  message: string,
  changes: readonly T[],
) {
  const containsChinese = han.test(message);
  return changes.map((change) => {
    const { field, proposed } = change;
    let span = locateQuote(message, change.span);
    if (field === "destinationPreferences" && proposed.state === "known") {
      const intent = destinationIntent(message);
      const values = proposed.value;
      if (
        !intent ||
        !Array.isArray(values) ||
        values.length !== intent.destinations.length ||
        values.some((value) => !intent.destinations.includes(String(value)))
      )
        throw new AppError("VALIDATION_ERROR", 422);
    }
    if (
      field === "hkHasOffer" &&
      proposed.state === "known" &&
      hongKongOffer(
        span.text,
        containingSpan(message, span, sentenceEnd).text,
      ) !== proposed.value
    ) {
      throw new AppError("VALIDATION_ERROR", 422);
    }
    if (!containsChinese || proposed.state !== "known") {
      return { ...change, span };
    }
    const { text } = span;
    const destinations = proposed.value;
    if (
      field === "destinationPreferences" &&
      Array.isArray(destinations) &&
      ((destinations.includes("中国香港") &&
        !/香港|\bHong\s+Kong\b|\bHK\b/iu.test(text)) ||
        (destinations.includes("瑞典") && !/瑞典|\bSweden\b/iu.test(text)))
    )
      throw new AppError("VALIDATION_ERROR", 422);
    if (field === "funds" && !hasExplicitCurrency(text, proposed.value))
      throw new AppError("VALIDATION_ERROR", 422);
    if (field === "hkIncome") {
      const sentence = containingSpan(message, span, sentenceEnd);
      const income = hongKongIncome(sentence.text, sentence.text);
      if (!income || income.band !== proposed.value)
        throw new AppError("VALIDATION_ERROR", 422);
      if (hongKongIncome(text, sentence.text)?.band !== proposed.value) {
        if (
          span.start > sentence.start + income.amountStart ||
          span.end < sentence.start + income.amountEnd ||
          sentence.text.length > 160
        )
          throw new AppError("VALIDATION_ERROR", 422);
        span = sentence;
      }
    }
    if (field === "swedenSignedEmploymentAgreement") {
      const sentence = containingSpan(message, span, sentenceEnd);
      if (swedishAgreement(text, sentence.text) !== proposed.value) {
        const evidence = swedishTopic.test(sentence.text)
          ? sentence
          : containingSpan(message, span, /[。！？!?；;，,\n]/u);
        if (
          !/[签簽](?:署|订|訂|字|了|下)/u.test(text) ||
          evidence.text.length > 160 ||
          swedishAgreement(evidence.text, sentence.text) !== proposed.value
        )
          throw new AppError("VALIDATION_ERROR", 422);
        span = evidence;
      }
    }
    return { ...change, span };
  });
}
