import { beforeEach, expect, test, vi } from "vitest";

const { execute, prepare, bindParams } = vi.hoisted(() => ({
  execute: vi.fn(),
  prepare: vi.fn(),
  bindParams: vi.fn(),
}));

vi.mock("@forge/sql", () => ({
  sql: {
    prepare: (query: string) => {
      prepare(query);
      return {
        bindParams: (...values: unknown[]) => {
          bindParams(...values);
          return { execute };
        },
      };
    },
  },
}));

import {
  insertImportedCells,
  listCells,
  upsertCells,
} from "../../src/repositories/cells";
import { removeImportData } from "../../src/repositories/importCsv";
import type { ImportedCellWrite } from "../../src/services/importCsv";

beforeEach(() => {
  execute.mockReset();
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  prepare.mockClear();
  bindParams.mockClear();
});

const cell: ImportedCellWrite = {
  rowIdx: 0,
  colIdx: 0,
  kind: "manual",
  value: "00123",
  valueType: "text",
  isBold: true,
  fontSize: 14,
  borders: { top: { style: "thin", color: "#123456" } },
};

test("bulk import binds content, scalar types and formatting with empty Jira sync metadata", async () => {
  await insertImportedCells("new-sheet", [cell], "viewer");
  const query = prepare.mock.calls[0][0];
  expect(query).toContain("value_type");
  expect(query).toContain("jql_last_synced_at, jql_changed_at");
  expect(query).not.toContain("ON DUPLICATE KEY");
  expect(bindParams).toHaveBeenCalledWith(
    "new-sheet",
    0,
    0,
    "manual",
    "00123",
    "text",
    "viewer",
    true,
    false,
    14,
    null,
    false,
    null,
    null,
    null,
    JSON.stringify(cell.borders),
    null,
    null,
  );
});

test("import uses bounded 500-cell statements and stops on a later chunk failure", async () => {
  const cells = Array.from({ length: 520 }, (_, index) => ({
    ...cell,
    rowIdx: Math.floor(index / 26),
    colIdx: index % 26,
  }));
  await insertImportedCells("new-sheet", cells, null);
  expect(bindParams.mock.calls.map((values) => values.length)).toEqual([
    500 * 18,
    20 * 18,
  ]);

  execute.mockReset();
  execute
    .mockResolvedValueOnce({ rows: { affectedRows: 500 } })
    .mockRejectedValueOnce(new Error("Second chunk failed"));
  await expect(insertImportedCells("new-sheet", cells, null)).rejects.toThrow(
    "Second chunk failed",
  );
  expect(execute).toHaveBeenCalledTimes(2);
});

test("ordinary edits clear imported value type", async () => {
  await upsertCells(
    "sheet",
    [{ rowIdx: 0, colIdx: 0, kind: "manual", value: "5" }],
    "viewer",
  );
  expect(prepare.mock.calls[0][0]).toContain("value_type = NULL");
  expect(prepare.mock.calls[0][0]).not.toContain("'text'");
  expect(bindParams).toHaveBeenCalledWith(
    "sheet",
    0,
    0,
    "manual",
    "5",
    "viewer",
    null,
    0,
    0,
  );
});

test("listCells selects and returns the saved scalar metadata without coercing content", async () => {
  execute.mockResolvedValueOnce({
    rows: [
      {
        rowIdx: 0,
        colIdx: 0,
        kind: "manual",
        value: "00123",
        valueType: "text",
        isBold: 0,
        isItalic: 0,
        isStrikethrough: 0,
        borders: null,
        updatedAt: new Date("2026-10-30T00:00:00Z"),
      },
    ],
  });
  expect((await listCells("sheet"))[0]).toMatchObject({
    value: "00123",
    valueType: "text",
  });
  expect(prepare.mock.calls[0][0]).toContain("value_type AS valueType");
});

test("cleanup handles unpublished staging and protects other projects and sheet types", async () => {
  await removeImportData("project", "new-sheet");
  expect(prepare.mock.calls[0][0]).toContain("DELETE FROM cells");
  expect(prepare.mock.calls[0][0]).toContain("NOT EXISTS");
  expect(prepare.mock.calls[0][0]).toContain(
    "project_id <> ? OR sheet_type <> 'import_csv'",
  );
  expect(bindParams.mock.calls).toEqual([
    ["new-sheet", "new-sheet", "project"],
    ["new-sheet", "project"],
  ]);
  expect(prepare.mock.calls[1][0]).toBe(
    "DELETE FROM sheets WHERE id = ? AND project_id = ? AND sheet_type = 'import_csv'",
  );
});

test("cleanup failure stops before parent deletion and can safely restart", async () => {
  execute.mockRejectedValueOnce(new Error("Delete failed"));
  await expect(removeImportData("project", "new-sheet")).rejects.toThrow(
    "Delete failed",
  );
  expect(prepare).toHaveBeenCalledTimes(1);
  await removeImportData("project", "new-sheet");
  expect(prepare.mock.calls.at(-1)?.[0]).toContain("DELETE FROM sheets");
});
