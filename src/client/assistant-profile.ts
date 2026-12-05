import {
  assertUserAgentProfile,
  userAgentFieldIds,
  userAgentValueSchemas,
  type ProfileField,
  type UserAgentFieldId,
} from "../shared/user-agent-profile.js";

export const fieldLabels: Partial<Record<UserAgentFieldId, string>> = {
  age: "Age",
  nationality: "Nationality",
  currentResidence: "Current residence",
  degree: "Highest education",
  fieldOfStudy: "Field of study",
  graduation: "Graduation or current study",
  yearsSinceGrad: "Years since graduation",
  studyLoc: "Study location",
  uniRank: "Institution ranking band",
  ugRank: "Undergraduate ranking band",
  occupation: "Occupation",
  workExp: "Work experience in years",
  skills: "Professional skills",
  english: "English proficiency",
  french: "French proficiency",
  langs: "Other languages",
  languageQualifications: "Language tests and qualifications",
  funds: "Available funds",
  incomeType: "Income type",
  remoteAbroad: "Ability to work remotely abroad",
  activeIncome: "Monthly active-income band (USD)",
  passiveIncome: "Monthly passive-income band (USD)",
  primaryIncomeCountry: "Main income source location",
  hasOffer: "Work or training offer",
  employmentOfferJurisdiction: "Jurisdiction of the current employment offer",
  employmentOfferFromLocalCompany: "Employer registered and operating in Malta",
  maltaSinglePermitApplicantCategory: "Malta Single Permit applicant category",
  maltaEmployerJobsplusRegistered:
    "Employer registered with Jobsplus (self-reported)",
  swedenSignedEmploymentAgreement:
    "Sweden employment agreement signed by you and your employer",
  destinationPreferences: "Destinations of interest",
  goals: "Planning priorities",
  employmentGoal: "Overseas work goal",
  visaStatus: "Current visa or residency",
  studentStage: "Student or graduation stage",
  studentEducation: "Student route education",
  studentEnglish: "Student route English",
  studentJapanese: "Student route Japanese",
  studentGerman: "Student route German",
  studentCash: "Student start-up cash band (CNY)",
  studentTuition: "Annual student tuition band (CNY)",
  studentStudy: "Study or training preference",
  studentOffer: "Student offer or sponsor",
  studentGoals: "Student route priorities",
  studentLimits: "Student route limits",
  hkDegreeLoc: "Hong Kong undergraduate degree category",
  hkFullTime: "Full-time undergraduate study",
  hkGradYears: "Hong Kong graduation band",
  hkWorkExp: "Full-time work in the last five years",
  hkIncome:
    "HK TTPS-A taxable employment or business income before applying (HKD)",
  hkHasOffer: "Hong Kong employer offer",
  hkHadTtps: "Previously granted an initial stay under Hong Kong TTPS",
};
const states = {
  known: "Confirmed",
  unknown: "Unknown",
  declined: "Prefer not to answer",
  not_applicable: "Not applicable",
} as const;
const friendly: Record<string, string> = {
  available: "Available balance",
  monthly: "Monthly",
  annual: "Annual",
  rolling_12_months: "Rolling 12 months",
  ielts55: "IELTS 5.5 band",
  ielts65: "IELTS 6.5 band",
  over3: "At least 3 years",
  under3: "Under 3 years",
  within1: "Within one year",
  within5: "Within five years",
  over5: "Over five years",
  under100: "Below HKD 1 million",
  "100to200": "HKD 1–2 million",
  "200to250": "HKD 2–2.5 million",
  over250: "HKD 2.5 million or above",
  hk: "Hong Kong",
  gba: "Greater Bay Area",
  listed: "Qualifying institution list",
  currentResidence: "Current residence",
  not_evaluated: "Not evaluated",
  age: "Age in years",
  min: "Minimum",
  max: "Maximum",
  amount: "Amount",
  currency: "Currency",
  period: "Period",
  jurisdiction: "Country or territory code",
  language: "Language code",
  level: "Level",
  scale: "Score scale",
};
const degreeLabels = [
  "No formal qualification",
  "High school",
  "Associate degree",
  "Bachelor’s degree",
  "Master’s degree",
  "Doctorate",
];
const englishLabels = [
  "No confirmed proficiency",
  "Basic",
  "Conversational",
  "Professional",
  "Fluent",
];
const frenchLabels = [
  "No confirmed proficiency",
  "Basic",
  "Intermediate",
  "Advanced",
];
export const titleFor = (value: string) =>
  friendly[value] ??
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (character) => character.toUpperCase());
export const nameFor = (field: string) =>
  fieldLabels[field as UserAgentFieldId] ?? titleFor(field);
