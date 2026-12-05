import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpFieldAllowed } from "../../shared/user-agent-follow-up-scope.js";
import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "../../shared/user-agent-profile.js";

const all = { modules: ["main", "student", "hk"] };
const local: UserAgentFieldId[] = [
  "swedenSignedEmploymentAgreement",
  "employmentOfferFromLocalCompany",
  "maltaSinglePermitApplicantCategory",
  "maltaEmployerJobsplusRegistered",
  "hkDegreeLoc",
  "hkFullTime",
  "hkGradYears",
  "hkWorkExp",
  "hkIncome",
  "hkHasOffer",
  "hkHadTtps",
  "studentStage",
  "studentEducation",
  "studentCash",
  "studentTuition",
  "studentOffer",
  "studentEnglish",
  "studentGerman",
  "studentJapanese",
  "studentStudy",
  "studentLimits",
];

test("full scope and missing-metadata fallback never turn background locations into local follow-up authority", () => {
  const profile: UserAgentProfile = {
    currentResidence: { state: "known", value: "SE" },
    nationality: { state: "known", value: ["HK", "MT"] },
    studyLoc: { state: "known", value: "hk" },
    primaryIncomeCountry: { state: "known", value: "马耳他" },
    employmentGoal: { state: "known", value: "work" },
    hasOffer: { state: "known", value: true },
  };
  for (const scope of [all, undefined, { modules: ["main"] }]) {
    for (const field of local)
      assert.equal(followUpFieldAllowed(field, profile, scope), false, field);
    for (const field of [
      "age",
      "degree",
      "workExp",
      "funds",
      "english",
      "french",
      "hasOffer",
      "skills",
    ] as const)
      assert.equal(followUpFieldAllowed(field, profile, scope), true, field);
  }
  assert.equal(
    followUpFieldAllowed("employmentOfferJurisdiction", profile, all),
    true,
  );
});

test("only explicit selected local scope or a specific current offer authorizes local questions", () => {
  const unknown: UserAgentProfile = {};
  const sweden = {
    modules: ["main", "student", "hk"],
    filters: { destinations: ["瑞典"] },
  };
  const route = { modules: ["main"], pathway_ids: ["main:se-work"] };
  assert.equal(
    followUpFieldAllowed("swedenSignedEmploymentAgreement", unknown, sweden),
    true,
  );
  assert.equal(
    followUpFieldAllowed("swedenSignedEmploymentAgreement", unknown, route),
    true,
  );
  assert.equal(
    followUpFieldAllowed("swedenSignedEmploymentAgreement", unknown, {
      modules: ["main"],
      pathway_ids: ["main:mt-singlepermit"],
    }),
    false,
  );
  assert.equal(
    followUpFieldAllowed("hkFullTime", unknown, { modules: ["hk"] }),
    true,
  );
  assert.equal(
    followUpFieldAllowed("hkGradYears", unknown, {
      modules: ["main", "hk"],
      pathway_ids: ["hk:iang"],
    }),
    true,
  );
  assert.equal(
    followUpFieldAllowed("maltaEmployerJobsplusRegistered", unknown, sweden),
    false,
  );
  assert.equal(
    followUpFieldAllowed(
      "swedenSignedEmploymentAgreement",
      { employmentOfferJurisdiction: { state: "known", value: "SE" } },
      all,
    ),
    true,
  );
  assert.equal(
    followUpFieldAllowed(
      "maltaEmployerJobsplusRegistered",
      { employmentOfferJurisdiction: { state: "known", value: "MT" } },
      all,
    ),
    true,
  );
  assert.equal(
    followUpFieldAllowed(
      "hkFullTime",
      { employmentOfferJurisdiction: { state: "known", value: "HK" } },
      all,
    ),
    false,
    "HK job context does not authorize unrelated TTPS education questions",
  );
  assert.equal(
    followUpFieldAllowed(
      "swedenSignedEmploymentAgreement",
      { hasOffer: { state: "known", value: false } },
      sweden,
    ),
    false,
    "No offer means no current offer contract to sign",
  );
  assert.equal(
    followUpFieldAllowed(
      "swedenSignedEmploymentAgreement",
      {
        hasOffer: { state: "known", value: false },
        employmentOfferJurisdiction: { state: "known", value: "SE" },
      },
      all,
    ),
    false,
  );
  assert.equal(
    followUpFieldAllowed("swedenSignedEmploymentAgreement", unknown, all),
    false,
    "Clearing a selected scope restores the global guard",
  );
});
