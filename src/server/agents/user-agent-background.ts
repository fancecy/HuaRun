import { assertUserAgentProfile } from "../../shared/user-agent-profile.js";
import { AppError } from "../../shared/types.js";
import type { CandidateProposal } from "../storage/user-agent-sessions.js";
import { destinationIntent } from "./user-agent-destination-intent.js";
import { groundProfileEvidence } from "./user-agent-chinese-profile.js";

type ExtractedCandidate = CandidateProposal & {
  proposed: { state: "known"; value: unknown } | { state: "unknown" };
};

const degreeLevels: Record<string, number> = {
  associate: 2,
  bachelor: 3,
  master: 4,
  doctoral: 5,
};

// An empty extraction can still contain explicit, complete self-declarations.
// Keep original UTF-16 spans; these are suggestions that require confirmation.
function explicitDeclarations(message: string): ExtractedCandidate[] {
  const values: ExtractedCandidate[] = [];
  for (const match of message.matchAll(/[^.!?;\n]+[.!?;]?/gu)) {
    const sentence = match[0];
    if (sentence.endsWith("?")) return [];
    const age =
      /^\s*[“"]?(I(?: am|['’]m) (\d{1,3}) years? old)\s*[.!;”"]?\s*$/i.exec(
        sentence,
      );
    const degree =
      /^\s*[“"]?(I (?:have|hold|earned|completed) (?:a|an) (associate|bachelor|master|doctoral)(?:['’]s)? degree(?: in ([\p{L}][\p{L} -]{0,60}?))?)(?:,\s*and I (?:want|hope|plan) to work (?:abroad|overseas))?\s*[.!;”"]?\s*$/iu.exec(
        sentence,
      );
    const add = (
      field: CandidateProposal["field"],
      value: unknown,
      literal: string,
    ) => {
      const start = match.index + sentence.indexOf(literal);
      values.push({
        field,
        proposed: { state: "known", value },
        span: { start, end: start + literal.length, text: literal },
        reason: "normalized",
      });
    };
    if (!age && !degree) {
      // An unfamiliar sentence may introduce quoted, hypothetical or third-person
      // statements. Only explicitly compatible whole-message context is recoverable.
      const content = sentence
        .trim()
        .replace(/[.!;”"]+$/, "")
        .trim();
      const intent = destinationIntent(content);
      if (
        intent?.match[0].trim() === content ||
        /^I (?:want|hope|plan) to work (?:abroad|overseas)$/i.test(content)
      )
        continue;
      return [];
    }
    if (age) add("age", Number(age[2]), age[1]);
    if (degree) {
      const major = degree[3];
      if (
        major &&
        /\b(?:i|my|but|not|soon|progress|mind|future|name only|on paper|candidate|student|next year|next month|for a friend)\b/i.test(
          major,
        )
      )
        return [];
      add("degree", degreeLevels[degree[2].toLowerCase()], degree[1]);
      if (major) add("fieldOfStudy", major, major);
    }
  }
  const intent = values.length ? destinationIntent(message) : undefined;
  if (intent) {
    const { index: start, 0: text } = intent.match;
    values.push({
      field: "destinationPreferences",
      proposed: { state: "known", value: intent.destinations },
      span: { start, end: start + text.length, text },
      reason: "normalized",
    });
  }
  return values;
}

function citesEducationAsSkill(message: string, candidate: ExtractedCandidate) {
  if (candidate.field !== "skills" || candidate.proposed.state !== "known")
    return false;
  const { start, end, text } = candidate.span;
  const before =
    message
      .slice(0, start)
      .split(/[.,;!?。；，！？\n]/u)
      .at(-1) ?? "";
  const after = message.slice(end).split(/[.,;!?。；，！？\n]/u)[0];
  const clause = before + text + after;
  return (
    /\b(?:degree|major|studied|studying)\b|(?:专业|專業|学位|學位)/iu.test(
      clause,
    ) &&
    !/\b(?:my skills|skilled in|proficient in|work experience|years of experience|worked as)\b|(?:擅长|擅長|熟练|熟練|工作经验|工作經驗)/iu.test(
      text,
    ) &&
    !/(?:\b(?:skilled in|proficient in|my skills include|experience (?:in|with))|擅长|擅長|熟练|熟練)\s*$/iu.test(
      before,
    )
  );
}

// The outer tool call was validated. Only independently supported fields enter
// the single pending patch; a wholly invalid nonempty response stays an error.
export function groundedBackground(
  message: string,
  changes: ExtractedCandidate[],
) {
  const proposals = changes.length ? changes : explicitDeclarations(message);
  const supported: ExtractedCandidate[] = [];
  for (const candidate of proposals) {
    if (
      proposals.some(
        (other) => other !== candidate && other.field === candidate.field,
      )
    )
      continue;
    try {
      const [grounded] = groundProfileEvidence(message, [candidate]);
      assertUserAgentProfile({ [grounded.field]: grounded.proposed });
      if (
        (grounded.reason === "needs_clarification") !==
        (grounded.proposed.state === "unknown")
      )
        continue;
      if (!citesEducationAsSkill(message, grounded)) supported.push(grounded);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "VALIDATION_ERROR")
        throw error;
    }
  }
  if (changes.length && !supported.length)
    throw new AppError("VALIDATION_ERROR", 422);
  return supported;
}
