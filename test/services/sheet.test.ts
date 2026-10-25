import { assert, expect, test } from "vitest";

import {
  renameProjectSheet,
  deleteProjectSheet,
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
  const sheets: SheetRow[] = [];
  const cells = new Map<string, Map<string, CellRow>>();
  const counters = new Map<string, number>();
  const calls = { inserts: 0, touches: 0, upserts: 0, deletes: 0 };

  const repo: SheetRepo = {
    findSheet: async (sheetId) =>
      sheets.find((sheet) => sheet.id === sheetId) ?? null,
    listSheets: async (projectId) =>
      sheets
        .filter((sheet) => sheet.projectId === projectId)
        .sort((a, b) => a.order - b.order),
    readSheetNumber: async (projectId) => counters.get(projectId) ?? 1,
    claimSheetNumber: async (projectId, number) => {
      if ((counters.get(projectId) ?? 1) !== number) return false;
      counters.set(projectId, number + 1);
      return true;
    },
    // Model the unique name and append-position constraints separately from allocation.
    insertSheet: async (sheet) => {
      calls.inserts++;
      const taken = sheets.some(
        (other) =>
          other.projectId === sheet.projectId &&
          (other.name === sheet.name || other.order === sheet.order),
      );
      if (taken) return false;
      sheets.push(sheet);
      return true;
    },
    updateSheetName: async (projectId, id, name) => {
      const sheet = sheets.find(item => item.id === id && item.projectId === projectId);
      if (sheet) sheet.name = name;
      return true;
    },
    removeSheetData: async (projectId, id) => {
      const index = sheets.findIndex(item => item.id === id && item.projectId === projectId);
      if (index !== -1) { cells.delete(id); sheets.splice(index, 1); }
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
        sheetCells.set(key, {
          rowIdx: write.rowIdx,
          colIdx: write.colIdx,
          kind: write.kind,
          value: write.value,
          isBold: false,
          isItalic: false,
          fontSize: null,
          fontColor: null,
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

  return { repo, sheets, counters, calls };
};

// makes a blank tab and returns its id
const newSheet = async (repo: SheetRepo, projectId = "10000") =>
  (await addSheet(projectId, "blank", repo)).sheet.id;

test("a new project lists no tabs and listing makes none", async () => {
  const { repo, calls } = fakeRepo();

  const { sheets } = await listProjectSheets("10000", repo);

  assert.deepStrictEqual(sheets, []);
  assert.equal(calls.inserts, 0);
});

test("added tabs are named in order and go last", async () => {
  const { repo } = fakeRepo();

  const first = await addSheet("10000", "blank", repo);
  const second = await addSheet("10000", "blank", repo);
  const { sheets } = await listProjectSheets("10000", repo);

  assert.deepStrictEqual(first.sheet, {
    id: first.sheet.id,
    name: "Sheet 1",
    type: "blank",
    order: 0,
  });
  assert.equal(second.sheet.name, "Sheet 2");
  assert.deepStrictEqual(
    sheets.map((sheet) => [sheet.name, sheet.type, sheet.order]),
    [
      ["Sheet 1", "blank", 0],
      ["Sheet 2", "blank", 1],
    ],
  );
});

test("sheet numbers are never reused after a tab is gone", async () => {
  const { repo, sheets } = fakeRepo();
  await newSheet(repo);
  await newSheet(repo);
  // Sheet 2 is deleted
  sheets.splice(1, 1);

  const { sheet } = await addSheet("10000", "blank", repo);

  assert.equal(sheet.name, "Sheet 3");
  assert.equal(sheet.order, 1);
});

test("a delayed creation retries its occupied position and appends after completed tabs", async () => {
  const { repo, sheets } = fakeRepo();
  const insert = repo.insertSheet;
  let releaseFirst!: () => void;
  let firstWaiting!: () => void;
  const gate = new Promise<void>(resolve => { releaseFirst = resolve; });
  const waiting = new Promise<void>(resolve => { firstWaiting = resolve; });
  repo.insertSheet = async sheet => {
    if (sheet.name === "Sheet 1") {
      firstWaiting();
      await gate;
    }
    return insert(sheet);
  };

  const delayed = addSheet("10000", "blank", repo);
  await waiting;
  const second = await addSheet("10000", "blank", repo);
  const third = await addSheet("10000", "blank", repo);
  releaseFirst();
  const last = await delayed;

  const listed = await listProjectSheets("10000", repo);
  expect(listed.sheets.map(sheet => sheet.id)).toEqual([
    second.sheet.id, third.sheet.id, last.sheet.id,
  ]);
  expect(listed.sheets.map(sheet => sheet.order)).toEqual([0, 1, 2]);
  expect(last.sheet.order).toBe(2);
  expect(sheets).toHaveLength(3);
});

test("simultaneous creations get distinct append positions and preserve existing tabs", async () => {
  const { repo } = fakeRepo();
  const first = await addSheet("10000", "blank", repo);
  const created = await Promise.all([
    addSheet("10000", "blank", repo),
    addSheet("10000", "blank", repo),
  ]);

  const { sheets } = await listProjectSheets("10000", repo);
  expect(sheets[0]).toEqual(first.sheet);
  expect(sheets.map(sheet => sheet.order)).toEqual([0, 1, 2]);
  expect(new Set(sheets.map(sheet => sheet.name)).size).toBe(3);
  for (const { sheet } of created) expect(sheets).toContainEqual(sheet);
});

test("creation stops after bounded contention without claiming success", async () => {
  const { repo } = fakeRepo();
  let attempts = 0;
  repo.insertSheet = async () => { attempts++; return false; };

  await expect(addSheet("10000", "blank", repo)).rejects.toThrow(/please try again/);
  expect(attempts).toBe(5);
  expect((await listProjectSheets("10000", repo)).sheets).toEqual([]);
});

test("a name someone already picked is skipped", async () => {
  const { repo, sheets } = fakeRepo();
  sheets.push({
    id: "renamed",
    projectId: "10000",
    name: "Sheet 1",
    type: "blank",
    order: 0,
  });

  const { sheet } = await addSheet("10000", "blank", repo);

  assert.equal(sheet.name, "Sheet 2");
});

test("losing the number to another request takes the next one", async () => {
  const { repo, counters } = fakeRepo();
  const claim = repo.claimSheetNumber;
  // another request grabs 1 between our read and our claim
  repo.claimSheetNumber = async (projectId, number) => {
    repo.claimSheetNumber = claim;
    counters.set(projectId, 2);
    return false;
  };

  const { sheet } = await addSheet("10000", "blank", repo);

  assert.equal(sheet.name, "Sheet 2");
});

test("only blank sheets can be added", async () => {
  const { repo, calls } = fakeRepo();

  await expect(addSheet("10000", "jira", repo)).rejects.toThrow(
    "Only blank sheets can be made for now.",
  );
  assert.equal(calls.inserts, 0);
});

test("tabs only list the project's own sheets", async () => {
  const { repo } = fakeRepo();
  await newSheet(repo, "20000");
  await newSheet(repo);

  const { sheets } = await listProjectSheets("10000", repo);

  assert.deepStrictEqual(
    sheets.map((sheet) => sheet.name),
    ["Sheet 1"],
  );
});

test("loading by sheetId opens that tab's cells", async () => {
  const { repo } = fakeRepo();
  const firstId = await newSheet(repo);
  const secondId = await newSheet(repo);
  await saveSheetCells("10000", null, secondId, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "only in Sheet 2" },
  ], repo);

  const second = await loadSheet("10000", repo, secondId);
  const first = await loadSheet("10000", repo, firstId);

  assert.equal(second.sheet.name, "Sheet 2");
  assert.equal(second.cells.length, 1);
  assert.equal(first.sheet.name, "Sheet 1");
  assert.equal(first.cells.length, 0);
});

test("can't load another project's sheet by id", async () => {
  const { repo } = fakeRepo();
  const otherId = await newSheet(repo, "20000");

  await expect(loadSheet("10000", repo, otherId)).rejects.toThrow(
    "Sheet not found.",
  );
});

test("text, numbers and jira cells come back after a reload", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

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

  const reloaded = await loadSheet("10000", repo, sheet.id);
  const values = reloaded.cells.map((cell) => [
    cell.rowIdx,
    cell.colIdx,
    cell.kind,
    cell.value,
  ]);

  assert.deepStrictEqual(values, [
    [0, 0, "manual", "Sprint 1"],
    [1, 0, "manual", "42"],
    [2, 0, "jql", { jql: "status = Done", metric: "count", editorMode: "basic" }],
  ]);
  assert.equal(reloaded.cells[0].updatedBy, "abc123");
});

test("story points and time spent cells keep their metric", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "storyPoints" },
    },
    {
      rowIdx: 1,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "timeSpent" },
    },
  ], repo);

  assert.isTrue(results.every((result) => result.ok));

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => cell.kind === "jql" && cell.value.metric),
    ["storyPoints", "timeSpent"],
  );
});

