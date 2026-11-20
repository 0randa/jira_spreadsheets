import type { Request } from "@forge/resolver";
import { metricJira } from "../clients/jira";
import { isMetric, runMetricQuery } from "../services/query";
import type { RunQueryRequest, RunQueryResponse } from "../../shared/api";
import { getProjectContext } from "../utils/context";
import { isObject } from "../utils/helper";

/**
 * Runs a Count, Story Points or Time Spent query in the current project.
 *
 * @param req the request forge passes in
 * @returns the number jira gave back for that metric
 * @throws if the payload is bad or jira rejects the jql
 */
export const runQuery = async (req: Request): Promise<RunQueryResponse> => {
  const payload: unknown = req.payload;

  if (
    !isObject(payload) ||
    !isMetric(payload.metric) ||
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
  return runMetricQuery(projectId, metric, jql, metricJira);
};
