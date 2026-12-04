import type { UserAgentProfile } from "../../shared/user-agent-profile.js";
import { sha256 } from "../rules/release-reader.js";
const education =
  "The modeled minimum education is a bachelor's degree. The fixture also permits current university study. The eligible study-location values in the model are Australia, France, Germany, Hong Kong, Japan, the Netherlands, New Zealand, Switzerland, the United Kingdom and the United States.";
const v1 =
  "Simulated eligibility: the modeled age is from 18 to 25 inclusive. " +
  education;
const v2 =
  "Simulated eligibility: the modeled age is from 18 to 30 inclusive. " +
  education;
const cosmetic =
  "Simulated eligibility: the modeled age is from 18 to 25 inclusive.\n\n" +
  education;
export const courseProfiles = {
  target: {
    age: { state: "known", value: 26 },
    degree: { state: "known", value: 3 },
    studyLoc: { state: "known", value: "uk" },
    goals: { state: "known", value: [] },
    skills: { state: "known", value: [] },
  },
  control: {
    age: { state: "known", value: 24 },
    degree: { state: "known", value: 3 },
    studyLoc: { state: "known", value: "uk" },
    goals: { state: "known", value: [] },
    skills: { state: "known", value: [] },
  },
} satisfies Record<string, UserAgentProfile>;
const rawSamples = [
  {
    id: "sg-age-threshold",
    before: v1,
    after: v2,
    expected: "changed",
    beforeRange: [18, 25],
    afterRange: [18, 30],
  },
  {
    id: "sg-cosmetic-reflow",
    before: v1,
    after: cosmetic,
    expected: "cosmetic",
  },
  { id: "sg-unchanged", before: v1, after: v1, expected: "no_change" },
] as const;
export const courseSamples = rawSamples.map((sample) => ({
  ...sample,
  source_id: "sg-whp-official",
  kind: "synthetic" as const,
  before_hash: sha256(sample.before),
  after_hash: sha256(sample.after),
}));
export const firstDemoRelease = "course-sg-whp-a-v1";
export const courseLabels = [
  "Simulated policy change",
  "Synthetic profile",
  "Not an official policy update",
] as const;
