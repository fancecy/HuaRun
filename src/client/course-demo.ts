import "./assistant.css";
import "./policy.css";
import { fetchApi, RequestError } from "./assistant-api.js";
import {
  byId,
  button,
  facts,
  node,
  statusMessage,
  title,
} from "./policy-ui.js";

type Scenario = {
  ready: boolean;
  before_release_id: string | null;
  active_release_id: string | null;
  profiles: { id: string; age: number }[];
};
type Screen = {
  release_id: string;
  release_hash: string;
  as_of: string;
  provider_mode: string;
  source_traceability: string;
  result: {
    match_status: string;
    condition_states: {
      rule_id: string;
      status: string;
      native_value: unknown;
    }[];
    unmodeled_conditions: string[];
  };
};
type Comparison = { before: Screen; after: Screen; changed_rule_ids: string[] };
let scenario: Scenario;
let initial: Screen | undefined;
let current: Screen | undefined;
let targetVersion: string | null = null;
let busy = false;
const profile = byId<HTMLSelectElement>("course-profile");
const message = byId("course-status");
const controls = byId("course-actions");
const resultArea = byId("course-results");

function screenCard(screen: Screen, label: string) {
  const panel = node("article", undefined, "policy-item course-result");
  panel.append(
    node("h3", label),
    facts([
      ["Screening", title(screen.result.match_status)],
      ["Rule version", screen.release_id],
      ["Release hash", screen.release_hash],
      ["As of", screen.as_of],
      [
        "Analysis provider",
        screen.provider_mode === "none"
          ? "Baseline fixture"
          : title(screen.provider_mode),
      ],
      ["Source traceability", title(screen.source_traceability)],
    ]),
  );
  const age = screen.result.condition_states.find(
    ({ rule_id }) => rule_id === "main:sg-whp/req.age",
  );
  if (age)
    panel.append(
      node("strong", "Age condition"),
      facts([
        [
          "Modeled age range",
          Array.isArray(age.native_value)
            ? age.native_value.join("–") + " years"
            : "Unknown",
        ],
        ["Profile result", title(age.status)],
      ]),
    );
  for (const note of screen.result.unmodeled_conditions)
    panel.append(node("p", note, "hint"));
  return panel;
}
function results() {
  resultArea.replaceChildren();
  if (initial) resultArea.append(screenCard(initial, "Pinned baseline"));
  if (current) resultArea.append(screenCard(current, "Recalculated version"));
}
function render() {
  profile.disabled = busy || !scenario?.ready;
  controls.replaceChildren();
  if (!scenario?.ready) return;
  const before = button(
    "Screen pinned baseline",
    () =>
      run(async () => {
        initial = await fetchApi<Screen>(
          "/course-demo/screen?" +
            new URLSearchParams({
              version: "before",
              profile: profile.value,
              release_id: scenario.before_release_id!,
            }),
        );
        results();
        message.textContent = "Baseline screening complete.";
      }),
    !initial,
  );
  const latest = button("Choose latest demo version", () =>
    run(async () => {
      scenario = await fetchApi<Scenario>("/course-demo");
      targetVersion = scenario.active_release_id;
      current = undefined;
      results();
      message.textContent = targetVersion
        ? `Selected ${targetVersion}. Recalculate this same profile to apply it.`
        : "There is no active course version.";
    }),
  );
  const recalculate = button(
    "Recalculate selected profile",
    () =>
      run(async () => {
        current = await fetchApi<Screen>(
          "/course-demo/screen?" +
            new URLSearchParams({
              version: "active",
              profile: profile.value,
              release_id: targetVersion!,
            }),
        );
        results();
        message.textContent = "Recalculated with the selected version.";
      }),
    true,
  );
  const compare = button("Compare versions", () =>
    run(async () => {
      const data = await fetchApi<Comparison>(
        "/course-demo/compare?" +
          new URLSearchParams({
            profile: profile.value,
            release_id: targetVersion!,
          }),
      );
      initial = data.before;
      current = data.after;
      results();
      message.textContent = data.changed_rule_ids.length
        ? `Changed outcome: ${data.changed_rule_ids.join(", ")}`
        : "The modeled condition outcomes stayed the same.";
      resultArea.focus();
    }),
  );
  const available = [
    before,
    latest,
    ...(targetVersion ? [recalculate] : []),
    ...(initial && current ? [compare] : []),
  ];
  for (const control of available) {
    control.disabled = busy;
    controls.append(control);
  }
}
function run(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  render();
  message.textContent = "Working…";
  void action()
    .catch((error: unknown) => {
      message.textContent =
        error instanceof RequestError && error.code === "VERSION_CONFLICT"
          ? "The active demo version changed. Choose the latest version again before recalculating."
          : statusMessage(error);
    })
    .finally(() => {
      busy = false;
      render();
    });
}
profile.onchange = () => {
  initial = current = undefined;
  targetVersion = null;
  results();
  render();
  message.textContent =
    "Profile selected. Screen the pinned baseline to start.";
};
run(async () => {
  scenario = await fetchApi<Scenario>("/course-demo");
  for (const option of scenario.profiles)
    profile.add(
      new Option(
        `Age ${option.age} · ${option.id === "target" ? "threshold case" : "unchanged control"}`,
        option.id,
      ),
    );
  message.textContent = scenario.ready
    ? "Choose a profile and screen the pinned baseline."
    : "A reviewer must initialize the course scenario before screening.";
});
