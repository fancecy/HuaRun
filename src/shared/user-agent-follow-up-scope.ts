import type {
  UserAgentFieldId,
  UserAgentProfile,
} from "./user-agent-profile.js";

export const followUpPolicyVersion = "scoped-follow-up-1";

export type FollowUpScope = {
  modules: readonly string[];
  pathway_ids?: readonly string[];
  filters?: { destinations?: readonly string[] };
};
type CandidateScope = {
  pathway_id?: string;
  module?: string;
  destination?: string;
};

// Module-specific meanings remain local even when a label sounds general:
// HK's full-time education, graduation window and five-year work-history band.
const hongKongFields = new Set<UserAgentFieldId>([
  "hkDegreeLoc",
  "hkFullTime",
  "hkGradYears",
  "hkWorkExp",
  "hkIncome",
  "hkHasOffer",
  "hkHadTtps",
]);
const maltaFields = new Set<UserAgentFieldId>([
  "employmentOfferFromLocalCompany",
  "maltaSinglePermitApplicantCategory",
  "maltaEmployerJobsplusRegistered",
]);
const generalFields = new Set<UserAgentFieldId>([
  "age",
  "nationality",
  "currentResidence",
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
  "fieldOfStudy",
  "graduation",
  "occupation",
  "languageQualifications",
  "employmentGoal",
  "destinationPreferences",
  "goals",
]);

/** Planning the catalogue does not select every local questionnaire. */
export function followUpFieldAllowed(
  field: UserAgentFieldId,
  profile: UserAgentProfile,
  scope: FollowUpScope | undefined,
  candidate?: CandidateScope,
): boolean {
  const destinations = scope?.filters?.destinations ?? [];
  const routes = scope?.pathway_ids ?? [];
  const moduleSelected = (module: string) =>
    scope?.modules.length === 1 && scope.modules[0] === module;
  const routeSelected = (module: string) =>
    candidate?.pathway_id
      ? candidate.module === module && routes.includes(candidate.pathway_id)
      : routes.some((id) => id.startsWith(module + ":"));
  const localSelected = (destination: string, module = "main") =>
    destinations.includes(destination) ||
    (candidate?.pathway_id
      ? candidate.destination === destination &&
        routes.includes(candidate.pathway_id)
      : module === "hk"
        ? routeSelected(module)
        : destination === "瑞典"
          ? routes.includes("main:se-work")
          : destination === "马耳他"
            ? routes.includes("main:mt-singlepermit")
            : false) ||
    (module !== "main" && moduleSelected(module));
  const jurisdiction = profile.employmentOfferJurisdiction;
  const noCurrentOffer =
    profile.hasOffer?.state === "known" && profile.hasOffer.value === false;
  // This typed field describes one actual current offer, not residence/history
  // or an employer address. A generic offer alone establishes no jurisdiction.
  const currentOfferIn = (country: string) =>
    jurisdiction?.state === "known" &&
    jurisdiction.value === country &&
    !noCurrentOffer;

  if (hongKongFields.has(field)) {
    if (field === "hkHasOffer" && noCurrentOffer) return false;
    return (
      localSelected("中国香港", "hk") ||
      (field === "hkHasOffer" && currentOfferIn("HK"))
    );
  }
  if (field === "swedenSignedEmploymentAgreement")
    return !noCurrentOffer && (localSelected("瑞典") || currentOfferIn("SE"));
  if (maltaFields.has(field))
    return (
      (field === "maltaSinglePermitApplicantCategory" || !noCurrentOffer) &&
      (localSelected("马耳他") || currentOfferIn("MT"))
    );
  if (field === "employmentOfferJurisdiction")
    return (
      profile.hasOffer?.state === "known" && profile.hasOffer.value === true
    );
  if (field.startsWith("student"))
    return (
      moduleSelected("student") ||
      routeSelected("student") ||
      Boolean(
        candidate?.destination
          ? destinations.includes(candidate.destination)
          : destinations.length,
      )
    );
  // New fields must acquire a deliberate applicability rule rather than
  // silently joining the global questionnaire through a fallback.
  return generalFields.has(field);
}
