import type {
  Cell,
  Metric,
  RefreshResult,
  RefreshSheetResponse,
} from "../../shared/api";
import { runMetricQuery, type MetricJira } from "./query";
import {
  findProjectSheet,
  rowToCell,
  type ResultSave,
  type SheetRepo,
} from "./sheet";
import { rebuildJiraRows, type CapacityRepo } from "./capacity";
import {
  rebuildFromJiraRows,
  type FromJiraRepo,
  type SearchFromJira,
} from "./fromJira";
import type { CapacityIssue } from "./sprint";

/** One jql cell to rerun. No metric means count. */
export type RefreshCell = {
  ref: string;
  jql: string;
  metric?: Metric;
};

/** The sprint capacity repo and search a refresh needs. */
type CapacityDeps = {
  repo: CapacityRepo;
  searchIssues: (jql: string) => Promise<CapacityIssue[]>;
};

/** The From Jira repo and search a refresh needs. */
type FromJiraDeps = { repo: FromJiraRepo; searchIssues: SearchFromJira };

/** The extras a refresh can take, each one is optional. */
type RefreshOptions = {
  // errors that should fail the whole refresh, e.g. consent
  rethrow?: (err: unknown) => boolean;
  // only sprint capacity sheets need these
  capacity?: CapacityDeps;
  // only From Jira sheets need these
  fromJira?: FromJiraDeps;
  // tells open viewers, called once the saved results changed
  notify?: (sheetId: string) => Promise<void>;
};

/** How many cell queries a refresh sends to Jira at once. */
const QUERIES_AT_ONCE = 5;

/**
 * Reruns every Jira-backed cell and returns the new values.
 * five at a time, so a big sheet doesn't hit Jira's rate limit
 *
 * @param cells the jql cells, from toRefreshCells
 * @param runQuery returns the value for a JQL query and metric
 * @param rethrow errors that should fail the whole refresh, not one cell
 * @returns one result per Jira-backed cell, ok or with an error message
 * @throws the first error that rethrow says yes to
 */
export const refreshCells = async (
  cells: RefreshCell[],
  runQuery: (jql: string, metric: Metric) => Promise<number>,
  rethrow: (err: unknown) => boolean = () => false,
): Promise<RefreshSheetResponse> => {
  // a few queries at a time: a sheet with 150 jql cells all at once gets
  // jira's rate limit (429) on most of them. allSettled, so one failing
  // query doesn't stop the others
  const settled: PromiseSettledResult<number>[] = [];
  for (let start = 0; start < cells.length; start += QUERIES_AT_ONCE) {
    const batch = cells.slice(start, start + QUERIES_AT_ONCE);
    const results = await Promise.allSettled(
      batch.map((cell) => runQuery(cell.jql, cell.metric ?? "count")),
    );

    // e.g. forge's consent error must reach forge, not become a cell error
    for (const result of results) {
      if (result.status === "rejected" && rethrow(result.reason)) {
        throw result.reason;
      }
    }
    settled.push(...results);
  }

  // a rejection might not be an Error object, so handle plain strings too
  const results = settled.map((result, i): RefreshResult => {
    const cell = cells[i].ref;

    if (result.status === "fulfilled") {
      return { cell, ok: true, count: result.value };
    }

    const error =
      result.reason instanceof Error
        ? result.reason.message
        : String(result.reason);
    return { cell, ok: false, error };
  });

  return { results };
};

/**
 * Turns a cell position into its A1 name, row 0 col 0 -> "A1".
 *
 * @param rowIdx the 0-based row
 * @param colIdx the 0-based column
 * @returns the A1 reference
 */
const cellRef = (rowIdx: number, colIdx: number) =>
  `${String.fromCharCode(65 + colIdx)}${rowIdx + 1}`;

/**
 * Keeps the jql cells and turns them into what refreshCells wants.
 *
 * @param cells the saved cells from loadSheet
 * @returns one { ref, jql, metric } per jql cell,
 *   e.g. { ref: "A1", jql: "status = Done", metric: "count" }
 */
export const toRefreshCells = (cells: Cell[]): RefreshCell[] =>
  cells.flatMap((cell) =>
    cell.kind === "jql"
      ? [
          {
            ref: cellRef(cell.rowIdx, cell.colIdx),
            jql: cell.value.jql,
            metric: cell.value.metric,
          },
        ]
      : [],
  );

