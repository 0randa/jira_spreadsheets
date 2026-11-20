import type {
  FromJiraConfig,
  FromJiraRow,
  CreateSheetResponse,
  CustomColumn,
  CustomColumnsResponse,
  RowInput,
  SaveRowInputsResponse,
  SprintCapacityConfig,
  RowInputFormat,
  RowInputValue
} from "../../shared/api";
import {
  addSheet,
  findProjectSheet,
  MAX_VALUE_LENGTH,
  parseSheetConfig,
  parseCellFormat,
  type SheetRepo,
  type SheetRow,
} from "./sheet";
import {
  fetchSprintCapacityRows,
  findUsedSprintIds,
  type CapacityIssue,
  type CapacityRow,
} from "./sprint";
import { isObject } from "../utils/helper";
import { isCustomColumnKey, parseColumnName } from "./capacityConfig";

/** A Jira row of either template sheet, Sprint Capacity or From Jira. */
export type JiraRow = CapacityRow | Omit<FromJiraRow, "inputs">;

/** Most tries to take a busy lease before giving up. */
const ACQUIRE_ATTEMPTS = 6;

/** First wait before retrying a busy lease, doubled after each try. */
const ACQUIRE_BACKOFF_MS = 150;

/** Most row inputs one save may carry. */
const MAX_ROW_INPUTS = 1000;

/** Most custom columns a sheet can have. */
const MAX_CUSTOM_COLUMNS = 100;

/**
 * Waits before the next lease try.
 *
 * @param ms how many milliseconds to wait
 * @returns a promise that resolves after the wait
 */
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The read-only repo calls a template sheet needs. */
export type CapacityReadRepo<R extends JiraRow = CapacityRow> = {
  listJiraRows: (sheetId: string) => Promise<R[]>;
  listRowInputs: (sheetId: string) => Promise<RowInput[]>;
};

/** Proof of holding a sheet's template lease, the token fences every write. */
export type CapacityLease = {
  projectId: string;
  sheetId: string;
  token: string;
};

/** Every repo call the template services need, including the lease and row writes. */
export type CapacityRepo<R extends JiraRow = CapacityRow> = CapacityReadRepo<R> & {
  findSheet: (sheetId: string) => Promise<SheetRow | null>;
  acquireCapacityLease: (lease: CapacityLease) => Promise<boolean>;
  releaseCapacityLease: (lease: CapacityLease) => Promise<void>;
  assertCapacityLease: (lease: CapacityLease) => Promise<void>;
  markCapacityPending: (lease: CapacityLease) => Promise<void>;
  upsertJiraRows: (
    lease: CapacityLease,
    rows: { order: number; row: R }[],
  ) => Promise<void>;
  deleteStaleJiraRows: (
    lease: CapacityLease,
    keepKeys: string[],
  ) => Promise<void>;
  completeCapacityRefresh: (
    lease: CapacityLease,
    startedAt: Date,
  ) => Promise<void>;
  hasSyncedSince: (sheetId: string, since: Date) => Promise<boolean>;
  clearRowInputs: (lease: CapacityLease) => Promise<void>;
  writeRowInputs: (
    lease: CapacityLease,
    inputs: RowInput[],
    accountId: string | null,
  ) => Promise<void>;
  writeCustomColumns: (
    lease: CapacityLease,
    columns: CustomColumn[],
  ) => Promise<void>;
  deleteColumnInputs: (
    lease: CapacityLease,
    columnKey: string,
  ) => Promise<void>;
};

/**
 * Runs one Jira-backed template write while holding the sheet's lease.
 * serializes writers; Forge SQL still has no transaction across statements
 * the sheet is reloaded after the lease so the work sees the latest columns
 *
 * @param projectId the project from Forge context
 * @param sheetId the Jira-backed sheet
 * @param repo where the sheet and rows live
 * @param work the writes to run, given the sheet, its config and the lease
 * @returns whatever the work returns
 * @throws if it isn't this project's Jira-backed sheet, it's busy,
 * the lease expired, or the work fails
 */
