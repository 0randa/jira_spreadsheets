import type { Request } from "@forge/resolver";
import { countIssues, listFields, searchIssuePage } from "../clients/jira";
import { isMetric, runMetricQuery } from "../services/query";
import type { RunQueryRequest, RunQueryResponse } from "../../shared/api";
import { getProjectContext } from "../utils/context";

/** Run a Count, Story Points or Time Spent query in the current project. */
export const runQuery = async (req: Request): Promise<RunQueryResponse> => {
  const payload: unknown = req.payload;

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("metric" in payload) ||
    !isMetric(payload.metric) ||
    !("jql" in payload) ||
    typeof payload.jql !== "string"
  ) {
    throw new Error(
      "runQuery requires a metric (count, storyPoints or timeSpent) " +
        "and a JQL filter string.",
    );
  }

  const { projectId } = getProjectContext(req);
  const { metric, jql } = payload as RunQueryRequest;

  // Do not catch Forge authorization errors: asUser needs them to reach Forge.
  return runMetricQuery(projectId, metric, jql, {
    countIssues,
    searchPage: searchIssuePage,
    listFields,
  });
};