/**
 * Reruns every jql cell in one tab, each with its own metric.
 * each query gets locked to the project the same way runQuery does it.
 * ok results are saved for everyone before returning,
 * failed cells keep the result they had
 *
 * @param projectId the project from forge's context
 * @param sheetId the tab to refresh
 * @param repo where sheets and cells are stored
 * @param jira the jira calls to use, as the viewing user
 * @param options rethrow, notify and the capacity / From Jira deps
 * @returns one result per jql cell, ok or with an error message
 * @throws whatever rethrow says yes to, if saving fails,
 *   or if the sheet isn't this project's
 */
export const refreshProjectSheet = async (
  projectId: string,
  sheetId: string,
  repo: SheetRepo,
  jira: MetricJira,
  options: RefreshOptions = {},
): Promise<RefreshSheetResponse> => {
  const { rethrow, capacity, fromJira, notify } = options;
  const sheet = await findProjectSheet(projectId, sheetId, repo);

  if (sheet.type === "from_jira") {
    if (!fromJira) throw new Error("From Jira refresh dependencies are required.");
    const template = await rebuildFromJiraRows(
      projectId,
      sheetId,
      fromJira.repo,
      fromJira.searchIssues,
    );
    if (template.changed) await notify?.(sheetId);
    return { results: [], template };
  }

  if (sheet.type === "sprint_capacity") {
    if (!capacity) {
      throw new Error("Capacity refresh dependencies are required.");
    }

    const template = await rebuildJiraRows(
      projectId,
      sheetId,
      capacity.repo,
      capacity.searchIssues,
    );
    if (template.changed) await notify?.(sheetId);
    return { results: [], template };
  }

  // noted before asking jira, so a run that started later always wins
  const startedAt = new Date();

  // raw rows keep each query's stored text for the stale-write check
  const rows = (await repo.listCells(sheetId)).filter(
    (row) => row.kind === "jql",
  );

  // look up the story points field at most once per refresh,
  // and not at all if no cell needs it
  let fields: ReturnType<MetricJira["listFields"]> | undefined;
  const sharedJira = {
    ...jira,
    listFields: () => (fields ??= jira.listFields()),
  };

  // async so a bad filter fails just that cell instead of the whole refresh
  const response = await refreshCells(
    toRefreshCells(rows.map((row) => rowToCell(sheetId, row))),
    async (jql, metric) =>
      (await runMetricQuery(projectId, metric, jql, sharedJira)).value,
    rethrow,
  );

  // save the ok results for everyone, failed cells keep their old one
  const byRef = new Map(
    rows.map((row) => [cellRef(row.rowIdx, row.colIdx), row]),
  );
  const saves = response.results.flatMap((result): ResultSave[] => {
    const row = byRef.get(result.cell);
    if (!result.ok || !row) return [];

    // the first result counts as a change too
    const changed =
      row.cachedResult === null || Number(row.cachedResult) !== result.count;
    const save = {
      rowIdx: row.rowIdx,
      colIdx: row.colIdx,
      value: row.value ?? "",
      result: result.count,
      changed,
    };
    return [save];
  });
  const changed =
    saves.length > 0 && (await repo.saveResults(sheetId, saves, startedAt)) > 0;

  // the sheet's own times, so a returning user's banner sees cell changes.
  // last checked only counts if no cell failed
  if (rows.length > 0) {
    const complete = response.results.every((result) => result.ok);
    await repo.markJiraSync(sheetId, startedAt, changed, complete);
  }

  // after everything's saved, so viewers refetch the new numbers
  if (changed) await notify?.(sheetId);

  return response;
};

/**
 * Adds the sheet's sync times to a refresh response.
 * only the viewer's refresh needs them, so the trigger's runs skip this read
 *
 * @param sheetId the tab that was just refreshed
 * @param response what refreshProjectSheet returned
 * @param repo where sheets are stored
 * @returns the response plus lastSyncedAt and jiraChangedAt, null if unset
 */
export const addSheetTimes = async (
  sheetId: string,
  response: RefreshSheetResponse,
  repo: Pick<SheetRepo, "findSheet">,
): Promise<RefreshSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);
  return {
    ...response,
    lastSyncedAt: sheet?.lastSyncedAt ?? null,
    jiraChangedAt: sheet?.jiraChangedAt ?? null,
  };
};

/**
 * JQL that only means something for a signed-in user.
 * the background run searches as the app, so currentUser(), watchedIssues()
 * and the like match nobody and an empty search would delete every row
 */
