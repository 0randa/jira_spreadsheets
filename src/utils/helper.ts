// Checks a value is a plain object (not null or an array), e.g. a Jira response or a payload.
export const isObject = (
  value: unknown
): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
