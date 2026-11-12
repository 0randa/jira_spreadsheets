import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const {
  addSheet,
  addCapacitySheet,
  addFromJiraSheet,
  deleteSheetColumns,
  deleteSheetRows,
  ensureMigrated,
  insertSheetColumns,
  insertSheetRows,
  loadSheet,
  markProjectSheetSeen,
  notifySheet,
  saveSheetCells,
  saveSheetLayout,
  searchCapacityIssues,
} = vi.hoisted(() => ({
  addSheet: vi.fn(),
  addCapacitySheet: vi.fn(),
  addFromJiraSheet: vi.fn(),
  deleteSheetColumns: vi.fn(),
  deleteSheetRows: vi.fn(),
  ensureMigrated: vi.fn(),
  insertSheetColumns: vi.fn(),
  insertSheetRows: vi.fn(),
  loadSheet: vi.fn(),
  markProjectSheetSeen: vi.fn(),
  notifySheet: vi.fn(),
  saveSheetCells: vi.fn(),
  saveSheetLayout: vi.fn(),
  searchCapacityIssues: vi.fn(),
}));
vi.mock("../../src/services/sheet", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/services/sheet")>(),
  addSheet,
  deleteSheetColumns,
  loadSheet,
  markProjectSheetSeen,
  saveSheetCells,
  saveSheetLayout,
  deleteSheetRows,
  insertSheetColumns,
  insertSheetRows,
}));
vi.mock("../../src/services/capacity", () => ({ addCapacitySheet }));
vi.mock("../../src/clients/jira", () => ({ searchCapacityIssues, searchFromJiraIssues: vi.fn() }));
vi.mock("../../src/services/fromJira", () => ({ addFromJiraSheet }));
vi.mock("../../src/clients/realtime", () => ({ notifySheet }));
vi.mock("../../src/repositories/migrations", () => ({ ensureMigrated }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/repositories/cells", () => ({}));
vi.mock("../../src/repositories/jiraRows", () => ({ listJiraRows: vi.fn() }));

import {
  createSheet,
  deleteColumns,
  getSheet,
  markSheetSeen,
  saveCells,
  saveSheetLayout as saveLayout,
  deleteRows,
  insertColumns,
  insertRows,
} from "../../src/resolvers/sheet";

const request = (payload: unknown): Request => ({
  payload,
  context: {
    accountId: "abc",
    extension: { project: { id: "10000", key: "TEST" } },
  },
} as Request);

beforeEach(() => vi.clearAllMocks());

test("creation forwards configuration and uses the trusted project context", async () => {
  const response = { sheet: { id: "s1", name: "Sheet 1", type: "blank", order: 0 } };
  addSheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "blank", projectId: "other" })))
    .toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(addSheet).toHaveBeenCalledWith("10000", "blank", expect.any(Object), undefined);
  expect(addCapacitySheet).not.toHaveBeenCalled();
});

test("sprint capacity creation fills its rows from Jira", async () => {
  const config = { sprintId: 42 };
  const response = { sheet: { id: "s1", name: "Sheet 1", type: "sprint_capacity", order: 0 } };
  addCapacitySheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "sprint_capacity", config, projectId: "other" })))
    .toEqual(response);
  expect(addCapacitySheet).toHaveBeenCalledWith(
    "10000",
    config,
    expect.any(Object),
    searchCapacityIssues,
  );
  expect(addSheet).not.toHaveBeenCalled();
});

test.each([undefined, null, [], "blank", 42])("malformed creation payload is rejected: %s", async payload => {
  await expect(createSheet(request(payload))).rejects.toThrow("requires an object payload");
  expect(ensureMigrated).not.toHaveBeenCalled();
  expect(addSheet).not.toHaveBeenCalled();
});

test("deleting columns forwards the range with the trusted context", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  deleteSheetColumns.mockResolvedValueOnce(response);

  expect(await deleteColumns(request({
    sheetId: "s1", startCol: 2, count: 1, projectId: "other",
  }))).toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(deleteSheetColumns).toHaveBeenCalledWith(
    "10000", "abc", "s1", { startCol: 2, count: 1 }, expect.any(Object),
  );
});

test("getSheet reads the last visit for the user in context", async () => {
  const response = { sheet: { id: "s1" }, cells: [], lastSeenAt: null };
  loadSheet.mockResolvedValueOnce(response);

  expect(await getSheet(request({ sheetId: "s1", accountId: "other" })))
    .toEqual(response);
  expect(loadSheet).toHaveBeenCalledWith(
    "10000", expect.any(Object), "s1", expect.any(Object), "abc",
  );
});

test("marking seen uses the trusted project and user, not the payload", async () => {
  markProjectSheetSeen.mockResolvedValueOnce({ ok: true });

  expect(await markSheetSeen(request({
    sheetId: "s1", projectId: "other", accountId: "other",
  }))).toEqual({ ok: true });
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(markProjectSheetSeen).toHaveBeenCalledWith(
    "10000", "abc", "s1", expect.any(Object),
  );
});

