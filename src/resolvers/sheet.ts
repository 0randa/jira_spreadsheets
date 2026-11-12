import type { Request } from "@forge/resolver";
import type {
  RenameSheetResponse,
  DeleteSheetResponse,
  CreateSheetResponse,
  DeleteColumnsResponse,
  DeleteRowsResponse,
  GetSheetResponse,
  InsertColumnsResponse,
  InsertRowsResponse,
  ListSheetsResponse,
  MarkSheetSeenResponse,
  SaveCellsResponse,
  SaveSheetLayoutResponse,
} from "../../shared/api";
import { searchCapacityIssues, searchFromJiraIssues } from "../clients/jira";
import { notifySheet } from "../clients/realtime";
import * as cells from "../repositories/cells";
import * as jiraRows from "../repositories/jiraRows";
import { ensureMigrated } from "../repositories/migrations";
import * as sheets from "../repositories/sheets";
import { addFromJiraSheet, type IssueRow } from "../services/fromJira";
import { addCapacitySheet } from "../services/capacity";
import {
  renameProjectSheet,
  deleteProjectSheet,
  COL_COUNT,
  ROW_COUNT,
  addSheet,
  deleteSheetColumns,
  deleteSheetRows,
  insertSheetColumns,
  insertSheetRows,
  listProjectSheets,
  loadSheet,
  markProjectSheetSeen,
  saveSheetCells,
  saveSheetLayout as saveProjectSheetLayout,
  type SheetRepo,
} from "../services/sheet";
import { getProjectContext } from "../utils/context";
import { readSheetId } from "../utils/payload";

const repo: SheetRepo = { ...sheets, ...cells };

/**
 * Loads one tab and its cells.
 * frontend calls: invoke("getSheet", { sheetId })
 *
 * @param req the request forge passes in
 * @returns { sheet, cells, lastSyncedAt, jiraChangedAt, lastSeenAt }
 * @throws if sheetId is missing or the sheet isn't in this project
 */
export const getSheet = async (req: Request): Promise<GetSheetResponse> => {
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  return loadSheet(
    projectId,
    repo,
    readSheetId(req.payload),
    jiraRows,
    accountId,
  );
};

/**
 * Records that the user has seen the sheet.
 * frontend calls: invoke("markSheetSeen", { sheetId }), after it's shown
 *
 * @param req the request forge passes in
 * @returns { ok: true }
 * @throws if sheetId is missing or the sheet isn't in this project
 */
export const markSheetSeen = async (
  req: Request,
): Promise<MarkSheetSeenResponse> => {
  const sheetId = readSheetId(req.payload);
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  return markProjectSheetSeen(projectId, accountId, sheetId, repo);
};

/**
 * Lists the project's tabs, in order.
 * frontend calls: invoke("listSheets")
 * a project with no tabs gets [], this never makes one
 *
 * @param req the request forge passes in
 * @returns { sheets: [{ id, name, type, order }] }
 */
export const listSheets = async (req: Request): Promise<ListSheetsResponse> => {
  const { projectId } = getProjectContext(req);
  await ensureMigrated();
  return listProjectSheets(projectId, repo);
};

/**
 * Adds a new tab at the end.
 * frontend calls: invoke("createSheet", { type: "blank" })
 * a sprint capacity tab fetches its sprint from Jira first
 *
 * @param req the request forge passes in
 * @returns { sheet: { id, name, type, order } } the new tab
 * @throws if the payload, sheet type or configuration is invalid,
 * or Jira fails for a sprint capacity tab
 */
export const createSheet = async (
  req: Request,
): Promise<CreateSheetResponse> => {
  const { projectId } = getProjectContext(req);
  const payload: unknown = req.payload;

  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("createSheet requires an object payload");
  }

  const { type, config } = payload as Record<string, unknown>;
  await ensureMigrated();
  // capacity sheets start with their Jira rows filled in
  if (type === "sprint_capacity") {
    return addCapacitySheet(
      projectId,
      config,
      { ...repo, ...jiraRows },
      searchCapacityIssues,
    );
  }
  if (type === "from_jira") {
    // addSheet rejects a config for this type
    return addFromJiraSheet(
      projectId,
      { ...repo, ...jiraRows, listJiraRows: jiraRows.listJiraRows<IssueRow> },
      searchFromJiraIssues,
    );
  }
  return addSheet(projectId, type, repo, config);
};

/**
 * Saves the cells the user changed.
 * frontend calls: invoke("saveCells", { sheetId, cells })
 * send only the changed cells, an empty cell clears it
 *
 * @param req the request forge passes in
 * @returns { results } one per cell, ok or with an error
 * @throws if the payload is the wrong shape or the sheet isn't this project's
 */
