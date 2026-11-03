import { beforeEach, expect, test, vi } from "vitest";
import type { SheetRow } from "../../src/services/sheet";

const { execute, prepare, bindParams } = vi.hoisted(() => ({ execute: vi.fn(), prepare: vi.fn(), bindParams: vi.fn() }));
vi.mock("@forge/sql", () => ({
  sql: { prepare: (query: string) => { prepare(query); return { bindParams: (...params: unknown[]) => { bindParams(...params); return { execute }; } }; } },
}));

import {
  insertSheet,
  findSheet,
  findSprintSheetProjects,
  listSheets,
  updateSheetName,
  removeSheetData,
  saveColumnWidths,
  markJiraSync,
  readLastSeen,
  markSeen,
} from "../../src/repositories/sheets";

const sheet: SheetRow = {
  id: "s1", projectId: "10000", name: "Sheet 1", type: "blank", order: 0,
};

beforeEach(() => { execute.mockReset(); prepare.mockClear(); bindParams.mockClear(); });

test.each(["name", "order"])("a duplicate project %s can be retried across Forge error shapes", async index => {
  const sqlMessage = `Duplicate entry '10000-0' for key 'sheets.uq_sheets_project_${index}'`;
  const debug = { code: "ER_DUP_ENTRY", errno: 1062, sqlMessage };
  const errors = [
    new Error(sqlMessage),
    Object.assign(new Error("Unknown SQL execution error"), {
      code: "SQL_EXECUTION_ERROR", context: { debug },
    }),
    Object.assign(new Error("Unknown SQL execution error"), {
      code: "SQL_EXECUTION_ERROR", debug,
    }),
  ];
  for (const error of errors) {
    execute.mockRejectedValueOnce(error);
    await expect(insertSheet(sheet)).resolves.toBe(false);
  }
});

test.each([
  "Duplicate entry 's1' for key 'PRIMARY'",
  "Duplicate entry 'value' for key 'unrelated_unique_index'",
  "Query timed out",
  "Table doesn't exist",
])("unrelated database failures are not swallowed: %s", async message => {
  const error = new Error(message);
  execute.mockRejectedValueOnce(error);
  await expect(insertSheet(sheet)).rejects.toBe(error);
  expect(execute).toHaveBeenCalledTimes(1);
});

test("a successful insert is acknowledged", async () => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });
  await expect(insertSheet(sheet)).resolves.toBe(true);
});


test("rename updates the sheet name within its project", async () => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });

  await expect(updateSheetName("p1", "s1", "Planning")).resolves.toBe(true);

  expect(prepare).toHaveBeenCalledWith(
    "UPDATE sheets SET name = ? WHERE id = ? AND project_id = ?",
  );
  expect(bindParams).toHaveBeenCalledWith("Planning", "s1", "p1");
  expect(execute).toHaveBeenCalledTimes(1);
});

test("rename classifies only name-index collisions, not order or other SQL errors", async () => {
  execute.mockRejectedValueOnce(new Error("Duplicate entry 'name' for key 'sheets.uq_sheets_project_name'"));
  expect(await updateSheetName("p1", "s1", "Name")).toBe(false);
  expect(bindParams).toHaveBeenLastCalledWith("Name", "s1", "p1");
  execute.mockRejectedValueOnce(new Error("Duplicate entry '0' for key 'sheets.uq_sheets_project_order'"));
  await expect(updateSheetName("p1", "s1", "Name")).rejects.toThrow();
});

test("deletion scopes every child to the verified project and removes the parent last", async () => {
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  await removeSheetData("p1", "s1");
  expect(prepare.mock.calls[0][0]).toContain("capacity_token = 'deleting'");
  expect(prepare.mock.calls.slice(1).map(([query]) => query.match(/DELETE FROM (\w+)/)?.[1]))
    .toEqual(["jira_row_inputs", "jira_rows", "sheet_user_state", "cells", "sheets"]);
  for (const [query] of prepare.mock.calls.slice(1, 5)) {
    expect(query).toContain("WHERE sheet_id = ?");
    expect(query).toContain("project_id = ?");
  }
  expect(bindParams.mock.calls).toEqual([
    ["s1", "p1"],
    ["s1", "s1", "p1"], ["s1", "s1", "p1"], ["s1", "s1", "p1"], ["s1", "s1", "p1"], ["s1", "p1"],
  ]);
});

test("partial deletion stops before removing the parent and can restart safely", async () => {
  execute.mockResolvedValueOnce({ rows: {} }).mockRejectedValueOnce(new Error("SQL timeout"));
  await expect(removeSheetData("p1", "s1")).rejects.toThrow("SQL timeout");
  expect(prepare).toHaveBeenCalledTimes(2);
  execute.mockResolvedValue({ rows: { affectedRows: 0 } });
  await removeSheetData("p1", "s1");
  expect(prepare.mock.calls.at(-1)?.[0]).toBe("DELETE FROM sheets WHERE id = ? AND project_id = ?");
});


test.each<[SheetRow["type"], SheetRow["config"]]>([
  ["blank", undefined],
  ["import_csv", undefined],
  ["sprint_capacity", { sprintId: 42 }],
  ["sprint_capacity", { sprintId: 42, customColumns: [{ id: "custom:notes", name: "Notes" }] }],
  ["from_jira", { jql: "status = Open", editorMode: "raw" }],
])("%s configuration survives SQL serialization and reload", async (type, config) => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });
  await insertSheet({ ...sheet, type, config });
  expect(prepare.mock.calls[0][0]).toContain("config_json");
  const params = bindParams.mock.calls[0];
  expect(params.slice(0, 5)).toEqual([sheet.id, sheet.projectId, sheet.name, type, sheet.order]);
  const configJson = params[5];
  expect(configJson).toBe(config === undefined ? null : JSON.stringify(config));

  const stored = { ...sheet, type, configJson };
  execute.mockResolvedValueOnce({ rows: [stored] });
  const found = await findSheet(sheet.id);
  expect(found?.config).toEqual(config);
  expect(found).not.toHaveProperty("configJson");
  expect(prepare.mock.calls.at(-1)?.[0]).toContain("config_json AS configJson");

  execute.mockResolvedValueOnce({ rows: [stored] });
  expect(await listSheets(sheet.projectId)).toEqual([found]);
});

