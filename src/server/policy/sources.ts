import {
  getBaselinePathwayDetails,
  type PathwayId,
  type RuleRequirement,
  type SourceLocator,
} from "../adapters/module-adapters.js";

export type SourceScope = {
  authority: "government" | "program_organizer";
  jurisdiction: string;
  applicability: string;
};
export type PolicySource = {
  source_id: string;
  destination: string;
  title: string;
  publisher: string;
  url: string;
  host: string;
  path: string;
  paths: readonly PathwayId[];
  mappings: {
    pathway_id: PathwayId;
    origin: SourceLocator;
    rules: RuleRequirement[];
  }[];
  scope?: SourceScope;
};

const sourceSpecs = [
  {
    source_id: "sg-whp-official",
    destination: "Singapore",
    title: "Work Holiday Programme",
    publisher: "Ministry of Manpower",
    url: "https://www.mom.gov.sg/passes-and-permits/work-holiday-programme/eligibility/",
    paths: ["main:sg-whp"],
  },
  {
    source_id: "hk-ttps-official",
    destination: "Hong Kong",
    title: "Top Talent Pass Scheme",
    publisher: "Immigration Department",
    url: "https://www.immd.gov.hk/eng/services/visas/TTPS.html",
    paths: ["main:hk-ttps", "hk:ttps-a", "hk:ttps-b", "hk:ttps-c"],
  },
  {
    source_id: "uk-hpi-official",
    destination: "United Kingdom",
    title: "High Potential Individual visa",
    publisher: "GOV.UK",
    url: "https://www.gov.uk/high-potential-individual-visa",
    paths: ["main:uk-hpi"],
  },
  {
    source_id: "au-462-official",
    destination: "Australia",
    title: "Work and Holiday subclass 462",
    publisher: "Department of Home Affairs",
    url: "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/work-holiday-462",
    paths: ["main:au-whv462"],
  },
  {
    source_id: "se-work-official",
    destination: "Sweden",
    title: "Work permit for employees",
    publisher: "Swedish Migration Agency",
    url: "https://www.migrationsverket.se/en/you-want-to-apply/work/employee-or-self-employed/employees.html",
    paths: ["main:se-work"],
  },
] as const;

export function describeSource(
  item: Omit<PolicySource, "host" | "path" | "mappings">,
): PolicySource {
  const url = new URL(item.url);
  const mappings = item.paths.map((pathway_id) => {
    const pathway = getBaselinePathwayDetails(pathway_id);
    const rules = pathway.rule_requirements.filter(
      (entry) => entry.kind !== "informational",
    );
    return { pathway_id, origin: pathway.origin, rules };
  });
  return { ...item, host: url.hostname, path: url.pathname, mappings };
}
export const policySources = sourceSpecs.map(describeSource);
export const findPolicySource = (id: string) =>
  policySources.find((item) => item.source_id === id);
export const toPathwayId = (id: string): PathwayId => id as PathwayId;
