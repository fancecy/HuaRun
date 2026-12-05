import type {
  CompareMembers,
  ComparisonDestination,
  ComparisonDestinations,
} from "./assistant-api.js";

export type { CompareMembers };
export type CompareTarget =
  Exclude<keyof CompareMembers, "not_rated" | "other"> | "all";
type SelectionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
// Reuse same-plan checks from tabs opened before Compare became the sole selection.
const storageKey = "huarun.assistant.pathwayCandidates";

export function comparisonPages(ids: readonly string[]) {
  const pages: string[][] = [];
  for (let offset = 0; offset < ids.length;) {
    const size = ids.length - offset === 7 ? 5 : 6;
    pages.push(ids.slice(offset, offset + size));
    offset += size;
  }
  return pages;
}

export function comparisonPageInput(
  pageIds: string[],
  selectedIds: readonly string[],
) {
  if (pageIds.length !== 1) return { pathway_ids: pageIds };
  const [target] = pageIds;
  const second = selectedIds.find((id) => id !== target);
  if (!second || !selectedIds.includes(target))
    throw new Error("A comparison needs two paths from the current selection.");
  return { pathway_ids: [target, second], display_pathway_id: target };
}

export function comparisonDestinations(
  selectedIds: readonly string[],
  destinations?: ComparisonDestinations,
): ComparisonDestination[] {
  const unique = new Map<string, ComparisonDestination>();
  for (const id of selectedIds) {
    const destination = destinations?.[id];
    if (!destination?.code || !destination.label) return [];
    unique.set(destination.code, destination);
  }
  return [...unique.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "en"),
  );
}

export function filterComparisonIds(
  selectedIds: readonly string[],
  destinations: ComparisonDestinations | undefined,
  codes: ReadonlySet<string>,
) {
  if (codes.size === 0) return [...selectedIds];
  return selectedIds.filter((id) => {
    const destination = destinations?.[id];
    return destination && codes.has(destination.code);
  });
}

function tabStorage() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export class CompareSelection {
  private identity: string | null = null;
  private groups: Record<CompareTarget, string[]> = {
    easy: [],
    moderate: [],
    hard: [],
    all: [],
  };
  private members = new Set<string>();
  private selected = new Set<string>();

  constructor(private storage: SelectionStorage | undefined = tabStorage()) {}

  bind(identity: string, members: CompareMembers) {
    if (this.identity === identity) return;
    const { easy, moderate, hard, not_rated, other } = members;
    const all = [...easy, ...moderate, ...hard];
    this.identity = identity;
    this.groups = { easy, moderate, hard, all };
    this.members = new Set([...all, ...not_rated, ...other]);
    this.selected.clear();
    try {
      const value = this.storage?.getItem(storageKey);
      if (!value) return;
      const saved = JSON.parse(value);
      if (saved?.identity === identity && Array.isArray(saved.ids)) {
        for (const id of saved.ids) {
          if (this.members.has(id)) this.selected.add(id);
        }
      }
    } catch {
      // An unreadable snapshot starts with an empty selection.
    }
    this.persist();
  }

  clear() {
    this.identity = null;
    this.groups = { easy: [], moderate: [], hard: [], all: [] };
    this.members.clear();
    this.selected.clear();
    this.persist();
  }

  has(id: string) {
    return this.selected.has(id);
  }

  get size() {
    return this.selected.size;
  }

  [Symbol.iterator]() {
    return this.selected.values();
  }

  count(target: CompareTarget) {
    return this.groups[target].length;
  }

  pressed(target: CompareTarget): "false" | "true" | "mixed" {
    const ids = this.groups[target];
    if (!ids.some((id) => this.has(id))) return "false";
    return ids.every((id) => this.has(id)) ? "true" : "mixed";
  }

  toggle(target: CompareTarget) {
    const checked = this.pressed(target) !== "true";
    for (const id of this.groups[target]) {
      if (checked) this.selected.add(id);
      else this.selected.delete(id);
    }
    this.persist();
  }

  set(id: string, checked: boolean) {
    if (!this.members.has(id)) return;
    if (checked) this.selected.add(id);
    else this.selected.delete(id);
    this.persist();
  }

  private persist() {
    try {
      if (!this.size) this.storage?.removeItem(storageKey);
      else
        this.storage?.setItem(
          storageKey,
          JSON.stringify({
            identity: this.identity,
            ids: [...this.selected],
          }),
        );
    } catch {
      // Storage can be blocked. Current-page selections still work.
    }
  }
}
