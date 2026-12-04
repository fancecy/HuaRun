export const maxClientMonotonicMs = 86_400_000;

export type ExperimentTarget = "recommendations" | "comparison";
export type ExperimentActivity = { client_monotonic_ms?: number } & (
  | {
      event_type: "recommendations_shown";
      run_id: string;
      pathway_ids: string[];
    }
  | { event_type: "comparison_shown"; run_id: string }
  | { event_type: "task_completed"; target: ExperimentTarget; run_id: string }
);

export type ExperimentAcknowledgement = {
  task_id: string;
  completed_at: string | null;
};