test("missing sheets and existing sheets with null configuration remain readable", async () => {
  execute.mockResolvedValueOnce({ rows: [] });
  expect(await findSheet("missing")).toBeNull();
  execute.mockResolvedValueOnce({ rows: [{ ...sheet, configJson: null }] });
  expect(await findSheet(sheet.id)).toEqual(sheet);
});

test.each(['{broken', '{"sprintId":0}'])("invalid stored configuration fails explicitly: %s", async configJson => {
  execute.mockResolvedValueOnce({ rows: [{ ...sheet, type: "sprint_capacity", configJson }] });
  await expect(findSheet(sheet.id)).rejects.toThrow();
});

test("column widths merge into config_json in one bound statement", async () => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });

  await saveColumnWidths("s1", { "2": 240, "3": null });

  expect(prepare).toHaveBeenCalledTimes(1);
  expect(prepare.mock.calls[0][0]).toContain(
    "JSON_MERGE_PATCH(COALESCE(config_json, '{}'), ?)",
  );
  expect(bindParams).toHaveBeenCalledWith(
    '{"columnWidths":{"2":240,"3":null}}',
    "s1",
  );
});

test.each([
  [true, true, 1, 1],
  [false, false, 0, 0],
])("a cell refresh marks the sheet in one bound statement (changed %s, complete %s)", async (changed, complete, changedFlag, completeFlag) => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });

  await markJiraSync("s1", new Date("2026-11-02T10:00:09.123Z"), changed, complete);

  const sent = String(prepare.mock.calls[0][0]).replace(/\s+/g, " ");
  expect(prepare).toHaveBeenCalledTimes(1);
  // a change moves jira_changed_at, otherwise it keeps its value
  expect(sent).toContain("jira_changed_at = IF(? = 1, CURRENT_TIMESTAMP(3), jira_changed_at)");
  // last checked only on a full run, and never back to an older start
  expect(sent).toContain("last_synced_at = IF( ? = 1 AND (last_synced_at IS NULL OR last_synced_at < ?), ?, last_synced_at)");
  expect(sent).toContain("updated_at = updated_at");
  expect(sent).toContain("WHERE id = ?");
  const started = "2026-11-02 10:00:09.123";
  expect(bindParams).toHaveBeenCalledWith(changedFlag, completeFlag, started, started, "s1");
});

test("last seen is read for one user on one sheet, null when never marked", async () => {
  execute
    .mockResolvedValueOnce({ rows: [{ lastSeenAt: "2026-11-02 09:00:00.000" }] })
    .mockResolvedValueOnce({ rows: [] });

  expect(await readLastSeen("s1", "abc")).toBe("2026-11-02 09:00:00.000");
  expect(await readLastSeen("s1", "new")).toBeNull();

  const sent = String(prepare.mock.calls[0][0]).replace(/\s+/g, " ");
  expect(sent).toContain("SELECT last_seen_at AS lastSeenAt FROM sheet_user_state WHERE sheet_id = ? AND account_id = ?");
  expect(bindParams).toHaveBeenNthCalledWith(1, "s1", "abc");
});

test("marking seen is one bound upsert, so a retry is safe", async () => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });

  await markSeen("s1", "abc");

  const sent = String(prepare.mock.calls[0][0]).replace(/\s+/g, " ");
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(sent).toContain("INSERT INTO sheet_user_state (sheet_id, account_id, last_seen_at) VALUES (?, ?, CURRENT_TIMESTAMP(3))");
  expect(sent).toContain("ON DUPLICATE KEY UPDATE last_seen_at = CURRENT_TIMESTAMP(3)");
  expect(bindParams).toHaveBeenCalledWith("s1", "abc");
});

test("a blank sheet with only widths loads them and no config", async () => {
  const configJson = '{"columnWidths":{"0":240}}';
  execute.mockResolvedValueOnce({ rows: [{ ...sheet, configJson }] });

  const found = await findSheet(sheet.id);

  expect(found?.columnWidths).toEqual({ "0": 240 });
  expect(found).not.toHaveProperty("config");
});

test("a sprint sheet with widths loads both", async () => {
  const configJson = '{"sprintId":42,"columnWidths":{"1":80}}';
  execute.mockResolvedValueOnce({
    rows: [{ ...sheet, type: "sprint_capacity", configJson }],
  });

  const found = await findSheet(sheet.id);

  expect(found?.config).toEqual({ sprintId: 42 });
  expect(found?.columnWidths).toEqual({ "1": 80 });
});

test("sprint sheets are found by the sprint id in their config", async () => {
  execute.mockResolvedValueOnce({ rows: [{ projectId: "10000" }, { projectId: "10001" }] });

  expect(await findSprintSheetProjects(42)).toEqual(["10000", "10001"]);
  expect(prepare.mock.calls.at(-1)?.[0]).toContain("JSON_EXTRACT(config_json, '$.sprintId') = ?");
  expect(prepare.mock.calls.at(-1)?.[0]).toContain("sheet_type = 'sprint_capacity'");
  expect(bindParams).toHaveBeenLastCalledWith(42);
});
