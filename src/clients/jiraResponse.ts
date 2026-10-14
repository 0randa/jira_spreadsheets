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
