import type { Profile } from "./types.js";
export const syntheticValues = {
  age: 27,
  degree: 3,
  uniRank: 100,
  ugRank: 100,
  studyLoc: "cn",
  yearsSinceGrad: 3,
  english: 3,
  french: 0,
  workExp: 3,
  funds: 25000,
  incomeType: "none",
  remoteAbroad: "no",
  activeIncome: 0,
  passiveIncome: 0,
  primaryIncomeCountry: "中国大陆",
  hasOffer: false,
  langs: [],
  skills: ["tech"],
  goals: ["pr"],
};
export const syntheticProfile: Profile = Object.fromEntries(
  Object.entries(syntheticValues).map(([key, value]) => [
    key,
    { state: "known", value },
  ]),
);
