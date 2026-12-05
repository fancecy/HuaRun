import type { TriageCategory } from "./assistant-api.js";

export const groups: TriageCategory[] = [
  "ready_now",
  "preparation_needed",
  "not_feasible",
];
export const headings = {
  ready_now: "Ready now",
  preparation_needed: "Preparation needed",
  not_feasible: "Not feasible under current rules",
};
export const emptyGroups = {
  ready_now: "No path is ready on the confirmed facts yet.",
  preparation_needed: "No paths need further preparation in this selection.",
  not_feasible: "The evidence does not rule out any paths in this selection.",
};
export const subreasons: Record<string, string> = {
  actionable_preparation: "Action needed",
  verification_needed: "Verification needed",
  temporary_intake_wait: "Awaiting intake",
  exploratory_research: "Exploratory research",
  decisive_current_rule: "Confirmed restriction",
  permanently_discontinued: "Discontinued",
};
