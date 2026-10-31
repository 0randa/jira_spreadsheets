import type {
  CreateSheetResponse,
  FromJiraConfig,
  FromJiraRow,
  SetFromJiraFilterResponse,
} from "../../shared/api";
import {
  mutateTemplate,
  writeJiraRows,
  type CapacityLease,
  type CapacityRepo,
} from "./capacity";
import { addSheet, parseSheetConfig, type SheetRepo } from "./sheet";
import { buildProjectScopedJql } from "./query";

export type IssueRow = Omit<FromJiraRow, "inputs">;
export type SearchFromJira = (
  jql: string,
) => Promise<FromJiraRow["jiraValues"][]>;
export type FromJiraRepo = CapacityRepo<IssueRow> & {
  writeFromJiraFilter: (
    lease: CapacityLease,
    config: FromJiraConfig,
  ) => Promise<void>;
};

/**
 * Adds the project clause to a sheet filter.
 * ORDER BY has to stay outside the parentheses the project clause adds,
 * so it's split off first (ignoring any "order by" inside quotes or brackets)
 *
 * @param projectId the project from Forge context
 * @param jql the user's filter, "" means the whole project
 * @returns the project-scoped JQL to send to Jira
 * @throws if the filter has unbalanced quotes or parentheses
 */
export const scopeFromJiraJql = (projectId: string, jql: string): string => {
  let quote: string | null = null;
  let depth = 0;
  for (let i = 0; i < jql.length; i++) {
    const char = jql[i];
    if (quote) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (
      depth === 0 &&
      /\s/.test(char) &&
      /^\s+order\s+by\s+/i.test(jql.slice(i))
    ) {
      const scoped = buildProjectScopedJql(projectId, jql.slice(0, i));
      return `${scoped} ${jql.slice(i).trim()}`;
    }
  }
  // a filter that is only an ORDER BY means the whole project, sorted
  if (/^order\s+by\s+/i.test(jql.trim())) {
    return `${buildProjectScopedJql(projectId, "")} ${jql.trim()}`;
  }
  return buildProjectScopedJql(projectId, jql);
};

// every display field is a primitive, so a shallow compare is enough
const sameIssue = (
  a: FromJiraRow["jiraValues"],
  b: FromJiraRow["jiraValues"],
): boolean =>
  (Object.keys(a) as (keyof FromJiraRow["jiraValues"])[]).every(
    (key) => a[key] === b[key],
  );

/**
 * Reruns the sheet filter and reconciles the stored rows by issue id.
 * a normal refresh never touches custom values, replacing the filter
 * clears them all (after the user confirmed) and saves the new filter.
 * Jira runs before any write, so a bad filter changes nothing
 *
 * @param projectId the project from Forge context
 * @param sheetId the From Jira sheet
 * @param repo where the sheet, rows and inputs live
 * @param searchIssues runs the scoped JQL in Jira
 * @param replacement the new filter from the payload, omitted on refresh
 * @returns how many rows there are and whether anything changed
 * @throws if it isn't this project's From Jira sheet, it's busy, the filter
 * is invalid, custom values exist and the replacement isn't confirmed,
 * or Jira or SQL fails
 */
export const rebuildFromJiraRows = async (
  projectId: string,
  sheetId: string,
  repo: FromJiraRepo,
  searchIssues: SearchFromJira,
  replacement?: { jql: unknown; editorMode: unknown; confirmed: unknown },
): Promise<SetFromJiraFilterResponse> =>
  mutateTemplate(projectId, sheetId, repo, async (sheet, saved, lease) => {
    if (sheet.type !== "from_jira" || !("jql" in saved)) {
      throw new Error("This operation requires a From Jira sheet.");
    }
    const config = replacement
      ? parseSheetConfig("from_jira", {
          ...saved,
          jql: replacement.jql,
          editorMode: replacement.editorMode,
        })
      : saved;
    if (!config || !("jql" in config)) {
      throw new Error("Missing From Jira configuration.");
    }
    const replacing = config.jql !== saved.jql;
    const inputs = replacing ? await repo.listRowInputs(sheetId) : [];
    if (inputs.length && replacement?.confirmed !== true) {
      throw new Error(
        "Confirm filter replacement to clear custom row values.",
      );
    }
    const issues = await searchIssues(scopeFromJiraJql(projectId, config.jql));
    const rows: IssueRow[] = issues.map((jiraValues) => ({
      rowKey: `issue:${jiraValues.issueId}`,
      jiraValues,
    }));
    if (replacing) {
      // pending first so the change notice survives a partial failure
      await repo.markCapacityPending(lease);
      await repo.clearRowInputs(lease);
    }
    const result = await writeJiraRows(sheetId, rows, lease, repo, sameIssue);
    if (replacement) await repo.writeFromJiraFilter(lease, config);
    return { ...result, changed: result.changed || replacing };
  });

/**
 * Creates a From Jira sheet filled with every issue the user can see.
 * Jira goes first, so a consent prompt creates nothing,
 * if SQL fails after the insert the empty sheet stays and Refresh fills it
 *
 * @param projectId the project from Forge context
 * @param repo where the sheet and rows live
 * @param searchIssues runs the scoped JQL in Jira
 * @returns the new tab
 * @throws if Jira or SQL fails
 */
export const addFromJiraSheet = async (
  projectId: string,
  repo: FromJiraRepo & SheetRepo,
  searchIssues: SearchFromJira,
): Promise<CreateSheetResponse> => {
  const issues = await searchIssues(scopeFromJiraJql(projectId, ""));
  const created = await addSheet(projectId, "from_jira", repo);
  await rebuildFromJiraRows(
    projectId,
    created.sheet.id,
    repo,
    async () => issues,
  );
  return created;
};
