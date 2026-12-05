import { createHash } from "node:crypto";
import type {
  SourceRepairQueue,
  SourceRepairTask,
} from "../../shared/source-repair-queue.js";
import quarantine from "../../shared/source-quarantine.json" with { type: "json" };
import { listBaselinePathways } from "../adapters/module-adapters.js";
import { primarySource } from "../rules/primary-source.js";

type Observation = {
  url: string;
  final_url: string;
  observed_at: string;
  http_status: number;
  pathway_ids: string[];
};

const catalogue = new Map(
  listBaselinePathways({ modules: ["main", "student", "hk"] }).map(
    (item) => [item.pathway_id as string, item] as const,
  ),
);

function documentUrl(address: string) {
  const url = new URL(address);
  url.hash = "";
  return url.href;
}

// This is a projection of recorded observations. Reading a task makes no
// request to the issuer and cannot change evidence or release state.
export function sourceRepairQueue(
  observations: readonly Observation[] = quarantine,
): SourceRepairQueue {
  const documents = new Map<string, SourceRepairTask>();
  for (const {
    url,
    final_url,
    observed_at,
    http_status,
    pathway_ids,
  } of observations) {
    if (http_status !== 404) continue;
    const key = documentUrl(url);
    const task: SourceRepairTask = documents.get(key) ?? {
      task_id:
        "sr-" + createHash("sha256").update(key).digest("hex").slice(0, 20),
      status: "pending",
      url,
      final_url,
      observed_at,
      http_status,
      pathways: [],
    };
    if (Date.parse(observed_at) > Date.parse(task.observed_at)) {
      task.observed_at = observed_at;
      task.final_url = final_url;
    }
    for (const id of pathway_ids) {
      if (task.pathways.some((item) => item.pathway_id === id)) continue;
      const path = catalogue.get(id);
      if (!path) throw new Error("UNKNOWN_SOURCE_REPAIR_PATHWAY");
      task.pathways.push({
        pathway_id: id,
        title: path.title,
        destination: path.destination_label,
        candidate: primarySource(path),
      });
    }
    documents.set(key, task);
  }
  return { namespace: "genuine", tasks: [...documents.values()] };
}
