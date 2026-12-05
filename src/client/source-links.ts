import { sourceFilter } from "../shared/source-document.js";

declare const __QUARANTINED_SOURCE_URLS__: string[];
const allowed = sourceFilter(__QUARANTINED_SOURCE_URLS__);
export function linkFor(raw: unknown) {
  return allowed(raw) ? new URL(raw).href : null;
}
