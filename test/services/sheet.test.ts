import { assert, expect, test } from "vitest";

import {
  addSheet,
  listProjectSheets,
  loadSheet,
  rowToCell,
  saveSheetCells,
  type CellRow,
  type SheetRepo,
  type SheetRow,
} from "../../src/services/sheet";

// in-memory stand-in for the forge sql repositories
const fakeRepo = () => {
  const sheets: (SheetRow & { order: number })[] = [];
  const cells = new Map<string, Map<string, CellRow>>();
  const claimed = new Set<string>();
  const calls = { inserts: 0, touches: 0, upserts: 0, deletes: 0 };

  const repo: SheetRepo = {
    findFirstSheet: async (projectId) =>
      sheets.find((sheet) => sheet.projectId === projectId) ?? null,
    findSheet: async (sheetId) =>
      sheets.find((sheet) => sheet.id === sheetId) ?? null,
    listSheets: async (projectId) =>
      sheets
        .filter((sheet) => sheet.projectId === projectId)
        .sort((a, b) => a.order - b.order),
    claimFirstSheet: async (projectId) => {
      if (claimed.has(projectId)) return false;
      claimed.add(projectId);
      return true;
    },
    insertSheet: async (sheet, order) => {
      calls.inserts++;
      sheets.push({ ...sheet, order });
    },
    touchSheet: async () => {
      calls.touches++;
    },
    listCells: async (sheetId) => [...(cells.get(sheetId)?.values() ?? [])],
    upsertCells: async (sheetId, writes, accountId) => {
      calls.upserts++;
      const sheetCells = cells.get(sheetId) ?? new Map<string, CellRow>();
      cells.set(sheetId, sheetCells);
      for (const write of writes) {
        const key = `${write.rowIdx}:${write.colIdx}`;
        const old = sheetCells.get(key);
        sheetCells.set(key, {
          rowIdx: write.rowIdx,
          colIdx: write.colIdx,
          kind: write.kind,
          value: write.value,
          isBold: false,
          isItalic: false,
          fontSize: null,
          fontColor: null,
          version: old ? old.version + 1 : 0,
          updatedBy: accountId,
          updatedAt: "2026-10-12T00:00:00.000Z",
        });
      }
    },
    deleteCells: async (sheetId, positions) => {
      calls.deletes++;
      for (const { rowIdx, colIdx } of positions) {
        cells.get(sheetId)?.delete(`${rowIdx}:${colIdx}`);
      }
    },
  };

  return { repo, sheets, claimed, calls };
};

test("first open creates one empty sheet", async () => {
  const { repo, sheets } = fakeRepo();

  const result = await loadSheet("10000", repo);

  assert.equal(result.sheet.name, "Sheet 1");
  assert.deepStrictEqual(result.cells, []);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].projectId, "10000");
});

test("opening again reuses the same sheet", async () => {
  const { repo, sheets } = fakeRepo();

  const first = await loadSheet("10000", repo);
  const second = await loadSheet("10000", repo);

  assert.equal(second.sheet.id, first.sheet.id);
  assert.equal(sheets.length, 1);
});

test("each project gets its own sheet", async () => {
  const { repo } = fakeRepo();

  const a = await loadSheet("10000", repo);
  const b = await loadSheet("20000", repo);

  assert.notEqual(a.sheet.id, b.sheet.id);
});

test("losing the claim waits for the other request's sheet", async () => {
  const { repo, sheets, claimed, calls } = fakeRepo();
  claimed.add("10000");
  // the winner finishes creating it while we wait
  setTimeout(() => {
    sheets.push({ id: "winner", projectId: "10000", name: "Sheet 1", order: 0 });
  }, 50);

  const result = await loadSheet("10000", repo);

  assert.equal(result.sheet.id, "winner");
  assert.equal(calls.inserts, 0);
});

test("if the claim winner never finishes, the sheet is still created", async () => {
  const { repo, claimed, sheets } = fakeRepo();
  claimed.add("10000");

  const result = await loadSheet("10000", repo);

  assert.equal(result.sheet.name, "Sheet 1");
  assert.equal(sheets.length, 1);
});

test("listing a new project's tabs makes Sheet 1", async () => {
  const { repo } = fakeRepo();

  const { sheets } = await listProjectSheets("10000", repo);

  assert.deepStrictEqual(
    sheets.map((sheet) => sheet.name),
    ["Sheet 1"],
  );
});

test("added tabs are named in order and go last", async () => {
  const { repo } = fakeRepo();

  const second = await addSheet("10000", repo);
  const third = await addSheet("10000", repo);
  const { sheets } = await listProjectSheets("10000", repo);

  assert.equal(second.sheet.name, "Sheet 2");
  assert.equal(third.sheet.name, "Sheet 3");
  assert.deepStrictEqual(
    sheets.map((sheet) => sheet.name),
    ["Sheet 1", "Sheet 2", "Sheet 3"],
  );
});

