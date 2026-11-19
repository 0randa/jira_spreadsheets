import type { SetFromJiraFilterResponse } from "../../shared/api";
import type { Request } from "@forge/resolver";
import { searchFromJiraIssues } from "../clients/jira";
import { notifySheet } from "../clients/realtime";
import * as sheets from "../repositories/sheets";
import * as jiraRows from "../repositories/jiraRows";
import { ensureMigrated } from "../repositories/migrations";
import { rebuildFromJiraRows, type IssueRow } from "../services/fromJira";
import { getProjectContext } from "../utils/context";
import { readSheetId } from "../utils/payload";
import { isObject } from "../utils/helper";

/** Repo the From Jira services read and write through. */
const fromJiraRepo = {
  ...sheets,
  ...jiraRows,
  listJiraRows: jiraRows.listJiraRows<IssueRow>,
};

/**
 * Saves a new sheet filter and rebuilds the rows.
 * frontend calls:
 * invoke("setFromJiraFilter", { sheetId, jql, editorMode, confirmed? })
 * confirmed must be true when custom values exist, they all get cleared
 *
 * @param req the request forge passes in
 * @returns { rowCount, changed } for the new filter
 * @throws if the payload or filter is invalid, confirmation is missing,
 * the sheet is busy, or Jira fails
 */
export const setFromJiraFilter = async (
  req: Request,
): Promise<SetFromJiraFilterResponse> => {
  const { projectId } = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  if (!isObject(req.payload)) throw new Error("An object payload is required.");
  const { jql, editorMode, confirmed } = req.payload;
  await ensureMigrated();
  const response = await rebuildFromJiraRows(
    projectId,
    sheetId,
    fromJiraRepo,
    searchFromJiraIssues,
    { jql, editorMode, confirmed },
  );
  if (response.changed) await notifySheet(projectId, sheetId, "jira_changed");
  return response;
};
