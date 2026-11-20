import api, { NeedsAuthenticationError, route } from "@forge/api";
import type { Route } from "@forge/api";
import {
  bodyFromResponse,
  MAX_SEARCH_ISSUES,
  parseCapacityIssue,
  parseFromJiraIssue,
  pageFromResponse,
  type IssuePage,
  type JiraField,
  type JiraSearchBody,
} from "./jiraResponse";
import type { FromJiraRow, SprintOption } from "../../shared/api";
import type { CapacityIssue } from "../services/sprint";
import { isObject } from "../utils/helper";
/** A Jira board, just its id. */
export type JiraBoard = { id: number };

/**
 * Who Jira sees asking.
 * "user" for anything a person does,
 * "app" only for the #6 trigger, which has no user (D2)
 */
export type JiraCaller = "user" | "app";

/**
 * Picks the Jira client for who is asking.
 *
 * @param caller "user" for anything a person does, "app" for the trigger
 * @returns the Forge client that makes the request
 */
const jiraAs = (caller: JiraCaller) =>
  caller === "app" ? api.asApp() : api.asUser();

/**
 * Sends one request to Jira and returns its json.
 * runs as the user by default, no try/catch so forge can show the
 * "Allow access" prompt
 *
 * @param path the Jira route
 * @param body the json to POST, leave out for a GET
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns jira's json body
 * @throws jira's error msg on a non-2xx reply
 */