export const saveCells = async (
  req: Request,
): Promise<SaveCellsResponse> => {
  const payload: unknown = req.payload;

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("sheetId" in payload) ||
    typeof payload.sheetId !== "string" ||
    !("cells" in payload) ||
    !Array.isArray(payload.cells)
  ) {
    throw new Error("saveCells requires a sheetId and a cells array.");
  }

  if (payload.cells.length > ROW_COUNT * COL_COUNT) {
    throw new Error("Too many cells in one save.");
  }

  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  const response = await saveSheetCells(
    projectId,
    accountId,
    payload.sheetId,
    payload.cells,
    repo,
  );
  // only tell other viewers if something actually saved
  if (response.results.some((result) => result.ok)) {
    await notifySheet(projectId, payload.sheetId, "cell_changed");
  }
  return response;
};

/**
 * Deletes some columns and moves the cells right of them left.
 * frontend calls: invoke("deleteColumns", { sheetId, startCol, count })
 * on an error, reload the sheet and don't retry
 *
 * @param req the request forge passes in
 * @returns { sheet, cells } the whole sheet after the delete
 * @throws if sheetId is missing, the range is bad or the sheet isn't this project's
 */
export const deleteColumns = async (
  req: Request,
): Promise<DeleteColumnsResponse> => {
  const sheetId = readSheetId(req.payload);
  const { startCol, count } = req.payload as Record<string, unknown>;
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  const response = await deleteSheetColumns(
    projectId,
    accountId,
    sheetId,
    { startCol, count },
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

/**
 * Saves the column widths the user dragged.
 * frontend calls: invoke("saveSheetLayout", { sheetId, columnWidths })
 * only send the changed columns, null puts one back to the default
 *
 * @param req the request forge passes in
 * @returns { columnWidths } every saved width on the sheet
 * @throws if sheetId or columnWidths is missing, a width is bad or the sheet isn't this project's
 */
export const saveSheetLayout = async (
  req: Request,
): Promise<SaveSheetLayoutResponse> => {
  const sheetId = readSheetId(req.payload);
  const { columnWidths } = req.payload as Record<string, unknown>;
  if (columnWidths === undefined) {
    throw new Error("saveSheetLayout requires columnWidths.");
  }

  const { projectId } = getProjectContext(req);
  await ensureMigrated();
  return saveProjectSheetLayout(projectId, sheetId, columnWidths, repo);
};

/**
 * Deletes some rows and moves the cells below them up.
 * frontend calls: invoke("deleteRows", { sheetId, startRow, count })
 * on an error, reload the sheet and don't retry
 *
 * @param req the request forge passes in
 * @returns { sheet, cells } the whole sheet after the delete
 * @throws if sheetId is missing, the range is bad or the sheet isn't this project's
 */
export const deleteRows = async (
  req: Request,
): Promise<DeleteRowsResponse> => {
  const sheetId = readSheetId(req.payload);
  const { startRow, count } = req.payload as Record<string, unknown>;
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  const response = await deleteSheetRows(
    projectId,
    accountId,
    sheetId,
    { startRow, count },
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

/**
 * Inserts some blank columns and moves the cells from there on right.
 * frontend calls: invoke("insertColumns", { sheetId, startCol, count })
 * on an error, reload the sheet and don't retry
 *
 * @param req the request forge passes in
 * @returns { sheet, cells } the whole sheet after the insert
 * @throws if sheetId is missing, the range is bad, the last columns
 *   aren't blank or the sheet isn't this project's
 */
export const insertColumns = async (
  req: Request,
): Promise<InsertColumnsResponse> => {
  const sheetId = readSheetId(req.payload);
  const { startCol, count } = req.payload as Record<string, unknown>;
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  const response = await insertSheetColumns(
    projectId,
    accountId,
    sheetId,
    { startCol, count },
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

/**
 * Inserts some blank rows and moves the cells from there on down.
 * frontend calls: invoke("insertRows", { sheetId, startRow, count })
 * on an error, reload the sheet and don't retry
 *
 * @param req the request forge passes in
 * @returns { sheet, cells } the whole sheet after the insert
 * @throws if sheetId is missing, the range is bad, the last rows
 *   aren't blank or the sheet isn't this project's
 */
export const insertRows = async (
  req: Request,
): Promise<InsertRowsResponse> => {
  const sheetId = readSheetId(req.payload);
  const { startRow, count } = req.payload as Record<string, unknown>;
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();
  const response = await insertSheetRows(
    projectId,
    accountId,
    sheetId,
    { startRow, count },
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

export const renameSheet = async (req: Request): Promise<RenameSheetResponse> => {
  const { projectId } = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  const name: unknown = req.payload?.name;
  await ensureMigrated();
  return renameProjectSheet(projectId, sheetId, name, repo);
};

export const deleteSheet = async (req: Request): Promise<DeleteSheetResponse> => {
  const { projectId } = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  await ensureMigrated();
  return deleteProjectSheet(projectId, sheetId, repo);
};
