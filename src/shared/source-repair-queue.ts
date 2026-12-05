export type SourceRepairPathway = {
  pathway_id: string;
  title: string;
  destination: string;
  candidate: { url: string; label: string } | null;
};

export type SourceRepairTask = {
  task_id: string;
  status: "pending";
  url: string;
  final_url: string;
  observed_at: string;
  http_status: 404;
  pathways: SourceRepairPathway[];
};

export type SourceRepairQueue = {
  namespace: "genuine";
  tasks: SourceRepairTask[];
};
