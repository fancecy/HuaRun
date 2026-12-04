import { Ajv } from "ajv";
import { AppError, type Profile, type Filters } from "./types.js";
export const ajv = new Ajv({
  allErrors: true,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
});
export const fieldNames = [
  "age",
  "degree",
  "uniRank",
  "ugRank",
  "studyLoc",
  "yearsSinceGrad",
  "english",
  "french",
  "workExp",
  "funds",
  "incomeType",
  "remoteAbroad",
  "activeIncome",
  "passiveIncome",
  "primaryIncomeCountry",
  "hasOffer",
  "langs",
  "skills",
  "goals",
] as const;
const nums = (min: number, max: number) => ({
  type: "number",
  minimum: min,
  maximum: max,
});
const enumString = (values: string[]) => ({ type: "string", enum: values });
const arr = (values: string[]) => ({
  type: "array",
  items: enumString(values),
  uniqueItems: true,
  maxItems: values.length,
});
export const ageYearsSchema = {
  type: "integer",
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
};
export const valueSchemas: Record<string, object> = {
  age: ageYearsSchema,
  degree: { type: "integer", minimum: 0, maximum: 5 },
  uniRank: { type: "number", enum: [50, 100, 200, 500, 9999] },
  ugRank: { type: "number", enum: [50, 100, 200, 500, 9999] },
  studyLoc: enumString([
    "cn",
    "hk",
    "jp",
    "kr",
    "sg",
    "au",
    "nz",
    "uk",
    "ie",
    "us",
    "ca",
    "de",
    "fr",
    "nl",
    "it",
    "es",
    "pt",
    "se",
    "no",
    "dk",
    "fi",
    "be",
    "at",
    "ch",
    "pl",
    "eu",
    "other",
  ]),
  yearsSinceGrad: { anyOf: [nums(0, 80), { type: "null" }] },
  english: { type: "integer", minimum: 0, maximum: 4 },
  french: { type: "integer", minimum: 0, maximum: 3 },
  workExp: nums(0, 65),
  funds: nums(0, 1e9),
  incomeType: enumString([
    "none",
    "employee",
    "selfEmployed",
    "passive",
    "mixed",
  ]),
  remoteAbroad: enumString(["yes", "no", "uncertain"]),
  activeIncome: {
    type: "number",
    enum: [0, 999, 1000, 1500, 2000, 3000, 4000],
  },
  passiveIncome: {
    type: "number",
    enum: [0, 999, 1000, 1500, 2000, 3000, 4000],
  },
  primaryIncomeCountry: { type: "string", minLength: 1, maxLength: 80 },
  hasOffer: { type: "boolean" },
  langs: arr(["de", "ja", "ko", "es", "nordic"]),
  skills: arr([
    "tech",
    "engineering",
    "healthcare",
    "finance",
    "science",
    "education",
    "trades",
    "business",
    "arts",
    "none",
  ]),
  goals: arr(["fast", "pr", "cheap", "family", "study", "remote", "business"]),
};
const envelope = (value: object) => ({
  anyOf: [
    {
      type: "object",
      properties: { state: { const: "known" }, value },
      required: ["state", "value"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        state: { enum: ["unknown", "declined", "not_applicable"] },
      },
      required: ["state"],
      additionalProperties: false,
    },
  ],
});
const profileSchema = {
  type: "object",
  properties: Object.fromEntries(
    fieldNames.map((k) => [k, envelope(valueSchemas[k])]),
  ),
  additionalProperties: false,
};
const validateProfile = ajv.compile(profileSchema);
export const destinationValues = [
  "中国香港",
  "丹麦",
  "乌拉圭",
  "保加利亚",
  "克罗地亚",
  "加拿大",
  "匈牙利",
  "卢森堡",
  "厄瓜多尔",
  "土耳其",
  "塞浦路斯",
  "墨西哥",
  "奥地利",
  "安道尔",
  "巴拿马",
  "希腊",
  "德国",
  "意大利",
  "拉脱维亚",
  "挪威",
  "捷克",
  "斯洛伐克",
  "斯洛文尼亚",
  "新加坡",
  "新西兰",
  "日本",
  "格鲁吉亚",
  "欧盟",
  "比利时",
  "法国",
  "波兰",
  "泰国",
  "澳大利亚",
  "爱尔兰",
  "爱沙尼亚",
  "瑞典",
  "瑞士",
  "立陶宛",
  "罗马尼亚",
  "美国",
  "芬兰",
  "英国",
  "荷兰",
  "菲律宾",
  "葡萄牙",
  "西班牙",
  "阿尔巴尼亚",
  "阿联酋",
  "韩国",
  "马来西亚",
  "马耳他",
  "黑山",
  "全球 / 多国",
];
export const filtersSchema = {
  type: "object",
  properties: {
    destinations: {
      type: "array",
      items: { type: "string", enum: destinationValues },
      uniqueItems: true,
      maxItems: 52,
    },
    regions: arr(["asia", "eu", "na", "oc", "latam", "other"]),
    types: arr([
      "workholiday",
      "jobseek",
      "talent",
      "skilled",
      "work",
      "study",
      "vocational",
      "nomad",
      "invest",
      "soft",
    ]),
    developed: { type: "boolean" },
    excludes: arr(["noStudy", "noMoney", "noLang", "noOffer", "noInvest"]),
  },
  additionalProperties: false,
};
export const toolSchema = {
  type: "object",
  properties: {
    modules: {
      type: "array",
      items: { const: "main" },
      minItems: 1,
      maxItems: 1,
    },
    filters: filtersSchema,
  },
  required: ["modules", "filters"],
  additionalProperties: false,
};
export const validateTool = ajv.compile(toolSchema);
export const finalSchema = {
  type: "object",
  properties: {
    run_id: { type: "string" },
    highlight_pathway_ids: {
      type: "array",
      maxItems: 3,
      uniqueItems: true,
      items: { type: "string" },
    },
    next_action: { enum: ["view_results", "update_profile", "view_sources"] },
    message_code: {
      enum: ["results_ready", "more_information_needed", "no_matching_paths"],
    },
  },
  required: ["run_id", "highlight_pathway_ids", "next_action", "message_code"],
  additionalProperties: false,
};
export const validateFinal = ajv.compile(finalSchema);
export function assertProfile(p: unknown): asserts p is Profile {
  if (!validateProfile(p))
    throw new AppError("VALIDATION_ERROR", 422, false, {
      invalid_fields: [
        ...new Set(
          (validateProfile.errors || []).map(
            (e) => e.instancePath || "profile",
          ),
        ),
      ],
    });
}
export function assertFilters(f: unknown): asserts f is Filters {
  const v = ajv.compile(filtersSchema);
  if (!v(f)) throw new AppError("VALIDATION_ERROR", 422);
}
export function requireObject(body: unknown, keys: string[]) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    throw new AppError("VALIDATION_ERROR", 422);
  return body as Record<string, unknown>;
}
