import "./prototype.css";
import "./style.css";
import { fieldNames, valueSchemas } from "../shared/schema";
import { syntheticProfile } from "../shared/fixture";
import type { Profile } from "../shared/types";
const root = document.querySelector<HTMLDivElement>("#app")!;
root.innerHTML = `<aside class="sidebar" aria-label="Main navigation"><nav id="navigation"><a href="#workspace" class="active" id="resulttab">Your pathways</a><a href="#catalogue" id="cataloguetab">Full catalogue <span class="catalogue-total">(190)</span></a><a href="/assistant#recommendations" target="_top">Compare in User Agent</a><a class="foundation-embedded-link" data-reviewer-only href="/policy" target="_top">Policy review</a><a href="/credits" target="_top">Credits</a></nav></aside><div class="main-shell"><div class="topbar foundation-controls"><div class="top-actions"><strong class="foundation-status" id="mode">Loading configuration…</strong><button class="text-button" id="close-workspace">Close workspace ×</button></div></div><main id="content" tabindex="-1"><div class="heading-row"><div><h1>Foundation workbench</h1></div><button id="edit-profile" class="button">Edit your profile</button></div><div class="notice"><strong>Baseline replay · Synthetic inputs only</strong><p>Unreviewed baseline. Native engine states are not immigration eligibility. Messages never change your saved profile.</p></div><section class="panel profile-summary"><div class="section-heading"><h2>Your profile</h2><span id="saved" class="foundation-status">Not saved</span></div><div id="profile-overview" class="profile-values">Your answers remain unknown until you explicitly save them.</div><div class="form-actions"><button id="fixture" class="button secondary">Load synthetic profile</button></div></section><section id="query" class="panel"><div class="section-heading"><h2>Conversation</h2></div><label for="message">What would you like to explore?</label><textarea id="message" rows="3" maxlength="8000" placeholder="For example: compare routes with a path to permanent residence."></textarea><label class="checkbox-label"><input id="synthetic-declaration" type="checkbox">I am using a synthetic profile for this baseline replay.</label><div class="button-row actions"><button id="run" class="button">Explore pathways</button><button id="cancel" class="button secondary" disabled>Cancel run</button><span id="status" role="status" aria-live="polite">Save your profile to start.</span></div></section><section id="cataloguecontrols" class="panel filters" hidden><label>Module<select id="module"><option value="">All modules</option><option value="main">Main · integrated</option><option value="student">Student · not integrated</option><option value="hk">Hong Kong · not integrated</option></select></label><label>Destination<select id="destination"><option value="">All destinations</option></select></label></section><div id="result-history" class="notice" role="status" hidden></div><div id="summary" aria-live="polite"></div><div id="cards" class="path-list"><div class="empty-state"><h2>No pathways screened yet</h2><p>Save a synthetic profile and submit a message to replay the original rules.</p><button id="browse" class="button secondary">Browse pathways</button></div></div><button id="more" class="button secondary" hidden>Load more pathways</button><details class="provenance"><summary>Data and execution details</summary><pre id="metadata"></pre></details></main></div><dialog id="profile-editor" class="profile-dialog" aria-labelledby="profile-title"><div class="drawer-head"><h2 id="profile-title">Edit your profile</h2><button id="close-profile" class="icon-button" aria-label="Close profile editor">×</button></div><p>Known values are explicit. Unknown, declined and not applicable never become zero or false.</p><form id="profileform"><div id="fields" class="form-grid"></div><div class="form-actions"><button id="save" class="button" type="submit">Save profile</button><span id="editor-status" role="status"></span></div></form></dialog>`;
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
let profile: Profile = {},
  session: any,
  config: any,
  turnId = "",
  nextCursor: string | null = null,
  view = "results",
  pollTimer: any;
