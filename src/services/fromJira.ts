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
import {
  addSheet,
  findProjectSheet,
  parseSheetConfig,
  type SheetRepo,
} from "./sheet";
import { buildProjectScopedJql } from "./query";

/** A From Jira row as the repo stores it, one issue without its custom inputs. */
export type IssueRow = Omit<FromJiraRow, "inputs">;

/** Searches jira for a sheet's filter, gives back one set of display values per issue. */
export type SearchFromJira = (
  jql: string,
) => Promise<FromJiraRow["jiraValues"][]>;

/** Every repo call the From Jira services need, the template calls plus saving the filter. */
export type FromJiraRepo = CapacityRepo<IssueRow> & {
  writeFromJiraFilter: (
    lease: CapacityLease,
    config: FromJiraConfig,
  ) => Promise<void>;
};

/**
 * Checks if two issues show the same values.
 * every display field is a primitive, so a shallow compare is enough
 *
 * @param a one issue's display values
 * @param b the other issue's display values
 * @returns true if every field matches
 */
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
 * Jira runs before the lease and any write, so a bad filter changes nothing.
 * a refresh whose filter changed, or that a later refresh beat, writes nothing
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
): Promise<SetFromJiraFilterResponse> => {
  // noted before asking jira, so a refresh that started later always wins
  const startedAt = new Date();
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  if (sheet.type !== "from_jira" || !sheet.config || !("jql" in sheet.config)) {
    throw new Error("This operation requires a From Jira sheet.");
  }
  const target = replacement
    ? parseSheetConfig("from_jira", {
        ...sheet.config,
        jql: replacement.jql,
        editorMode: replacement.editorMode,
      })
    : sheet.config;
  if (!target || !("jql" in target)) {
    throw new Error("Missing From Jira configuration.");
  }

  // jira can take seconds on a big project, so it runs before the lease:
  // custom-value saves never wait behind the search
  const issues = await searchIssues(buildProjectScopedJql(projectId, target.jql));
  const rows: IssueRow[] = issues.map((jiraValues) => ({
    rowKey: `issue:${jiraValues.issueId}`,
    jiraValues,
  }));

  return mutateTemplate(projectId, sheetId, repo, async (current, saved, lease) => {
    if (current.type !== "from_jira" || !("jql" in saved)) {
      throw new Error("This operation requires a From Jira sheet.");
    }
    if (!replacement) {
      // the filter changed or a later refresh landed meanwhile, so theirs is newer
      const stale =
        saved.jql !== target.jql ||
        (await repo.hasSyncedSince(sheetId, startedAt));
      if (stale) {
        const stored = await repo.listJiraRows(sheetId);
        return { rowCount: stored.length, changed: false };
      }
    }
    // built from the latest config, so a column added meanwhile isn't lost
    const config = replacement
      ? { ...saved, jql: target.jql, editorMode: target.editorMode }
      : saved;
    const replacing = config.jql !== saved.jql;
    const inputs = replacing ? await repo.listRowInputs(sheetId) : [];
    if (inputs.length && replacement?.confirmed !== true) {
      throw new Error(
        "Confirm filter replacement to clear custom row values.",
      );
    }
    if (replacing) {
      // pending first so the change notice survives a partial failure
      await repo.markCapacityPending(lease);
      await repo.clearRowInputs(lease);
    }
    const result = await writeJiraRows(
      sheetId,
      rows,
      lease,
      repo,
      sameIssue,
      startedAt,
    );
    if (replacement) await repo.writeFromJiraFilter(lease, config);
    return { ...result, changed: result.changed || replacing };
  });
};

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
  const issues = await searchIssues(buildProjectScopedJql(projectId, ""));
  const created = await addSheet(projectId, "from_jira", repo);
  await rebuildFromJiraRows(
    projectId,
    created.sheet.id,
    repo,
    async () => issues,
  );
  return created;
};
