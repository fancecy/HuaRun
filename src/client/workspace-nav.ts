const mode = document.querySelector<HTMLDetailsElement>(".workspace-mode");
const summary = mode?.querySelector("summary");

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
