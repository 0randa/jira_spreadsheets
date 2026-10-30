import type { Request } from "@forge/resolver";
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

const repo = {
  ...sheets,
  ...jiraRows,
};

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

/** Save only changed row inputs; Jira-derived columns remain read-only. */

export const saveRowInputs = async (req: Request) => {
  const { projectId, accountId, sheetId, payload } = await contextFor(req);
  return saveProjectRowInputs(
    projectId,
    accountId,
    sheetId,
    payload.inputs,
    repo,
  );
};

export const addCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);
  return addProjectCustomColumn(projectId, sheetId, payload.name, repo);
};

export const renameCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);
  return renameProjectCustomColumn(
    projectId,
    sheetId,
    payload.columnKey,
    payload.name,
    repo,
  );
};

export const deleteCustomColumn = async (req: Request) => {
  const { projectId, sheetId, payload } = await contextFor(req);
  return deleteProjectCustomColumn(projectId, sheetId, payload.columnKey, repo);
};