const NEEDS_VIEWER =
  /\b(currentUser|currentLogin|lastLogin|watchedIssues|votedIssues|issueHistory|myApproval|myPending)\s*\(/i;

/**
 * Refreshes every sheet in a project, one after another.
 * the #6 trigger calls this as the app, with nobody watching.
 * every type goes through refreshProjectSheet, so imported sheets'
 * jql cells update too. a cell with bad jql only fails that cell.
 * a sheet that throws doesn't stop the rest, but the run still fails
 * at the end so the queue tries again (refreshing twice is safe)
 *
 * @param projectId the project from the jira event
 * @param repo where sheets and cells are stored
 * @param jira the jira calls to use, as the app
 * @param capacity the sprint capacity repo and search, as the app
 * @param fromJira the From Jira repo and search, as the app
 * @param notify tells open viewers when a sheet's saved results changed
 * @param coveredFrom a sheet synced after this already has the event's change
 * @throws a sheet's error once every sheet has been tried, one worth
 *   retrying first
 */
export const refreshProject = async (
  projectId: string,
  repo: SheetRepo,
  jira: MetricJira,
  capacity: CapacityDeps,
  fromJira?: FromJiraDeps,
  notify?: (sheetId: string) => Promise<void>,
  coveredFrom?: Date,
): Promise<void> => {
  const errors: unknown[] = [];

  // a cell needing a viewer fails on its own and keeps its last count
  const failIfNeedsViewer = (jql: string) => {
    if (NEEDS_VIEWER.test(jql)) throw new Error("Needs a signed-in user.");
  };
  const appJira: MetricJira = {
    ...jira,
    countIssues: async (jql) => {
      failIfNeedsViewer(jql);
      return jira.countIssues(jql);
    },
    searchPage: async (jql, fieldId, nextPageToken) => {
      failIfNeedsViewer(jql);
      return jira.searchPage(jql, fieldId, nextPageToken);
    },
  };

  // one at a time, so a big project doesn't flood jira
  for (const sheet of await repo.listSheets(projectId)) {
    // its rows would all go, custom values with them. manual refresh only
    const savedJql =
      sheet.config && "jql" in sheet.config ? sheet.config.jql : "";
    if (NEEDS_VIEWER.test(savedJql)) continue;

    try {
      // a burst of edits queues one run each; the first run covers the rest.
      // hasSyncedSince reads the sheet's own sync time, so it works on
      // blank and imported sheets too, not just capacity ones
      if (
        coveredFrom &&
        (await capacity.repo.hasSyncedSince(sheet.id, coveredFrom))
      ) {
        continue;
      }
      await refreshProjectSheet(projectId, sheet.id, repo, appJira, {
        capacity,
        fromJira,
        notify,
      });
    } catch (err) {
      errors.push(err);
    }
  }

  if (errors.length > 0) {
    // a busy sheet anywhere should still get the queue to try again
    throw errors.find((err) => !isPermanentJiraError(err)) ?? errors[0];
  }
};

/**
 * Whether Jira turned the request down for good.
 * a 4xx (bad filter, deleted sprint) gives the same answer on every retry;
 * 429, 5xx and anything without a status (SQL, busy sheet) might pass later
 *
 * @param err whatever a refresh threw
 * @returns true if retrying can't help
 */
export const isPermanentJiraError = (err: unknown): boolean => {
  const status =
    err instanceof Error && "status" in err ? err.status : undefined;
  return (
    typeof status === "number" && status >= 400 && status < 500 && status !== 429
  );
};

/**
 * The parts of a jira event the trigger reads, the rest is ignored.
 * sprint ids come as strings in the event
 */
export type JiraEvent = {
  issue?: { fields?: { project?: { id?: string } } };
  // a moved issue lists its old project id as the "project" item's from
  changelog?: { items?: { fieldId?: string; from?: string | null }[] };
  worklog?: { projectId?: string };
  sprint?: { id?: string | number };
};

/**
 * Works out which projects a jira event should refresh.
 * issue and worklog events say their project, and a moved issue also
 * refreshes the project it left. sprint events don't say,
 * so those look up which projects have a capacity sheet for the sprint
 *
 * @param event the event forge passed to the trigger
 * @param findSprintProjects finds the projects with a sheet for a sprint
 * @returns the project ids to refresh, empty for any other event
 */
export const projectsForEvent = async (
  event: JiraEvent,
  findSprintProjects: (sprintId: number) => Promise<string[]>,
): Promise<string[]> => {
  const projectId = event.issue?.fields?.project?.id ?? event.worklog?.projectId;
  if (projectId) {
    const move = event.changelog?.items?.find((item) => item.fieldId === "project");
    const oldProjectId = move?.from;
    if (oldProjectId && oldProjectId !== projectId) {
      return [projectId, oldProjectId];
    }
    return [projectId];
  }

  const sprintId = Number(event.sprint?.id);
  if (Number.isInteger(sprintId) && sprintId > 0) {
    return findSprintProjects(sprintId);
  }
  return [];
};
