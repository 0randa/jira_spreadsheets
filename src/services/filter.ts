import type {
  FilterField,
  FilterOption,
  ProjectContext,
} from "../../shared/api";
import { buildProjectScopedJql } from "./query";

// shared/api.ts is types only, so the runtime list lives here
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

type Json = Record<string, unknown>;

const asList = (value: unknown): Json[] =>
  Array.isArray(value)
    ? value.filter((item): item is Json => typeof item === "object" && item !== null)
    : [];

const asText = (value: unknown): string =>
  typeof value === "string" ? value : "";

// first one wins, so the order Jira gave is kept
const unique = (options: FilterOption[]): FilterOption[] => {
  const seen = new Set<string>();
  return options.filter(({ value }) => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
};

const named = (body: unknown): FilterOption[] =>
  unique(
    asList(body).map((item) => {
      const name = asText(item.name);
      return { value: name, label: name };
    }),
  );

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

const labels = (body: unknown): FilterOption[] => {
  const values = (body as Json | null)?.values;
  return unique(
    (Array.isArray(values) ? values : [])
      .map(asText)
      .map((label) => ({ value: label, label })),
  );
};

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
 */
export const buildParentJql = (projectId: string, query: string): string => {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const text = words.map((word) => `${word}*`).join(" ");
  const filter = text
    ? `hierarchyLevel >= 1 AND summary ~ "${text}"`
    : "hierarchyLevel >= 1";

  return `${buildProjectScopedJql(projectId, filter)} ORDER BY created DESC`;
};

/** Load the choices for one filter field in the current project. */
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
