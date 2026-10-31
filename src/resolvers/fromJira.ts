import type { SetFromJiraFilterResponse } from "../../shared/api";
import type { Request } from "@forge/resolver";
import { searchFromJiraIssues } from "../clients/jira";
import * as sheets from "../repositories/sheets";
import * as jiraRows from "../repositories/jiraRows";
import { ensureMigrated } from "../repositories/migrations";
import { rebuildFromJiraRows, type IssueRow } from "../services/fromJira";
import { getProjectContext } from "../utils/context";
import { readSheetId } from "../utils/payload";
import { isObject } from "../utils/helper";

/** Replace the saved sheet filter after any required custom-value confirmation. */
export const setFromJiraFilter = async (
  req: Request,
): Promise<SetFromJiraFilterResponse> => {
  const { projectId } = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  if (!isObject(req.payload)) throw new Error("An object payload is required.");
  const { jql, editorMode, confirmed } = req.payload;
  await ensureMigrated();
  return rebuildFromJiraRows(
    projectId,
    sheetId,
    {
      ...sheets,
      ...jiraRows,
      listJiraRows: jiraRows.listJiraRows<IssueRow>,
    },
    searchFromJiraIssues,
    { jql, editorMode, confirmed },
  );
};
