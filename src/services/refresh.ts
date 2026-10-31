import type {
  Cell,
  Metric,
  RefreshResult,
  RefreshSheetResponse,
} from "../../shared/api";
import { runMetricQuery, type MetricJira } from "./query";
import { rowToCell, type ResultSave, type SheetRepo } from "./sheet";
import { rebuildJiraRows, type CapacityRepo } from "./capacity";
import {
  rebuildFromJiraRows,
  type FromJiraRepo,
  type SearchFromJira,
} from "./fromJira";
import type { CapacityIssue } from "./sprint";

// no metric means count
export type RefreshCell = {
  ref: string;
  jql?: string;
  metric?: Metric;
  value?: unknown;
};

/**
 * Reruns every Jira-backed cell and returns the new values.
 *
 * @param cells all cells in the sheet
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
  // keep only the Jira-backed cells (the ones with a jql)
  const jiraCells = cells.filter(
    (cell): cell is RefreshCell & { jql: string } => typeof cell.jql === "string",
  );

  // run every query at the same time with Promise.allSettled,
  // so one failing query doesn't stop the others
  const settled = await Promise.allSettled(
    jiraCells.map((cell) => runQuery(cell.jql, cell.metric ?? "count")),
  );

  // e.g. forge's consent error must reach forge, not become a cell error
  for (const result of settled) {
    if (result.status === "rejected" && rethrow(result.reason)) {
      throw result.reason;
    }
  }

  // turn each settled result into
  //   { cell, ok: true, count }  if it worked
  //   { cell, ok: false, error } if it failed
  // the error might not be an Error object, so handle plain strings too
  const results = settled.map((result, i): RefreshResult => {
    const cell = jiraCells[i].ref;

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

// row 0 col 0 -> "A1"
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
 * @param rethrow errors that should fail the whole refresh, e.g. consent
 * @returns one result per jql cell, ok or with an error message
 * @throws whatever rethrow says yes to, if saving fails,
 *   or if the sheet isn't this project's
 */
export const refreshProjectSheet = async (
  projectId: string,
  sheetId: string,
  repo: SheetRepo,
  jira: MetricJira,
  rethrow?: (err: unknown) => boolean,
  capacity?: {
    repo: CapacityRepo;
    searchIssues: (jql: string) => Promise<CapacityIssue[]>;
  },
  fromJira?: { repo: FromJiraRepo; searchIssues: SearchFromJira },
): Promise<RefreshSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);

  if (!sheet || sheet.projectId !== projectId) {
    throw new Error("Sheet not found.");
  }

  if (sheet.type === "from_jira") {
    if (!fromJira) throw new Error("From Jira refresh dependencies are required.");
    const template = await rebuildFromJiraRows(
      projectId,
      sheetId,
      fromJira.repo,
      fromJira.searchIssues,
    );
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

    return { results: [], template };
  }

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
  if (saves.length > 0) await repo.saveResults(sheetId, saves);

  return response;
};
