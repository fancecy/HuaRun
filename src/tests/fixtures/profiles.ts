import { syntheticValues } from "../../shared/fixture.js";
import type { Profile, Filters } from "../../shared/types.js";
const cases: Array<[string, Record<string, unknown>, Filters]> = [
  ["graduate-tech", {}, {}],
  [
    "young-current-student",
    {
      age: 19,
      degree: 1,
      yearsSinceGrad: null,
      workExp: 0,
      funds: 1000,
      uniRank: 9999,
      ugRank: 9999,
    },
    {},
  ],
  [
    "older-low-degree",
    {
      age: 49,
      degree: 1,
      workExp: 15,
      english: 1,
      uniRank: 9999,
      ugRank: 9999,
    },
    {},
  ],
  [
    "blue-card-experience",
    { degree: 1, workExp: 5, age: 32 },
    { destinations: ["德国"] },
  ],
  [
    "remote-band-ambiguous",
    {
      incomeType: "employee",
      remoteAbroad: "yes",
      activeIncome: 3000,
      primaryIncomeCountry: "中国大陆",
    },
    { types: ["nomad"] },
  ],
  [
    "remote-foreign-source",
    {
      incomeType: "selfEmployed",
      remoteAbroad: "yes",
      activeIncome: 4000,
      primaryIncomeCountry: "美国",
    },
    {},
  ],
  [
    "remote-local-source",
    {
      incomeType: "employee",
      remoteAbroad: "yes",
      activeIncome: 4000,
      primaryIncomeCountry: "葡萄牙",
    },
    { destinations: ["葡萄牙"] },
  ],
  [
    "passive-band",
    { incomeType: "passive", passiveIncome: 1500 },
    { regions: ["eu"], excludes: ["noOffer"] },
  ],
  [
    "mixed-income",
    {
      incomeType: "mixed",
      remoteAbroad: "yes",
      activeIncome: 2000,
      passiveIncome: 4000,
      primaryIncomeCountry: "英国",
    },
    { developed: true },
  ],
  [
    "eu-graduate",
    { studyLoc: "de", yearsSinceGrad: 0, langs: ["de"], english: 4, french: 2 },
    { destinations: ["德国"], excludes: ["noStudy", "noLang"] },
  ],
  [
    "non-eu-graduate",
    { studyLoc: "uk", yearsSinceGrad: 1, hasOffer: true },
    { destinations: ["英国"], excludes: ["noInvest"] },
  ],
  [
    "older-budget",
    {
      age: 65,
      degree: 5,
      yearsSinceGrad: 30,
      funds: 0,
      english: 0,
      workExp: 35,
      skills: ["none"],
      goals: ["cheap"],
    },
    { excludes: ["noMoney", "noOffer", "noStudy", "noLang"] },
  ],
];
export const regressionFixtures = cases.map(
  ([fixture_id, changes, filters]) => {
    const native = { ...syntheticValues, ...changes };
    const profile: Profile = Object.fromEntries(
      Object.entries(native).map(([k, value]) => [
        k,
        { state: "known", value },
      ]),
    );
    return { fixture_id, native, profile, filters };
  },
);
