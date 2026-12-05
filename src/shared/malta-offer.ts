export const maltaPathwayId = "main:mt-singlepermit";
export const maltaOfferRule = `${maltaPathwayId}/req.jobOffer`;
export const maltaJobsplusRule = `${maltaPathwayId}/contract.jobsplus_registration`;
export const maltaOfferContract = "malta-local-employer-offer-1";
export const currentOfferFields = [
  "employmentOfferJurisdiction",
  "employmentOfferFromLocalCompany",
  "maltaEmployerJobsplusRegistered",
] as const;
export const isCurrentOfferField = (field: string) =>
  currentOfferFields.some((candidate) => candidate === field);

export const maltaEvidenceUrl =
  "https://identita.gov.mt/expatriates-unit-main-page/noneu-nationals/employment-related-permits/single-permit/who-is-eligible/";

export const maltaOfferSourceLocator = "third_country_workers";
export function provesMaltaOfferExcerpt(excerpt: string) {
  return /^third[- ]country nationals who receive a job offer from a company registered and operating in malta are eligible to apply for a single permit that enables them to be employed in the job specified on the application\. the employer must also be registered with jobsplus\.$/i.test(
    excerpt.normalize("NFC").replace(/\s+/gu, " ").trim(),
  );
}
