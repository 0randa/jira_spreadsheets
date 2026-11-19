/**
 * Checks a value is a plain object (not null or an array), e.g. a Jira response or a payload.
 *
 * @param value whatever you want to check
 * @returns true if it's a plain object
 */
export const isObject = (
  value: unknown
): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
