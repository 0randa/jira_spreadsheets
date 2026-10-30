import type { SprintOption } from "../../shared/api";
import type { JiraBoard } from "../clients/jira";
import { buildProjectScopedJql } from "./query";

export type CapacityIssue = {
  id: string;
  assignee: {
    accountId: string;
    name: string;
  } | null;
  originalEstimateSeconds: number | null;
};

export type CapacityRow = {
  rowKey: string;
  jiraValues: {
    name: string;
    allocatedHours: number;
    hasMissingEstimates: boolean;
  };
};

export const listProjectSprints = async (
  projectId: string,
  tools: {
    listProjectBoards: (projectId: string) => Promise<JiraBoard[]>;
    listBoardSprints: (boardId: number) => Promise<SprintOption[]>;
  },
): Promise<SprintOption[]> => {
  const boards = await tools.listProjectBoards(projectId);
  const results = new Map<number, SprintOption>();
  for (const each of boards) {
    const sprints = await tools.listBoardSprints(each.id);
    for (const sprint of sprints) {
      results.set(sprint.id, sprint);
    }
  }
  return [...results.values()];
};

/** One row per account; a missing estimate flags an incomplete known total. */

export const aggregateCapacityByAssignee = (
  issues: CapacityIssue[],
): CapacityRow[] => {
  const rows = new Map<string, CapacityRow>();
  // Defensive deduplication also makes fake-client and retry results safe to aggregate.
  const uniqueIssues = new Map(issues.map((issue) => [issue.id, issue]));

  for (const issue of uniqueIssues.values()) {
    // rows are per assignee (WORKBOOK_BEHAVIOUR 2.4.2), so unassigned work is skipped
    if (!issue.assignee) {
      continue;
    }
    const rowKey = `assignee:${issue.assignee.accountId}`;
    const row = rows.get(rowKey) ?? {
      rowKey,
      jiraValues: {
        name: issue.assignee.name,
        allocatedHours: 0,
        hasMissingEstimates: false,
      },
    };
    if (issue.originalEstimateSeconds === null) {
      row.jiraValues.hasMissingEstimates = true;
    } else {
      row.jiraValues.allocatedHours += issue.originalEstimateSeconds;
    }
    rows.set(rowKey, row);
  }
  // Sum seconds first, then convert once. Account keys give refreshes a stable order.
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

/** Restrict the sprint search to the project obtained from Forge context. */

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
