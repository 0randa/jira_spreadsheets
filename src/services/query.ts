import type { RunQueryResponse } from "../../shared/api";

export type CountIssues = (jql: string) => Promise<number>;

const assertStandaloneFilter = (filter: string): void => {
  let depth = 0;
  let quote: "'" | '"' | null = null;

  for (let index = 0; index < filter.length; index++) {
    const char = filter[index];

    if (quote) {
      if (char === "\\") {
        // escaped char
        index++;
      } else if (char === quote) {
        quote = null;
      }
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "(") {
      depth++;
    } else if (char === ")") {
      if (depth === 0) {
        throw new Error("JQL filter has unbalanced parentheses or quotes.");
      }
      depth--;
    }
  }

  if (depth !== 0 || quote !== null) {
    throw new Error("JQL filter has unbalanced parentheses or quotes.");
  }
};

/** Restrict a JQL filter to the project supplied by the Forge resolver. */
export const buildProjectScopedJql = (
  projectId: string,
  filter: string,
): string => {
  if (!/^\d+$/.test(projectId)) {
    throw new Error("Invalid Jira project ID.");
  }

  const condition = filter.trim();
  const projectClause = `project = ${projectId}`;

  assertStandaloneFilter(condition);

  // Group conditions
  return condition ? `${projectClause} AND (${condition})` : projectClause;
};

/** Count visible issues using the caller's Jira client; results are per user. */
export const runCountQuery = async (
  projectId: string,
  filter: string,
  countIssues: CountIssues,
): Promise<RunQueryResponse> => ({
  metric: "count",
  value: await countIssues(buildProjectScopedJql(projectId, filter)),
  approximate: true,
});