test("editing a cell overwrites it", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", "abc123", sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "old" },
  ], repo);
  await saveSheetCells("10000", "abc123", sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "new" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].value, "new");
});

test("clearing a cell deletes its row", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a" },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "b" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "empty", value: null },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells, []);
});

test("bad cells are rejected one by one, the rest still save", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "ok" },
    { rowIdx: 200, colIdx: 0, kind: "manual", value: "too low" },
    { rowIdx: 0, colIdx: 26, kind: "manual", value: "past Z" },
    { rowIdx: 1, colIdx: 0, kind: "manual", value: 5 },
    { rowIdx: 2, colIdx: 0, kind: "jql", value: { jql: "x", metric: "sum" } },
    { rowIdx: 3, colIdx: 0, kind: "formula", value: 5 },
    null,
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, false, false, false, false, false, false],
  );

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.value), ["ok"]);
});

test("the last edit to the same cell in one save wins", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "first" },
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "second" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.value), ["second"]);
});

test("saving nothing valid doesn't touch the database", async () => {
  const { repo, calls } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [{ kind: "nope" }], repo);

  assert.deepStrictEqual(
    [calls.upserts, calls.deletes, calls.touches],
    [0, 0, 0],
  );
});

test("can't save to another project's sheet", async () => {
  const { repo } = fakeRepo();
  const otherId = await newSheet(repo, "20000");

  await expect(
    saveSheetCells("10000", null, otherId, [], repo),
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
    updatedBy: null,
    updatedAt: "2026-10-12T00:00:00.000Z",
  });

  assert.equal(cell.kind, "jql");
  // saved before editorMode existed, so it opens in basic
  assert.deepStrictEqual(cell.value, {
    jql: "status = Done",
    metric: "count",
    editorMode: "basic",
  });
  assert.equal(cell.sheetId, "s1");
});

