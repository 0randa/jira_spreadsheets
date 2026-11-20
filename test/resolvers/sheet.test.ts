import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const {
  addSheet,
  addCapacitySheet,
  addFromJiraSheet,
  deleteProjectSheet,
  deleteSheetLines,
  ensureMigrated,
  insertSheetLines,
  loadSheet,
  markProjectSheetSeen,
  notifySheet,
  renameProjectSheet,
  saveSheetCells,
  searchCapacityIssues,
} = vi.hoisted(() => ({
  addSheet: vi.fn(),
  addCapacitySheet: vi.fn(),
  addFromJiraSheet: vi.fn(),
  deleteProjectSheet: vi.fn(),
  deleteSheetLines: vi.fn(),
  ensureMigrated: vi.fn(),
  insertSheetLines: vi.fn(),
  loadSheet: vi.fn(),
  markProjectSheetSeen: vi.fn(),
  notifySheet: vi.fn(),
  renameProjectSheet: vi.fn(),
  saveSheetCells: vi.fn(),
  searchCapacityIssues: vi.fn(),
}));
vi.mock("../../src/services/sheet", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/services/sheet")>(),
  addSheet,
  deleteProjectSheet,
  deleteSheetLines,
  loadSheet,
  markProjectSheetSeen,
  renameProjectSheet,
  saveSheetCells,
  insertSheetLines,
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
  deleteSheet,
  getSheet,
  markSheetSeen,
  saveCells,
  deleteRows,
  insertColumns,
  insertRows,
  renameSheet,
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
  expect(notifySheet).toHaveBeenCalledExactlyOnceWith("10000", "s1", "tabs_changed");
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
  expect(notifySheet).not.toHaveBeenCalled();
});

test("deleting columns forwards the range with the trusted context", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  deleteSheetLines.mockResolvedValueOnce(response);

  expect(await deleteColumns(request({
    sheetId: "s1", startCol: 2, count: 1, projectId: "other",
  }))).toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(deleteSheetLines).toHaveBeenCalledWith(
    "10000", "abc", "s1", "col", 2, 1, expect.any(Object),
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
  expect(deleteSheetLines).not.toHaveBeenCalled();
});

test("From Jira creation uses the issue-row workflow in the trusted project", async () => {
  const response = { sheet: { id: "s1", type: "from_jira", name: "Sheet 1", order: 0 } };
  addFromJiraSheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "from_jira", projectId: "other" }))).toEqual(response);
  expect(addFromJiraSheet).toHaveBeenCalledWith("10000", expect.any(Object), expect.any(Function));
  expect(addSheet).not.toHaveBeenCalled();
});

test("deleting rows forwards the range with the trusted context", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  deleteSheetLines.mockResolvedValueOnce(response);

  expect(await deleteRows(request({
    sheetId: "s1", startRow: 4, count: 2, projectId: "other",
  }))).toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(deleteSheetLines).toHaveBeenCalledWith(
    "10000", "abc", "s1", "row", 4, 2, expect.any(Object),
  );
});

test("deleting rows needs a sheetId", async () => {
  await expect(deleteRows(request({ startRow: 4, count: 2 })))
    .rejects.toThrow("sheetId is required.");
  expect(deleteSheetLines).not.toHaveBeenCalled();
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
  deleteSheetLines.mockResolvedValueOnce({ sheet: { id: "s1" }, cells: [] });
  deleteSheetLines.mockResolvedValueOnce({ sheet: { id: "s1" }, cells: [] });
  await deleteColumns(request({ sheetId: "s1", startCol: 2, count: 1 }));
  await deleteRows(request({ sheetId: "s1", startRow: 4, count: 2 }));
  expect(notifySheet).toHaveBeenCalledTimes(2);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "cell_changed");

  deleteSheetLines.mockRejectedValueOnce(new Error("Bad range"));
  await expect(deleteRows(request({ sheetId: "s1", startRow: 4, count: 2 })))
    .rejects.toThrow("Bad range");
  expect(notifySheet).toHaveBeenCalledTimes(2);
});

test("inserting rows or columns forwards the range and tells other viewers", async () => {
  const response = { sheet: { id: "s1" }, cells: [] };
  insertSheetLines.mockResolvedValueOnce(response);
  insertSheetLines.mockResolvedValueOnce(response);

  expect(await insertRows(request({
    sheetId: "s1", startRow: 4, count: 2, projectId: "other",
  }))).toEqual(response);
  await insertColumns(request({ sheetId: "s1", startCol: 2, count: 1 }));

  expect(insertSheetLines).toHaveBeenCalledWith(
    "10000", "abc", "s1", "row", 4, 2, expect.any(Object),
  );
  expect(insertSheetLines).toHaveBeenCalledWith(
    "10000", "abc", "s1", "col", 2, 1, expect.any(Object),
  );
  expect(notifySheet).toHaveBeenCalledTimes(2);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "cell_changed");
});

test("renaming or deleting a tab tells other viewers", async () => {
  renameProjectSheet.mockResolvedValueOnce({ sheet: { id: "s1", name: "Plan" } });
  deleteProjectSheet.mockResolvedValueOnce({ deletedSheetId: "s1" });

  await renameSheet(request({ sheetId: "s1", name: "Plan", projectId: "other" }));
  await deleteSheet(request({ sheetId: "s1" }));

  expect(renameProjectSheet).toHaveBeenCalledWith("10000", "s1", "Plan", expect.any(Object));
  expect(deleteProjectSheet).toHaveBeenCalledWith("10000", "s1", expect.any(Object));
  expect(notifySheet).toHaveBeenCalledTimes(2);
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "tabs_changed");
});

test("a rename or delete that comes back with an error tells no one", async () => {
  const failure = { error: { code: "NAME_CONFLICT", message: "Taken." } };
  renameProjectSheet.mockResolvedValueOnce(failure);
  deleteProjectSheet.mockResolvedValueOnce(failure);

  expect(await renameSheet(request({ sheetId: "s1", name: "Plan" }))).toEqual(failure);
  expect(await deleteSheet(request({ sheetId: "s1" }))).toEqual(failure);
  expect(notifySheet).not.toHaveBeenCalled();
});

test("a failed create tells no one", async () => {
  addSheet.mockRejectedValueOnce(new Error("Database down"));

  await expect(createSheet(request({ type: "blank" }))).rejects.toThrow("Database down");
  expect(notifySheet).not.toHaveBeenCalled();
});
