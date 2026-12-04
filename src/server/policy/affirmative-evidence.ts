import {
  validOverlayValue,
  type OverlayKey,
} from "../adapters/main-overlay.js";

export const evidenceAssertionVersion = "affirmative-typed-evidence-1";

const normalize = (text: string) =>
  text.normalize("NFC").replace(/\s+/gu, " ").trim().replace(/\.$/, "");
const applicant = "(?:eligible applicants|applicants?|you)";
const years = "(?: years? old| years?)";
const inclusive = "(?: inclusive| \\(inclusive\\))?";
const limitations =
  /\b(?:except(?:ion[s]?|ing)?|unless|exempt\w*|only if|subject to|does not apply|do not apply|depending on|waiv\w*|alternatively|or the applicant can|instead of|alternative criteria|for (?:example|illustration|sponsors|dependants|dependents|guarantors)|illustrative|no longer|previously|withdrawn)\b/i;

function ageAssertion(min: number, max: number, simulated: boolean) {
  const range = `(?:${min}(?: to | ?[-–—] ?)${max}|between ${min} and ${max})`;
  const fixture = simulated
    ? `simulated eligibility: the modeled age is from ${min} to ${max} inclusive|`
    : "";
  return new RegExp(
    `^(?:${fixture}${applicant} must be (?:aged ${range}(?:${years})?|${range}${years})${inclusive}|` +
      `${applicant} must be at least ${min} and (?:at most|up to) ${max}${years})$`,
    "i",
  );
}

function fundsAssertion(value: number) {
  const amount = `(?:${value}|${value.toLocaleString("en-US")})(?:\\.00)?`;
  const usd = `(?:(?:USD |US\\$ ?)${amount}|${amount} (?:USD|US dollars))`;
  const available = "available (?:funds|savings|balance)";
  const threshold = "(?:at least|a minimum of)";
  return new RegExp(
    `^${applicant} must (?:have|hold|show|demonstrate|provide proof of) ` +
      `(?:${threshold} ${usd} in ${available}|${available} of ${threshold} ${usd})$`,
    "i",
  );
}

export function provesOverlay(
  key: OverlayKey,
  value: unknown,
  passages: readonly string[],
  sourceText = passages.join("\n\n"),
  simulated = false,
) {
  if (
    !validOverlayValue(key, value) ||
    !passages.length ||
    limitations.test(sourceText)
  )
    return false;
  const assertion = Array.isArray(value)
    ? ageAssertion(value[0], value[1], simulated)
    : fundsAssertion(value);
  const isRelevant =
    key === "age"
      ? /\b(?:age(?:d|s)?|years? old|or older|or younger|older than|younger than)\b/i
      : /\b(?:funds|savings|balance)\b/i;
  const neutralHeading =
    /^(?:age (?:requirements?|eligibility|limits?)|available funds|financial requirements?|proof of funds):?$/i;
  const sentences = sourceText
    .split(/(?<=[.!?])\s+|\r?\n\s*\r?\n/u)
    .map(normalize);
  const relevant = sentences.filter(
    (sentence) => isRelevant.test(sentence) && !neutralHeading.test(sentence),
  );
  return (
    relevant.length > 0 &&
    relevant.every((sentence) => assertion.test(sentence)) &&
    passages.every((passage) => {
      const excerpt = normalize(passage);
      return assertion.test(excerpt) && relevant.includes(excerpt);
    })
  );
}
