import { expect, test, vi } from "vitest";
import {
  aggregateCapacityByAssignee,
  fetchSprintCapacityRows,
  findUsedSprintIds,
  listProjectSprints,
  UNASSIGNED_ROW_KEY,
  type CapacityIssue,
} from "../../src/services/sprint";
import type { SheetRow } from "../../src/services/sheet";
import type { SheetType } from "../../shared/api";

export const issue = (
  id: string,
  accountId: string | null,
  seconds: number | null,
): CapacityIssue => {
  return {
    id,
    assignee:
      accountId === null
        ? null
        : {
            accountId,
            name: accountId,
          },
    originalEstimateSeconds: seconds,
  };
};

test("slice 1: collect boards and deduplicate sprint IDs, not names", async () => {
  const sprint = {
    id: 42,
    name: "Sprint",
    state: "active" as const,
  };
  const tools = {
    listProjectBoards: vi.fn(async () => [{ id: 1 }, { id: 2 }]),
    listBoardSprints: vi.fn(async (id: number) =>
      id === 1
        ? [sprint]
        : [
            sprint,
            {
              ...sprint,
              id: 43,
            },
          ],
    ),
  };
  expect(await listProjectSprints("10000", tools)).toEqual([
    sprint,
    {
      ...sprint,
      id: 43,
    },
  ]);
  expect(tools.listProjectBoards).toHaveBeenCalledWith("10000");
  tools.listProjectBoards.mockResolvedValueOnce([]);
  expect(await listProjectSprints("10000", tools)).toEqual([]);
});

test("used sprints come from capacity sheets only, each once", () => {
  const sheet = (id: string, type: SheetType, config?: SheetRow["config"]): SheetRow =>
    ({ id, projectId: "10000", name: id, type, order: 0, config });
  expect(findUsedSprintIds([
    sheet("a", "sprint_capacity", { sprintId: 42, sprintName: "Sprint 2" }),
    sheet("b", "sprint_capacity", { sprintId: 42 }),
    sheet("c", "sprint_capacity", { sprintId: 43 }),
    sheet("d", "blank"),
    sheet("e", "from_jira", { jql: "", editorMode: "basic" }),
  ])).toEqual([42, 43]);
  expect(findUsedSprintIds([])).toEqual([]);
});

test("slice 3: aggregate by account, flag missing estimates, group unassigned and deduplicate issues", () => {
  const rows = aggregateCapacityByAssignee([
    issue("1", "alice", 3600),
    issue("2", "alice", 7200),
    issue("3", "alice", null),
    issue("4", "bob", 0),
    issue("5", null, 10000),
    issue("1", "alice", 3600),
  ]);
  expect(rows).toEqual([
    {
      rowKey: "assignee:alice",
      jiraValues: {
        name: "alice",
        allocatedHours: 3,
        hasMissingEstimates: true,
        // the repeated issue 1 counts once
        issueCount: 3,
        missingEstimateCount: 1,
      },
    },
    {
      rowKey: "assignee:bob",
      jiraValues: {
        name: "bob",
        allocatedHours: 0,
        hasMissingEstimates: true,
        // a zero estimate counts as missing
        issueCount: 1,
        missingEstimateCount: 1,
      },
    },
    {
      // unassigned work goes into one reserved row, sorted last
      rowKey: UNASSIGNED_ROW_KEY,
      jiraValues: {
        name: "Unassigned",
        allocatedHours: 10000 / 3600,
        hasMissingEstimates: false,
        issueCount: 1,
        missingEstimateCount: 0,
      },
    },
  ]);
  expect(aggregateCapacityByAssignee([])).toEqual([]);
});

test("slice 3: search is scoped to the project and selected sprint; failures propagate", async () => {
  const search = vi.fn(async () => [issue("1", "alice", 5400)]);
  expect(
    (await fetchSprintCapacityRows("10000", 42, search))[0].jiraValues
      .allocatedHours,
  ).toBe(1.5);
  expect(search).toHaveBeenCalledWith("project = 10000 AND (sprint = 42)");
  await expect(fetchSprintCapacityRows("10000", -1, search)).rejects.toThrow(
    "Invalid sprint",
  );
  search.mockRejectedValueOnce(new Error("Jira failed"));
  await expect(fetchSprintCapacityRows("10000", 42, search)).rejects.toThrow(
    "Jira failed",
  );
});
