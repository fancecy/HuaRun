const modeKey = "huarun.workspace-mode";
type WorkspaceMode = "user" | "reviewer";

window.addEventListener("pageswap", ({ activation, viewTransition }) => {
  if (!viewTransition) return;
  const entry = activation?.entry.url;
  const planningEntry =
    (location.pathname === "/" || location.pathname === "/index.html") &&
    activation?.navigationType === "push" &&
    entry &&
    /^\/assistant(?:\/|\.html)?$/.test(new URL(entry).pathname);
  if (!planningEntry) viewTransition.skipTransition();
});

// This preference changes navigation only. Reviewer API access still requires
// its existing separate authenticated session and CSRF checks.
function setWorkspaceMode(value: WorkspaceMode) {
  document.documentElement.dataset.workspaceMode = value;
  try {
    sessionStorage.setItem(modeKey, value);
  } catch {
    /* Storage may be disabled. */
  }
}
let initial: WorkspaceMode =
  document.documentElement.dataset.workspaceMode === "reviewer"
    ? "reviewer"
    : "user";
try {
  if (
    document.documentElement.dataset.workspaceMode !== "reviewer" &&
    sessionStorage.getItem(modeKey) === "reviewer"
  )
    initial = "reviewer";
} catch {
  /* The page's explicit mode remains usable without storage. */
}
setWorkspaceMode(initial);
document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-workspace-switch]")
      : null;
  const next = link?.dataset.workspaceSwitch;
  if (next === "user" || next === "reviewer") setWorkspaceMode(next);
});

for (const mode of document.querySelectorAll<HTMLDetailsElement>(
  ".workspace-mode",
)) {
  const summary = mode.querySelector("summary");

  if (
    mode &&
    summary &&
    !document.documentElement.hasAttribute("data-workspace-embedded")
  ) {
    document.addEventListener("keydown", (event) => {
      if (
        event.key !== "Escape" ||
        !mode.open ||
        !mode.contains(document.activeElement)
      )
        return;
      event.preventDefault();
      mode.open = false;
      summary.focus();
    });
    document.addEventListener("click", (event) => {
      if (
        !mode.open ||
        (event.target instanceof Node && mode.contains(event.target))
      )
        return;
      const active = document.activeElement;
      mode.open = false;
      if (
        !(active instanceof HTMLElement) ||
        active.tabIndex < 0 ||
        mode.contains(active)
      ) {
        summary.focus();
      }
    });
  }
}
