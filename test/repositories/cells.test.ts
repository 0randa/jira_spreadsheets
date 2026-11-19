import { beforeEach, expect, test, vi } from "vitest";

const { execute, prepare, bindParams } = vi.hoisted(() => ({ execute: vi.fn(), prepare: vi.fn(), bindParams: vi.fn() }));
vi.mock("@forge/sql", () => ({
  sql: { prepare: (query: string) => { prepare(query); return { bindParams: (...params: unknown[]) => { bindParams(...params); return { execute }; } }; } },
}));

import { clearCells, deleteLines, formatCells, insertLines, listCells, saveResults, upsertCells } from "../../src/repositories/cells";

// a query with its whitespace squashed, so tests can match on it
const query = (call: number) => String(prepare.mock.calls[call][0]).replace(/\s+/g, " ");

beforeEach(() => {
  execute.mockReset();
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  prepare.mockClear();
  bindParams.mockClear();
});

test("clearing empties the cells, then deletes the ones with no formatting", async () => {
  await clearCells("s1", [{ rowIdx: 0, colIdx: 1 }, { rowIdx: 2, colIdx: 3 }], "abc");

  expect(prepare).toHaveBeenCalledTimes(2);
  expect(query(0)).toContain("UPDATE cells SET kind = 'empty', value = NULL, cached_result = NULL, jql_last_synced_at = NULL, jql_changed_at = NULL, updated_by = ?");
  expect(bindParams).toHaveBeenNthCalledWith(1, "abc", "s1", 0, 1, 2, 3);
  expect(query(1)).toContain("DELETE FROM cells");
  expect(query(1)).toContain("kind = 'empty' AND is_bold = FALSE AND is_italic = FALSE AND font_size IS NULL AND font_color IS NULL");
  expect(query(1)).toContain("AND is_strikethrough = FALSE AND fill_color IS NULL AND h_align IS NULL AND font_family IS NULL AND borders IS NULL");
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 0, 1, 2, 3);
});

test("saving content sets the jql result per row, clearing it when none is sent", async () => {
  await upsertCells("s1", [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "5" },
    { rowIdx: 0, colIdx: 1, kind: "jql", value: "{}", result: 7 },
  ], "abc");

  expect(query(0)).toContain("(sheet_id, row_idx, col_idx, kind, value, updated_by, cached_result, jql_last_synced_at, jql_changed_at)");
  expect(query(0)).toContain("(?, ?, ?, ?, ?, ?, ?, IF(? = 1, CURRENT_TIMESTAMP(3), NULL), IF(? = 1, CURRENT_TIMESTAMP(3), NULL))");
  expect(query(0)).toContain("value = VALUES(value), value_type = NULL, cached_result = VALUES(cached_result), jql_last_synced_at = VALUES(jql_last_synced_at), jql_changed_at = VALUES(jql_changed_at), updated_by = VALUES(updated_by)");
  expect(bindParams).toHaveBeenCalledWith(
    "s1", 0, 0, "manual", "5", "abc", null, 0, 0,
    "s1", 0, 1, "jql", "{}", "abc", "7", 1, 1,
  );
});

test("listing reads the saved result and turns dates into iso strings", async () => {
  execute.mockResolvedValueOnce({
    rows: [{
      rowIdx: 0, colIdx: 0, kind: "jql", value: "{}", isBold: 0, isItalic: 0,
      fontSize: null, fontColor: null, isStrikethrough: 0, fillColor: null,
      hAlign: null, fontFamily: null, borders: null, cachedResult: "53",
      syncedAt: new Date("2026-10-30T04:12:00.000Z"), updatedBy: null,
      updatedAt: "2026-10-30 04:12:00.000",
    }],
  });

  const [row] = await listCells("s1");

  expect(query(0)).toContain("cached_result AS cachedResult, jql_last_synced_at AS syncedAt");
  expect(row.cachedResult).toBe("53");
  expect(row.syncedAt).toBe("2026-10-30T04:12:00.000Z");
});

