import type { Request } from "@forge/resolver";
import { countIssues } from "../clients/jira";
import { runCountQuery } from "../services/query";
import type { RunQueryRequest } from "../types/query";
import { getProjectContext } from "../utils/context";

/** Run a Count query in the current Jira project as the viewing user. */
export const runQuery = async (req: Request) => {
  const payload: unknown = req.payload;

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("metric" in payload) ||
    payload.metric !== "count" ||
    !("jql" in payload) ||
    typeof payload.jql !== "string"
  ) {
    throw new Error("runQuery requires a Count metric and a JQL filter string.");
  }

  const { projectId } = getProjectContext(req);
  const { jql } = payload as RunQueryRequest;

  // Do not catch Forge authorization errors: asUser needs them to reach Forge.
  return runCountQuery(projectId, jql, countIssues);
};
