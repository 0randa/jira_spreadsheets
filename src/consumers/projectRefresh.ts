/**
 * The queue consumer that refreshes a project after a jira event.
 * it runs as the app, since nobody is signed in (D2)
 */

import type { AsyncEvent } from "@forge/events";
import {
  appMetricJira,
  searchCapacityIssuesAsApp,
  searchFromJiraIssuesAsApp,
} from "../clients/jira";
import { notifySheet } from "../clients/realtime";
import * as cells from "../repositories/cells";
import * as jiraRows from "../repositories/jiraRows";
import { ensureMigrated } from "../repositories/migrations";
import * as sheets from "../repositories/sheets";
import type { IssueRow } from "../services/fromJira";
import { isPermanentJiraError, refreshProject } from "../services/refresh";
import type { SheetRepo } from "../services/sheet";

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
 * Refreshes every sheet in the queued project.
 *
 * @param event the queued event, with the project id in its body
 * @throws if any sheet failed, so the queue tries again later
 */
export const handler = async (event: AsyncEvent): Promise<void> => {
  const { projectId, coveredFrom } = event.body;
  if (typeof projectId !== "string") return;
  // events queued before this field existed just refresh everything
  const covered =
    typeof coveredFrom === "string" ? new Date(coveredFrom) : undefined;

  await ensureMigrated();
  try {
    await refreshProject(
      projectId,
      repo,
      appMetricJira,
      { repo: capacityRepo, searchIssues: searchCapacityIssuesAsApp },
      { repo: fromJiraRepo, searchIssues: searchFromJiraIssuesAsApp },
      (id) => notifySheet(projectId, id, "jira_changed"),
      covered,
    );
  } catch (err) {
    // ids and the message only, never jira issue data
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Refresh of project ${projectId} failed: ${message}`);
    // e.g. a deleted sprint: retrying gets the same no, so let the event go
    if (isPermanentJiraError(err)) return;
    throw err;
  }
};
