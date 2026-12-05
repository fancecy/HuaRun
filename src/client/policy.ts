import type { SourceRepairQueue } from "../shared/source-repair-queue.js";
import { repairList } from "./policy-repairs.js";
import "./assistant.css";
import "./policy.css";
import { RequestError } from "./assistant-api.js";
import {
  policy,
  policyAction,
  type Capture,
  type CoverageCatalogue,
  type PolicyState,
  type ReviewRecord,
  type Reviewer,
  type RuleNamespace,
  type Section,
  type Selection,
  type Snapshot,
} from "./policy-api.js";
import {
  captureView,
  initialReview,
  snapshotInfo,
  sourceList,
} from "./policy-captures.js";
import { coverageForm, newSourceForm } from "./policy-coverage.js";
import {
  byId,
  button,
  facts,
  field,
  group,
  input,
  menu,
  node,
  statusMessage,
  title,
} from "./policy-ui.js";

let reviewer: Reviewer | null = null;
let workspace: PolicyState | null = null;
let scope: RuleNamespace = "genuine";
let busy = false;
let downloadUrl: string | null = null;

const scopeLabel = (namespace: RuleNamespace) =>
  namespace === "demo" ? "Synthetic course scenario" : "Genuine policy";
const confirmDialog = byId<HTMLDialogElement>("confirm-dialog");
const content = byId("review-content");

