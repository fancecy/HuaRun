import { randomUUID } from "node:crypto";
import type { ProviderRequest, ProviderResult } from "./provider.js";
import { mockMaltaCandidates } from "../agents/malta-offer-evidence.js";
import { destinationIntent } from "../agents/user-agent-destination-intent.js";

type Choice = {
  field: string;
  proposed: { state: "known"; value: unknown } | { state: "unknown" };
  span: { start: number; end: number; text: string };
  reason: "normalized" | "unit_preserving" | "needs_clarification";
};

const fragmentMoney = (raw: string) => Number(raw.replaceAll(",", ""));

// This deterministic test provider emits tool calls. The backend still validates
// every proposal, executes the actual rules, and produces all factual results.
function extract(message: string): Choice[] {
  const values: Choice[] = [];
  const propose = (
    field: string,
    match: RegExpMatchArray | null,
    value: unknown,
    reason: Choice["reason"] = "normalized",
  ) => {
    if (
      !match ||
      match.index === undefined ||
      match[0].length > 160 ||
      value === undefined
    )
      return;
    if (values.some((entry) => entry.field === field)) return;
    const start = match.index;
    values.push({
      field,
      proposed:
        reason === "needs_clarification"
          ? { state: "unknown" }
          : { state: "known", value },
      span: { start, end: start + match[0].length, text: match[0] },
      reason,
    });
  };

  const ageRange = message.match(
    /\b(?:age[d]?\s+(?:between\s+)?|(?:I am|I'm)\s+between\s+)(\d+)\s*(?:[-–]|and|to)\s*(\d+)(?!\w|[.,]\d)(?:\s*years old)?/i,
  );
  if (ageRange) {
    const min = Number(ageRange[1]),
      max = Number(ageRange[2]);
    if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max)
      propose("age", ageRange, { min, max });
  } else {
    const age =
      message.match(
        /\b(?:I am |I'm |aged? )(\d+)(?![\w]|[.,]\d)(?:\s*years old)?/i,
      ) ??
      message.match(/(?<![\w.,+-])(-?\d+)\s*years old\b/i) ??
      message.match(
        /(?:我(?:今年|现在|現在)?(?:是)?|本人(?:今年)?|(?:我的)?(?:年龄|年齡)(?:是|为|為|：|:)?)\s*(\d+)\s*[岁歲]|^\s*(\d+)\s*[岁歲]/u,
      );
    const years = Number(age?.[1] ?? age?.[2]);
    if (
      Number.isSafeInteger(years) &&
      years >= 0 &&
      !/^(?:时|時|的时候|的時候)/u.test(
        message.slice((age?.index ?? 0) + (age?.[0].length ?? 0)),
      )
    )
      propose("age", age, years);
  }

  const degree = message.match(
    /\b(associate|bachelor(?:'s)?|master(?:'s)?|doctorate|phd)\b/i,
  );
  if (
    degree &&
    !/\b(?:studying|pursuing|working towards)\b[^.!?,]{0,30}$/i.test(
      message.slice(0, degree.index),
    ) &&
    !/^\s*(?:student|candidate|in progress)\b/i.test(
      message.slice((degree.index ?? 0) + degree[0].length),
    ) &&
    !/\b(?:no|never|not|without|didn't)\b[^.!?,]{0,30}$/i.test(
      message.slice(0, degree.index),
    )
  ) {
    const root = degree[1].toLowerCase().replace(/'s$/, "");
    const degrees: Record<string, number> = {
      associate: 2,
      bachelor: 3,
      master: 4,
      doctorate: 5,
      phd: 5,
    };
    propose("degree", degree, degrees[root]);
  }
  const chineseDegree = message.match(
    /博士|硕士|碩士|本科|学士|學士|大专|大專|高中/u,
  );
  if (
    chineseDegree &&
    !/没有|沒有|并非|並非|不是|尚未|未完成|攻读|攻讀|在读|在讀|希望|想|目标|目標|计划|計劃|准备|準備|孩子|儿子|兒子|女儿|女兒|朋友/u.test(
      message.slice(
        Math.max(0, chineseDegree.index! - 12),
        chineseDegree.index! + chineseDegree[0].length + 8,
      ),
    )
  )
    propose(
      "degree",
      chineseDegree,
      /博士/u.test(chineseDegree[0])
        ? 5
        : /硕士|碩士/u.test(chineseDegree[0])
          ? 4
          : /本科|学士|學士/u.test(chineseDegree[0])
            ? 3
            : /大专|大專/u.test(chineseDegree[0])
              ? 2
              : 1,
    );
  const study = message.match(
    /\b(?:studied|degree in) ([\p{L}][\p{L} +#-]{1,60}?)(?=[,.!?]| and\b| with\b|$)/iu,
  );
  if (study) propose("fieldOfStudy", study, study[1].trim());
  const experience = message.match(
    /\b(\d{1,2}(?:\.\d)?)\s+years?(?: of)?(?: [\p{L}-]+){0,3} experience\b/iu,
  );
  if (experience) propose("workExp", experience, Number(experience[1]));
  const chineseExperience = message.match(
    /(?:工作(?:经验|經驗)?\s*)(\d{1,2}(?:\.\d)?)\s*年|(?<!\d)(\d{1,2}(?:\.\d)?)\s*年(?:的)?[^，。！？；,\d\n]{0,14}?(?:经验|經驗)/u,
  );
  if (chineseExperience)
    propose(
      "workExp",
      chineseExperience,
      Number(chineseExperience[1] ?? chineseExperience[2]),
    );

  const nationality =
    message.match(
      /\bI (?:am a |have )(Chinese|Canadian|German|British|American|Swedish)(?: citizen| citizenship| nationality)\b/i,
    ) ??
    message.match(
      /(?:我的)?(?:国籍|國籍)(?:是|为|為|：|:)\s*(中国|中國|加拿大|德国|德國|英国|英國|美国|美國|瑞典)|(?:我是|本人是)(中国|中國|加拿大|德国|德國|英国|英國|美国|美國|瑞典)(?:公民|国籍|國籍)/u,
    );
  const jurisdictions: Record<string, string> = {
    chinese: "CN",
    中国: "CN",
    中國: "CN",
    canadian: "CA",
    加拿大: "CA",
    german: "DE",
    德国: "DE",
    德國: "DE",
    british: "GB",
    英国: "GB",
    英國: "GB",
    american: "US",
    美国: "US",
    美國: "US",
    swedish: "SE",
    瑞典: "SE",
    香港: "HK",
    "hong kong": "HK",
    japan: "JP",
    日本: "JP",
    france: "FR",
    法国: "FR",
    法國: "FR",
  };
  if (nationality)
    propose("nationality", nationality, [
      jurisdictions[(nationality[1] ?? nationality[2]).toLowerCase()],
    ]);
  const residence =
    message.match(
      /\bI (?:currently )?(?:live|reside|am living) in (China|Canada|Germany|the United Kingdom|the United States|Sweden|Hong Kong|Japan|France)\b/i,
    ) ??
    message.match(
      /(?:我(?:目前|现在|現在)?|目前|现在|現在)(?:住在|居住在|定居于|定居於)(中国|中國|加拿大|德国|德國|英国|英國|美国|美國|瑞典|香港|日本|法国|法國)/u,
    );
  if (residence) {
    const alias = residence[1].toLowerCase();
    propose(
      "currentResidence",
      residence,
      jurisdictions[alias] ??
        (
          {
            china: "CN",
            canada: "CA",
            germany: "DE",
            "the united kingdom": "GB",
            "the united states": "US",
            sweden: "SE",
          } as Record<string, string>
        )[alias],
    );
  }

  const budget = message.match(
    /\b(USD|CNY|HKD|EUR|GBP|CAD|AUD)\s+([0-9][0-9,]*)(?:\s*[-–]\s*([0-9][0-9,]*))?/i,
  );
  if (
    budget &&
    /\b(?:budget|savings|available funds|saved)\b/i.test(message) &&
    !/\b(?:salary|tuition|monthly|annually|per month|per year)\b/i.test(message)
  ) {
    propose(
      "funds",
      budget,
      {
        currency: budget[1].toUpperCase(),
        amount: budget[3]
          ? { min: fragmentMoney(budget[2]), max: fragmentMoney(budget[3]) }
          : fragmentMoney(budget[2]),
        period: "available",
      },
      "unit_preserving",
    );
  }
  const chineseFunds = message.match(
    /(?:存款|储蓄|儲蓄|可用资金|可用資金|可动用资金|可動用資金)(?:为|為|有|是|：|:)?\s*(\d[\d,，]*(?:\.\d+)?)\s*([万萬])?\s*(人民币|人民幣|美元|美金|港元|港币|港幣|欧元|歐元)/u,
  );
  if (chineseFunds)
    propose(
      "funds",
      chineseFunds,
      {
        amount:
          Number(chineseFunds[1].replace(/[,，]/g, "")) *
          (chineseFunds[2] ? 10_000 : 1),
        currency: /人民币|人民幣/u.test(chineseFunds[3])
          ? "CNY"
          : /美元|美金/u.test(chineseFunds[3])
            ? "USD"
            : /港/u.test(chineseFunds[3])
              ? "HKD"
              : "EUR",
        period: "available",
      },
      "unit_preserving",
    );
  const ielts = message.match(
    /\bIELTS\s*(?:overall\s*)?(\d(?:\.\d)?)\b|雅思(?:总分|總分)?\s*(\d(?:\.\d)?)/iu,
  );
  if (
    ielts &&
    !/\b(?:target|aim|hope|want)\b[^.!?,]{0,20}$|目标|目標|希望|争取|爭取/iu.test(
      message.slice(Math.max(0, ielts.index! - 20), ielts.index),
    )
  )
    propose("languageQualifications", ielts, [
      {
        language: "en",
        test: "IELTS",
        scale: "0_to_9",
        score: Number(ielts[1] ?? ielts[2]),
      },
    ]);
  const destination = destinationIntent(message);
  if (destination) {
    propose(
      "destinationPreferences",
      destination.match,
      destination.destinations,
    );
  }
  // Goals and destination restrictions remain independent suggestions.
  const intent = message.match(
    /\b(?:i )?(?:want|hope|would like) to (study|work|train) abroad\b|(?:我想|我希望|(?:^|[，。；,\s])(?:想|希望))(留学|留學|到海外工作|出国工作|出國工作|出国培训|出國培訓)/iu,
  );
  if (intent) propose("employmentGoal", intent, intent[1] ?? intent[2]);
  const swedishAgreement = message.match(
    /\b(?:my employer and I|I and my employer) have both signed (?:an?|the) employment (?:agreement|contract) for (?:work|a job) in Sweden\b/i,
  );
  if (swedishAgreement)
    propose("swedenSignedEmploymentAgreement", swedishAgreement, true);
  const ambiguous = message.match(
    /\b(?:might|maybe|not sure whether I)\s+have\s+(?:an?\s+)?(?:job\s+)?offer\b/i,
  );
  if (ambiguous) propose("hasOffer", ambiguous, null, "needs_clarification");
  return [...values, ...mockMaltaCandidates(message)].slice(0, 12);
}

export function mockUserAgentCompletion(
  request: ProviderRequest,
  scenario: string,
  usage: ProviderResult["usage"],
): ProviderResult {
  const phase = request.phase;
  const last = request.messages.findLast((message) => message.role === "tool");
  const toolResult = last?.content ? JSON.parse(last.content) : {};
  const instruction = request.messages.findLast(
    (message) => message.role === "system",
  )?.content;
  let input: any = {};
  if (instruction?.startsWith("{")) input = JSON.parse(instruction);
  const user =
    request.messages.findLast((message) => message.role === "user")?.content ??
    "";
  const tool =
    request.namedTool ??
    (phase === "user_agent_related" && input.pathway_ids?.[0]
      ? "get_policy_evidence"
      : undefined);
  if (tool && scenario !== "no_tool") {
    let args: unknown = input.scope ?? { modules: ["main"] };
    if (phase === "user_agent_extract") args = { changes: extract(user) };
    if (phase === "user_agent_related")
      args = { pathway_id: input.pathway_ids[0] };
    if (scenario === "extra_args")
      args = { ...(args as object), release_id: "prohibited" };
    const call = {
      id: "mock_user_agent_" + randomUUID(),
      type: "function",
      function: {
        name: scenario === "unknown_tool" ? "publish_rules" : tool,
        arguments:
          scenario === "invalid_arguments" ? "{" : JSON.stringify(args),
      },
    };
    return {
      message: {
        role: "assistant",
        content: null,
        tool_calls: scenario === "duplicate_tool" ? [call, call] : [call],
      },
      usage,
      finishReason: "tool_calls",
    };
  }
  const answer =
    phase === "user_agent_question"
      ? {
          questions: (input.question_options ?? []).map(
            ({ field }: { field: string }) => ({ field, option: 0 }),
          ),
        }
      : phase === "user_agent_final"
        ? {
            run_id: input.run_id,
            highlight_pathway_ids: (input.pathway_ids ?? []).slice(0, 3),
          }
        : { acknowledgement: "ready", pathway: toolResult.pathway_id ?? null };
  if (scenario === "unknown_id" && "highlight_pathway_ids" in answer)
    answer.highlight_pathway_ids = ["main:invented"];
  const content =
    scenario === "blank"
      ? "   "
      : scenario === "invalid_json"
        ? "not json"
        : JSON.stringify(answer);
  return {
    message: { role: "assistant", content },
    usage,
    finishReason: scenario === "truncated" ? "length" : "stop",
  };
}
