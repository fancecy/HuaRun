import type { CandidateMembers } from "./assistant-api.js";

export type { CandidateMembers };
export type CandidateTarget =
  Exclude<keyof CandidateMembers, "not_rated"> | "all";
type SelectionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const storageKey = "huarun.assistant.pathwayCandidates";

function tabStorage() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export class CandidateSelection {
  private identity: string | null = null;
  private groups: Record<CandidateTarget, string[]> = {
    easy: [],
    moderate: [],
    hard: [],
    all: [],
  };
  private members = new Set<string>();
  private selected = new Set<string>();

  constructor(private storage: SelectionStorage | undefined = tabStorage()) {}

  bind(identity: string, members: CandidateMembers) {
    if (this.identity === identity) return;
    const { easy, moderate, hard, not_rated } = members;
    const all = [...easy, ...moderate, ...hard];
    this.identity = identity;
    this.groups = { easy, moderate, hard, all };
    this.members = new Set([...all, ...not_rated]);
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

  count(target: CandidateTarget) {
    return this.groups[target].length;
  }

  pressed(target: CandidateTarget): "false" | "true" | "mixed" {
    const ids = this.groups[target];
    if (!ids.some((id) => this.has(id))) return "false";
    return ids.every((id) => this.has(id)) ? "true" : "mixed";
  }

  toggle(target: CandidateTarget) {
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