export const stateLabel = (state: string) =>
  states[state as keyof typeof states] ?? titleFor(state);
let destinationLabels: Record<string, string> = {};
export const setDestinationLabels = (
  entries: { value: string; label: string }[],
) => {
  destinationLabels = Object.fromEntries(
    entries.map(({ value, label }) => [value, label]),
  );
};
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const profileValueLabels: Record<string, Record<string, string>> = {
  maltaSinglePermitApplicantCategory: {
    third_country_worker: "Third-country worker",
    eu_eea_swiss: "EU, EEA or Swiss citizen",
    other_or_exempt: "Other or exempt category",
  },
  primaryIncomeCountry: {
    中国大陆: "Mainland China",
    中国香港: "Hong Kong",
    中国台湾: "Taiwan",
    其他: "Other",
  },
  skills: {
    tech: "Technology",
    healthcare: "Healthcare",
    education: "Education",
    finance: "Finance",
    other: "Other",
  },
  goals: {
    pr: "Permanent residence",
    work: "Work",
    study: "Study",
    remote: "Remote work",
    family: "Family",
    fast: "Move sooner",
    cheap: "Keep costs low",
  },
  studentGoals: {
    pr: "Permanent residence",
    work: "Work",
    skill: "Build skills",
    lowCost: "Keep costs low",
    leaveFast: "Move sooner",
  },
};
function optionLabel(value: unknown, field: string) {
  if (typeof value === "string") {
    const mapped = profileValueLabels[field]?.[value];
    if (mapped) return mapped;
    if (
      [
        "nationality",
        "currentResidence",
        "studyLoc",
        "jurisdiction",
        "employmentOfferJurisdiction",
      ].includes(field) &&
      /^[a-z]{2}$/i.test(value)
    ) {
      try {
        return regions.of(value.toUpperCase()) ?? value;
      } catch {
        return value;
      }
    }
  }
  if (typeof value === "number") {
    const labels =
      field === "degree"
        ? degreeLabels
        : field === "english"
          ? englishLabels
          : field === "french"
            ? frenchLabels
            : undefined;
    return labels?.[value] ?? String(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value === null) return "Currently studying";
  return (
    destinationLabels[String(value)] ??
    (field === "currency" ? String(value) : titleFor(String(value)))
  );
}
export function displayValue(value: unknown, field = ""): string {
  if (Array.isArray(value))
    return value.length
      ? value.map((item) => displayValue(item, field)).join(", ")
      : "None selected";
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if ("min" in record && "max" in record)
      return `${record.min}–${record.max}`;
    if ("amount" in record && "currency" in record && "period" in record)
      return `${record.currency} ${displayValue(record.amount)} · ${optionLabel(record.period, "")}`;
    return Object.entries(record)
      .map(([key, item]) => `${titleFor(key)} ${displayValue(item, key)}`)
      .join(" · ");
  }
  return optionLabel(value, field);
}
export function displayField(field: string, value: ProfileField) {
  if (value.state !== "known") return stateLabel(value.state);
  if (
    field === "destinationPreferences" &&
    Array.isArray(value.value) &&
    !value.value.length
  )
    return "All destinations";
  return displayValue(value.value, field);
}

