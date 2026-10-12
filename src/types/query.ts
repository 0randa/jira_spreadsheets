export type RunQueryRequest = {
  metric: "count";
  jql: string;
};

export type RunQueryResponse = {
  metric: "count";
  value: number;
  approximate: true;
};
