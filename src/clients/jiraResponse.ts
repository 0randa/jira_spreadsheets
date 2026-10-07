type JiraCountBody = {
  count?: number;
  errorMessages?: string[];
  errors?: Record<string, string>;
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

  const messages = [
    ...(body.errorMessages ?? []),
    ...Object.values(body.errors ?? {}),
  ];

  throw new Error(
    messages.length > 0 ? messages.join(" ") : `Jira returned ${status}`,
  );
};