test("marking seen needs a sheetId", async () => {
  await expect(markSheetSeen(request({}))).rejects.toThrow("sheetId is required.");
  expect(markProjectSheetSeen).not.toHaveBeenCalled();
});

test("deleting columns needs a sheetId", async () => {
  await expect(deleteColumns(request({ startCol: 2, count: 1 })))
    .rejects.toThrow("sheetId is required.");
  expect(deleteSheetColumns).not.toHaveBeenCalled();
});

test("From Jira creation uses the issue-row workflow in the trusted project", async () => {
  const response = { sheet: { id: "s1", type: "from_jira", name: "Sheet 1", order: 0 } };
  addFromJiraSheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "from_jira", projectId: "other" }))).toEqual(response);
  expect(addFromJiraSheet).toHaveBeenCalledWith("10000", expect.any(Object), expect.any(Function));
  expect(addSheet).not.toHaveBeenCalled();
});

test("saving widths forwards them with the trusted project", async () => {
  saveSheetLayout.mockResolvedValueOnce({ columnWidths: { "2": 240 } });

  expect(await saveLayout(request({
    sheetId: "s1", columnWidths: { "2": 240 }, projectId: "other",
  }))).toEqual({ columnWidths: { "2": 240 } });
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(saveSheetLayout).toHaveBeenCalledWith(
    "10000", "s1", { "2": 240 }, expect.any(Object),
  );
});

test("saving widths needs a sheetId and columnWidths", async () => {
  await expect(saveLayout(request({ columnWidths: { "2": 240 } })))
    .rejects.toThrow("sheetId is required.");
  await expect(saveLayout(request({ sheetId: "s1" })))
    .rejects.toThrow("saveSheetLayout requires columnWidths.");
  expect(saveSheetLayout).not.toHaveBeenCalled();
});

test("deleting rows forwards the range with the trusted context", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  deleteSheetRows.mockResolvedValueOnce(response);

  expect(await deleteRows(request({
    sheetId: "s1", startRow: 4, count: 2, projectId: "other",
  }))).toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(deleteSheetRows).toHaveBeenCalledWith(
    "10000", "abc", "s1", { startRow: 4, count: 2 }, expect.any(Object),
  );
});

test("deleting rows needs a sheetId", async () => {
  await expect(deleteRows(request({ startRow: 4, count: 2 })))
    .rejects.toThrow("sheetId is required.");
  expect(deleteSheetRows).not.toHaveBeenCalled();
});

test("saving cells tells other viewers after the save", async () => {
  const order: string[] = [];
  saveSheetCells.mockImplementationOnce(async () => {
    order.push("save");
    return { results: [{ rowIdx: 0, colIdx: 0, ok: true }] };
  });
  notifySheet.mockImplementationOnce(async () => { order.push("notify"); });

  await saveCells(request({ sheetId: "s1", cells: [] }));

  expect(order).toEqual(["save", "notify"]);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "cell_changed");
});

test("saving cells stays quiet when nothing saved", async () => {
  saveSheetCells.mockResolvedValueOnce({
    results: [{ rowIdx: 0, colIdx: 0, ok: false, error: "Bad cell" }],
  });
  await saveCells(request({ sheetId: "s1", cells: [] }));

  saveSheetCells.mockRejectedValueOnce(new Error("Database down"));
  await expect(saveCells(request({ sheetId: "s1", cells: [] })))
    .rejects.toThrow("Database down");

  expect(notifySheet).not.toHaveBeenCalled();
});

test("deleting rows or columns tells other viewers, a failed delete doesn't", async () => {
  deleteSheetColumns.mockResolvedValueOnce({ sheet: { id: "s1" }, cells: [] });
  deleteSheetRows.mockResolvedValueOnce({ sheet: { id: "s1" }, cells: [] });
  await deleteColumns(request({ sheetId: "s1", startCol: 2, count: 1 }));
  await deleteRows(request({ sheetId: "s1", startRow: 4, count: 2 }));
  expect(notifySheet).toHaveBeenCalledTimes(2);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "cell_changed");

  deleteSheetRows.mockRejectedValueOnce(new Error("Bad range"));
  await expect(deleteRows(request({ sheetId: "s1", startRow: 4, count: 2 })))
    .rejects.toThrow("Bad range");
  expect(notifySheet).toHaveBeenCalledTimes(2);
});

test("inserting rows or columns forwards the range and tells other viewers", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  insertSheetRows.mockResolvedValueOnce(response);
  insertSheetColumns.mockResolvedValueOnce(response);

  expect(await insertRows(request({
    sheetId: "s1", startRow: 4, count: 2, projectId: "other",
  }))).toEqual(response);
  await insertColumns(request({ sheetId: "s1", startCol: 2, count: 1 }));

  expect(insertSheetRows).toHaveBeenCalledWith(
    "10000", "abc", "s1", { startRow: 4, count: 2 }, expect.any(Object),
  );
  expect(insertSheetColumns).toHaveBeenCalledWith(
    "10000", "abc", "s1", { startCol: 2, count: 1 }, expect.any(Object),
  );
  expect(notifySheet).toHaveBeenCalledTimes(2);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "cell_changed");
});
