import type {
  Capture,
  EvidenceLocator,
  PolicyState,
  Snapshot,
  Source,
} from "./policy-api.js";
import { policy } from "./policy-api.js";
import {
  button,
  facts,
  field,
  group,
  input,
  link,
  menu,
  node,
  statusMessage,
  title,
} from "./policy-ui.js";

export type Actions = {
  run: (work: () => Promise<void>, trigger?: HTMLElement) => void;
  write: <T>(path: string, value: unknown, key?: string) => Promise<T>;
  refresh: () => Promise<void>;
  open: (capture: Capture) => void;
  proposal: (id: string) => Promise<void>;
  notify: (message: string) => void;
};

export function snapshotInfo(snapshot: Snapshot) {
  const panel = node("div", undefined, "policy-stack");
  panel.append(
    facts([
      ["Snapshot", snapshot.snapshot_id],
      ["Provenance", title(snapshot.kind)],
      ["Publisher", snapshot.publisher],
      ["Registration SHA-256", snapshot.registration_sha256],
      ["Language", snapshot.language],
      ["Retrieved", snapshot.retrieved_at],
      ["Published", snapshot.published_at],
      ["Effective", snapshot.effective_on],
      ["Historical as of", snapshot.historical_as_of],
      ["Content SHA-256", snapshot.text_sha256],
    ]),
  );
  const url = URL.parse(snapshot.url);
  if (url?.protocol === "https:")
    panel.append(link("Open recorded source", url.href, true));
  const content = node("pre", snapshot.text, "policy-copy");
  content.lang = snapshot.language;
  panel.append(group("Original source text", content));
  return panel;
}

export function captureView(capture: Capture) {
  const wrap = node("div", undefined, "policy-stack");
  wrap.append(
    facts([
      [
        "Scope",
        capture.diff.namespace === "demo"
          ? "Synthetic course scenario"
          : "Genuine policy",
      ],
      ["Change", title(capture.diff.classification)],
      ["Before", capture.diff.before_hash],
      ["After", capture.diff.after_hash],
    ]),
  );
  if (capture.before)
    wrap.append(group("Before snapshot", snapshotInfo(capture.before)));
  wrap.append(group("After snapshot", snapshotInfo(capture.after)));
  for (const hunk of capture.diff.hunks) {
    const row = node("div", undefined, "policy-diff");
    const left = node("div"),
      right = node("div");
    left.append(
      node("h4", "Before"),
      node("pre", hunk.before || "No previous passage", "policy-copy"),
    );
    right.append(
      node("h4", "After"),
      node("pre", hunk.after || "Passage removed", "policy-copy"),
    );
    row.append(left, right);
    if (hunk.deleted_words.length || hunk.added_words.length)
      row.append(
        facts([
          ["Removed words", hunk.deleted_words.join(" ") || "None"],
          ["Added words", hunk.added_words.join(" ") || "None"],
        ]),
      );
    wrap.append(row);
  }
  return wrap;
}

function sourceRegistration(source: Source, actions: Actions) {
  const form = node("form", undefined, "policy-stack");
  const url = input(source.registration?.url ?? source.url, true, "url");
  form.append(field("Official URL", url));
  const selectors: HTMLInputElement[] = [];
  for (const mapping of source.mappings) {
    const fields = node("fieldset");
    fields.append(node("legend", mapping.pathway_id));
    for (const rule of mapping.rules) {
      const checkbox = input(rule.rule_id, false, "checkbox");
      checkbox.checked =
        source.registration?.rule_ids.includes(rule.rule_id) ?? true;
      selectors.push(checkbox);
      const label = node("label", undefined, "policy-checkbox");
      label.append(checkbox, node("span", rule.rule_id));
      fields.append(label);
    }
    form.append(fields);
  }
  const save = node("button", "Save registration", "button primary");
  form.append(save);
  form.onsubmit = (event) => {
    event.preventDefault();
    actions.run(async () => {
      await actions.write(
        source.scope
          ? "/sources/register"
          : `/sources/${source.source_id}/register`,
        {
          url: url.value,
          rule_ids: selectors
            .filter(({ checked }) => checked)
            .map(({ value }) => value),
          ...(source.scope
            ? {
                source_id: source.source_id,
                title: source.title,
                publisher: source.publisher,
                scope: source.scope,
                pathway_ids: source.mappings.map(
                  ({ pathway_id }) => pathway_id,
                ),
              }
            : {}),
        },
      );
      await actions.refresh();
      actions.notify("Registration saved.");
    }, save);
  };
  return form;
}