function notice(message: string) {
  const box = byId("policy-notice");
  box.textContent = message;
  box.hidden = !message;
}
function revokeDownload() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = null;
}
function signedOut() {
  revokeDownload();
  reviewer = null;
  workspace = null;
  byId("reviewer").hidden = true;
  byId("sign-in").hidden = false;
  for (const id of [
    "source-list",
    "repair-list",
    "initial-review",
    "additional-source",
    "coverage-review",
    "review-list",
    "review-content",
    "release-list",
    "research-form",
  ])
    byId(id).replaceChildren();
}
function run(work: () => Promise<void>, trigger?: HTMLElement) {
  if (busy) return;
  busy = true;
  byId("policy-main").setAttribute("aria-busy", "true");
  if (trigger instanceof HTMLButtonElement) trigger.disabled = true;
  notice("Working…");
  void work()
    .catch((error: unknown) => {
      if (error instanceof RequestError && error.status === 401 && reviewer)
        signedOut();
      notice(statusMessage(error));
    })
    .finally(() => {
      if (trigger instanceof HTMLButtonElement) trigger.disabled = false;
      busy = false;
      byId("policy-main").removeAttribute("aria-busy");
    });
}
function identity(section: Section) {
  return section.active?.generation ?? 0;
}
function write<T>(path: string, value: unknown, key?: string) {
  return policyAction<T>(path, value, reviewer, key);
}
function operation(action: string) {
  const location = "huarun.policy.operation." + action;
  try {
    const saved = sessionStorage.getItem(location);
    if (saved) return saved;
    const created = crypto.randomUUID();
    sessionStorage.setItem(location, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}
function confirm(titleText: string, description: string, action: string) {
  const trigger = document.activeElement;
  byId("confirm-title").textContent = titleText;
  byId("confirm-text").textContent = description;
  byId("confirm-action").textContent = action;
  confirmDialog.returnValue = "";
  return new Promise<boolean>((resolve) => {
    confirmDialog.addEventListener(
      "close",
      () => {
        if (trigger instanceof HTMLElement && trigger.isConnected)
          trigger.focus();
        resolve(confirmDialog.returnValue === "confirm");
      },
      { once: true },
    );
    confirmDialog.showModal();
  });
}

function display(
  label: string,
  body: Node,
  kind: string,
  id: string,
  focus = true,
) {
  const next = new URL(location.href);
  next.searchParams.set(kind, id);
  next.searchParams.delete(kind === "proposal" ? "diff" : "proposal");
  if (kind === "snapshot") {
    next.searchParams.delete("diff");
    next.searchParams.delete("proposal");
  } else next.searchParams.delete("snapshot");
  history.replaceState(null, "", next);
  content.replaceChildren(node("h3", label), body);
  if (focus) content.focus();
}
function selectScope(namespace: RuleNamespace) {
  scope = namespace;
  byId<HTMLSelectElement>("namespace").value = namespace;
  renderLists();
}
function showCapture(capture: Capture) {
  selectScope(capture.diff.namespace);
  const passage = captureView(capture);
  if (capture.diff.classification !== "initial_review") {
    const analyze = button(
      "Analyze change",
      () =>
        run(async () => {
          const endpoint = `/diffs/${capture.diff.diff_id}/analyze`;
          const key = operation("analysis-" + capture.diff.diff_id);
          let result:
            { state: string; proposal?: { proposal_id: string } } | undefined;
          for (let attempt = 0; attempt < 20; attempt++) {
            result = await write(endpoint, {}, key);
            if (result?.state !== "running") break;
            await new Promise((resolve) => setTimeout(resolve, 750));
          }
          if (!result?.proposal) {
            notice(
              "Analysis is still running. Select Analyze change again to check the original request.",
            );
            return;
          }
          await refresh();
          await openProposal(result.proposal.proposal_id);
          notice("Analysis saved for reviewer inspection.");
        }, analyze),
      true,
    );
    passage.append(analyze);
  } else
    passage.append(
      node(
        "p",
        "This is the initial capture. Use it for evidence binding, or capture a second version for change analysis.",
        "hint",
      ),
    );
  display(
    capture.diff.sample_id
      ? "Change · " + sampleLabel(capture.diff.sample_id)
      : "Snapshot changes",
    passage,
    "diff",
    capture.diff.diff_id,
  );
}
function showSnapshot(snapshot: Snapshot) {
  selectScope(snapshot.namespace);
  display(
    "Stored snapshot",
    snapshotInfo(snapshot),
    "snapshot",
    snapshot.snapshot_id,
  );
}
const sampleLabel = (id: string) =>
  ({
    "sg-age-threshold": "Singapore age threshold",
    "sg-cosmetic-reflow": "Singapore formatting change",
    "sg-unchanged": "Singapore unchanged text",
  })[id] ?? id;

async function openProposal(id: string) {
  const record = await policy<ReviewRecord>(`/proposals/${id}`);
  const { proposal, decision, validation, publication, inspection } = record;
  selectScope(proposal.namespace);
  const pane = node("div", undefined, "policy-stack");
  pane.append(
    facts([
      ["State", title(record.state)],
      ["Scope", scopeLabel(proposal.namespace)],
      ["Proposal ID", proposal.proposal_id],
      ["Proposal hash", proposal.proposal_hash],
      ["Parent rule version", proposal.parent.release_id],
      ...(proposal.coverage
        ? ([
            ["Parent hash", proposal.parent.release_hash],
            ["Parent generation", proposal.parent.generation],
            [
              "Baseline descriptors",
              proposal.coverage.identity.descriptor_sha256,
            ],
          ] satisfies Parameters<typeof facts>[0])
        : []),
      [
        "Analysis",
        proposal.provider ? title(proposal.provider.kind) : "Reviewer bindings",
      ],
      ["Materiality", proposal.draft && title(proposal.draft.materiality)],
      ["Review started", record.review?.started_at],
    ]),
  );
  if (proposal.draft) {
    pane.append(node("p", proposal.draft.summary));
    if (
      proposal.draft.mapping_incomplete ||
      proposal.draft.requires_code_change
    )
      pane.append(
        node(
          "p",
          "This proposal needs manual interpretation or a supported rule mapping before publication.",
          "hint",
        ),
      );
  }
  if (inspection)
    pane.append(group("Snapshot diff and hashes", captureView(inspection)));
  for (const change of proposal.draft?.changes ?? []) {
    const item = node("article", undefined, "policy-item");
    item.append(
      node("h4", change.rule_id),
      facts([
        ["Before", JSON.stringify(change.before)],
        ["Proposed", JSON.stringify(change.after)],
      ]),
    );
    for (const proof of change.evidence) {
      item.append(
        node("blockquote", proof.excerpt),
        node("p", `${proof.snapshot_id} · ${proof.paragraph_id}`, "muted"),
      );
    }
    pane.append(item);
  }
  if (proposal.coverage) {
    for (const target of proposal.coverage.targets) {
      const item = node("article", undefined, "policy-item");
      const assessment = proposal.coverage.assessments.find(
        ({ pathway_id }) => pathway_id === target.pathway_id,
      );
      item.append(
        node("h4", target.pathway_id),
        facts([
          ["Disposition", title(target.disposition)],
          ["Reason and limitations", target.reason],
        ]),
      );
      if (assessment?.blockers.length) {
        const failures = node("ul");
        for (const blocker of assessment.blockers)
          failures.append(node("li", title(blocker)));
        item.append(failures);
      }
      pane.append(item);
    }
  }
  if (proposal.kind === "bootstrap" || proposal.kind === "coverage_addition") {
    pane.append(
      node(
        "p",
        "Approval covers only the modeled conditions supported by these citations. Check applicant-specific circumstances, dates, source scope, and requirements outside HuaRun's model.",
        "hint",
      ),
    );
    for (const binding of proposal.evidence) {
      const item = node("article", undefined, "policy-item");
      item.append(node("h4", binding.rule_id));
      if (binding.rule_id.startsWith("hk:ttps-a/"))
        item.append(
          node(
            "p",
            "Verify the HKD 2.5 million threshold and taxable employment or business income in the year immediately before the application. Personal investment income and savings do not establish the required income.",
            "hint",
          ),
        );

      for (const proof of binding.locators)
        item.append(
          node("blockquote", proof.excerpt),
          node("p", `${proof.snapshot_id} · ${proof.paragraph_id}`, "muted"),
        );
      pane.append(item);
    }
    for (const snapshot of record.bootstrap_snapshots)
      if (snapshot)
        pane.append(
          group(
            `Source evidence · ${snapshot.source_id}`,
            snapshotInfo(snapshot),
          ),
        );
  }
  if (decision)
    pane.append(
      facts([
        ["Reviewer decision", title(decision.decision)],
        ["Reason", decision.reason],
        ["Decided at", decision.ended_at],
        ["Review duration (ms)", decision.duration_ms],
      ]),
    );
  if (validation) {
    const checks = node("ul");
    for (const check of validation.checks)
      checks.append(
        node("li", `${check.passed ? "Passed" : "Failed"} · ${check.id}`),
      );
    pane.append(
      node(
        "p",
        `Validation ${validation.status}${validation.error_code ? " · " + validation.error_code : ""}`,
      ),
      group("Validation checks", checks),
    );
  }
  if (publication)
    pane.append(
      facts([
        ["Published release", publication.release_id],
        ["Published", publication.active_at],
        ["Release hash", publication.release_hash],
      ]),
    );
  const controls = node("div", undefined, "policy-actions");
  const base = `/proposals/${id}`;
  const bound = { proposal_hash: proposal.proposal_hash };
  const update = async (after: string) => {
    await refresh();
    await openProposal(id);
    notice(after);
  };
  if (record.state === "pending_review") {
    const start = button(
      "Start review",
      () =>
        run(async () => {
          await write(base + "/review-start", bound);
          await update("Review started. Record a decision when ready.");
        }, start),
      true,
    );
    controls.append(start);
  }
  if (record.state === "in_review") {
    const why = input("", true);
    why.maxLength = 600;
    const form = node("form", undefined, "policy-stack");
    form.append(field("Decision reason", why));
    const actions = node("div", undefined, "policy-actions");
    for (const choice of ["approve", "reject"] as const) {
      const decide = button(
        title(choice),
        () => {
          if (!form.reportValidity()) return;
          run(async () => {
            await write(base + "/decision", {
              ...bound,
              decision: choice,
              reason: why.value,
            });
            await update(
              choice === "approve"
                ? "Approved. Run validation before publishing."
                : "Proposal rejected.",
            );
          }, decide);
        },
        choice === "approve",
      );
      actions.append(decide);
    }
    form.onsubmit = (event) => event.preventDefault();
    form.append(actions);
    pane.append(form);
  }
  if (record.state === "approved") {
    const validate = button(
      "Validate candidate",
      () =>
        run(async () => {
          await write(base + "/validate", bound);
          await update(
            "Validation finished. Review the checks before publishing.",
          );
        }, validate),
      true,
    );
    controls.append(validate);
  }
  if (record.state === "ready_to_publish") {
    const publish = button(
      "Publish validated version",
      () => {
        void confirm(
          "Publish rule version?",
          `Apply the reviewed and validated proposal to ${scopeLabel(proposal.namespace)}. Existing User Agent sessions remain pinned until their owner updates rules.`,
          "Publish",
        ).then((accepted) => {
          if (!accepted) return;
          run(async () => {
            await write(base + "/publish", bound, operation("publish-" + id));
            await update("Rule version published.");
          }, publish);
        });
      },
      true,
    );
    controls.append(publish);
  }
  pane.append(controls);
  display(
    proposal.kind === "bootstrap"
      ? "Initial publication proposal"
      : proposal.kind === "coverage_addition"
        ? "Incremental coverage proposal"
        : "Policy proposal",
    pane,
    "proposal",
    id,
  );
}

function reviewList(section: Section) {
  const wrap = node("div", undefined, "policy-stack");
  if (section.namespace === "demo") {
    wrap.append(
      node(
        "p",
        "Simulated policy change · Synthetic profile · Not an official policy update",
        "hint",
      ),
    );
    const buttons = node("div", undefined, "policy-actions");
    if (!section.active) {
      const prepare = button(
        "Initialize course scenario",
        () =>
          run(async () => {
            await write(
              "/demo/reset",
              {
                expected_generation: 0,
                reason: "Initialize synthetic course scenario",
              },
              operation("course-initialize"),
            );
            await refresh();
            notice("The first synthetic course version is ready.");
          }, prepare),
        true,
      );
      buttons.append(prepare);
    }
    for (const sample of workspace!.samples) {
      const load = button(`Load ${sampleLabel(sample.id)}`, () =>
        run(async () => {
          const captured = await write<Capture>(
            `/samples/${sample.id}/import`,
            {},
          );
          await refresh();
          showCapture(captured);
          notice("Synthetic snapshots loaded.");
        }, load),
      );
      buttons.append(load);
    }
    wrap.append(buttons);
  }
  const actionList = (items: HTMLElement[], empty: string) => {
    const list = node("ul", undefined, "policy-list");
    for (const item of items) {
      const li = node("li");
      li.append(item);
      list.append(li);
    }
    return items.length ? list : node("p", empty, "muted");
  };
  wrap.append(
    group(
      "Stored snapshots",
      actionList(
        section.snapshots.map((snapshot) => {
          const open = button(
            `${snapshot.source_id} · ${title(snapshot.kind)} · ${snapshot.retrieved_at}`,
            () =>
              run(async () => {
                showSnapshot(
                  await policy<Snapshot>(`/snapshots/${snapshot.snapshot_id}`),
                );
                notice("");
              }, open),
          );
          return open;
        }),
        "No source snapshots in this scope.",
      ),
    ),
  );
  if (section.snapshots.length > 1) {
    const values: Array<[string, string]> = section.snapshots.map((row) => [
      row.snapshot_id,
      `${row.source_id} · ${row.retrieved_at} · ${row.snapshot_id}`,
    ]);
    const before = menu(values, "Choose before snapshot");
    const after = menu(values, "Choose after snapshot");
    before.required = after.required = true;
    const form = node("form", undefined, "policy-stack");
    const compare = node(
      "button",
      "Compare stored snapshots",
      "button primary",
    );
    form.append(
      field("Before snapshot", before),
      field("After snapshot", after),
      compare,
    );
    form.onsubmit = (event) => {
      event.preventDefault();
      run(async () => {
        const diff = await write<{ diff_id: string }>("/diffs", {
          namespace: scope,
          before_id: before.value,
          after_id: after.value,
        });
        await refresh();
        showCapture(await policy<Capture>(`/diffs/${diff.diff_id}`));
        notice("Snapshot comparison ready.");
      }, compare);
    };
    wrap.append(group("Compare snapshots", form));
  }
  wrap.append(
    group(
      "Recorded changes",
      actionList(
        section.diffs.map((diff) => {
          const open = button(
            `${diff.sample_id ? sampleLabel(diff.sample_id) : diff.source_id} · ${title(diff.classification)}`,
            () =>
              run(async () => {
                showCapture(await policy<Capture>(`/diffs/${diff.diff_id}`));
                notice("");
              }, open),
          );
          return open;
        }),
        "No recorded changes in this scope.",
      ),
    ),
  );
  const proposals = group(
    "Proposals",
    actionList(
      section.proposals.map((proposal) => {
        const state = proposal.published
          ? "Published"
          : proposal.validation
            ? `Validation ${proposal.validation}`
            : proposal.decision
              ? title(proposal.decision)
              : "Pending review";
        const open = button(
          `${proposal.kind === "bootstrap" ? "Initial publication" : proposal.kind === "coverage_addition" ? "Incremental coverage" : proposal.draft?.sample_id ? sampleLabel(proposal.draft.sample_id) : proposal.draft?.source_id} · ${state}`,
          () =>
            run(async () => {
              await openProposal(proposal.proposal_id);
              notice("");
            }, open),
        );
        return open;
      }),
      "No proposals in this scope.",
    ),
  );
  proposals.open = true;
  wrap.append(proposals);
  return wrap;
}

function historyList(section: Section) {
  const list = node("div", undefined, "policy-stack");
  list.append(
    node("p", scopeLabel(section.namespace), "hint"),
    facts([
      ["Active release", section.active?.id ?? "No active rule version"],
      ["Release hash", section.active?.hash],
    ]),
  );
  for (const record of section.releases) {
    const item = node("article", undefined, "policy-item");
    item.append(
      facts([
        ["Release", record.release_id],
        ["Published", record.active_at],
        ["Release hash", record.release_hash],
      ]),
    );
    if (record.release_id !== section.active?.id) {
      const why = input("", true);
      why.maxLength = 600;
      const form = node("form", undefined, "policy-stack");
      const restore = node(
        "button",
        "Restore this version",
        "button secondary",
      );
      form.append(field("Restore reason", why), restore);
      form.onsubmit = (event) => {
        event.preventDefault();
        void confirm(
          "Restore rule version?",
          `Restore ${record.release_id} within ${scopeLabel(section.namespace)}.`,
          "Restore",
        ).then((accepted) => {
          if (!accepted) return;
          run(async () => {
            await write(
              "/restore",
              {
                namespace: section.namespace,
                release_id: record.release_id,
                expected_generation: identity(section),
                reason: why.value,
              },
              operation(
                `restore-${section.namespace}-${identity(section)}-${record.release_id}`,
              ),
            );
            await refresh();
            notice("Rule version restored.");
          }, restore);
        });
      };
      item.append(form);
    }
    list.append(item);
  }
  if (section.restores.length) {
    const actions = node("ul");
    for (const item of section.restores)
      actions.append(
        node("li", `Restored ${item.release_id} · ${item.active_at}`),
      );
    list.append(group("Restoration history", actions));
  }
  return list;
}
function renderLists() {
  const section = workspace?.sections.find(
    ({ namespace }) => namespace === scope,
  );
  if (!section) return;
  byId("review-list").replaceChildren(reviewList(section));
  byId("release-list").replaceChildren(historyList(section));
}
async function refresh() {
  const [state, coverage, repairs] = await Promise.all([
    policy<PolicyState>("/state"),
    policy<CoverageCatalogue>("/coverage"),
    policy<SourceRepairQueue>("/source-repairs"),
  ]);
  workspace = state;
  const sourceActions = {
    run,
    write,
    refresh,
    open: showCapture,
    proposal: openProposal,
    notify: notice,
  };
  byId("source-list").replaceChildren(sourceList(workspace, sourceActions));
  const registration = newSourceForm(coverage, sourceActions);
  byId("additional-source").replaceChildren(registration.panel);
  byId("repair-list").replaceChildren(
    repairList(repairs, registration.prepareRepair),
  );
  const incremental = coverageForm(coverage, workspace, sourceActions);
  byId("coverage-review").replaceChildren(
    ...(incremental ? [incremental] : []),
  );
  const bootstrap = initialReview(workspace, sourceActions);
  byId("initial-review").replaceChildren(...(bootstrap ? [bootstrap] : []));
  renderLists();
  byId("sign-in").hidden = true;
  byId("reviewer").hidden = false;
}

async function openFromUrl() {
  const query = new URLSearchParams(location.search);
  const proposal = query.get("proposal"),
    diff = query.get("diff"),
    snapshot = query.get("snapshot");
  if (proposal && /^p-[a-z0-9-]+$/.test(proposal)) await openProposal(proposal);
  else if (diff && /^d-[a-z0-9-]+$/.test(diff))
    showCapture(await policy<Capture>(`/diffs/${diff}`));
  else if (snapshot && /^s-[a-z0-9-]+$/.test(snapshot))
    showSnapshot(await policy<Snapshot>(`/snapshots/${snapshot}`));
}
byId<HTMLSelectElement>("namespace").onchange = (event) => {
  selectScope(
    (event.currentTarget as HTMLSelectElement).value as RuleNamespace,
  );
  content.replaceChildren();
  history.replaceState(null, "", location.pathname + "#changes");
};
byId<HTMLFormElement>("login").onsubmit = (event) => {
  event.preventDefault();
  const passphrase = byId<HTMLInputElement>("password");
  const password = passphrase.value;
  passphrase.value = "";
  run(async () => {
    reviewer = await policyAction<Reviewer>("/login", { password });
    await refresh();
    await openFromUrl();
    notice("");
  });
};
byId("logout").onclick = () =>
  run(async () => {
    await write("/logout", {});
    signedOut();
    notice("Signed out.");
    byId("password").focus();
  });
function exportView(selection: Selection) {
  const form = node("form", undefined, "policy-stack");
  const checkboxes = (
    label: string,
    records: Array<[string, string]>,
    name: string,
  ) => {
    const choices = node("fieldset");
    choices.append(node("legend", label));
    if (!records.length)
      choices.append(node("p", "No records available.", "muted"));
    for (const [id, description] of records) {
      const box = input(id, false, "checkbox");
      box.name = name;
      const row = node("label", undefined, "policy-checkbox");
      row.append(box, node("span", description));
      choices.append(row);
    }
    form.append(choices);
  };
  checkboxes(
    "Anonymous user tasks",
    selection.tasks.map((item) => [
      item.id,
      `${item.id} · ${item.started_at} · ${title(item.status)}`,
    ]),
    "task_ids",
  );
  checkboxes(
    "Policy proposals",
    selection.proposals.map((item) => [
      item.id,
      `${item.id} · ${scopeLabel(item.namespace)}${item.sample_id ? " · " + sampleLabel(item.sample_id) : ""}`,
    ]),
    "proposal_ids",
  );
  if (selection.tasks.length || selection.proposals.length) {
    const download = node("button", "Download selected JSON", "button primary");
    const save = node("a", "Save generated JSON file", "button secondary");
    save.hidden = true;
    save.download = "huarun-research-export.json";
    download.disabled = true;
    form.append(
      node(
        "p",
        `Select at least one record and up to ${selection.max_selection} in each group.`,
        "hint",
      ),
      download,
      save,
    );
    form.onchange = () => {
      download.disabled = !form.querySelector("input:checked");
      save.hidden = true;
      revokeDownload();
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      const values = new FormData(form);
      run(async () => {
        const data = await write("/experiment/export", {
          task_ids: values.getAll("task_ids"),
          proposal_ids: values.getAll("proposal_ids"),
        });
        revokeDownload();
        downloadUrl = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
        save.href = downloadUrl;
        save.hidden = false;
        save.click();
        notice(
          "Export ready. Use Save generated JSON file if it did not download automatically.",
        );
      }, download);
    };
  }
  return form;
}
byId("load-research").onclick = (event) =>
  run(async () => {
    revokeDownload();
    byId("research-form").replaceChildren(
      exportView(await policy<Selection>("/experiment/selection")),
    );
    notice("");
  }, event.currentTarget as HTMLElement);

run(async () => {
  try {
    reviewer = await policy<Reviewer>("/me");
    await refresh();
    await openFromUrl();
    notice("");
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) {
      signedOut();
      notice("");
    } else {
      signedOut();
      throw error;
    }
  }
});
