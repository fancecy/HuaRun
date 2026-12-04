import { syntheticProfile } from "./fixture.js";
import type { UserAgentProfile } from "./user-agent-profile.js";
import type { PathwayScope } from "../server/adapters/pathway-types.js";

const { age: _age, funds: _funds, ...seed } = syntheticProfile;
const withAge: UserAgentProfile = {
  ...seed,
  age: { state: "known", value: 28 },
};
const complete: UserAgentProfile = {
  ...withAge,
  funds: {
    state: "known",
    value: { currency: "USD", amount: 30000, period: "available" },
  },
};
const scope: PathwayScope = {
  modules: ["main"],
  pathway_ids: ["main:nz-whv", "main:au-whv462"],
};
const intro = "I am 28 years old.";
const funding = "I have saved USD 30,000 as my available funds.";
export const userAgentLiveCase = {
  version: "ua04-controlled-case-1",
  case_id: "synthetic-main-multiturn-1",
  scope,
  steps: [
    { id: "extract-age", action: "message", message: intro, profile: seed },
    {
      id: "question-funding",
      action: "continue",
      message: intro,
      profile: withAge,
    },
    {
      id: "extract-funding",
      action: "message",
      message: funding,
      profile: withAge,
    },
    {
      id: "match-and-evidence",
      action: "continue",
      message: funding,
      profile: complete,
    },
  ],
  profiles: [seed, withAge, complete],
} as const;