test("formatting names only the sent columns and binds their values", async () => {
  await formatCells("s1", [{ rowIdx: 0, colIdx: 0 }, { rowIdx: 0, colIdx: 1 }], { isBold: true, fontColor: null }, "abc");

  expect(prepare).toHaveBeenCalledTimes(1);
  expect(query(0)).toContain("(sheet_id, row_idx, col_idx, kind, value, updated_by, is_bold, font_color)");
  expect(query(0)).toContain("VALUES (?, ?, ?, 'empty', NULL, ?, ?, ?), (?, ?, ?, 'empty', NULL, ?, ?, ?)");
  expect(query(0)).toContain("ON DUPLICATE KEY UPDATE is_bold = VALUES(is_bold), font_color = VALUES(font_color), updated_by = VALUES(updated_by)");
  expect(query(0)).not.toContain("font_size");
  expect(query(0)).not.toContain("kind = VALUES");
  expect(bindParams).toHaveBeenCalledWith("s1", 0, 0, "abc", true, null, "s1", 0, 1, "abc", true, null);
});

test("the new styles map to their own columns", async () => {
  await formatCells("s1", [{ rowIdx: 0, colIdx: 0 }], { fillColor: "#FFF59D", hAlign: "center" }, "abc");

  expect(query(0)).toContain("(sheet_id, row_idx, col_idx, kind, value, updated_by, fill_color, h_align)");
  expect(query(0)).toContain("ON DUPLICATE KEY UPDATE fill_color = VALUES(fill_color), h_align = VALUES(h_align), updated_by = VALUES(updated_by)");
  expect(query(0)).not.toContain("is_strikethrough");
  expect(query(0)).not.toContain("font_family");
  expect(bindParams).toHaveBeenCalledWith("s1", 0, 0, "abc", "#FFF59D", "center");
});

test("borders are bound as json text in their own column", async () => {
  await formatCells("s1", [{ rowIdx: 0, colIdx: 0 }, { rowIdx: 0, colIdx: 1 }], { borders: { top: { color: "#000000", style: "thin" } } }, "abc");
  await formatCells("s1", [{ rowIdx: 1, colIdx: 0 }], { borders: null }, "abc");

  expect(query(0)).toContain("(sheet_id, row_idx, col_idx, kind, value, updated_by, borders)");
  expect(query(0)).toContain("ON DUPLICATE KEY UPDATE borders = VALUES(borders), updated_by = VALUES(updated_by)");
  const json = '{"top":{"color":"#000000","style":"thin"}}';
  expect(bindParams).toHaveBeenNthCalledWith(1, "s1", 0, 0, "abc", json, "s1", 0, 1, "abc", json);
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 1, 0, "abc", null);
});

test("formatting with no fields sent does nothing", async () => {
  await formatCells("s1", [{ rowIdx: 0, colIdx: 0 }], {}, "abc");

  expect(prepare).not.toHaveBeenCalled();
});

// the first unpark finds nothing parked, the last one finds the moved cells
const parkedAfterMove = (cells: { rowIdx: number; colIdx: number }[]) => {
  execute
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: { affectedRows: 1 } })
    .mockResolvedValueOnce({ rows: { affectedRows: 1 } })
    .mockResolvedValueOnce({ rows: cells });
};