type Schema = {
  type?:
    "number" | "integer" | "string" | "boolean" | "null" | "object" | "array";
  enum?: unknown[];
  const?: unknown;
  anyOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  maxItems?: number;
  multipleOf?: number;
};
type ValueControl = { node: HTMLElement; read: () => unknown };
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function group(label: string) {
  const node = el("fieldset");
  node.className = "value-group";
  node.append(el("legend", label));
  return node;
}
function bindLabel<T extends HTMLInputElement | HTMLSelectElement>(
  label: string,
  input: T,
) {
  const node = el("label", label);
  node.className = "value-input";
  node.append(input);
  return node;
}
function sameChoice(input: unknown, schema: Schema): boolean {
  if (Object.hasOwn(schema, "const")) return input === schema.const;
  if (schema.enum) return schema.enum.includes(input);
  if (schema.anyOf)
    return schema.anyOf.some((choice) => sameChoice(input, choice));
  if (schema.type === "null") return input === null;
  if (schema.type === "integer")
    return typeof input === "number" && Number.isInteger(input);
  if (schema.type === "array") return Array.isArray(input);
  if (schema.type === "object")
    return (
      input !== null &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.entries(schema.properties ?? {}).every(
        ([name, property]) =>
          !Object.hasOwn(property, "const") ||
          (input as Record<string, unknown>)[name] === property.const,
      )
    );
  return typeof input === schema.type;
}
function optionsControl(
  schema: Schema,
  field: string,
  label: string,
  current: unknown,
): ValueControl {
  const values = schema.enum ?? [true, false];
  const input = el("select");
  input.add(new Option("Select an option", ""));
  values.forEach((value, i) =>
    input.add(
      new Option(
        optionLabel(value, field),
        String(i),
        false,
        value === current,
      ),
    ),
  );
  return {
    node: bindLabel(label, input),
    read: () => (input.value === "" ? undefined : values[Number(input.value)]),
  };
}
function alternativeLabel(choice: Schema, field: string) {
  if (choice.type === "null") return "Currently studying";
  if (choice.type === "number" || choice.type === "integer")
    return field === "funds" ? "Known available USD amount" : "Exact number";
  const props = choice.properties;
  if (props?.min) return "Range";
  if (props?.currency) return "Amount, currency and period";
  if (props?.status) return optionLabel(props.status.const, "status");
  if (props?.test)
    return `${props.test.const}${props.scale ? " · " + titleFor(String(props.scale.const)) : ""}`;
  if (props?.proficiency) return "Self-described proficiency";
  return titleFor(choice.type ?? "value");
}
function control(
  schema: Schema,
  field: string,
  label: string,
  current: unknown,
): ValueControl {
  if (schema.anyOf) {
    const wrapper = group(label);
    const selector = el("select");
    const choices = schema.anyOf;
    choices.forEach((choice, index) =>
      selector.add(new Option(alternativeLabel(choice, field), String(index))),
    );
    const initial = choices.findIndex((choice) => sameChoice(current, choice));
    selector.value = String(Math.max(initial, 0));
    const nested = el("div");
    let active: ValueControl;
    function change(value: unknown) {
      active = control(choices[Number(selector.value)], field, label, value);
      nested.replaceChildren(active.node);
    }
    change(current);
    selector.addEventListener("change", () => change(undefined));
    wrapper.append(bindLabel("Value format", selector), nested);
    return { node: wrapper, read: () => active.read() };
  }
  if (Object.hasOwn(schema, "const"))
    return { node: el("span"), read: () => schema.const };
  if (schema.type === "null")
    return { node: el("p", "Currently studying"), read: () => null };
  if (schema.enum || schema.type === "boolean") {
    if (schema.enum && schema.enum.length === 1)
      return {
        node: el("p", optionLabel(schema.enum[0], field)),
        read: () => schema.enum![0],
      };
    return optionsControl(schema, field, label, current);
  }
  if (schema.type === "object") {
    const wrapper = group(label);
    const record =
      current && typeof current === "object"
        ? (current as Record<string, unknown>)
        : {};
    const fields = Object.entries(schema.properties ?? {}).map(
      ([key, property]) => {
        const fieldControl = control(property, key, titleFor(key), record[key]);
        if (!Object.hasOwn(property, "const"))
          wrapper.append(fieldControl.node);
        return { key, fieldControl };
      },
    );
    return {
      node: wrapper,
      read: () =>
        Object.fromEntries(
          fields.flatMap(({ key, fieldControl }) => {
            const value = fieldControl.read();
            return value === undefined ? [] : [[key, value]];
          }),
        ),
    };
  }
  if (schema.type === "array" && schema.items) {
    const wrapper = group(label);
    const item = schema.items;
    const saved = Array.isArray(current) ? current : [];
    if (item.enum) {
      const inputs = item.enum.map((value) => {
        const input = el("input");
        input.type = "checkbox";
        input.checked = saved.includes(value);
        const choice = el("label");
        choice.className = "selected";
        choice.append(
          input,
          document.createTextNode(optionLabel(value, field)),
        );
        wrapper.append(choice);
        return { input, value };
      });
      if (item.enum.includes("none")) {
        for (const choice of inputs) {
          choice.input.onchange = () => {
            if (!choice.input.checked) return;
            for (const sibling of inputs)
              if (
                choice !== sibling &&
                (choice.value === "none" || sibling.value === "none")
              )
                sibling.input.checked = false;
          };
        }
      }
      return {
        node: wrapper,
        read: () =>
          inputs.filter(({ input }) => input.checked).map(({ value }) => value),
      };
    }
    const items = el("div");
    const add = el("button", "Add entry");
    add.type = "button";
    add.className = "button secondary small";
    const controls: ValueControl[] = [];
    function addEntry(value?: unknown) {
      if (controls.length >= (schema.maxItems ?? 16)) return;
      const entry = control(item, field, "Entry", value);
      controls.push(entry);
      const row = el("div");
      const remove = el("button", "Remove entry");
      remove.type = "button";
      remove.className = "text-button";
      remove.onclick = () => {
        controls.splice(controls.indexOf(entry), 1);
        row.remove();
        add.disabled = false;
        add.focus();
      };
      row.append(entry.node, remove);
      items.append(row);
      add.disabled = controls.length >= (schema.maxItems ?? 16);
    }
    saved.forEach(addEntry);
    add.onclick = () => addEntry();
    wrapper.append(items, add);
    return { node: wrapper, read: () => controls.map((entry) => entry.read()) };
  }
  const input = el("input");
  if (schema.type === "number" || schema.type === "integer") {
    input.type = "number";
    input.step =
      schema.type === "integer" ? "1" : String(schema.multipleOf ?? "any");
    if (schema.minimum !== undefined) input.min = String(schema.minimum);
    if (
      schema.maximum !== undefined &&
      schema.maximum < Number.MAX_SAFE_INTEGER
    )
      input.max = String(schema.maximum);
  } else {
    input.type = "text";
    if (schema.maxLength) input.maxLength = schema.maxLength;
    if (field === "date") input.placeholder = "YYYY, YYYY-MM or YYYY-MM-DD";
  }
  if (current !== undefined && current !== null && typeof current !== "object")
    input.value = String(current);
  return {
    node: bindLabel(label, input),
    read: () =>
      input.value.trim()
        ? input.type === "number"
          ? input.valueAsNumber
          : input.value.trim()
        : undefined,
  };
}

