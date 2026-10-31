import type {
  CreateSheetResponse,
  FromJiraConfig,
  FromJiraRow,
  SetFromJiraFilterResponse,
} from "../../shared/api";
import { mutateTemplate, type CapacityLease, type CapacityRepo } from "./capacity";
import { addSheet, parseSheetConfig, type SheetRepo } from "./sheet";
import { buildProjectScopedJql } from "./query";

export type IssueRow = Omit<FromJiraRow, "inputs">;
export type SearchFromJira = (jql: string) => Promise<FromJiraRow["jiraValues"][]>;
export type FromJiraRepo = CapacityRepo<IssueRow> & {
  writeFromJiraFilter: (lease: CapacityLease, config: FromJiraConfig) => Promise<void>;
};

/** Keep ORDER BY outside the project-scoped filter's parentheses. */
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
    else if (depth === 0 && /\s/.test(char) && /^\s+order\s+by\s+/i.test(jql.slice(i))) {
      return `${buildProjectScopedJql(projectId, jql.slice(0, i))} ${jql.slice(i).trim()}`;
    }
  }
  // Also permits a whole-project query consisting only of ORDER BY.
  if (/^order\s+by\s+/i.test(jql.trim())) {
    return `${buildProjectScopedJql(projectId, "")} ${jql.trim()}`;
  }
  return buildProjectScopedJql(projectId, jql);
};

/** Reconcile by immutable issue ID; normal refresh never rewrites manual inputs. */
export const rebuildFromJiraRows = async (
  projectId: string,
  sheetId: string,
  repo: FromJiraRepo,
  searchIssues: SearchFromJira,
  replacement?: { jql: unknown; editorMode: unknown; confirmed: unknown },
): Promise<SetFromJiraFilterResponse> => mutateTemplate(projectId, sheetId, repo, async (sheet, saved, lease) => {
  if (sheet.type !== "from_jira" || !("jql" in saved)) {
    throw new Error("This operation requires a From Jira sheet.");
  }
  const parsed = replacement
    ? parseSheetConfig("from_jira", {
        ...saved,
        jql: replacement.jql,
        editorMode: replacement.editorMode,
      })
    : saved;
  if (!parsed || !("jql" in parsed)) {
    throw new Error("Missing From Jira configuration.");
  }
  const config = parsed;
  const replacing = config.jql !== saved.jql;
  const inputs = replacing ? await repo.listRowInputs(sheetId) : [];
  if (inputs.length && replacement?.confirmed !== true) {
    throw new Error("Confirm filter replacement to clear custom row values.");
  }
  // Failed validation or any failed Jira page leaves saved data untouched.
  const issues = await searchIssues(scopeFromJiraJql(projectId, config.jql));
  const unique = new Map(issues.map(issue => [issue.issueId, issue]));
  const rows: IssueRow[] = [...unique.values()].map(jiraValues => ({
    rowKey: `issue:${jiraValues.issueId}`,
    jiraValues,
  }));
  const previous = await repo.listJiraRows(sheetId);
  const changed = JSON.stringify(previous) !== JSON.stringify(rows);
  if (changed || replacing) {
    await repo.markCapacityPending(lease);
    await repo.upsertJiraRows(lease, rows);
    if (replacing) {
      await repo.writeRowInputs(
        lease,
        inputs.map(input => ({ ...input, value: null })),
        null,
      );
    }
    await repo.deleteStaleJiraRows(lease, rows.map(row => row.rowKey));
  }
  if (replacement) await repo.writeFromJiraFilter(lease, config);
  await repo.completeCapacityRefresh(lease);
  return { rowCount: rows.length, changed: changed || replacing };
});

/** A new From Jira sheet starts with all visible issues in its owning project. */
export const addFromJiraSheet = async (
  projectId: string,
  repo: FromJiraRepo & SheetRepo,
  searchIssues: SearchFromJira,
): Promise<CreateSheetResponse> => {
  const issues = await searchIssues(scopeFromJiraJql(projectId, ""));
  const created = await addSheet(projectId, "from_jira", repo);
  await rebuildFromJiraRows(projectId, created.sheet.id, repo, async () => issues);
  return created;
};
