import type { Request } from "@forge/resolver";
import type { RefreshSheetResponse } from "../../shared/api";
import {
  metricJira,
  needsConsent,
  searchCapacityIssues,
  searchFromJiraIssues,
} from "../clients/jira";
import { notifySheet } from "../clients/realtime";
import * as jiraRows from "../repositories/jiraRows";
import * as cells from "../repositories/cells";
import { ensureMigrated } from "../repositories/migrations";
import * as sheets from "../repositories/sheets";
import { addSheetTimes, refreshProjectSheet } from "../services/refresh";
import type { IssueRow } from "../services/fromJira";
import type { SheetRepo } from "../services/sheet";
import { getProjectContext } from "../utils/context";
import { readSheetId } from "../utils/payload";

/** Repo for refreshing Blank Grid and Import CSV sheets. */
const repo: SheetRepo = { ...sheets, ...cells };

/** Repo for refreshing Sprint Capacity sheets. */
const capacityRepo = { ...sheets, ...jiraRows };

/** Repo for refreshing From Jira sheets. */
const fromJiraRepo = {
  ...sheets,
  ...jiraRows,
  listJiraRows: jiraRows.listJiraRows<IssueRow>,
};

/**
 * Reruns every jql cell in one tab.
 * frontend calls: invoke("refreshSheet", { sheetId })
 * each cell uses its own metric. jira counts what the viewer can see,
 * and the ok results are saved as everyone's
 *
 * @param req the request forge passes in
 * @returns { results } one per jql cell, e.g. { cell: "A1", ok: true, count: 7 },
 *   plus the sheet's lastSyncedAt and jiraChangedAt after the run
 * @throws if sheetId is missing or the sheet isn't in this project
 */
export const refreshSheet = async (
  req: Request,
): Promise<RefreshSheetResponse> => {
  const { projectId } = getProjectContext(req);
  const sheetId = readSheetId(req.payload);
  await ensureMigrated();
  // consent errors must reach forge so it can show the "allow access" prompt
  const response = await refreshProjectSheet(
    projectId,
    sheetId,
    repo,
    metricJira,
    {
      rethrow: needsConsent,
      capacity: { repo: capacityRepo, searchIssues: searchCapacityIssues },
      fromJira: { repo: fromJiraRepo, searchIssues: searchFromJiraIssues },
      notify: (id) => notifySheet(projectId, id, "jira_changed"),
    },
  );
  return addSheetTimes(sheetId, response, repo);
};
