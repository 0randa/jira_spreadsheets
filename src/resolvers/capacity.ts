import type { Request } from "@forge/resolver";
import { notifySheet } from "../clients/realtime";
import * as sheets from "../repositories/sheets";
import * as jiraRows from "../repositories/jiraRows";
import { ensureMigrated } from "../repositories/migrations";
import {
  addProjectCustomColumn,
  renameProjectCustomColumn,
  deleteProjectCustomColumn,
  saveProjectRowInputs,
} from "../services/capacity";
import { getProjectContext } from "../utils/context";
import { readSheetId } from "../utils/payload";
import { isObject } from "../utils/helper";

/** Repo the capacity services read and write through. */
const repo = {
  ...sheets,
  ...jiraRows,
};

/**
 * Gets the trusted project, sheet id and payload for a capacity call.
 *
 * @param req the request forge passes in
 * @returns the project context, sheetId and payload
 * @throws if there's no project, sheetId or object payload
 */
const contextFor = async (req: Request) => {
  const context = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  if (!isObject(req.payload)) {
    throw new Error("An object payload is required.");
  }
  await ensureMigrated();
  return {
    ...context,
    sheetId,
    payload: req.payload,
  };
};

/**
 * Saves the row inputs the user changed.
 * frontend calls: invoke("saveRowInputs", { sheetId, inputs })
 * Jira columns stay read-only
 *
 * @param req the request forge passes in
 * @returns { saved } how many inputs were saved
 * @throws if the payload or an input is invalid, or the sheet is busy
 */
export const saveRowInputs = async (req: Request) => {
  const { projectId, accountId, sheetId, payload } = await contextFor(req);
  const response = await saveProjectRowInputs(
    projectId,
    accountId,
    sheetId,
    payload.inputs,
    repo,
  );
  // only tell other viewers if something actually saved
  if (response.saved > 0) {
    await notifySheet(projectId, sheetId, "cell_changed");
  }
  return response;
};

/**
 * Adds a custom column.
 * frontend calls: invoke("addCustomColumn", { sheetId, name, index? })
 *
 * @param req the request forge passes in
 * @returns { customColumns } every column after the add
 * @throws if the name or position is invalid, or the sheet is busy
 */
export const addCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);

  const response = await addProjectCustomColumn(
    projectId,
    sheetId,
    payload.name,
    repo,
    payload.index,
  );

  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

/**
 * Renames a custom column.
 * frontend calls: invoke("renameCustomColumn", { sheetId, columnKey, name })
 *
 * @param req the request forge passes in
 * @returns { customColumns } every column after the rename
 * @throws if the column or name is invalid, or the sheet is busy
 */
export const renameCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);
  const response = await renameProjectCustomColumn(
    projectId,
    sheetId,
    payload.columnKey,
    payload.name,
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};

/**
 * Deletes a custom column and its values.
 * frontend calls: invoke("deleteCustomColumn", { sheetId, columnKey })
 *
 * @param req the request forge passes in
 * @returns { customColumns } every column after the delete
 * @throws if the column id is malformed or the sheet is busy
 */
export const deleteCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);
  const response = await deleteProjectCustomColumn(
    projectId,
    sheetId,
    payload.columnKey,
    repo,
  );
  await notifySheet(projectId, sheetId, "cell_changed");
  return response;
};
