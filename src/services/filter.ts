import type {
  FilterField,
  FilterOption,
  ProjectContext,
} from "../../shared/api";
import { buildProjectScopedJql } from "./query";

/** Every field the filter builder offers, in the order its list shows them. */
export const FILTER_FIELDS: readonly FilterField[] = [
  "parent",
  "assignee",
  "status",
  "type",
  "labels",
  "priority",
  "reporter",
  "component",
  "fixVersion",
];

/** The Jira lookups this needs, passed in so tests can fake them. */
export type FilterLookups = {
  projectStatuses: (projectId: string) => Promise<unknown>;
  labels: () => Promise<unknown>;
  priorities: () => Promise<unknown>;
  components: (projectId: string) => Promise<unknown>;
  versions: (projectId: string) => Promise<unknown>;
  assignableUsers: (projectKey: string, query: string) => Promise<unknown>;
  searchIssues: (jql: string) => Promise<unknown>;
};

/** A parsed json object, values not yet checked. */
type Json = Record<string, unknown>;

/**
 * Keeps only the objects from a jira reply that should be a list.
 *
 * @param value the reply, or a part of it
 * @returns its objects, or an empty list if it isn't an array
 */
const asList = (value: unknown): Json[] =>
  Array.isArray(value)
    ? value.filter((item): item is Json => typeof item === "object" && item !== null)
    : [];

/**
 * Reads a jira field that should be text.
 *
 * @param value the field's value
 * @returns the text, or "" if it isn't a string
 */
const asText = (value: unknown): string =>
  typeof value === "string" ? value : "";

/**
 * Drops options with an empty or repeated value.
 * first one wins, so the order Jira gave is kept
 *
 * @param options the options in jira's order
 * @returns the options without repeats
 */
const unique = (options: FilterOption[]): FilterOption[] => {
  const seen = new Set<string>();
  return options.filter(({ value }) => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
};

/**
 * Makes options from a list of named things, e.g. priorities or versions.
 *
 * @param body jira's reply, a list of objects with a name
 * @returns one option per distinct name
 */
const named = (body: unknown): FilterOption[] =>
  unique(
    asList(body).map((item) => {
      const name = asText(item.name);
      return { value: name, label: name };
    }),
  );

/**
 * Makes options for the statuses of every work type in a project.
 *
 * @param body jira's project statuses reply, work types each with statuses
 * @returns one option per distinct status, with its category if jira sent one
 */
const statuses = (body: unknown): FilterOption[] =>
  unique(
    asList(body).flatMap((type) =>
      asList(type.statuses).map((status) => {
        const name = asText(status.name);
        const category = asText((status.statusCategory as Json | undefined)?.key);
        return { value: name, label: name, ...(category ? { category } : {}) };
      }),
    ),
  );

/**
 * Makes options from jira's label list.
 *
 * @param body jira's labels reply, with the labels under values
 * @returns one option per distinct label
 */
const labels = (body: unknown): FilterOption[] => {
  const values = (body as Json | null)?.values;
  return unique(
    (Array.isArray(values) ? values : [])
      .map(asText)
      .map((label) => ({ value: label, label })),
  );
};

/**
 * Makes options from jira's assignable users, skipping app and bot accounts.
 *
 * @param body jira's reply, a list of users
 * @returns one option per user, the account id as value and the name as label
 */
const users = (body: unknown): FilterOption[] =>
  unique(
    asList(body)
      // skips app and bot accounts
      .filter((user) => user.accountType === undefined || user.accountType === "atlassian")
      .map((user) => ({
        value: asText(user.accountId),
        label: asText(user.displayName),
      })),
  );

/**
 * Makes options from a search of possible parent issues.
 *
 * @param body jira's search reply
 * @returns one option per issue, the key as value and "KEY summary" as label
 */
const issues = (body: unknown): FilterOption[] =>
  unique(
    asList((body as Json | null)?.issues).map((issue) => {
      const key = asText(issue.key);
      const summary = asText((issue.fields as Json | undefined)?.summary);
      return { value: key, label: summary ? `${key} ${summary}` : key };
    }),
  );

/**
 * JQL for the issues that can be a parent (epics and above) in the project.
 * the search text is cut down to plain words so it can't break out of the quotes
 *
 * @param projectId the trusted project
 * @param query what the user typed to search by
 * @returns the project-scoped jql, newest first
 */
export const buildParentJql = (projectId: string, query: string): string => {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const text = words.map((word) => `${word}*`).join(" ");
  const filter = text
    ? `hierarchyLevel >= 1 AND summary ~ "${text}"`
    : "hierarchyLevel >= 1";

  return `${buildProjectScopedJql(projectId, filter)} ORDER BY created DESC`;
};

/**
 * Loads the choices for one filter field in the current project.
 *
 * @param field which filter field to list choices for
 * @param query what the user typed, used by the assignee, reporter and parent fields
 * @param context the trusted project id and key
 * @param jira the jira lookups, passed in so tests can fake them
 * @returns the options for that field
 * @throws jira's error, e.g. when the viewer can't see the project
 */
export const getFilterOptions = async (
  field: FilterField,
  query: string,
  { projectId, projectKey }: Pick<ProjectContext, "projectId" | "projectKey">,
  jira: FilterLookups,
): Promise<FilterOption[]> => {
  switch (field) {
    case "status":
      return statuses(await jira.projectStatuses(projectId));
    case "type":
      return named(await jira.projectStatuses(projectId));
    case "labels":
      return labels(await jira.labels());
    case "priority":
      return named(await jira.priorities());
    case "component":
      return named(await jira.components(projectId));
    case "fixVersion":
      return named(await jira.versions(projectId));
    case "assignee":
    case "reporter":
      return users(await jira.assignableUsers(projectKey, query.trim()));
    case "parent":
      return issues(await jira.searchIssues(buildParentJql(projectId, query)));
  }
};
