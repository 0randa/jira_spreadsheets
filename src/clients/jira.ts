import api, { NeedsAuthenticationError, route } from "@forge/api";
import type { Route } from "@forge/api";
import {
  bodyFromResponse,
  countFromResponse,
  parseCapacityIssue,
  pageFromResponse,
  type IssuePage,
  type JiraSearchBody,
} from "./jiraResponse";
import type { FromJiraRow, SprintOption } from "../../shared/api";
import type { CapacityIssue } from "../services/sprint";
import { isObject } from "../utils/helper";
export type JiraBoard = { id: number };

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

/**
 * Reads every page of a Jira Agile list.
 * fails rather than returning part of the list
 *
 * @param fetchPage fetches the page starting at startAt
 * @param parseItem checks each board or sprint on a page
 * @returns every item across all pages
 * @throws if a page is malformed or paging doesn't move forward
 */
const collectPages = async <T>(
  fetchPage: (startAt: number) => Promise<unknown>,
  parseItem: (value: unknown) => T,
): Promise<T[]> => {
  const results: T[] = [];
  let startAt = 0;
  while (true) {
    const page = await fetchPage(startAt);

    if (
      !isObject(page) ||
      !Array.isArray(page.values) ||
      page.startAt !== startAt ||
      typeof page.maxResults !== "number" ||
      !Number.isSafeInteger(page.maxResults) ||
      page.maxResults <= 0 ||
      typeof page.isLast !== "boolean"
    ) {
      throw new Error("Jira returned an invalid paginated response.");
    }

    results.push(...page.values.map(parseItem));

    if (page.isLast) return results;

    if (page.values.length === 0) {
      throw new Error("Jira pagination returned an empty non-final page.");
    }

    const nextStartAt = startAt + page.maxResults;

    if (!Number.isSafeInteger(nextStartAt) || nextStartAt <= startAt) {
      throw new Error("Jira pagination did not advance.");
    }

    startAt = nextStartAt;
  }
};

/**
 * Checks one board from Jira.
 *
 * @param value a board from the Agile API
 * @returns just the board id
 * @throws if the board is malformed
 */
const parseBoard = (value: unknown): JiraBoard => {
  if (
    !isObject(value) ||
    typeof value.id !== "number" ||
    !Number.isSafeInteger(value.id) ||
    value.id <= 0 ||
    typeof value.name !== "string"
  ) {
    throw new Error("Jira returned an invalid board.");
  }

  return { id: value.id };
};

/**
 * Checks one sprint from Jira.
 *
 * @param value a sprint from the Agile API
 * @returns the sprint's id, name and state
 * @throws if the sprint is malformed
 */
const parseSprint = (value: unknown): SprintOption => {
  if (
    !isObject(value) ||
    typeof value.id !== "number" ||
    !Number.isSafeInteger(value.id) ||
    value.id <= 0 ||
    typeof value.name !== "string" ||
    (
      value.state !== "future" &&
      value.state !== "active" &&
      value.state !== "closed"
    )
  ) {
    throw new Error("Jira returned an invalid sprint.");
  }

  return {
    id: value.id,
    name: value.name,
    state: value.state,
  };
};

/**
 * Lists the project's Scrum boards.
 *
 * @param projectId the project from Forge context
 * @returns every board the user can see
 * @throws if Jira fails or returns a bad page
 */
export const listProjectBoards = async (
  projectId: string,
): Promise<JiraBoard[]> => {
  return collectPages(
    (startAt) =>
      requestJson(
        route`/rest/agile/1.0/board?projectKeyOrId=${projectId}&type=scrum&startAt=${startAt}&maxResults=50`,
      ),
    parseBoard,
  );
};

/**
 * Lists every sprint on one Scrum board.
 *
 * @param boardId the board to read
 * @returns the sprints the user can see
 * @throws if Jira fails or returns a bad page
 */
export const listBoardSprints = async (
  boardId: number,
): Promise<SprintOption[]> => {
  return collectPages(
    (startAt) =>
      requestJson(
        route`/rest/agile/1.0/board/${boardId}/sprint?startAt=${startAt}&maxResults=50`,
      ),
    parseSprint,
  );
};

/**
 * Gets every issue a capacity JQL matches.
 * only fetches assignee and original estimate
 * fails on a repeated page token instead of returning part of the list
 *
 * @param jql the project-scoped sprint JQL
 * @returns the issues, one per id
 * @throws if Jira fails or paging doesn't move forward
 */
export const searchCapacityIssues = async (jql: string): Promise<CapacityIssue[]> => {
  const issues = new Map<string, CapacityIssue>();
  const tokens = new Set<string>();
  let nextPageToken: string | undefined;

  while (true) {
    const page = await requestJson(route`/rest/api/3/search/jql`, {
      jql,
      fields: ["assignee", "timeoriginalestimate"],
      maxResults: 100,
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
    });
    if (
      !isObject(page) ||
      !Array.isArray(page.issues) ||
      typeof page.isLast !== "boolean"
    ) {
      throw new Error("Jira returned an invalid issue-search page.");
    }

    for (const raw of page.issues) {
      const issue = parseCapacityIssue(raw);
      issues.set(issue.id, issue);
    }
    if (page.isLast) {
      return [...issues.values()];
    }

    const token = page.nextPageToken;
    if (typeof token !== "string" || !token || tokens.has(token)) {
      throw new Error("Jira issue-search pagination did not advance.");
    }
    tokens.add(token);
    nextPageToken = token;
  }
};

/** Fetch every page before allowing a From Jira reconciliation to write. */
export const searchFromJiraIssues = async (
  jql: string,
): Promise<FromJiraRow["jiraValues"][]> => {
  const issues = new Map<string, FromJiraRow["jiraValues"]>();
  const tokens = new Set<string>();
  let nextPageToken: string | undefined;
  while (true) {
    const page = await requestJson(route`/rest/api/3/search/jql`, {
      jql,
      fields: ["summary", "status", "assignee", "issuetype", "priority"],
      maxResults: 100,
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
    });
    if (!isObject(page) || !Array.isArray(page.issues) || typeof page.isLast !== "boolean") {
      throw new Error("Jira returned an invalid issue-search page.");
    }
    const name = (value: unknown): string => {
      if (!isObject(value) || typeof value.name !== "string") {
        throw new Error("Jira returned an invalid issue field.");
      }
      return value.name;
    };
    for (const raw of page.issues) {
      if (!isObject(raw) || typeof raw.id !== "string" || !/^\d+$/.test(raw.id) ||
          typeof raw.key !== "string" || !isObject(raw.fields) ||
          typeof raw.fields.summary !== "string") {
        throw new Error("Jira returned an invalid issue.");
      }
      const fields = raw.fields;
      if (fields.assignee != null &&
          (!isObject(fields.assignee) || typeof fields.assignee.displayName !== "string")) {
        throw new Error("Jira returned an invalid assignee.");
      }
      issues.set(raw.id, {
        issueId: raw.id,
        key: raw.key,
        summary: fields.summary as string,
        status: name(fields.status),
        assignee: isObject(fields.assignee) ? fields.assignee.displayName as string : null,
        issueType: name(fields.issuetype),
        priority: fields.priority == null ? null : name(fields.priority),
      });
    }
    if (page.isLast) return [...issues.values()];
    const token = page.nextPageToken;
    if (typeof token !== "string" || !token || tokens.has(token)) {
      throw new Error("Jira issue-search pagination did not advance.");
    }
    tokens.add(token);
    nextPageToken = token;
  }
};