test("deleting columns drops them, then parks and unparks the rest", async () => {
  parkedAfterMove([{ rowIdx: 0, colIdx: -3 }]);
  await deleteLines("s1", "col_idx", 2, 3);

  expect(prepare).toHaveBeenCalledTimes(6);
  expect(query(0)).toContain("SELECT row_idx AS rowIdx, col_idx AS colIdx FROM cells WHERE sheet_id = ? AND col_idx < 0");
  expect(query(1)).toContain("DELETE FROM cells WHERE sheet_id = ? AND col_idx >= ? AND col_idx < ?");
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 2, 5);
  expect(query(2)).toContain("UPDATE cells SET col_idx = -(col_idx - ?) - 1 WHERE sheet_id = ? AND col_idx >= ?");
  expect(bindParams).toHaveBeenNthCalledWith(3, 3, "s1", 5);
  // a save that landed at the moved cell's spot mid-move is dropped first
  expect(query(4)).toContain("DELETE FROM cells WHERE sheet_id = ? AND ((row_idx = ? AND col_idx = ?))");
  expect(bindParams).toHaveBeenNthCalledWith(5, "s1", 0, 2);
  expect(query(5)).toContain("UPDATE cells SET col_idx = -col_idx - 1 WHERE sheet_id = ? AND col_idx < 0");
  expect(bindParams).toHaveBeenNthCalledWith(6, "s1");
});

test("deleting rows runs the same statements on row_idx", async () => {
  parkedAfterMove([{ rowIdx: -11, colIdx: 4 }]);
  await deleteLines("s1", "row_idx", 10, 2);

  expect(prepare).toHaveBeenCalledTimes(6);
  expect(query(1)).toContain("DELETE FROM cells WHERE sheet_id = ? AND row_idx >= ? AND row_idx < ?");
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 10, 12);
  expect(query(2)).toContain("UPDATE cells SET row_idx = -(row_idx - ?) - 1 WHERE sheet_id = ? AND row_idx >= ?");
  expect(bindParams).toHaveBeenNthCalledWith(3, 2, "s1", 12);
  expect(bindParams).toHaveBeenNthCalledWith(5, "s1", 10, 4);
  expect(query(5)).toContain("UPDATE cells SET row_idx = -row_idx - 1 WHERE sheet_id = ? AND row_idx < 0");
  expect(query(2)).not.toContain("col_idx");
});

test("inserting rows drops the ones pushed off the end, then parks and unparks the rest", async () => {
  parkedAfterMove([{ rowIdx: -13, colIdx: 0 }]);
  await insertLines("s1", "row_idx", 10, 2, 200);

  expect(prepare).toHaveBeenCalledTimes(6);
  expect(query(1)).toContain("DELETE FROM cells WHERE sheet_id = ? AND row_idx >= ?");
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 198);
  expect(query(2)).toContain("UPDATE cells SET row_idx = -(row_idx + ?) - 1 WHERE sheet_id = ? AND row_idx >= ?");
  expect(bindParams).toHaveBeenNthCalledWith(3, 2, "s1", 10);
  expect(bindParams).toHaveBeenNthCalledWith(5, "s1", 12, 0);
  expect(query(5)).toContain("UPDATE cells SET row_idx = -row_idx - 1 WHERE sheet_id = ? AND row_idx < 0");
});

test("a move whose parking fails puts the cells back straight away", async () => {
  const done = { rows: { affectedRows: 1 } };
  execute
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce(done)
    .mockRejectedValueOnce(new Error("SQL timeout"))
    .mockResolvedValueOnce({ rows: [{ rowIdx: 0, colIdx: -2 }] })
    .mockResolvedValue(done);

  await expect(deleteLines("s1", "col_idx", 0, 1)).rejects.toThrow("SQL timeout");

  expect(query(3)).toContain("SELECT row_idx AS rowIdx, col_idx AS colIdx FROM cells WHERE sheet_id = ? AND col_idx < 0");
  expect(query(5)).toContain("UPDATE cells SET col_idx = -col_idx - 1 WHERE sheet_id = ? AND col_idx < 0");
});

