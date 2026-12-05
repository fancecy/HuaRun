import {
  sourceFilter,
  quarantinedDocuments,
} from "../../shared/source-document.js";
import quarantine from "../../shared/source-quarantine.json" with { type: "json" };

export const sourceAllowed = sourceFilter(quarantinedDocuments(quarantine));