export function createFieldControl(field: UserAgentFieldId, current: unknown) {
  return control(
    userAgentValueSchemas[field] as Schema,
    field,
    nameFor(field),
    current,
  );
}

export function answerChoices(field: UserAgentFieldId) {
  const schema = userAgentValueSchemas[field] as Schema;
  let values = schema.enum;
  if (schema.type === "boolean") values = [true, false];
  if (field === "degree" || field === "english" || field === "french")
    values = Array.from({ length: schema.maximum! + 1 }, (_, i) => i);
  if (!values || values.length > 10) return [];
  return values.map((value) => ({ label: optionLabel(value, field), value }));
}

export function createAnswerControl(field: UserAgentFieldId) {
  const schema = userAgentValueSchemas[field] as Schema;
  if (field === "funds") {
    const funds = schema.anyOf![1].properties!;
    const amount = control(
      funds.amount.anyOf![0],
      "amount",
      "Amount",
      undefined,
    );
    const currency = control(funds.currency, "currency", "Currency", undefined);
    const node = el("div");
    node.className = "funds-answer";
    node.append(amount.node, currency.node);
    return {
      node,
      read: () => ({
        amount: amount.read(),
        currency: currency.read(),
        period: "available",
      }),
    };
  }
  if (field === "age" || field === "workExp")
    return control(schema.anyOf![0], field, nameFor(field), undefined);
  return createFieldControl(field, undefined);
}

export function validatedField(
  field: UserAgentFieldId,
  state: ProfileField["state"],
  read: () => unknown,
): ProfileField {
  const value = state === "known" ? { state, value: read() } : { state };
  assertUserAgentProfile({ [field]: value });
  return value;
}

export const sortedProfileFields = [...userAgentFieldIds].sort((a, b) =>
  nameFor(a).localeCompare(nameFor(b)),
);