test("a formula saves and reloads as the same expression", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "formula", value: "=SUM(A1:A3)" },
    { rowIdx: 1, colIdx: 0, kind: "formula", value: "=".padEnd(32768, "1") },
  ], repo);

  assert.deepStrictEqual(results.map((result) => result.ok), [true, false]);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value]),
    [["formula", "=SUM(A1:A3)"]],
  );
});

test("clearing a formula deletes its row", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "formula", value: "=1+1" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "formula", value: "" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells, []);
});

test("jql cells keep their editor mode", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "count", editorMode: "raw" },
    },
    {
      rowIdx: 1,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "count" },
    },
    {
      rowIdx: 2,
      colIdx: 0,
      kind: "jql",
      value: { jql: "status = Done", metric: "count", editorMode: "foo" },
    },
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, true, false],
  );

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => cell.kind === "jql" && cell.value.editorMode),
    ["raw", "basic"],
  );
});

test("typing over a jql cell replaces it", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  const jql = { jql: "status = Done", metric: "count" };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "jql", value: jql },
    { rowIdx: 1, colIdx: 0, kind: "jql", value: jql },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "5" },
    { rowIdx: 1, colIdx: 0, kind: "formula", value: "=C2+1" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value]),
    [["manual", "5"], ["formula", "=C2+1"]],
  );
});


test("rename trims, persists metadata and preserves order and cells", async () => {
  const { repo } = fakeRepo();
  const id = await newSheet(repo);
  await saveSheetCells("10000", null, id, [{ rowIdx: 0, colIdx: 0, kind: "manual", value: "keep" }], repo);
  expect(await renameProjectSheet("10000", id, "  Planning  ", repo)).toMatchObject({ sheet: { id, name: "Planning", order: 0 } });
  expect((await loadSheet("10000", repo, id)).cells[0]).toMatchObject({ value: "keep" });
  expect(await renameProjectSheet("10000", id, "Planning", repo)).toMatchObject({ sheet: { name: "Planning" } });
});

test("rename validation, case-insensitive conflicts and database collisions are typed", async () => {
  const { repo } = fakeRepo();
  const first = await newSheet(repo);
  await newSheet(repo);
  for (const name of ["", " ", null, "x".repeat(256)]) {
    expect(await renameProjectSheet("10000", first, name, repo)).toMatchObject({ error: { code: "INVALID_NAME" } });
  }
  expect(await renameProjectSheet("10000", first, "sheet 2", repo)).toMatchObject({ error: { code: "NAME_CONFLICT" } });
  repo.updateSheetName = async () => false;
  expect(await renameProjectSheet("10000", first, "Concurrent name", repo)).toMatchObject({ error: { code: "NAME_CONFLICT" } });
});

test("cross-project and missing mutation targets do not change data", async () => {
  const { repo, sheets } = fakeRepo();
  const id = await newSheet(repo);
  for (const target of [id, "missing"]) {
    expect(await renameProjectSheet("other", target, "No", repo)).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(await deleteProjectSheet("other", target, repo)).toMatchObject({ error: { code: "NOT_FOUND" } });
  }
  expect(sheets).toHaveLength(1);
  expect(sheets[0].name).toBe("Sheet 1");
});

test("delete preserves other worksheets, order and numbering; partial cleanup is not success", async () => {
  const { repo, sheets } = fakeRepo();
  const first = await newSheet(repo);
  const second = await newSheet(repo);
  const remove = repo.removeSheetData;
  repo.removeSheetData = async () => { throw new Error("timeout"); };
  expect(await deleteProjectSheet("10000", first, repo)).toMatchObject({ error: { code: "DELETE_INCOMPLETE" } });
  expect(sheets).toHaveLength(2);
  repo.removeSheetData = remove;
  expect(await deleteProjectSheet("10000", first, repo)).toEqual({ deletedSheetId: first });
  expect(sheets.map(sheet => sheet.id)).toEqual([second]);
  expect(sheets[0].order).toBe(1);
  expect((await addSheet("10000", "blank", repo)).sheet).toMatchObject({ name: "Sheet 3", order: 2 });
});
