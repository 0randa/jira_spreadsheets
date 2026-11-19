import type { FromJiraRow } from "../../shared/api";
import type { CapacityIssue } from "../services/sprint";
import { isObject } from "../utils/helper";

type JiraErrorBody = {
  errorMessages?: string[];
  errors?: Record<string, string>;
};

type JiraCountBody = JiraErrorBody & {
  count?: number;
};

export type JiraSearchBody = {
  issues?: { fields?: Record<string, unknown> }[];
  nextPageToken?: string;
  isLast?: boolean;
};

// one page of a search, with one field's value per issue
export type IssuePage = { values: number[]; nextPageToken: string | null };

const errorFromResponse =(status: number, body: JiraErrorBody): Error => {
  const messages = [
    ...(body.errorMessages ?? []),
    ...Object.values(body.errors ?? {}),
  ];

  const error = new Error(
    messages.length > 0 ? messages.join(" ") : `Jira returned ${status}`,
  );
  // the background refresh reads it to tell a bad filter from a busy jira
  return Object.assign(error, { status });
};

/**
 * Turns a Jira approximate-count response into a number.
 * kept separate from jira.ts so we can test it without forge
 *
 * @param status the http status jira sent back
 * @param body the json jira sent back
 * @returns the count
 * @throws jira's own error msg so the frontend can show it
 */
export const countFromResponse = (
  status: number,
  body: JiraCountBody,
): number => {
  if (status >= 200 && status < 300 && typeof body.count === "number") {
    return body.count;
  }

  throw errorFromResponse(status, body);
};

/**
 * Turns a Jira search page into numbers we can add up.
 * kept separate from jira.ts so we can test it without forge
 * an empty field (null) or anything that isn't a number counts as 0
 *
 * @param body the json from POST /rest/api/3/search/jql
 * @param fieldId the field we asked for, e.g. "timespent"
 * @returns one number per issue, and the next page's token (null if last)
 * @throws if the page has no issues list
 */
export const pageFromResponse = (
  body: JiraSearchBody,
  fieldId: string,
): IssuePage => {
  if (!Array.isArray(body.issues)) {
    throw new Error("Jira sent back a search page we couldn't read.");
  }

  const values = body.issues.map((issue) => {
    const value = issue.fields?.[fieldId];
    return typeof value === "number" ? value : 0;
  });
  const nextPageToken =
    body.isLast !== true && typeof body.nextPageToken === "string"
      ? body.nextPageToken
      : null;

  return { values, nextPageToken };
};

/**
 * Hands back Jira's json if the request worked.
 *
 * @param status the http status jira sent back
 * @param body the json jira sent back
 * @returns the body untouched
 * @throws jira's own error msg so the frontend can show it
 */
export const bodyFromResponse = (status: number, body: unknown): unknown => {
  if (status >= 200 && status < 300) return body;

  throw errorFromResponse(
    status,
    typeof body === "object" && body !== null ? body : {},
  );
};

// {
//   "id": "10042",
//   "key": "PROJ-12",
//   "fields": {
//     "assignee": {
//       "accountId": "alice-123",
//       "displayName": "Alice"
//     },
//     "timeoriginalestimate": 7200
//   }
// }
/**
 * Checks one issue from a capacity search.
 * a null assignee means unassigned, a missing estimate becomes null
 *
 * @param value an issue from /search/jql
 * @returns the issue id, assignee and estimate in seconds
 * @throws if the issue, assignee or estimate is malformed
 */
export const parseCapacityIssue = (value: unknown): CapacityIssue => {
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    !isObject(value.fields)
  ) {
    throw new Error("Jira returned an invalid capacity issue.");
  }

  const { assignee, timeoriginalestimate } = value.fields;

  let parsedAssignee: CapacityIssue["assignee"] = null;

  if (assignee !== null) {
    if (!isObject(assignee)) {
      throw new Error("Jira returned an invalid assignee.");
    }

    const { accountId, displayName } = assignee;

    if (
      typeof accountId !== "string" ||
      !accountId ||
      typeof displayName !== "string"
    ) {
      throw new Error("Jira returned an invalid assignee.");
    }

    parsedAssignee = {
      accountId,
      name: displayName,
    };
  }

  if (
    timeoriginalestimate !== null &&
    timeoriginalestimate !== undefined &&
    (
      typeof timeoriginalestimate !== "number" ||
      !Number.isFinite(timeoriginalestimate) ||
      timeoriginalestimate < 0
    )
  ) {
    throw new Error("Jira returned an invalid Original Estimate");
  }

  return {
    id: value.id,
    assignee: parsedAssignee,
    originalEstimateSeconds: timeoriginalestimate ?? null,
  };
};

// a named jira field, e.g. { "name": "In Progress", "id": "3", ... }
const nameOf = (value: unknown): string => {
  if (!isObject(value) || typeof value.name !== "string") {
    throw new Error("Jira returned an invalid issue field.");
  }
  return value.name;
};

/**
 * Checks one issue from a From Jira search.
 * a null assignee means unassigned, priority can be missing
 *
 * @param value an issue from /search/jql
 * @returns the id plus the display values the sheet shows
 * @throws if the issue or a field is malformed
 */
export const parseFromJiraIssue = (
  value: unknown,
): FromJiraRow["jiraValues"] & { id: string } => {
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    !/^\d+$/.test(value.id) ||
    typeof value.key !== "string" ||
    !isObject(value.fields) ||
    typeof value.fields.summary !== "string"
  ) {
    throw new Error("Jira returned an invalid issue.");
  }
  const { assignee, status, issuetype, priority } = value.fields;
  if (
    assignee != null &&
    (!isObject(assignee) || typeof assignee.displayName !== "string")
  ) {
    throw new Error("Jira returned an invalid assignee.");
  }
  return {
    id: value.id,
    issueId: value.id,
    key: value.key,
    summary: value.fields.summary,
    status: nameOf(status),
    assignee: isObject(assignee) ? (assignee.displayName as string) : null,
    issueType: nameOf(issuetype),
    priority: priority == null ? null : nameOf(priority),
  };
};
