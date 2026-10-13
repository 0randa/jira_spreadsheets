import type { Request } from "@forge/resolver";
import type { GetSheetResponse, SaveCellsResponse } from "../../shared/api";
import * as cells from "../repositories/cells";
import { ensureMigrated } from "../repositories/migrations";
import * as sheets from "../repositories/sheets";
import {
  COL_COUNT,
  ROW_COUNT,
  loadSheet,
  saveSheetCells,
  type SheetRepo,
} from "../services/sheet";
import { getProjectContext } from "../utils/context";

const repo: SheetRepo = { ...sheets, ...cells };

/**
 * Loads the current project's sheet, making an empty one the first time.
 * frontend calls: invoke("getSheet")
 *
 * @param req the request forge passes in
 * @returns { sheet: { id, name }, cells }
 */
export const getSheet = async (req: Request): Promise<GetSheetResponse> => {
  const { projectId } = getProjectContext(req);
  await ensureMigrated();
  return loadSheet(projectId, repo);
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
  return saveSheetCells(
    projectId,
    accountId,
    payload.sheetId,
    payload.cells,
    repo,
  );
};
