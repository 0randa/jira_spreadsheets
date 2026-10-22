import { beforeEach, expect, test, vi } from "vitest";
import type { SheetRow } from "../../src/services/sheet";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@forge/sql", () => ({
  sql: { prepare: () => ({ bindParams: () => ({ execute }) }) },
}));

import { insertSheet } from "../../src/repositories/sheets";

const sheet: SheetRow = {
  id: "s1", projectId: "10000", name: "Sheet 1", type: "blank", order: 0,
};

beforeEach(() => execute.mockReset());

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
