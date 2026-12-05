import type {
  SourceRepairQueue,
  SourceRepairPathway,
} from "../shared/source-repair-queue.js";
import { button, facts, group, link, node } from "./policy-ui.js";

function pathwayName(path: SourceRepairPathway) {
  return path.destination + " · " + path.title;
}

export function repairList(
  queue: SourceRepairQueue,
  prepare: (path: SourceRepairPathway) => void,
) {
  if (!queue.tasks.length)
    return node("p", "No pending source repairs.", "muted");

  const list = node("div", undefined, "repair-list");
  const affected = new Set<string>();
  for (const task of queue.tasks) {
    const body = node("div", undefined, "policy-stack");
    const observation: [string, string][] = [
      ["Original URL", task.url],
      ["Result", "HTTP " + task.http_status],
      ["Checked (UTC)", task.observed_at],
    ];
    if (task.final_url !== task.url)
      observation.push(["Final URL", task.final_url]);
    body.append(facts(observation));
    for (const path of task.pathways) {
      affected.add(path.pathway_id);
      const affectedPath = node("div", undefined, "repair-path");
      affectedPath.dataset.pathwayId = path.pathway_id;
      affectedPath.append(
        node("strong", pathwayName(path)),
        node("span", path.pathway_id, "hint"),
      );
      if (path.candidate) {
        const { label, url } = path.candidate;
        const candidate = link(
          `Candidate · ${label} · ${new URL(url).hostname}`,
          url,
          true,
        );
        candidate.title = url;
        affectedPath.append(candidate);
      }
      affectedPath.append(
        node(
          "p",
          path.candidate
            ? "Check the candidate against the affected pathway and exact conditions before registering evidence."
            : "Find a source from the issuer that covers this pathway and its conditions.",
        ),
        button("Prepare registration", () => prepare(path)),
      );
      body.append(affectedPath);
    }
    const about = task.pathways[0]
      ? pathwayName(task.pathways[0])
      : new URL(task.url).hostname;
    const more =
      task.pathways.length > 1 ? ` (+${task.pathways.length - 1} more)` : "";
    const detail = group(about + more, body);
    detail.dataset.repairId = task.task_id;
    list.append(detail);
  }
  const paths = affected.size === 1 ? "1 pathway" : `${affected.size} pathways`;
  return group(`Pending repairs (${queue.tasks.length}) · ${paths}`, list);
}