export const mutateTemplate = async <T, R extends JiraRow>(
  projectId: string,
  sheetId: string,
  repo: CapacityRepo<R>,
  work: (
    sheet: SheetRow,
    config: SprintCapacityConfig | FromJiraConfig,
    lease: CapacityLease,
  ) => Promise<T>,
): Promise<T> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  if (sheet.type !== "sprint_capacity" && sheet.type !== "from_jira") {
    throw new Error("This operation requires a Jira-backed sheet.");
  }
  const lease = {
    projectId,
    sheetId,
    token: crypto.randomUUID(),
  };
  if (!(await repo.acquireCapacityLease(lease))) {
    for (let attempt = 0; ; attempt++) {
      if (await repo.acquireCapacityLease(lease)) break;
      if (attempt >= ACQUIRE_ATTEMPTS - 1) {
        throw new Error("Sheet is busy. Please retry.");
      }
      await sleep(ACQUIRE_BACKOFF_MS * 2 ** attempt); // 150, 300, 600, 1200, 2400 ms
    }
  }
  try {
    // Reload after claiming the lease: an earlier writer may have changed the columns.
    const current = await repo.findSheet(sheetId);
    if (
      !current ||
      current.projectId !== projectId ||
      (current.type !== "sprint_capacity" && current.type !== "from_jira")
    ) {
      throw new Error("Sheet not found.");
    }
    if (!current.config) {
      throw new Error("Missing template configuration.");
    }
    const result = await work(current, current.config, lease);
    await repo.assertCapacityLease(lease);
    return result;
  } finally {
    // A failed release must not hide the original Jira/SQL error. The lease expires.
    await repo.releaseCapacityLease(lease).catch(() => {});
  }
};

/** What a row rebuild gives back, the new row count and whether anything changed. */
export type RebuildResult = {
  rowCount: number;
  changed: boolean;
};

/**
 * Checks if two capacity rows hold the same Jira values.
 * the five values stored per row, nothing else is compared
 *
 * @param a one row's jira values
 * @param b the other row's jira values
 * @returns true if all five match
 */
const sameCapacity = (
  a: CapacityRow["jiraValues"],
  b: CapacityRow["jiraValues"],
): boolean =>
  a.name === b.name &&
  a.allocatedHours === b.allocatedHours &&
  a.hasMissingEstimates === b.hasMissingEstimates &&
  a.issueCount === b.issueCount &&
  a.missingEstimateCount === b.missingEstimateCount;

/**
 * Swaps the stored Jira rows for freshly fetched ones.
 * only writes when something changed,
 * the caller already holds the lease
 *
 * @param sheetId the Jira-backed sheet
 * @param rows the rows from Jira, every page already fetched
 * @param lease the lease the writes are fenced by
 * @param repo where the rows live
 * @param sameValues tells whether a stored row still matches a fetched one
 * @param startedAt when the Jira fetch began, saved as the sheet's sync time
 * @returns how many rows there are and whether any changed
 * @throws if the lease expired or a write fails
 */
export const writeJiraRows = async <R extends JiraRow>(
  sheetId: string,
  rows: R[],
  lease: CapacityLease,
  repo: CapacityRepo<R>,
  sameValues: (a: R["jiraValues"], b: R["jiraValues"]) => boolean,
  startedAt: Date,
): Promise<RebuildResult> => {
  const previous = await repo.listJiraRows(sheetId);
  const before = new Map(previous.map((row) => [row.rowKey, row.jiraValues]));
  // only new, edited or moved rows get written, so one issue edit is one write
  const toWrite: { order: number; row: R }[] = [];
  for (const [order, row] of rows.entries()) {
    const old = before.get(row.rowKey);
    const moved = previous[order]?.rowKey !== row.rowKey;
    if (!old || moved || !sameValues(old, row.jiraValues)) {
      toWrite.push({ order, row });
    }
  }
  const changed = previous.length !== rows.length || toWrite.length > 0;
  // the pending flag keeps the change notice if SQL fails part way through
  if (changed) {
    await repo.markCapacityPending(lease);
    await repo.upsertJiraRows(lease, toWrite);
    await repo.deleteStaleJiraRows(
      lease,
      rows.map((row) => row.rowKey),
    );
  }
  await repo.completeCapacityRefresh(lease, startedAt);
  return {
    rowCount: rows.length,
    changed,
  };
};

