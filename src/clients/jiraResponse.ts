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
