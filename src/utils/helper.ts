// Helper function to check the return object from Jira.
export const isObject = (
  value: unknown
): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