function sourceImport(source: Source, actions: Actions) {
  const form = node("form", undefined, "policy-stack");
  const kind = menu([
    ["real_current", "Current official source"],
    ["historical", "Historical official source"],
  ]);
  const url = input(source.registration!.url, true, "url");
  const language = input("en", true);
  const locator = input("", true);
  const content = node("textarea");
  content.required = true;
  content.rows = 7;
  content.maxLength = 100_000;
  locator.maxLength = 240;
  const found = input("", false, "date");
  const published = input();
  published.placeholder = "YYYY-MM-DDTHH:mm:ssZ";
  const effective = input("", false, "date");
  const historical = input("", false, "date");
  const hash = input();
  hash.pattern = "[a-fA-F0-9]{64}";
  form.append(
    field("Evidence type", kind),
    field("Official URL", url),
    field("Language code", language),
    field("Original document or section locator", locator),
    field("Exact source text", content),
  );
  const dates = node("div", undefined, "policy-stack");
  dates.append(
    field("Date printed on source", found),
    field("Published timestamp in UTC", published),
    field("Effective date", effective),
    field("Historical as-of date", historical),
    field("Original artifact SHA-256", hash),
  );
  form.append(group("Dates and original artifact hash", dates));
  const submit = node("button", "Import snapshot", "button primary");
  form.append(submit);
  form.onsubmit = (event) => {
    event.preventDefault();
    actions.run(async () => {
      const saved = await actions.write<{ diff: Capture["diff"] }>(
        `/sources/${source.source_id}/import`,
        {
          kind: kind.value,
          text: content.value,
          url: url.value,
          language: language.value,
          source_locator: locator.value,
          upstream_date: found.value || null,
          published_at: published.value || null,
          effective_on: effective.value || null,
          historical_as_of: historical.value || null,
          artifact_sha256: hash.value.toLowerCase() || null,
        },
      );
      await actions.refresh();
      actions.open(await policy<Capture>(`/diffs/${saved.diff.diff_id}`));
      actions.notify(
        "Snapshot imported with its original text and supplied dates.",
      );
    }, submit);
  };
  return form;
}

export function sourceList(state: PolicyState, actions: Actions) {
  const wrap = node("div", undefined, "policy-stack");
  for (const source of state.sources) {
    const row = node("article", undefined, "policy-item");
    const heading = node("div", undefined, "policy-item-heading");
    heading.append(
      node("h3", source.title),
      node("span", title(source.state), "status-label"),
    );
    row.append(
      heading,
      node("p", `${source.destination} · ${source.publisher}`, "muted"),
    );
    const url = URL.parse(source.url);
    if (url?.protocol === "https:")
      row.append(
        link(
          source.scope?.authority === "program_organizer"
            ? "Organizer source"
            : "Official source",
          url.href,
          true,
        ),
      );
    if (source.scope)
      row.append(
        facts([
          ["Authority", title(source.scope.authority)],
          ["Jurisdiction", source.scope.jurisdiction],
          ["Applicability", title(source.scope.applicability)],
        ]),
      );
    if (source.last_attempt)
      row.append(
        node(
          "p",
          `Last capture: ${title(source.last_attempt.status)} · ${source.last_attempt.attempted_at}`,
          "muted",
        ),
      );
    row.append(
      group(
        source.registration ? "Edit registration" : "Register source",
        sourceRegistration(source, actions),
      ),
    );
    if (source.registration) {
      const controls = node("div", undefined, "policy-actions");
      const check = button("Check source", () =>
        actions.run(async () => {
          const response = await actions.write<
            Array<{ attempt?: { status: string }; diff?: Capture["diff"] }>
          >("/check", { source_ids: [source.source_id] });
          const item = response[0];
          await actions.refresh();
          if (item?.diff)
            actions.open(await policy<Capture>(`/diffs/${item.diff.diff_id}`));
          actions.notify(
            item?.attempt?.status === "needs_manual"
              ? "Automated capture could not read this source. Import its exact text with a document locator."
              : "Source check finished. See the latest capture and stored changes.",
          );
        }, check),
      );
      controls.append(check);
      row.append(
        controls,
        group("Import original text", sourceImport(source, actions)),
      );
    }
    wrap.append(row);
  }
  return wrap;
}

