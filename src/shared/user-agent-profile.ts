import {
  ageYearsSchema,
  ajv,
  destinationValues,
  fieldNames,
  valueSchemas,
} from "./schema.js";
import { AppError, type FieldState } from "./types.js";

export type Range = { min: number; max: number };
export type Quantity = number | Range;
export type Funds = {
  amount: Quantity;
  currency: string;
  period: "available" | "monthly" | "annual" | "rolling_12_months";
};
export type Graduation =
  { status: "studying"; date?: string } | { status: "graduated"; date: string };
export type LanguageQualification =
  | {
      language: string;
      proficiency:
        "basic" | "conversational" | "professional" | "fluent" | "native";
    }
  | { language: string; test: "IELTS"; scale: "0_to_9"; score: number }
  | {
      language: string;
      test: "TOEFL_IBT";
      scale: "0_to_120" | "1_to_6";
      score: number;
    }
  | { language: string; test: "CEFR" | "JLPT" | "TOPIK"; level: string };
export type VisaStatus = {
  jurisdiction?: string;
  type:
    | "none"
    | "visitor"
    | "student"
    | "worker"
    | "dependent"
    | "permanent_resident"
    | "other";
};

const choice = <const T extends readonly string[]>(...values: T) => ({
  type: "string",
  enum: values,
});
const list = <T extends object>(items: T, maxItems: number) => ({
  type: "array",
  items,
  maxItems,
  uniqueItems: true,
});
const shape = (
  properties: Record<string, object>,
  required = Object.keys(properties),
) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const quantity = (
  type: "number" | "integer",
  minimum: number,
  maximum: number,
) => {
  const endpoints = { type, minimum, maximum };
  return { anyOf: [endpoints, shape({ min: endpoints, max: endpoints })] };
};
const planningText = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
  pattern: "^[^@\\p{Cc}]*[\\p{L}][^@\\p{Cc}]*$",
});
const jurisdiction = { type: "string", pattern: "^[A-Z]{2}$" };
const language = { type: "string", pattern: "^[a-z]{2,3}$" };
const date = {
  type: "string",
  pattern:
    "^(19[0-9]{2}|20[0-9]{2})(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?$",
};
const currencies = Intl.supportedValuesOf("currency");
const scoredTests = [
  { test: "IELTS", scale: "0_to_9", minimum: 0, maximum: 9, step: 0.5 },
  { test: "TOEFL_IBT", scale: "0_to_120", minimum: 0, maximum: 120, step: 1 },
  { test: "TOEFL_IBT", scale: "1_to_6", minimum: 1, maximum: 6, step: 0.5 },
] as const;
const levelTests = {
  CEFR: ["A1", "A2", "B1", "B2", "C1", "C2"],
  JLPT: ["N5", "N4", "N3", "N2", "N1"],
  TOPIK: ["1", "2", "3", "4", "5", "6"],
} as const;

export const studentProfileFields = {
  studentStage: choice("college", "university", "graduate", "recent", "alumni"),
  studentEducation: choice("highschool", "college", "bachelor", "master"),
  studentEnglish: choice("none", "daily", "ielts55", "ielts65", "fluent"),
  studentJapanese: choice("none", "beginner", "n4", "n3", "n2"),
  studentGerman: choice("none", "a2", "b1", "b2"),
  studentCash: choice("under1", "1to3", "3to8", "8to20", "over20"),
  studentTuition: choice("zero", "low", "mid", "high"),
  studentStudy: choice("language", "vocational", "degree", "short", "none"),
  studentOffer: choice("school", "employer", "training", "sponsor", "none"),
  studentGoals: list(
    choice("leaveFast", "work", "skill", "pr", "english", "lowCost"),
    6,
  ),
  studentLimits: list(
    choice(
      "noHighTuition",
      "noHostFamily",
      "noManual",
      "noRemote",
      "noLanguageExam",
      "noShortStay",
    ),
    6,
  ),
};
export const hkProfileFields = {
  hkDegreeLoc: choice("hk", "gba", "listed", "none"),
  hkFullTime: choice("yes", "no"),
  hkGradYears: choice("studying", "within1", "within5", "over5"),
  hkWorkExp: choice("none", "under3", "over3"),
  hkIncome: choice("under100", "100to200", "200to250", "over250"),
  hkHasOffer: choice("yes", "no"),
  hkHadTtps: choice("yes", "no"),
};
const additionalProfileFields = {
  swedenSignedEmploymentAgreement: { type: "boolean" },
  employmentOfferJurisdiction: jurisdiction,
  employmentOfferFromLocalCompany: { type: "boolean" },
  maltaSinglePermitApplicantCategory: choice(
    "third_country_worker",
    "eu_eea_swiss",
    "other_or_exempt",
  ),
  maltaEmployerJobsplusRegistered: { type: "boolean" },
  nationality: list(jurisdiction, 6),
  currentResidence: jurisdiction,
  fieldOfStudy: planningText(100),
  graduation: {
    anyOf: [
      shape({ status: { const: "graduated" }, date }),
      shape({ status: { const: "studying" }, date }, ["status"]),
    ],
  },
  occupation: planningText(100),
  languageQualifications: list(
    {
      anyOf: [
        shape({
          language,
          proficiency: choice(
            "basic",
            "conversational",
            "professional",
            "fluent",
            "native",
          ),
        }),
        ...scoredTests.map(({ test, scale, minimum, maximum, step }) =>
          shape({
            language,
            test: { const: test },
            scale: { const: scale },
            score: { type: "number", minimum, maximum, multipleOf: step },
          }),
        ),
        ...Object.entries(levelTests).map(([test, levels]) =>
          shape({ language, test: { const: test }, level: choice(...levels) }),
        ),
      ],
    },
    12,
  ),
  destinationPreferences: list(
    choice(...destinationValues),
    destinationValues.length,
  ),
  employmentGoal: planningText(160),
  visaStatus: shape(
    {
      jurisdiction,
      type: choice(
        "none",
        "visitor",
        "student",
        "worker",
        "dependent",
        "permanent_resident",
        "other",
      ),
    },
    ["type"],
  ),
  ...studentProfileFields,
  ...hkProfileFields,
};
export type UserAgentFieldId =
  (typeof fieldNames)[number] | keyof typeof additionalProfileFields;
