import type { CapacityIssue } from "../services/sprint";
import { isObject } from "../utils/helper";

type JiraErrorBody = {
  errorMessages?: string[];
  errors?: Record<string, string>;
};

type JiraCountBody = JiraErrorBody & {
  count?: number;
};

const errorFromResponse = (status: number, body: JiraErrorBody): Error => {
  const messages = [
    ...(body.errorMessages ?? []),
    ...Object.values(body.errors ?? {}),
  ];

  return new Error(
    messages.length > 0 ? messages.join(" ") : `Jira returned ${status}`,
  );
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
