import type { SprintOption } from "../../shared/api";
import type { JiraBoard } from "../clients/jira";
import { buildProjectScopedJql } from "./query";
import type { SheetRow } from "./sheet";

/** One sprint issue, with just the assignee and estimate capacity needs. */
export type CapacityIssue = {
  id: string;
  assignee: {
    accountId: string;
    name: string;
  } | null;
  originalEstimateSeconds: number | null;
};

/** One person's row of the capacity table, keyed by their account. */
export type CapacityRow = {
  rowKey: string;
  jiraValues: {
    name: string;
    allocatedHours: number;
    hasMissingEstimates: boolean;
    // so the frontend can say "2 of Cassie's 5 issues have no estimate"
    issueCount: number;
    missingEstimateCount: number;
  };
};

/**
 * Lists every sprint on the project's Scrum boards.
 * a sprint shared by two boards only shows once
 *
 * @param projectId the project from Forge context
 * @param tools the Jira calls for boards and sprints
 * @returns the sprints the user can pick from
 * @throws if a Jira call fails
 */
export const listProjectSprints = async (
  projectId: string,
  tools: {
    listProjectBoards: (projectId: string) => Promise<JiraBoard[]>;
    listBoardSprints: (boardId: number) => Promise<SprintOption[]>;
  },
): Promise<SprintOption[]> => {
  const boards = await tools.listProjectBoards(projectId);
  const results = new Map<number, SprintOption>();
  for (const board of boards) {
    const sprints = await tools.listBoardSprints(board.id);
    for (const sprint of sprints) {
      results.set(sprint.id, sprint);
    }
  }
  return [...results.values()];
};

/**
 * Finds the sprints that already have a Sprint Capacity sheet.
 * a project gets one capacity sheet per sprint
 *
 * @param sheets every sheet in the project
 * @returns the sprint ids in use, each once
 */
export const findUsedSprintIds = (sheets: SheetRow[]): number[] => {
  const usedIds = new Set<number>();
  for (const sheet of sheets) {
    if (sheet.type === "sprint_capacity" && sheet.config && "sprintId" in sheet.config) {
      usedIds.add(sheet.config.sprintId);
    }
  }
  return [...usedIds];
};

/**
 * Row key for unassigned work, kept as one reserved row.
 * it follows the same refresh, change and cleanup rules as a person's row.
 * it isn't a person: the frontend keeps it out of the table and shows it as a note instead.
 * must match UNASSIGNED_ROW_KEY in frontend/src/features/capacity/capacityState.ts
 */
export const UNASSIGNED_ROW_KEY = "unassigned";

/**
 * Turns sprint issues into one row per assignee.
 * a missing estimate flags the row instead of counting as zero
 * rows are sorted by account so refreshes keep the same order
 *
 * @param issues the sprint's issues, duplicates allowed
 * @returns the rows, allocated time in hours, with each person's issue counts
 */
export const aggregateCapacityByAssignee = (
  issues: CapacityIssue[],
): CapacityRow[] => {
  const rows = new Map<string, CapacityRow>();
  // Defensive deduplication also makes fake-client and retry results safe to aggregate.
  const uniqueIssues = new Map(issues.map((issue) => [issue.id, issue]));

  for (const issue of uniqueIssues.values()) {
    const rowKey = issue.assignee
      ? `assignee:${issue.assignee.accountId}`
      : UNASSIGNED_ROW_KEY;
    const row = rows.get(rowKey) ?? {
      rowKey,
      jiraValues: {
        name: issue.assignee?.name ?? "Unassigned",
        allocatedHours: 0,
        hasMissingEstimates: false,
        issueCount: 0,
        missingEstimateCount: 0,
      },
    };
    row.jiraValues.issueCount += 1;
    if (issue.originalEstimateSeconds === null || issue.originalEstimateSeconds === 0) {
      row.jiraValues.hasMissingEstimates = true;
      row.jiraValues.missingEstimateCount += 1;
    } else {
      row.jiraValues.allocatedHours += issue.originalEstimateSeconds;
    }
    rows.set(rowKey, row);
  }
  // Sum seconds first, then convert once. Keys give refreshes a stable order,
  // and "unassigned" sorts after every "assignee:…" row.
  return [...rows.values()]
    .sort((a, b) => a.rowKey.localeCompare(b.rowKey))
    .map((row) => ({
      ...row,
      jiraValues: {
        ...row.jiraValues,
        allocatedHours: row.jiraValues.allocatedHours / 3600,
      },
    }));
};

/**
 * Searches one sprint in this project and builds its rows.
 *
 * @param projectId the project from Forge context, added to the JQL
 * @param sprintId the sprint from the sheet config
 * @param searchIssues runs the JQL in Jira
 * @returns one row per assignee
 * @throws if the sprint id is invalid or Jira fails
 */
export const fetchSprintCapacityRows = async (
  projectId: string,
  sprintId: number,
  searchIssues: (jql: string) => Promise<CapacityIssue[]>,
): Promise<CapacityRow[]> => {
  if (!Number.isSafeInteger(sprintId) || sprintId <= 0) {
    throw new Error("Invalid sprint ID.");
  }
  const jql = buildProjectScopedJql(projectId, `sprint = ${sprintId}`);
  const issues = await searchIssues(jql);

  return aggregateCapacityByAssignee(issues);
};