export type ProfileField<T = unknown> =
  { state: "known"; value: T } | { state: Exclude<FieldState, "known"> };
type ExtendedProfileValues = {
  swedenSignedEmploymentAgreement: boolean;
  employmentOfferJurisdiction: string;
  employmentOfferFromLocalCompany: boolean;
  maltaSinglePermitApplicantCategory:
    "third_country_worker" | "eu_eea_swiss" | "other_or_exempt";
  maltaEmployerJobsplusRegistered: boolean;
  age: Quantity;
  workExp: Quantity;
  funds: number | Funds;
  nationality: string[];
  currentResidence: string;
  fieldOfStudy: string;
  graduation: Graduation;
  occupation: string;
  languageQualifications: LanguageQualification[];
  destinationPreferences: Array<(typeof destinationValues)[number]>;
  employmentGoal: string;
  visaStatus: VisaStatus;
};
type ModuleSchemas = typeof studentProfileFields & typeof hkProfileFields;
type VocabularyValue<Schema> = Schema extends { enum: readonly (infer Value)[] }
  ? Value
  : Schema extends { items: infer Item }
    ? VocabularyValue<Item>[]
    : never;
type ModuleValues = {
  [K in keyof ModuleSchemas]: VocabularyValue<ModuleSchemas[K]>;
};
type Values = ExtendedProfileValues &
  ModuleValues & {
    [
      K in Exclude<
        UserAgentFieldId,
        keyof ExtendedProfileValues | keyof ModuleValues
      >
    ]: unknown;
  };
export type UserAgentProfile = {
  [K in UserAgentFieldId]?: ProfileField<Values[K]>;
};

export const userAgentValueSchemas: Record<UserAgentFieldId, object> = {
  ...(Object.fromEntries(
    fieldNames.map((field) => [field, valueSchemas[field]]),
  ) as Record<(typeof fieldNames)[number], object>),
  ...additionalProfileFields,
  age: {
    anyOf: [
      ageYearsSchema,
      shape({ min: ageYearsSchema, max: ageYearsSchema }),
    ],
  },
  workExp: quantity("number", 0, 65),
  funds: {
    anyOf: [
      valueSchemas.funds,
      shape({
        amount: quantity("number", 0, 1e9),
        currency: { type: "string", enum: currencies },
        period: choice("available", "monthly", "annual", "rolling_12_months"),
      }),
    ],
  },
};
export const userAgentFieldIds = Object.keys(
  userAgentValueSchemas,
) as UserAgentFieldId[];
export const isUserAgentFieldId = (field: unknown): field is UserAgentFieldId =>
  typeof field === "string" && Object.hasOwn(userAgentValueSchemas, field);

const fieldEnvelope = (value: object) => ({
  anyOf: [
    shape({ state: { const: "known" }, value }),
    shape({ state: choice("unknown", "declined", "not_applicable") }),
  ],
});
export const userAgentProfileSchema = shape(
  Object.fromEntries(
    userAgentFieldIds.map((field) => [
      field,
      fieldEnvelope(userAgentValueSchemas[field]),
    ]),
  ),
  [],
);
const validateProfile = ajv.compile<UserAgentProfile>(userAgentProfileSchema);

function isOrderedQuantity(value: Quantity): boolean {
  return typeof value === "number" || value.min <= value.max;
}

function isCalendarDate(value: string): boolean {
  const normalized =
    value.length === 4
      ? value + "-01-01"
      : value.length === 7
        ? value + "-01"
        : value;
  const parsed = new Date(normalized + "T00:00:00Z");
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === normalized
  );
}

export function assertUserAgentProfile(
  profile: unknown,
): asserts profile is UserAgentProfile {
  if (!validateProfile(profile))
    throw new AppError("VALIDATION_ERROR", 422, false, {
      invalid_fields: [
        ...new Set(
          (validateProfile.errors ?? []).map((error) => {
            const first = error.instancePath.split("/")[1];
            return isUserAgentFieldId(first) ? first : "profile";
          }),
        ),
      ],
    });
  const invalidFields: UserAgentFieldId[] = [];
  if (profile.age?.state === "known" && !isOrderedQuantity(profile.age.value))
    invalidFields.push("age");
  if (
    profile.workExp?.state === "known" &&
    !isOrderedQuantity(profile.workExp.value)
  )
    invalidFields.push("workExp");
  if (
    profile.funds?.state === "known" &&
    typeof profile.funds.value !== "number" &&
    !isOrderedQuantity(profile.funds.value.amount)
  )
    invalidFields.push("funds");
  if (profile.graduation?.state === "known") {
    const { date, status } = profile.graduation.value;
    if (
      date &&
      (!isCalendarDate(date) ||
        (status === "graduated" &&
          date > new Date().toISOString().slice(0, date.length)))
    )
      invalidFields.push("graduation");
  }
  if (
    profile.nationality?.state === "known" &&
    profile.nationality.value.length === 0
  )
    invalidFields.push("nationality");
  if (
    profile.languageQualifications?.state === "known" &&
    profile.languageQualifications.value.length === 0
  )
    invalidFields.push("languageQualifications");
  if (invalidFields.length)
    throw new AppError("VALIDATION_ERROR", 422, false, {
      invalid_fields: invalidFields,
    });
}
