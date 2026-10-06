import api, { route } from "@forge/api";
import { countFromResponse } from "../utils/jiraResponse";

/**
 * Counts how many Jira issues match the user's search.
 * runs as the user so they only see issues they have access to
 * dont wrap in try/catch, forge needs the error to show the "Allow access" prompt
 *
 * @param jql the jql search e.g. "project = 10000 AND status = Done"
 * @returns the number of issues that match, or throws jira's error msg
 */
export const countIssues = async (jql: string): Promise<number> => {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/search/approximate-count`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jql }),
    });

  const body = await res.json().catch(() => ({}));
  return countFromResponse(res.status, body);
};
