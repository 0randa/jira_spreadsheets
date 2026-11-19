import type { Metric, RunQueryResponse } from "../../shared/api";
import type { IssuePage } from "../clients/jiraResponse";

export type CountIssues = (jql: string) => Promise<number>;

export type SearchPage = (
  jql: string,
  fieldId: string,
  nextPageToken?: string,
) => Promise<IssuePage>;

// the jira calls a metric query needs, passed in so tests can fake them
export type MetricJira = {
  countIssues: CountIssues;
  searchPage: SearchPage;
  listFields: () => Promise<{ id: string; name: string }[]>;
};

// stop adding up after 5000 issues. jira has no total for a search, so
// without a cap a filter like "status = Done" on a big project could page
// on until forge's 25s limit kills the call with no message
const MAX_SUM_ISSUES = 5000;

const METRICS: Metric[] = ["count", "storyPoints", "timeSpent"];

/**
 * Checks a metric from the frontend is one we can run.
 * types don't exist at runtime, so payloads need this check
 *
 * @param value whatever the frontend sent as the metric
 * @returns true for count, storyPoints or timeSpent
 */
export const isMetric = (value: unknown): value is Metric =>
  METRICS.includes(value as Metric);

// the field is named differently on company- and team-managed sites
const STORY_POINTS_NAMES = ["Story Points", "Story point estimate"];

/**
 * Whether an ORDER BY clause starts at this spot.
 * it has to start the filter or follow a space or bracket,
 * so a word like "reorder" doesn't count
 *
 * @param filter the whole filter
 * @param index where to look
 * @returns true if "order by" starts here
 */
const isOrderByAt = (filter: string, index: number): boolean => {
  const before = index === 0 ? " " : filter[index - 1];
  if (before.trim() !== "" && before !== ")") return false;
  return /^order\s+by\s/i.test(filter.slice(index));
};

/**
 * Checks a filter's quotes and brackets, and splits off its ORDER BY.
 * ORDER BY has to stay outside the brackets the project clause adds.
 * text inside quotes or brackets never counts as ORDER BY or a bracket
 *
 * @param filter the user's filter
 * @returns the condition, and the ORDER BY clause or ""
 * @throws if the filter has unbalanced parentheses or quotes
 */
const splitFilter = (
  filter: string,
): { condition: string; orderBy: string } => {
  let depth = 0;
  let quote: "'" | '"' | null = null;
  let orderByAt = -1;

  for (let index = 0; index < filter.length; index++) {
    const char = filter[index];

    if (char === "\\") {
      // jira escapes the next char inside or outside quotes, so \' never
      // starts or ends a string; skipping it the same way keeps the brackets
      // we count matching the ones jira sees
      index++;
    } else if (quote) {
      if (char === quote) {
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
    } else if (orderByAt === -1 && depth === 0 && isOrderByAt(filter, index)) {
      orderByAt = index;
    }
  }

  if (depth !== 0 || quote !== null) {
    throw new Error("JQL filter has unbalanced parentheses or quotes.");
  }
  if (orderByAt === -1) {
    return { condition: filter.trim(), orderBy: "" };
  }
  return {
    condition: filter.slice(0, orderByAt).trim(),
    orderBy: filter.slice(orderByAt).trim(),
  };
};

/**
 * Restricts a JQL filter to the project supplied by the Forge resolver.
 * the filter goes in brackets after the project clause, and any
 * ORDER BY goes after them, so OR can't reach other projects
 *
 * @param projectId the project from Forge context
 * @param filter the user's filter, "" means the whole project
 * @returns the project-scoped JQL to send to Jira
 * @throws if the project id isn't a number, or the filter has
 *   unbalanced parentheses or quotes
 */
export const buildProjectScopedJql = (
  projectId: string,
  filter: string,
): string => {
  if (!/^\d+$/.test(projectId)) {
    throw new Error("Invalid Jira project ID.");
  }

  const { condition, orderBy } = splitFilter(filter);
  const projectClause = `project = ${projectId}`;
  const scoped = condition
    ? `${projectClause} AND (${condition})`
    : projectClause;
  return orderBy ? `${scoped} ${orderBy}` : scoped;
};

/**
 * Finds the story points field's id on this jira site.
 * the id is different on every site, so we look it up by name
 *
 * @param fields every field on the site, from listFields
 * @returns the field id, e.g. "customfield_10016"
 * @throws if the site has neither "Story Points" nor "Story point estimate"
 */
export const findStoryPointsField = (
  fields: { id: string; name: string }[],
): string => {
  for (const name of STORY_POINTS_NAMES) {
    const field = fields.find((f) => f.name === name);
    if (field) return field.id;
  }
  throw new Error("This Jira site has no Story Points field.");
};

/**
 * Adds up one field over every issue a search matches.
 * follows jira's pages one by one, a failed page fails the whole sum
 *
 * @param jql the project-scoped search
 * @param fieldId the field to add up, e.g. "timespent"
 * @param searchPage gets one page from jira
 * @returns the total, empty fields count as 0
 * @throws jira's error, or if there's more than MAX_SUM_ISSUES issues
 */
export const sumIssueField = async (
  jql: string,
  fieldId: string,
  searchPage: SearchPage,
): Promise<number> => {
  let total = 0;
  let seen = 0;
  let token: string | undefined;

  do {
    const page = await searchPage(jql, fieldId, token);
    total += page.values.reduce((sum, value) => sum + value, 0);
    seen += page.values.length;
    token = page.nextPageToken ?? undefined;

    if (token && seen >= MAX_SUM_ISSUES) {
      throw new Error("Too many issues to add up, narrow the filter.");
    }
  } while (token);

  return total;
};

/**
 * Runs a jira query for any metric, locked to the current project.
 *
 * @param projectId the project from forge's context
 * @param metric count, storyPoints or timeSpent
 * @param filter the user's jql, without the project part
 * @param jira the jira calls to use, as the viewing user
 * @returns the value, timeSpent in hours. only count is approximate
 * @throws jira's error, a bad filter, or a missing story points field
 */
export const runMetricQuery = async (
  projectId: string,
  metric: Metric,
  filter: string,
  jira: MetricJira,
): Promise<RunQueryResponse> => {
  const jql = buildProjectScopedJql(projectId, filter);

  switch (metric) {
    case "count":
      return {
        metric,
        value: await jira.countIssues(jql),
        approximate: true,
      };
    case "timeSpent": {
      // jira stores time spent in seconds
      const seconds = await sumIssueField(jql, "timespent", jira.searchPage);
      return { metric, value: seconds / 3600, approximate: false };
    }
    case "storyPoints": {
      const fieldId = findStoryPointsField(await jira.listFields());
      const value = await sumIssueField(jql, fieldId, jira.searchPage);
      return { metric, value, approximate: false };
    }
  }
};