/**
 * Refetches the sprint from Jira and updates the stored rows.
 * used by manual Refresh and by refreshProject
 *
 * @param projectId the project from Forge context
 * @param sheetId the capacity sheet
 * @param repo where the sheet and rows live
 * @param searchIssues runs the sprint JQL in Jira
 * @returns how many rows there are and whether any changed
 * @throws if it isn't this project's Jira-backed sheet, it's busy,
 * or Jira or SQL fails
 */
export const rebuildJiraRows = async (
  projectId: string,
  sheetId: string,
  repo: CapacityRepo,
  searchIssues: (jql: string) => Promise<CapacityIssue[]>,
): Promise<RebuildResult> => {
  // noted before anything else, so a refresh that started later always wins
  const startedAt = new Date();
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  const config = sheet.config;
  if (sheet.type !== "sprint_capacity" || !config || !("sprintId" in config)) {
    throw new Error("This operation requires a Sprint Capacity sheet.");
  }
  // Jira can take seconds, so fetch first: saves must not wait on it.
  // Every Jira page succeeds before the first write.
  const rows = await fetchSprintCapacityRows(projectId, config.sprintId, searchIssues);
  return mutateTemplate(projectId, sheetId, repo, async (_sheet, _config, lease) => {
    // a later refresh already wrote newer numbers, so these would undo them
    if (await repo.hasSyncedSince(sheetId, startedAt)) {
      const stored = await repo.listJiraRows(sheetId);
      return { rowCount: stored.length, changed: false };
    }
    return writeJiraRows(sheetId, rows, lease, repo, sameCapacity, startedAt);
  });
};

/**
 * Creates a Sprint Capacity sheet with its rows already filled.
 * a project gets one per sprint, a second one is refused
 * Jira goes first, so a bad sprint or a consent prompt creates nothing,
 * if SQL fails after the insert the empty sheet stays and Refresh fills it
 *
 * @param projectId the project from Forge context
 * @param config the sheet config from the payload, checked here
 * @param repo where the sheet and rows live
 * @param searchIssues runs the sprint JQL in Jira
 * @returns the new tab
 * @throws if the config is invalid, the sprint already has a sheet,
 * or Jira or SQL fails
 */
export const addCapacitySheet = async (
  projectId: string,
  config: unknown,
  repo: CapacityRepo & SheetRepo,
  searchIssues: (jql: string) => Promise<CapacityIssue[]>,
): Promise<CreateSheetResponse> => {
  const parsed = parseSheetConfig("sprint_capacity", config);
  if (!parsed || !("sprintId" in parsed)) {
    throw new Error("Missing sprint configuration.");
  }
  // checked before Jira, so a duplicate costs no search. Two creates at the
  // same moment can both pass; that leaves a duplicate tab, not lost data
  const usedSprintIds = findUsedSprintIds(await repo.listSheets(projectId));
  if (usedSprintIds.includes(parsed.sprintId)) {
    throw new Error("This sprint already has a Sprint Capacity sheet.");
  }
  const startedAt = new Date();
  const rows = await fetchSprintCapacityRows(
    projectId,
    parsed.sprintId,
    searchIssues,
  );
  const created = await addSheet(
    projectId,
    "sprint_capacity",
    repo,
    config,
    parsed.sprintName,
  );
  const sheetId = created.sheet.id;
  await mutateTemplate(projectId, sheetId, repo, (_sheet, _config, lease) =>
    writeJiraRows(sheetId, rows, lease, repo, sameCapacity, startedAt),
  );
  return created;
};

/**
 * Checks the format sent with a row input.
 *
 * @param input the format as sent, not yet checked
 * @returns the parts that were sent
 * @throws if it isn't an object or a part is invalid
 */
