import api, { NeedsAuthenticationError, route } from "@forge/api";
import type { Route } from "@forge/api";
import {
  bodyFromResponse,
  countFromResponse,
  pageFromResponse,
  type IssuePage,
  type JiraSearchBody,
} from "./jiraResponse";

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

/**
 * Checks if an error means the user still has to click "Allow access".
 * anything that catches jira errors (like refresh) must rethrow these,
 * otherwise forge never shows the consent prompt
 *
 * @param err whatever a jira call threw
 * @returns true if forge needs the user's consent first
 */
export const needsConsent = (err: unknown): boolean =>
  err instanceof NeedsAuthenticationError;

// same rules as countIssues: runs as the user, no try/catch
const requestJson = async (path: Route, body?: unknown): Promise<unknown> => {
  const res = await api.asUser().requestJira(path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  return bodyFromResponse(res.status, await res.json().catch(() => ({})));
};

// 5000 is the biggest page jira's search/jql allows (its docs say max 5000).
// jira only sends that many when you ask for id/key alone. we ask for a
// field, so jira sends smaller pages, and its docs don't say how small.
// asking for the max lets jira pick, we follow nextPageToken for the rest
const SEARCH_PAGE_SIZE = 5000;

/**
 * Gets one page of issues for a search, with only one field on each.
 * same rules as countIssues: runs as the user, no try/catch
 *
 * @param jql the project-scoped search
 * @param fieldId the field to read, e.g. "timespent"
 * @param nextPageToken the token from the page before, leave out for page 1
 * @returns one number per issue and the next token (null on the last page)
 * @throws jira's error msg, e.g. bad jql
 */
export const searchIssuePage = async (
  jql: string,
  fieldId: string,
  nextPageToken?: string,
): Promise<IssuePage> => {
  const body = await requestJson(route`/rest/api/3/search/jql`, {
    jql,
    fields: [fieldId],
    maxResults: SEARCH_PAGE_SIZE,
    ...(nextPageToken ? { nextPageToken } : {}),
  });
  return pageFromResponse(body as JiraSearchBody, fieldId);
};

export type JiraField = { id: string; name: string };

/**
 * Lists every field on the jira site, used to find the story points one.
 *
 * @returns each field's id and name
 * @throws jira's error msg
 */
export const listFields = async (): Promise<JiraField[]> =>
  (await requestJson(route`/rest/api/3/field`)) as JiraField[];

// the jira calls runMetricQuery needs, shared by runQuery and refreshSheet
export const metricJira = {
  countIssues,
  searchPage: searchIssuePage,
  listFields,
};

/**
 * The raw Jira lookups behind the filter's option lists.
 * services/filter.ts turns each reply into options
 */
export const filterLookups = {
  // every work type in the project, each with its statuses
  projectStatuses: (projectId: string) =>
    requestJson(route`/rest/api/3/project/${projectId}/statuses`),
  labels: () => requestJson(route`/rest/api/3/label?maxResults=1000`),
  priorities: () => requestJson(route`/rest/api/3/priority`),
  components: (projectId: string) =>
    requestJson(route`/rest/api/3/project/${projectId}/components`),
  versions: (projectId: string) =>
    requestJson(route`/rest/api/3/project/${projectId}/versions`),
  assignableUsers: (projectKey: string, query: string) =>
    requestJson(
      route`/rest/api/3/user/assignable/search?project=${projectKey}&query=${query}&maxResults=50`,
    ),
  searchIssues: (jql: string) =>
    requestJson(route`/rest/api/3/search/jql`, {
      jql,
      maxResults: 50,
      fields: ["summary"],
    }),
};