const requestJson = async (
  path: Route,
  body?: unknown,
  caller: JiraCaller = "user",
): Promise<unknown> => {
  const res = await jiraAs(caller).requestJira(path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  return bodyFromResponse(res.status, await res.json().catch(() => ({})));
};

/**
 * Counts how many Jira issues match the user's search.
 * runs as the user by default so they only see issues they have access to
 *
 * @param jql the jql search e.g. "project = 10000 AND status = Done"
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns the number of issues that match
 * @throws jira's error msg, or if the reply has no count
 */
export const countIssues = async (
  jql: string,
  caller: JiraCaller = "user",
): Promise<number> => {
  const body = await requestJson(
    route`/rest/api/3/search/approximate-count`,
    { jql },
    caller,
  );
  if (!isObject(body) || typeof body.count !== "number") {
    throw new Error("Jira sent back a count we couldn't read.");
  }
  return body.count;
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

/**
 * Page size we ask jira's search for.
 * 5000 is the biggest page jira's search/jql allows (its docs say max 5000).
 * jira only sends that many when you ask for id/key alone. we ask for a
 * field, so jira sends smaller pages, and its docs don't say how small.
 * asking for the max lets jira pick, we follow nextPageToken for the rest
 */
const SEARCH_PAGE_SIZE = 5000;

/**
 * Gets one page of issues for a search, with only one field on each.
 * same rules as countIssues: runs as the user by default, no try/catch
 *
 * @param jql the project-scoped search
 * @param fieldId the field to read, e.g. "timespent"
 * @param nextPageToken the token from the page before, leave out for page 1
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns one number per issue and the next token (null on the last page)
 * @throws jira's error msg, e.g. bad jql
 */
export const searchIssuePage = async (
  jql: string,
  fieldId: string,
  nextPageToken?: string,
  caller: JiraCaller = "user",
): Promise<IssuePage> => {
  const body = await requestJson(
    route`/rest/api/3/search/jql`,
    {
      jql,
      fields: [fieldId],
      maxResults: SEARCH_PAGE_SIZE,
      ...(nextPageToken ? { nextPageToken } : {}),
    },
    caller,
  );
  return pageFromResponse(body as JiraSearchBody, fieldId);
};

/**
 * Lists every field on the jira site, used to find the story points one.
 *
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns each field's id and name
 * @throws jira's error msg
 */
export const listFields = async (
  caller: JiraCaller = "user",
): Promise<JiraField[]> =>
  (await requestJson(route`/rest/api/3/field`, undefined, caller)) as JiraField[];

/** The jira calls runMetricQuery needs, shared by runQuery and refreshSheet. */
export const metricJira = {
  countIssues,
  searchPage: searchIssuePage,
  listFields,
};

/** The same calls as metricJira but as the app, for the #6 trigger only (D2). */
export const appMetricJira = {
  countIssues: (jql: string) => countIssues(jql, "app"),
  searchPage: (jql: string, fieldId: string, nextPageToken?: string) =>
    searchIssuePage(jql, fieldId, nextPageToken, "app"),
  listFields: () => listFields("app"),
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
 * Gets every issue a template JQL matches, one per id.
 * fails on a repeated page token instead of returning part of the list
 *
 * @param jql the project-scoped JQL
 * @param fields the issue fields to fetch
 * @param parse checks one raw issue and returns it with its id
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns the parsed issues, deduplicated by id
 * @throws if Jira fails, paging doesn't move forward,
 * or there are more than MAX_SEARCH_ISSUES issues
 */
const searchIssues = async <T extends { id: string }>(
  jql: string,
  fields: string[],
  parse: (raw: unknown) => T,
  caller: JiraCaller = "user",
): Promise<T[]> => {
  const issues = new Map<string, T>();
  const tokens = new Set<string>();
  let nextPageToken: string | undefined;

  while (true) {
    const page = await requestJson(
      route`/rest/api/3/search/jql`,
      {
        jql,
        fields,
        maxResults: 100,
        ...(nextPageToken === undefined ? {} : { nextPageToken }),
      },
      caller,
    );
    if (
      !isObject(page) ||
      !Array.isArray(page.issues) ||
      typeof page.isLast !== "boolean"
    ) {
      throw new Error("Jira returned an invalid issue-search page.");
    }

    for (const raw of page.issues) {
      const issue = parse(raw);
      issues.set(issue.id, issue);
    }
    if (page.isLast) {
      return [...issues.values()];
    }
    if (issues.size >= MAX_SEARCH_ISSUES) {
      throw new Error(
        `The filter matches more than ${MAX_SEARCH_ISSUES} issues. ` +
          "Narrow it down and try again.",
      );
    }

    const token = page.nextPageToken;
    if (typeof token !== "string" || !token || tokens.has(token)) {
      throw new Error("Jira issue-search pagination did not advance.");
    }
    tokens.add(token);
    nextPageToken = token;
  }
};

/**
 * Gets every issue a capacity JQL matches.
 * only fetches assignee and original estimate
 *
 * @param jql the project-scoped sprint JQL
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns the issues, one per id
 * @throws see searchIssues
 */
export const searchCapacityIssues = (
  jql: string,
  caller: JiraCaller = "user",
): Promise<CapacityIssue[]> =>
  searchIssues(
    jql,
    ["assignee", "timeoriginalestimate"],
    parseCapacityIssue,
    caller,
  );

/**
 * Runs the capacity search as the app, for the #6 trigger only (D2).
 *
 * @param jql the project-scoped search
 * @returns the capacity issues, same as searchCapacityIssues
 * @throws see searchCapacityIssues
 */
export const searchCapacityIssuesAsApp = (jql: string) =>
  searchCapacityIssues(jql, "app");

/**
 * Gets every issue a From Jira filter matches.
 * every page succeeds before the caller writes anything
 *
 * @param jql the project-scoped sheet filter
 * @param caller who to ask jira as, "app" only for the trigger
 * @returns the display values, one per issue
 * @throws see searchIssues
 */
export const searchFromJiraIssues = async (
  jql: string,
  caller: JiraCaller = "user",
): Promise<FromJiraRow["jiraValues"][]> => {
  const issues = await searchIssues(
    jql,
    ["summary", "status", "assignee", "issuetype", "priority"],
    parseFromJiraIssue,
    caller,
  );
  // id only keys the dedup in searchIssues, issueId already carries it
  return issues.map(({ id: _id, ...values }) => values);
};

/**
 * Runs the From Jira search as the app, for the #6 trigger only (D2).
 *
 * @param jql the project-scoped sheet filter
 * @returns the display values, one per issue
 * @throws see searchFromJiraIssues
 */
export const searchFromJiraIssuesAsApp = (jql: string) =>
  searchFromJiraIssues(jql, "app");