const parseRowFormat = (input: unknown): RowInputFormat => {
  if (!isObject(input)) throw new Error("Format must be an object.");
  const parsed = parseCellFormat(input);
  if (!parsed.ok) throw new Error(parsed.error);
  // a row input takes every part a grid cell does, and only the sent ones are set
  return parsed.format;
};

/**
 * Merges two inputs for the same cell in one save.
 * later parts win, earlier ones stay
 *
 * @param older the input seen first, if any
 * @param newer the input seen later
 * @returns one input with both sets of parts
 */
const mergeRowInput = (older: RowInput | undefined, newer: RowInput): RowInput => {
  const value = newer.value !== undefined ? newer.value : older?.value;
  const format =
    older?.format || newer.format ? { ...older?.format, ...newer.format } : undefined;
  return {
    rowKey: newer.rowKey,
    columnKey: newer.columnKey,
    ...(value === undefined ? {} : { value }),
    ...(format ? { format } : {}),
  };
};

/**
 * Checks one row input from the payload.
 * a value and a format are both optional, but one of them must be there
 *
 * @param item one entry of the payload array
 * @param rows the row keys that exist on the sheet
 * @param columns the column keys the user may edit
 * @param isSprintSheet true for Sprint Capacity, where Available Hours is a number
 * @returns the input with its value and format checked
 * @throws if the row or column is unknown, or the value or format is bad
 */
const parseRowInput = (
  item: unknown,
  rows: Set<string>,
  columns: Set<string>,
  isSprintSheet: boolean,
): RowInput => {
  if (
    !isObject(item) ||
    typeof item.rowKey !== "string" ||
    !rows.has(item.rowKey) ||
    typeof item.columnKey !== "string" ||
    !columns.has(item.columnKey)
  ) {
    throw new Error("Unknown row or editable column.");
  }
  const { rowKey, columnKey } = item;
  const format = item.format === undefined ? undefined : parseRowFormat(item.format);

  let value: RowInputValue | undefined;
  if (item.value !== undefined) {
    const sent = item.value;
    if (sent !== null && typeof sent !== "number" && typeof sent !== "string") {
      throw new Error("Input must be text, a number, or null.");
    }
    if (
      (typeof sent === "number" && !Number.isFinite(sent)) ||
      (typeof sent === "string" && sent.length > MAX_VALUE_LENGTH)
    ) {
      throw new Error("Invalid input value.");
    }
    if (
      isSprintSheet && columnKey === "available_hours" &&
      sent !== null && (typeof sent !== "number" || sent < 0)
    ) {
      throw new Error("Available Hours must be a non-negative number or null.");
    }
    value = sent;
  }
  if (value === undefined && format === undefined) {
    throw new Error("Each input needs a value or a format.");
  }

  return {
    rowKey,
    columnKey,
    ...(value === undefined ? {} : { value }),
    ...(format ? { format } : {}),
  };
};

/**
 * Saves the Available Hours and custom values the user changed.
 * null clears a value, zero hours is a real value
 * the last edit to the same row and column wins
 *
 * @param projectId the project from Forge context
 * @param accountId who made the edit, null if unknown
 * @param sheetId the capacity sheet
 * @param input the row inputs from the payload, checked here
 * @param repo where the sheet and rows live
 * @returns how many inputs were saved
 * @throws if an input names an unknown row or column, has a bad value,
 * or the sheet is busy
 */
export const saveProjectRowInputs = async <R extends JiraRow>(
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: CapacityRepo<R>,
): Promise<SaveRowInputsResponse> => {
  return mutateTemplate(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (!Array.isArray(input) || input.length > MAX_ROW_INPUTS) {
        throw new Error(`Provide at most ${MAX_ROW_INPUTS} row inputs.`);
      }
      const rows = new Set(
        (await repo.listJiraRows(sheetId)).map((row) => row.rowKey),
      );
      const isSprintSheet = "sprintId" in config;
      const columns = new Set([
        ...(isSprintSheet ? ["available_hours"] : []),
        ...(config.customColumns ?? []).map((column) => column.id),
      ]);
      const changes = new Map<string, RowInput>();
      for (const item of input) {
        const parsed = parseRowInput(item, rows, columns, isSprintSheet);
        const key = `${parsed.rowKey}\u0000${parsed.columnKey}`;
        changes.set(key, mergeRowInput(changes.get(key), parsed));
      }
      await repo.writeRowInputs(lease, [...changes.values()], accountId);
      return { saved: changes.size };
    },
  );
};