export function initialReview(state: PolicyState, actions: Actions) {
  const genuine = state.sections.find(
    ({ namespace }) => namespace === "genuine",
  )!;
  if (genuine.active) return null;
  const mappings = state.sources.flatMap((source) =>
    source.mappings
      .filter((mapping) =>
        mapping.rules.every(({ rule_id }) =>
          source.registration?.rule_ids.includes(rule_id),
        ),
      )
      .map((mapping) => ({ ...mapping, source })),
  );
  const form = node("form", undefined, "policy-stack");
  form.append(
    node(
      "p",
      "Choose two or more pathways across two destinations. Bind every modeled rule to an exact citation in a registered source. Read the underlying policy before approving.",
    ),
    node(
      "p",
      "For Singapore, current student status alone does not establish a recognized institution, full-time study, residence, or citizenship. For Hong Kong Category A, select evidence for at least HKD 2.5 million in taxable employment or business income in the year immediately before applying. Personal investment income and savings do not establish this income. Verify other admission evidence separately. For Sweden, bind the applicant-and-employer signature requirement for employment in Sweden. Passport, employment terms, salary, insurance and occupation-specific exceptions still need verification.",
      "hint",
    ),
  );
  const paths = node("fieldset");
  paths.append(node("legend", "Pathways"));
  const editors = node("div", undefined, "policy-stack");
  const selected = new Map<
    string,
    () => { rule_id: string; locators: EvidenceLocator[] }[]
  >();

  for (const mapping of mappings) {
    const { pathway_id, rules, source } = mapping;
    const available = genuine.snapshots.filter(
      ({ source_id }) => source_id === source.source_id,
    );
    const checkbox = input(pathway_id, false, "checkbox");
    checkbox.disabled = !available.length;
    const label = node("label", undefined, "policy-checkbox");
    label.append(
      checkbox,
      node(
        "span",
        `${source.destination} · ${pathway_id}${available.length ? "" : " · capture evidence first"}`,
      ),
    );
    paths.append(label);
    checkbox.onchange = () => {
      if (!checkbox.checked) {
        editors.querySelectorAll("fieldset").forEach((item) => {
          if (item.dataset.pathway === pathway_id) item.remove();
        });
        selected.delete(pathway_id);
        return;
      }
      const fields = node("fieldset", undefined, "policy-stack");
      fields.dataset.pathway = pathway_id;
      fields.append(node("legend", pathway_id));
      const bindings = rules.map(({ rule_id }) => {
        const controls = node("fieldset", undefined, "policy-stack");
        const snapshot = menu(
          available.map((item) => [
            item.snapshot_id,
            `${title(item.kind)} · ${item.retrieved_at} · ${item.snapshot_id}`,
          ]),
          "Select a snapshot",
        );
        snapshot.required = true;
        const paragraph = menu([], "Select a paragraph");
        paragraph.required = true;
        const copied = node("textarea");
        copied.rows = 3;
        copied.required = true;
        copied.maxLength = 1000;
        const original = node("pre", "", "policy-copy");
        let captured: Snapshot | undefined;
        controls.append(
          node("legend", rule_id),
          field("Snapshot", snapshot),
          field("Paragraph", paragraph),
          original,
          field("Exact excerpt", copied),
        );
        snapshot.onchange = async () => {
          paragraph.replaceChildren(new Option("Select a paragraph", ""));
          copied.value = "";
          original.textContent = "";
          const id = snapshot.value;
          if (!id) return;
          try {
            const response = await policy<Snapshot>(`/snapshots/${id}`);
            if (id !== snapshot.value) return;
            captured = response;
            for (const item of response.paragraphs)
              paragraph.add(
                new Option(
                  `${item.id} · ${item.text.trim().slice(0, 100)}`,
                  item.id,
                ),
              );
          } catch (error) {
            actions.notify(statusMessage(error));
          }
        };
        paragraph.onchange = () => {
          const passage = captured?.paragraphs.find(
            ({ id }) => id === paragraph.value,
          );
          original.textContent = passage?.text ?? "";
          copied.value =
            passage && passage.text.length <= copied.maxLength
              ? passage.text
              : "";
        };
        fields.append(controls);
        return () => ({
          rule_id,
          locators: [
            {
              snapshot_id: snapshot.value,
              paragraph_id: paragraph.value,
              excerpt: copied.value,
            },
          ],
        });
      });
      editors.append(fields);
      selected.set(pathway_id, () => bindings.map((read) => read()));
    };
  }
  if (!mappings.length)
    form.append(
      node(
        "p",
        "Register all modeled rule IDs for at least two destinations before preparing an initial publication.",
        "muted",
      ),
    );
  else {
    form.append(paths, editors);
    const prepare = node("button", "Prepare initial review", "button primary");
    form.append(prepare);
    form.onsubmit = (event) => {
      event.preventDefault();
      actions.run(async () => {
        if (selected.size < 2) {
          actions.notify(
            "Choose at least two pathways across two destinations.",
          );
          return;
        }
        const proposal = await actions.write<{ proposal_id: string }>(
          "/bootstrap",
          {
            pathway_ids: [...selected.keys()],
            bindings: [...selected.values()].flatMap((read) => read()),
          },
        );
        await actions.refresh();
        await actions.proposal(proposal.proposal_id);
        actions.notify(
          "Initial proposal saved. Review the bindings before you decide.",
        );
      }, prepare);
    };
  }
  return group("Prepare first genuine publication", form);
}