test("tabs only list the project's own sheets", async () => {
  const { repo } = fakeRepo();
  await addSheet("20000", repo);

  const { sheets } = await listProjectSheets("10000", repo);

  assert.deepStrictEqual(
    sheets.map((sheet) => sheet.name),
    ["Sheet 1"],
  );
});

test("loading by sheetId opens that tab's cells", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await addSheet("10000", repo);
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "only in Sheet 2" },
  ], repo);

  const second = await loadSheet("10000", repo, sheet.id);
  const first = await loadSheet("10000", repo);

  assert.equal(second.sheet.name, "Sheet 2");
  assert.equal(second.cells.length, 1);
  assert.equal(first.sheet.name, "Sheet 1");
  assert.equal(first.cells.length, 0);
});

test("can't load another project's sheet by id", async () => {
  const { repo } = fakeRepo();
  const other = await loadSheet("20000", repo);

  await expect(
    loadSheet("10000", repo, other.sheet.id),
  ).rejects.toThrow("Sheet not found.");
});

test("text, numbers and jira cells come back after a reload", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);

  const { results } = await saveSheetCells("10000", "abc123", sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "Sprint 1" },
    { rowIdx: 1, colIdx: 0, kind: "manual", value: "42" },
    {
      rowIdx: 2,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "count" },
    },
  ], repo);

  assert.isTrue(results.every((result) => result.ok));

  const reloaded = await loadSheet("10000", repo);
  const values = reloaded.cells.map((cell) => [
    cell.rowIdx,
    cell.colIdx,
    cell.kind,
    cell.value,
  ]);

  assert.deepStrictEqual(values, [
    [0, 0, "manual", "Sprint 1"],
    [1, 0, "manual", "42"],
    [2, 0, "jql", { jql: "status = Done", metric: "count" }],
  ]);
  assert.equal(reloaded.cells[0].updatedBy, "abc123");
});

test("editing a cell overwrites it and bumps the version", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);

  await saveSheetCells("10000", "abc123", sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "old" },
  ], repo);
  await saveSheetCells("10000", "abc123", sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "new" },
  ], repo);

  const { cells } = await loadSheet("10000", repo);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].value, "new");
  assert.equal(cells[0].version, 1);
});

test("clearing a cell deletes its row", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a" },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "b" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "empty", value: null },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "" },
  ], repo);

  const { cells } = await loadSheet("10000", repo);
  assert.deepStrictEqual(cells, []);
});

test("bad cells are rejected one by one, the rest still save", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "ok" },
    { rowIdx: 200, colIdx: 0, kind: "manual", value: "too low" },
    { rowIdx: 0, colIdx: 26, kind: "manual", value: "past Z" },
    { rowIdx: 1, colIdx: 0, kind: "manual", value: 5 },
    { rowIdx: 2, colIdx: 0, kind: "jql", value: { jql: "x", metric: "sum" } },
    { rowIdx: 3, colIdx: 0, kind: "formula", value: "=A1" },
    null,
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, false, false, false, false, false, false],
  );

  const { cells } = await loadSheet("10000", repo);
  assert.deepStrictEqual(cells.map((cell) => cell.value), ["ok"]);
});

test("the last edit to the same cell in one save wins", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "first" },
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "second" },
  ], repo);

  const { cells } = await loadSheet("10000", repo);
  assert.deepStrictEqual(cells.map((cell) => cell.value), ["second"]);
});

test("saving nothing valid doesn't touch the database", async () => {
  const { repo, calls } = fakeRepo();
  const { sheet } = await loadSheet("10000", repo);

  await saveSheetCells("10000", null, sheet.id, [{ kind: "nope" }], repo);

  assert.deepStrictEqual(
    [calls.upserts, calls.deletes, calls.touches],
    [0, 0, 0],
  );
});

test("can't save to another project's sheet", async () => {
  const { repo } = fakeRepo();
  const other = await loadSheet("20000", repo);

  await expect(
    saveSheetCells("10000", null, other.sheet.id, [], repo),
  ).rejects.toThrow("Sheet not found.");
  await expect(
    saveSheetCells("10000", null, "missing", [], repo),
  ).rejects.toThrow("Sheet not found.");
});

test("rowToCell parses booleans and jql json from the database", () => {
  const cell = rowToCell("s1", {
    rowIdx: 0,
    colIdx: 0,
    kind: "jql",
    value: '{"jql":"status = Done","metric":"count"}',
    isBold: false,
    isItalic: false,
    fontSize: null,
    fontColor: null,
    version: 2,
    updatedBy: null,
    updatedAt: "2026-10-12T00:00:00.000Z",
  });

  assert.equal(cell.kind, "jql");
  assert.deepStrictEqual(cell.value, { jql: "status = Done", metric: "count" });
  assert.equal(cell.sheetId, "s1");
});
