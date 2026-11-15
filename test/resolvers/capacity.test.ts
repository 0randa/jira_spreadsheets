import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const handlers = vi.hoisted(() => ({
  addProjectCustomColumn: vi.fn(),
  renameProjectCustomColumn: vi.fn(),
  deleteProjectCustomColumn: vi.fn(),
  saveProjectRowInputs: vi.fn(),
  listProjectSprints: vi.fn(),
  findUsedSprintIds: vi.fn(),
  listSheets: vi.fn(),
  ensureMigrated: vi.fn(),
  notifySheet: vi.fn(),
}));
vi.mock("../../src/services/capacity", () => handlers);
vi.mock("../../src/services/sprint", () => handlers);
vi.mock("../../src/repositories/migrations", () => handlers);
vi.mock("../../src/clients/realtime", () => handlers);
vi.mock("../../src/repositories/sheets", () => handlers);
vi.mock("../../src/repositories/jiraRows", () => ({}));
vi.mock("../../src/clients/jira", () => ({
  listProjectBoards: vi.fn(),
  listBoardSprints: vi.fn(),
}));
import {
  addCustomColumn,
  deleteCustomColumn,
  renameCustomColumn,
  saveRowInputs,
} from "../../src/resolvers/capacity";
import { listSprints } from "../../src/resolvers/sprint";

const request = (payload: unknown): Request =>
  ({
    payload,
    context: {
      accountId: "viewer",
      extension: {
        project: {
          id: "10000",
          key: "TEST",
        },
      },
    },
  }) as Request;

beforeEach(() => vi.clearAllMocks());

test("slice 1: list resolver uses Forge context and wraps the service result", async () => {
  handlers.listProjectSprints.mockResolvedValueOnce([
    {
      id: 42,
      name: "Sprint",
      state: "active",
    },
  ]);
  const projectSheets = [{ id: "s1" }];
  handlers.listSheets.mockResolvedValueOnce(projectSheets);
  handlers.findUsedSprintIds.mockReturnValueOnce([42]);
  expect(await listSprints(request({ projectId: "attacker" }))).toEqual({
    sprints: [
      {
        id: 42,
        name: "Sprint",
        state: "active",
      },
    ],
    usedSprintIds: [42],
  });
  expect(handlers.listProjectSprints).toHaveBeenCalledWith(
    "10000",
    expect.any(Object),
  );
  // used sprints are read from the trusted project's sheets, not the payload
  expect(handlers.listSheets).toHaveBeenCalledWith("10000");
  expect(handlers.findUsedSprintIds).toHaveBeenCalledWith(projectSheets);
});

test("slices 5/7/8: mutations forward changed data with trusted project and user", async () => {
  handlers.saveProjectRowInputs.mockResolvedValueOnce({ saved: 1 });
  const inputs = [
    {
      rowKey: "assignee:a",
      columnKey: "available_hours",
      value: 24,
    },
  ];
  await saveRowInputs(
    request({
      sheetId: "s1",
      inputs,
      projectId: "attacker",
      accountId: "attacker",
    }),
  );
  expect(handlers.saveProjectRowInputs).toHaveBeenCalledWith(
    "10000",
    "viewer",
    "s1",
    inputs,
    expect.any(Object),
  );
  await addCustomColumn(
    request({
      sheetId: "s1",
      name: "Notes",
      index: 0,
    }),
  );
  expect(handlers.addProjectCustomColumn).toHaveBeenCalledWith(
    "10000",
    "s1",
    "Notes",
    expect.any(Object),
    0,
  );
  await renameCustomColumn(
    request({
      sheetId: "s1",
      columnKey: "custom:a",
      name: "Renamed",
    }),
  );
  expect(handlers.renameProjectCustomColumn).toHaveBeenCalledWith(
    "10000",
    "s1",
    "custom:a",
    "Renamed",
    expect.any(Object),
  );
  await deleteCustomColumn(
    request({
      sheetId: "s1",
      columnKey: "custom:a",
    }),
  );
  expect(handlers.deleteProjectCustomColumn).toHaveBeenCalledWith(
    "10000",
    "s1",
    "custom:a",
    expect.any(Object),
  );
  expect(handlers.ensureMigrated).toHaveBeenCalledTimes(4);
  // each saved change tells the project's other viewers
  expect(handlers.notifySheet).toHaveBeenCalledTimes(4);
  expect(handlers.notifySheet).toHaveBeenCalledWith(
    "10000",
    "s1",
    "cell_changed",
  );
});

test("a row save that saved nothing tells no one", async () => {
  handlers.saveProjectRowInputs.mockResolvedValueOnce({ saved: 0 });
  await saveRowInputs(request({ sheetId: "s1", inputs: [] }));
  expect(handlers.notifySheet).not.toHaveBeenCalled();
});

test("invalid context and missing sheet IDs reject before mutation", async () => {
  await expect(saveRowInputs(request({}))).rejects.toThrow("sheetId");
  await expect(
    listSprints({
      context: {},
      payload: {},
    } as Request),
  ).rejects.toThrow("No Jira project");
  expect(handlers.saveProjectRowInputs).not.toHaveBeenCalled();
});