test("a move that stopped half way is finished before the next one", async () => {
  const done = { rows: { affectedRows: 1 } };
  execute
    .mockResolvedValueOnce({ rows: [{ rowIdx: 1, colIdx: -1 }] })
    .mockResolvedValueOnce(done)
    .mockResolvedValueOnce(done)
    .mockResolvedValueOnce(done)
    .mockResolvedValueOnce(done)
    .mockResolvedValueOnce({ rows: [] });
  await deleteLines("s1", "col_idx", 5, 1);

  expect(query(1)).toContain("DELETE FROM cells WHERE sheet_id = ? AND ((row_idx = ? AND col_idx = ?))");
  expect(bindParams).toHaveBeenNthCalledWith(2, "s1", 1, 0);
  expect(query(2)).toContain("UPDATE cells SET col_idx = -col_idx - 1 WHERE sheet_id = ? AND col_idx < 0");
});

test("reading a sheet hides cells parked by an unfinished move", async () => {
  execute.mockResolvedValueOnce({ rows: [] });
  await listCells("s1");
  expect(query(0)).toContain("WHERE sheet_id = ? AND row_idx >= 0 AND col_idx >= 0");
});

const startedAt = new Date("2026-11-02T10:00:09.123Z");
const started = "2026-11-02 10:00:09.123";

test("saving results updates only the cells still holding the query that ran", async () => {
  await saveResults("s1", [
    { rowIdx: 0, colIdx: 1, value: '{"jql":"a"}', result: 7, changed: true },
    { rowIdx: 2, colIdx: 3, value: '{"jql":"b"}', result: 1.5, changed: false },
  ], startedAt);

  expect(prepare).toHaveBeenCalledTimes(2);
  expect(query(0)).toContain("SET cached_result = ?, jql_last_synced_at = ?, jql_changed_at = IF(? = 1, CURRENT_TIMESTAMP(3), jql_changed_at), updated_at = updated_at");
  expect(query(0)).toContain("WHERE sheet_id = ? AND row_idx = ? AND col_idx = ? AND kind = 'jql' AND value = ?");
  expect(bindParams).toHaveBeenNthCalledWith(1, "7", started, 1, "s1", 0, 1, '{"jql":"a"}', started);
  expect(bindParams).toHaveBeenNthCalledWith(2, "1.5", started, 0, "s1", 2, 3, '{"jql":"b"}', started);
});

test("saving results skips cells a later run already saved, but not new ones", async () => {
  await saveResults("s1", [
    { rowIdx: 0, colIdx: 0, value: '{"jql":"a"}', result: 3, changed: true },
  ], startedAt);

  // an older run finishing last can't beat the newer result, a NULL always saves
  expect(query(0)).toContain("AND (jql_last_synced_at IS NULL OR jql_last_synced_at < ?)");
  expect(bindParams.mock.calls[0].at(-1)).toBe(started);
});

test("saving no results sends nothing", async () => {
  await expect(saveResults("s1", [], startedAt)).resolves.toBe(0);

  expect(prepare).not.toHaveBeenCalled();
});

test("saving results counts only changed results the database wrote", async () => {
  execute
    .mockResolvedValueOnce({ rows: { affectedRows: 1 } })
    // skipped by a guard, the query changed or a newer run won
    .mockResolvedValueOnce({ rows: { affectedRows: 0 } })
    // written, but the number was the same
    .mockResolvedValueOnce({ rows: { affectedRows: 1 } });

  const changed = await saveResults("s1", [
    { rowIdx: 0, colIdx: 0, value: "a", result: 1, changed: true },
    { rowIdx: 1, colIdx: 0, value: "b", result: 2, changed: true },
    { rowIdx: 2, colIdx: 0, value: "c", result: 3, changed: false },
  ], startedAt);

  expect(changed).toBe(1);
});

test("deleting columns only moves col_idx, so a moved jql cell keeps its result", async () => {
  parkedAfterMove([{ rowIdx: 0, colIdx: -1 }]);
  await deleteLines("s1", "col_idx", 0, 1);

  for (let call = 0; call < prepare.mock.calls.length; call++) {
    expect(query(call)).not.toMatch(/cached_result|jql_last_synced_at|jql_changed_at/);
  }
});
