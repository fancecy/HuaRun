import type { SourceRepairPathway } from "../shared/source-repair-queue.js";
import {
  policy,
  type CoverageCatalogue,
  type EvidenceLocator,
  type PolicyState,
  type Rule,
  type Snapshot,
} from "./policy-api.js";
import {
  maltaOfferContract,
  maltaOfferSourceLocator,
  maltaPathwayId,
} from "../shared/malta-offer.js";
import type { Actions } from "./policy-captures.js";
import {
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

type Pathway = CoverageCatalogue["pathways"][number];
const options = (paths: Pathway[]): [string, string][] =>
  paths.map((row) => [row.pathway_id, `${row.title} · ${row.pathway_id}`]);

export function newSourceForm(catalogue: CoverageCatalogue, actions: Actions) {
  const form = node("form", undefined, "policy-stack");
  const id = input("", true);
  id.pattern = "[a-z0-9][a-z0-9\\-]{2,62}";
  const name = input("", true);
  const publisher = input("", true);
  const url = input("", true, "url");
  const authority = menu([
    ["government", "Government"],
    ["program_organizer", "Program organizer"],
  ]);
  const jurisdiction = input("", true);
  const applicability = input("", true);
  const pathway = menu(options(catalogue.pathways), "Select a pathway");
  pathway.required = true;
  const rules = node("fieldset");
  const submit = node("button", "Register additional source", "button primary");
  const selectedRules: HTMLInputElement[] = [];
  let sourceDefaults = { jurisdiction: "", applicability: "" };
  const updateRules = () => {
    rules.replaceChildren(node("legend", "Exact rule mappings"));
    selectedRules.length = 0;
    const row = catalogue.pathways.find(
      ({ pathway_id }) => pathway_id === pathway.value,
    );
    for (const rule of row?.rules ?? []) {
      const checkbox = input(rule.rule_id, false, "checkbox");
      selectedRules.push(checkbox);
      const label = node("label", undefined, "policy-checkbox");
      label.append(checkbox, node("span", rule.rule_id));
      rules.append(label);
    }
    const defaults =
      row?.pathway_id === "hk:asmtp"
        ? { jurisdiction: "HK", applicability: "mainland_chinese_residents" }
        : row?.pathway_id === maltaPathwayId
          ? { jurisdiction: "MT", applicability: maltaOfferSourceLocator }
          : row?.release_contracts.length
            ? { jurisdiction: row.destination, applicability: "all_applicants" }
            : { jurisdiction: "", applicability: "" };
    if (jurisdiction.value === sourceDefaults.jurisdiction)
      jurisdiction.value = defaults.jurisdiction;
    if (applicability.value === sourceDefaults.applicability)
      applicability.value = defaults.applicability;
    sourceDefaults = defaults;
    if (row && !selectedRules.length) {
      rules.append(
        node(
          "p",
          "This pathway has no executable conditions. Its source can support catalogue review.",
        ),
      );
    }
  };
  pathway.onchange = updateRules;
  updateRules();
  form.append(
    field("Source ID", id),
    field("Source title", name),
    field("Publisher", publisher),
    field("Exact HTTPS URL", url),
    field("Authority type", authority),
    field("Jurisdiction", jurisdiction),
    field("Applicant or program scope", applicability),
    field("Mapped pathway", pathway),
    rules,
    submit,
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    actions.run(async () => {
      if (
        selectedRules.length &&
        !selectedRules.some(({ checked }) => checked)
      ) {
        actions.notify("Select at least one exact rule from this pathway.");
        return;
      }
      await actions.write("/sources/register", {
        source_id: id.value,
        title: name.value,
        publisher: publisher.value,
        url: url.value,
        scope: {
          authority: authority.value,
          jurisdiction: jurisdiction.value,
          applicability: applicability.value,
        },
        pathway_ids: [pathway.value],
        rule_ids: selectedRules
          .filter(({ checked }) => checked)
          .map(({ value }) => value),
      });
      await actions.refresh();
      actions.notify(
        "Source registered. Capture or import its original text before preparing a proposal.",
      );
    }, submit);
  };
  const panel = group("Register an additional source", form);
  let edited = false;
  for (const event of ["input", "change"])
    form.addEventListener(event, () => {
      edited = true;
    });
  return {
    panel,
    prepareRepair(path: SourceRepairPathway) {
      panel.open = true;
      if (edited) {
        actions.notify("Your existing registration draft was kept.");
      } else {
        pathway.value = path.pathway_id;
        updateRules();
        url.value = path.candidate?.url ?? "";
        actions.notify(
          "Check the source and choose exact mappings. No evidence has been registered.",
        );
      }
      id.focus();
    },
  };
}

function evidenceEditor(rule: Rule, state: PolicyState, actions: Actions) {
  const sourceIds = new Set(
    state.sources
      .filter((source) => source.registration?.rule_ids.includes(rule.rule_id))
      .map((source) => source.source_id),
  );
  const snapshots =
    state.sections.find(({ namespace }) => namespace === "genuine")
      ?.snapshots ?? [];
  const snapshot = menu(
    snapshots
      .filter(({ source_id }) => sourceIds.has(source_id))
      .map(({ snapshot_id, source_id, kind, retrieved_at }) => [
        snapshot_id,
        `${source_id} · ${title(kind)} · ${retrieved_at}`,
      ]),
    "Select a snapshot",
  );
  const paragraph = menu([], "Select a paragraph");
  const excerpt = node("textarea");
  excerpt.rows = 3;
  excerpt.maxLength = 1000;
  const original = node("pre", "", "policy-copy");
  let captured: Snapshot | undefined;
  snapshot.onchange = () => {
    paragraph.replaceChildren(new Option("Select a paragraph", ""));
    excerpt.value = "";
    original.textContent = "";
    captured = undefined;
    const id = snapshot.value;
    if (!id) return;
    void policy<Snapshot>(`/snapshots/${id}`)
      .then((stored) => {
        if (snapshot.value !== id) return;
        captured = stored;
        for (const item of stored.paragraphs)
          paragraph.add(
            new Option(
              `${item.id} · ${item.text.trim().slice(0, 100)}`,
              item.id,
            ),
          );
        original.lang = stored.language;
      })
      .catch((error: unknown) => actions.notify(statusMessage(error)));
  };
  paragraph.onchange = () => {
    const passage =
      captured?.paragraphs.find(({ id }) => id === paragraph.value)?.text ?? "";
    original.textContent = passage;
    excerpt.value = passage.length <= excerpt.maxLength ? passage : "";
  };
  const control = node("fieldset", undefined, "policy-stack");
  control.append(
    node("legend", rule.rule_id),
    facts([
      ["Native type", title(rule.kind)],
      ["Profile fields", rule.fields.join(", ")],
      ["Native value", JSON.stringify(rule.native_value)],
      ["Unit", rule.unit],
    ]),
    field("Snapshot", snapshot),
    field("Paragraph", paragraph),
    original,
    field("Exact excerpt", excerpt),
  );
  return {
    control,
    read(): { rule_id: string; locators: EvidenceLocator[] } | null {
      if (!snapshot.value || !paragraph.value || !excerpt.value.trim())
        return null;
      return {
        rule_id: rule.rule_id,
        locators: [
          {
            snapshot_id: snapshot.value,
            paragraph_id: paragraph.value,
            excerpt: excerpt.value,
          },
        ],
      };
    },
  };
}

export function coverageForm(
  catalogue: CoverageCatalogue,
  state: PolicyState,
  actions: Actions,
) {
  if (!catalogue.can_propose) return null;
  const form = node("form", undefined, "policy-stack");
  const reviewable = catalogue.pathways.filter(
    ({ recommendable }) => !recommendable,
  );
  const pathway = menu(options(reviewable), "Select a catalogue pathway");
  const selected = new Map<
    string,
    () => {
      pathway_id: string;
      disposition: string;
      reason: string;
      bindings: NonNullable<
        ReturnType<ReturnType<typeof evidenceEditor>["read"]>
      >[];
    }
  >();
  const editors = node("div", undefined, "policy-stack");
  const addTarget = button("Add pathway to proposal", () => {
    const row = reviewable.find(
      ({ pathway_id }) => pathway_id === pathway.value,
    );
    if (!row || selected.has(row.pathway_id) || selected.size >= 5) {
      actions.notify("Choose one to five different catalogue pathways.");
      return;
    }
    const item = node("fieldset", undefined, "policy-stack");
    const disposition = menu([
      ["add", "Propose reviewed screening"],
      ["catalogue_only", "Keep catalogue-only"],
      ["requires_code_change", "Requires a rule model change"],
    ]);
    if (!row.release_contracts.length)
      disposition.value = "requires_code_change";
    const reason = node("textarea");
    reason.required = true;
    reason.maxLength = 600;
    reason.rows = 3;
    const bindings = row.rules.map((rule) =>
      evidenceEditor(rule, state, actions),
    );
    const remove = button(`Remove ${row.title}`, () => {
      selected.delete(row.pathway_id);
      item.remove();
      pathway.focus();
    });
    item.append(
      node("legend", row.title),
      facts([
        ["Pathway", row.pathway_id],
        ["Type", title(row.opportunity_kind)],
        ["Native evaluation", title(row.evaluation_state)],
        [
          "Supported reviewed scope",
          row.release_contracts.includes("asmtp_confirmed_hong_kong_offer")
            ? "Confirmed Hong Kong employment offer only; Mainland residency eligibility requires verification."
            : row.release_contracts.includes(maltaOfferContract)
              ? "Employer registered and operating in Malta, third-country worker scope, and separate self-reported Jobsplus registration."
              : row.release_contracts.length
                ? row.release_contracts.map(title).join(", ")
                : "No executable reviewed contract for this pathway",
        ],
      ]),
      field("Disposition", disposition),
      field("Reason and limitations", reason),
      ...bindings.map(({ control }) => control),
      remove,
    );
    selected.set(row.pathway_id, () => ({
      pathway_id: row.pathway_id,
      disposition: disposition.value,
      reason: reason.value,
      bindings: bindings.flatMap(({ read }) => {
        const binding = read();
        return binding ? [binding] : [];
      }),
    }));
    editors.append(item);
    disposition.focus();
  });
  const prepare = node("button", "Prepare coverage proposal", "button primary");
  form.append(
    facts([
      ["Parent rule version", catalogue.parent.release_id],
      ["Parent generation", catalogue.parent.generation],
      ["Baseline descriptors", catalogue.identity.descriptor_sha256],
    ]),
    field("Catalogue pathway", pathway),
    addTarget,
    editors,
    prepare,
  );
  let attempted: { payload: string; key: string } | undefined;
  form.onsubmit = (event) => {
    event.preventDefault();
    actions.run(async () => {
      if (!selected.size) {
        actions.notify("Select at least one catalogue pathway.");
        return;
      }
      const payload = {
        parent: catalogue.parent,
        targets: [...selected.values()].map((read) => read()),
      };
      const serialized = JSON.stringify(payload);
      if (attempted?.payload !== serialized)
        attempted = { payload: serialized, key: crypto.randomUUID() };
      const proposal = await actions.write<{ proposal_id: string }>(
        "/coverage/proposals",
        payload,
        attempted.key,
      );
      await actions.refresh();
      await actions.proposal(proposal.proposal_id);
      actions.notify("Coverage proposal saved for human review.");
    }, prepare);
  };
  return group("Prepare an incremental coverage review", form);
}