type Submission = { key: string; url: string; body: string; turnId?: string };
let pendingSubmission: Submission | null = null;
let displayedResult: { turnId: string; meta: any } | null = null;
const labels: Record<string, string> = {
  age: "Age",
  degree: "Education level (0–5)",
  uniRank: "Highest university rank",
  ugRank: "Undergraduate university rank",
  studyLoc: "Study location",
  yearsSinceGrad: "Years since graduation",
  english: "English level (0–4)",
  french: "French level (0–3)",
  workExp: "Work experience (years)",
  funds: "Available funds (USD)",
  incomeType: "Income type",
  remoteAbroad: "Remote work abroad",
  activeIncome: "Active monthly income (USD band)",
  passiveIncome: "Passive monthly income (USD band)",
  primaryIncomeCountry: "Primary income source country",
  hasOffer: "Local job offer",
  langs: "Other languages (JSON list)",
  skills: "Skills (JSON list)",
  goals: "Goals (JSON list)",
};
const esc = (x: unknown) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
function renderFields() {
  $("fields").innerHTML = fieldNames
    .map((key) => {
      const f = profile[key] || { state: "unknown" },
        schema: any = valueSchemas[key];
      let input = "";
      const value = f.value;
      if (schema.enum)
        input = `<select data-value="${key}" aria-label="${labels[key]} value">${schema.enum.map((v: any) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
      else if (schema.type === "boolean")
        input = `<select data-value="${key}" aria-label="${labels[key]}"><option value="false" ${value === false ? "selected" : ""}>No</option><option value="true" ${value === true ? "selected" : ""}>Yes</option></select>`;
      else
        input = `<input data-value="${key}" aria-label="${labels[key]}" value="${esc(Array.isArray(value) ? JSON.stringify(value) : value === null ? "null" : (value ?? ""))}" placeholder="${schema.type === "array" ? "[]" : "Enter value"}">`;
      return `<div class="field"><label>${labels[key]}</label><div><select data-state="${key}" aria-label="${labels[key]} answer state">${["unknown", "known", "declined", "not_applicable"].map((s) => `<option value="${s}" ${s === f.state ? "selected" : ""}>${s.replace("_", " ")}</option>`).join("")}</select>${input}</div></div>`;
    })
    .join("");
}
function readProfile() {
  const result: Profile = {};
  for (const key of fieldNames) {
    const state = (
      $("fields").querySelector(`[data-state="${key}"]`) as HTMLSelectElement
    ).value as any;
    const f: any = { state };
    if (state === "known") {
      const raw = (
        $("fields").querySelector(`[data-value="${key}"]`) as HTMLInputElement
      ).value;
      const schema: any = valueSchemas[key];
      try {
        f.value =
          schema.type === "array" || schema.type === "boolean"
            ? JSON.parse(raw)
            : schema.type === "number" || schema.type === "integer"
              ? Number(raw)
              : key === "yearsSinceGrad"
                ? JSON.parse(raw)
                : raw;
        if (raw === "" && schema.type !== "string") throw Error("empty");
      } catch {
        throw Error("Enter a valid value for " + labels[key]);
      }
    }
    result[key] = f;
  }
  return result;
}
async function api(url: string, options: RequestInit = {}, envelope = false) {
  const response = await fetch("/api/v1" + url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(session ? { "X-CSRF-Token": session.csrf_token } : {}),
      ...options.headers,
    },
  });
  const json = await response.json();
  if (!response.ok) throw Error(`${json.error?.code}: ${json.error?.message}`);
  $("metadata").textContent = JSON.stringify(json.meta, null, 2);
  return envelope ? json : json.data;
}
function status(s: string) {
  $("status").textContent = s;
}
function setBusy(b: boolean) {
  $("run").toggleAttribute("disabled", b);
  $("cancel").toggleAttribute("disabled", !b || !pendingSubmission?.turnId);
}
$("fixture").onclick = () => {
  profile = structuredClone(syntheticProfile);
  renderFields();
  $("saved").textContent = "Synthetic fixture loaded · save to apply";
  openProfile();
};
$("profileform").onsubmit = async (e) => {
  e.preventDefault();
  try {
    profile = readProfile();
    const saved = await api(`/sessions/${session.session_id}/profile`, {
      method: "PATCH",
      headers: { "If-Match": String(session.revision) },
      body: JSON.stringify({ profile }),
    });
    Object.assign(session, saved);
    $("saved").textContent = `Saved · revision ${session.revision}`;
    status("Profile saved. Send a message to explore.");
    $("profile-overview").textContent =
      `Revision ${session.revision} · ${Object.values(profile).filter((f) => f.state === "known").length} known answers · ${Object.values(profile).filter((f) => f.state !== "known").length} unanswered or declined`;
    $<HTMLDialogElement>("profile-editor").close();
    if (turnId)
      $("summary").textContent =
        "The saved profile changed. Earlier results are stale.";
  } catch (e) {
    status(String(e));
    $("editor-status").textContent = String(e);
  }
};
$("fields").addEventListener("change", () => {
  $("saved").textContent = "Unsaved changes";
  if (turnId)
    $("summary").textContent =
      "Profile edits are unsaved. Save and run again to update results.";
});
function markPreviousRun(reason: string) {
  if (!displayedResult || !$("cards").querySelector(".path-card")) return;
  $("result-history").hidden = false;
  $("result-history").innerHTML =
    `<strong>Previous run</strong><p>${esc(reason)} The list remains from successful run ${esc(displayedResult.turnId)}.</p><details><summary>Previous run identity and versions</summary><pre>${esc(JSON.stringify(displayedResult.meta, null, 2))}</pre></details>`;
  $("summary").setAttribute("aria-label", "Previous run summary");
  $("cards").setAttribute("aria-label", "Previous run pathways");
}
$("run").onclick = async () => {
  try {
    if (view !== "results") switchView("results");
    if (!$<HTMLInputElement>("synthetic-declaration").checked) {
      status("Confirm that you are using synthetic inputs.");
      return;
    }
    const message = $<HTMLTextAreaElement>("message").value.trim();
    if (!message) {
      status("Enter a message first.");
      return;
    }
    const url = `/sessions/${session.session_id}/turns`;
    const body = JSON.stringify({
      message,
      expected_profile_revision_id: session.profile_revision_id,
    });
    // Keep an uncertain operation's exact body/revision/key until its acceptance or terminal state is known.
    // A changed input/revision or an explicit run after a confirmed terminal state is a new operation.
    if (
      !pendingSubmission ||
      pendingSubmission.url !== url ||
      pendingSubmission.body !== body
    ) {
      pendingSubmission = { key: crypto.randomUUID(), url, body };
      turnId = "";
    }
    clearTimeout(pollTimer);
    setBusy(true);
    if (pendingSubmission.turnId) {
      status("Checking the existing run…");
      void poll();
      return;
    }
    markPreviousRun("A new run is being submitted.");
    status("Submitting…");
    const data = await api(pendingSubmission.url, {
      method: "POST",
      headers: {
        "Idempotency-Key": pendingSubmission.key,
        "X-Synthetic-Input": "true",
      },
      body: pendingSubmission.body,
    });
    pendingSubmission.turnId = data.turn_id;
    turnId = data.turn_id;
    setBusy(true);
    void poll();
  } catch (e) {
    status(
      `Request status unknown. ${String(e)} Retry will recover this same operation.`,
    );
    $("run").textContent = "Retry request";
    setBusy(false);
  }
};
async function poll(expectedTurnId = turnId) {
  try {
    const response = await api(
      `/sessions/${session.session_id}/turns/${expectedTurnId}`,
      {},
      true,
    );
    if (expectedTurnId !== turnId) return;
    const data = response.data;
    status(data.stage.replaceAll("_", " "));
    if (["queued", "running"].includes(data.state)) {
      if (config?.durable_execution)
        await api(
          `/sessions/${session.session_id}/turns/${expectedTurnId}/advance`,
          {
            method: "POST",
            body: "{}",
            headers: { "X-CSRF-Token": session.csrf_token },
          },
        );
      if (expectedTurnId === turnId)
        pollTimer = setTimeout(() => poll(expectedTurnId), 250);
      return;
    }
    if (pendingSubmission?.turnId === data.turn_id) pendingSubmission = null;
    setBusy(false);
    $("run").textContent = "Run again";
    if (data.error) {
      markPreviousRun(
        "This run failed; no new result replaced the earlier successful result.",
      );
      $("run").textContent = "Retry run";
      status(
        `${data.error.code}: ${data.error.message} Retry only after checking this run.`,
      );
      return;
    }
    if (data.state === "cancelled") {
      markPreviousRun("This run was cancelled.");
      status("Cancelled. No further requests will be sent.");
      return;
    }
    const result = data.result;
    if (result.kind === "needs_information") {
      displayedResult = null;
      $("result-history").hidden = true;
      $("summary").textContent =
        "More information needed: " +
        result.missing_fields.map((k: string) => labels[k]).join(", ");
      $("cards").innerHTML = "";
      status(
        result.provider_calls
          ? "A selected pathway needs more information."
          : "No model requests were made.",
      );
      return;
    }
    nextCursor = result.pagination.next_cursor;
    $("summary").innerHTML =
      `<strong>${result.pagination.total} pathways</strong><p>${esc(result.display_message)}</p><p class="counts">${Object.entries(
        result.counts,
      )
        .map(([k, v]) => `${esc(k)} ${v}`)
        .join(" · ")}</p>`;
    if (result.missing_fields?.includes("age")) {
      const note = document.createElement("p");
      note.textContent =
        "Pathways with an age condition were left unevaluated until age is confirmed.";
      $("summary").append(note);
    }
    renderCards(result.results);
    displayedResult = {
      turnId: data.turn_id,
      meta: structuredClone(response.meta),
    };
    $("result-history").hidden = true;
    $("summary").removeAttribute("aria-label");
    $("cards").removeAttribute("aria-label");
    $("more").hidden = !nextCursor;
    status(
      `${config.provider === "mock" ? "Mock output · " : ""}Completed${data.stale ? " · stale profile" : ""}`,
    );
  } catch (e) {
    if (expectedTurnId !== turnId) return;
    status(
      `Run status unknown. ${String(e)} Retry checks the same run without submitting another.`,
    );
    $("run").textContent = "Retry status";
    setBusy(false);
  }
}
function renderCards(rows: any[], append = false) {
  const html = rows
    .map(
      (p) =>
        `<article class="path-card"><div class="path-heading"><span>${esc(p.destination_label)}</span><span class="foundation-status">${esc(p.native_status || p.evaluation_state)}</span></div><h3>${esc(p.title || p.pathway_id)}</h3><p class="pathid">${esc(p.pathway_id)} · ${esc(p.type)}</p>${p.native_score !== undefined ? `<p>Native score <strong>${p.native_score}</strong> · ${esc(p.scoring_model)}</p>` : ""}<p class="muted">${p.evaluation_state === "not_integrated" ? "Catalogue only. This module cannot be evaluated in this version." : "Unreviewed rule replay · not an eligibility decision"}</p><details><summary>Conditions and sources</summary>${p.condition_states ? `<ul>${p.condition_states.map((c: any) => `<li>${esc(c.field)} · <strong>${esc(c.status)}</strong>${c.text_original ? `<p lang="zh">Original engine explanation: ${esc(c.text_original)}</p>` : ""}</li>`).join("")}</ul>` : ""}<p lang="zh">Original reference title: ${esc(p.title_original)}</p>${p.source_references
          .map((s: any) => {
            let safe = false;
            try {
              safe = new URL(s.url).protocol === "https:";
            } catch {}
            return safe
              ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Original source link ↗</a><p class="sourceurl">${esc(s.url)}</p>`
              : "<p>No verified source URL available.</p>";
          })
          .join(
            "",
          )}<p>Source review: ${esc(p.source_review_state)}</p><p>Original policy details and source claims have not been independently verified.</p></details></article>`,
    )
    .join("");
  if (append) $("cards").insertAdjacentHTML("beforeend", html);
  else $("cards").innerHTML = html;
}
async function loadCatalogue(append = false) {
  const q = new URLSearchParams({ limit: "20" });
  if (append && nextCursor) q.set("cursor", nextCursor);
  for (const key of ["module", "destination"]) {
    const v = $<HTMLSelectElement>(key).value;
    if (v) q.set(key, v);
  }
  try {
    const data = await api("/pathways?" + q);
    nextCursor = data.next_cursor;
    renderCards(data.items, append);
    $("summary").textContent =
      `${data.total} module pathways · Main 171 / Student 14 / Hong Kong 5`;
    $("more").hidden = !nextCursor;
  } catch (e) {
    status(String(e));
  }
}
function switchView(next: string) {
  parent.postMessage(
    {
      type: "huarun:page",
      page: next === "catalogue" ? "pathways" : "workspace",
    },
    location.origin,
  );
  view = next;
  $("query").hidden = next !== "results";
  $("cataloguecontrols").hidden = next !== "catalogue";
  $("resulttab").classList.toggle("active", next === "results");
  $("cataloguetab").classList.toggle("active", next === "catalogue");
  nextCursor = null;
  $("cards").innerHTML = "";
  $("summary").textContent = "";
  $("more").hidden = true;
  if (next === "catalogue") void loadCatalogue();
  else if (turnId) void poll();
}
$("resulttab").onclick = (e) => {
  e.preventDefault();
  switchView("results");
};
$("cataloguetab").onclick = (e) => {
  e.preventDefault();
  switchView("catalogue");
};
$("browse").onclick = () => switchView("catalogue");
$("module").onchange = () => loadCatalogue();
$("destination").onchange = () => loadCatalogue();
$("more").onclick = async () => {
  if (view === "catalogue") {
    await loadCatalogue(true);
    return;
  }
  const data = await api(
    `/sessions/${session.session_id}/turns/${turnId}?cursor=${nextCursor}`,
  );
  renderCards(data.result.results, true);
  nextCursor = data.result.pagination.next_cursor;
  $("more").hidden = !nextCursor;
};
$("cancel").onclick = async () => {
  try {
    await api(`/sessions/${session.session_id}/turns/${turnId}/cancel`, {
      method: "POST",
      body: "{}",
    });
    clearTimeout(pollTimer);
    pendingSubmission = null;
    $("run").textContent = "Run again";
    setBusy(false);
    status(
      "Cancelled. Usage may be unknown if a provider request was in flight.",
    );
  } catch (e) {
    status(String(e));
  }
};
renderFields();
function openProfile() {
  $<HTMLDialogElement>("profile-editor").showModal();
}
$("edit-profile").onclick = openProfile;
$("close-profile").onclick = () =>
  $<HTMLDialogElement>("profile-editor").close();
$("close-workspace").onclick = () => {
  if (window.parent === window) window.location.assign("/assistant");
  else parent.postMessage({ type: "huarun:close" }, location.origin);
};
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.querySelector("dialog[open]"))
    parent.postMessage({ type: "huarun:close" }, location.origin);
});
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.source !== parent) return;
  if (e.data?.type === "huarun:navigate")
    switchView(e.data.page === "pathways" ? "catalogue" : "results");
});
parent.postMessage({ type: "huarun:ready" }, location.origin);
void (async () => {
  try {
    config = await api("/config");
    $("mode").textContent =
      `${config.provider === "mock" ? "MOCK · " : ""}${config.replay ? "INTERNAL BASELINE REPLAY" : "PUBLISHED RULES ONLY"}`;
    for (const c of config.destinations)
      $<HTMLSelectElement>("destination").insertAdjacentHTML(
        "beforeend",
        `<option value="${esc(c.value)}">${esc(c.label)}</option>`,
      );
    session = await api("/sessions", { method: "POST", body: "{}" });
  } catch (e) {
    status(String(e));
  }
})();