/**
 * Adds a custom column with a stable server-made id.
 * it goes in at position among the custom columns, or last without one
 *
 * @param projectId the project from Forge context
 * @param sheetId the capacity sheet
 * @param name the column name from the payload
 * @param repo where the sheet lives
 * @param index where it goes, 0 = before the first custom column
 * @returns every custom column after the add
 * @throws if the name or position is invalid, there are already 100
 * columns, or the sheet is busy
 */
export const addProjectCustomColumn = async <R extends JiraRow>(
  projectId: string,
  sheetId: string,
  name: unknown,
  repo: CapacityRepo<R>,
  index?: unknown,
): Promise<CustomColumnsResponse> => {
  return mutateTemplate(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      const customColumns = [...(config.customColumns ?? [])]
      const position = index === undefined ? customColumns.length : index

      if (
        typeof position !== "number" ||
        !Number.isInteger(position) ||
        position < 0 ||
        position > customColumns.length
      ) {
        throw new Error("Invalid custom column position.")
      }

      customColumns.splice(position, 0, {
        id: `custom:${crypto.randomUUID()}`,
        name: parseColumnName(name),
      })

      if (customColumns.length > MAX_CUSTOM_COLUMNS) {
        throw new Error(
          `At most ${MAX_CUSTOM_COLUMNS} custom columns are supported.`,
        );
      }
      await repo.writeCustomColumns(lease, customColumns);
      return { customColumns };
    },
  );
};

/**
 * Renames a custom column.
 * the id stays the same so saved values keep their column
 *
 * @param projectId the project from Forge context
 * @param sheetId the capacity sheet
 * @param key the column's id
 * @param name the new name from the payload
 * @param repo where the sheet lives
 * @returns every custom column after the rename
 * @throws if the column doesn't exist, the name is invalid,
 * or the sheet is busy
 */
export const renameProjectCustomColumn = async <R extends JiraRow>(
  projectId: string,
  sheetId: string,
  key: unknown,
  name: unknown,
  repo: CapacityRepo<R>,
): Promise<CustomColumnsResponse> => {
  return mutateTemplate(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (!(config.customColumns ?? []).some((column) => column.id === key)) {
        throw new Error("Custom column not found.");
      }
      const label = parseColumnName(name);
      const customColumns = (config.customColumns ?? []).map((column) =>
        column.id === key
          ? {
              ...column,
              name: label,
            }
          : column,
      );
      await repo.writeCustomColumns(lease, customColumns);
      return { customColumns };
    },
  );
};

/**
 * Deletes a custom column and its values.
 * the definition goes first, then the values,
 * so a retry still cleans up values for a column already gone
 *
 * @param projectId the project from Forge context
 * @param sheetId the capacity sheet
 * @param key the column's id
 * @param repo where the sheet and inputs live
 * @returns every custom column after the delete
 * @throws if the id is malformed or the sheet is busy
 */
export const deleteProjectCustomColumn = async <R extends JiraRow>(
  projectId: string,
  sheetId: string,
  key: unknown,
  repo: CapacityRepo<R>,
): Promise<CustomColumnsResponse> => {
  return mutateTemplate(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (typeof key !== "string" || !isCustomColumnKey(key)) {
        throw new Error("Invalid custom column ID.");
      }
      const customColumns = (config.customColumns ?? []).filter(
        (column) => column.id !== key,
      );
      await repo.writeCustomColumns(lease, customColumns);
      await repo.deleteColumnInputs(lease, key);
      return { customColumns };
    },
  );
};
