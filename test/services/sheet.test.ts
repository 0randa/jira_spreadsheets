import { assert, expect, test } from "vitest";

import type { Cell, JqlCellValue } from "../../shared/api";

import {
  renameProjectSheet,
  deleteProjectSheet,
  addSheet,
  deleteSheetColumns,
  deleteSheetRows,
  insertSheetColumns,
  insertSheetRows,
  listProjectSheets,
  loadSheet,
  markProjectSheetSeen,
  parseColumnWidths,
  readStoredLayout,
  parseCellInput,
  rowToCell,
  saveSheetCells,
  saveSheetLayout,
  type CellRow,
  type SheetRepo,
  type SheetRow,
} from "../../src/services/sheet";

// a new row as the database would make it, empty and unformatted
const blankRow = (rowIdx: number, colIdx: number): CellRow => ({
  rowIdx,
  colIdx,
  kind: "empty",
  value: null,
  isBold: false,
  isItalic: false,
  fontSize: null,
  fontColor: null,
  isStrikethrough: false,
  fillColor: null,
  hAlign: null,
  fontFamily: null,
  borders: null,
  cachedResult: null,
  syncedAt: null,
  updatedBy: null,
  updatedAt: "2026-10-12T00:00:00.000Z",
});

// in-memory stand-in for the forge sql repositories
const fakeRepo = () => {
  const sheets: SheetRow[] = [];
  const cells = new Map<string, Map<string, CellRow>>();
  const counters = new Map<string, number>();
  // "sheetId:accountId" -> last visit
  const seen = new Map<string, string>();
  const calls = {
    inserts: 0, touches: 0, upserts: 0, clears: 0, formats: 0, layouts: 0,
  };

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
        // like the real upsert, formatting on an existing row is kept
        // like the real upsert, a result is saved only when one is sent
        const saved = write.result !== undefined;
        sheetCells.set(key, {
          ...(sheetCells.get(key) ?? blankRow(write.rowIdx, write.colIdx)),
          kind: write.kind,
          value: write.value,
          cachedResult: saved ? String(write.result) : null,
          syncedAt: saved ? "2026-10-30T00:00:00.000Z" : null,
          updatedBy: accountId,
        });
      }
    },
    clearCells: async (sheetId, positions, accountId) => {
      calls.clears++;
      const sheetCells = cells.get(sheetId);
      for (const { rowIdx, colIdx } of positions) {
        const key = `${rowIdx}:${colIdx}`;
        const row = sheetCells?.get(key);
        if (!row) continue;
        const kept = { ...row, kind: "empty", value: null, updatedBy: accountId };
        const formatted = kept.isBold || kept.isItalic ||
          kept.fontSize !== null || kept.fontColor !== null ||
          kept.isStrikethrough || kept.fillColor !== null ||
          kept.hAlign !== null || kept.fontFamily !== null ||
          kept.borders !== null;
        if (formatted) sheetCells!.set(key, kept);
        else sheetCells!.delete(key);
      }
    },
    deleteLines: async (sheetId, column, start, count) => {
      const field = column === "col_idx" ? "colIdx" : "rowIdx";
      const sheetCells = cells.get(sheetId) ?? new Map<string, CellRow>();
      const moved = new Map<string, CellRow>();
      for (const row of sheetCells.values()) {
        const index = row[field];
        if (index >= start && index < start + count) continue;
        const kept = { ...row, [field]: index < start ? index : index - count };
        moved.set(`${kept.rowIdx}:${kept.colIdx}`, kept);
      }
      cells.set(sheetId, moved);
    },
    insertLines: async (sheetId, column, start, count, size) => {
      const field = column === "col_idx" ? "colIdx" : "rowIdx";
      const sheetCells = cells.get(sheetId) ?? new Map<string, CellRow>();
      const moved = new Map<string, CellRow>();
      for (const row of sheetCells.values()) {
        const index = row[field];
        if (index >= size - count) continue;
        const kept = { ...row, [field]: index < start ? index : index + count };
        moved.set(`${kept.rowIdx}:${kept.colIdx}`, kept);
      }
      cells.set(sheetId, moved);
    },
    saveColumnWidths: async (sheetId, patch) => {
      calls.layouts++;
      const sheet = sheets.find((item) => item.id === sheetId)!;
      // like JSON_MERGE_PATCH, a null removes the key
      const widths = { ...sheet.columnWidths };
      for (const [col, width] of Object.entries(patch)) {
        if (width === null) delete widths[col];
        else widths[col] = width;
      }
      sheet.columnWidths = widths;
    },
    saveResults: async () => 0,
    markJiraSync: async () => {},
    readLastSeen: async (sheetId, accountId) =>
      seen.get(`${sheetId}:${accountId}`) ?? null,
    markSeen: async (sheetId, accountId) => {
      seen.set(`${sheetId}:${accountId}`, new Date().toISOString());
    },
    formatCells: async (sheetId, positions, format, accountId) => {
      calls.formats++;
      const sheetCells = cells.get(sheetId) ?? new Map<string, CellRow>();
      cells.set(sheetId, sheetCells);
      for (const { rowIdx, colIdx } of positions) {
        const key = `${rowIdx}:${colIdx}`;
        sheetCells.set(key, {
          ...(sheetCells.get(key) ?? blankRow(rowIdx, colIdx)),
          ...format,
          updatedBy: accountId,
        });
      }
    },
  };

  return { repo, sheets, counters, calls, seen };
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

test("unsupported sheet types are rejected", async () => {
  const { repo, calls } = fakeRepo();

  await expect(addSheet("10000", "jira", repo)).rejects.toThrow(
    "Unsupported sheet type.",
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

test("a blank sheet loads its last checked and jira change times", async () => {
  const { repo, sheets } = fakeRepo();
  const id = await newSheet(repo);
  const fresh = await loadSheet("10000", repo, id);
  Object.assign(sheets.find((sheet) => sheet.id === id)!, {
    lastSyncedAt: "2026-11-02 10:00:00.000",
    jiraChangedAt: "2026-11-02 09:00:00.000",
  });

  const synced = await loadSheet("10000", repo, id);

  // never refreshed yet
  expect(fresh).toMatchObject({ lastSyncedAt: null, jiraChangedAt: null });
  expect(synced).toMatchObject({
    lastSyncedAt: "2026-11-02 10:00:00.000",
    jiraChangedAt: "2026-11-02 09:00:00.000",
  });
});

test("a first visit has no last seen time, and loading never marks one", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo);

  const first = await loadSheet("10000", repo, id, undefined, "abc");
  const again = await loadSheet("10000", repo, id, undefined, "abc");

  // the frontend marks the visit itself, after showing the sheet
  expect(first.lastSeenAt).toBeNull();
  expect(again.lastSeenAt).toBeNull();
  expect(seen.size).toBe(0);
});

test("a returning user gets their own previous visit, not someone else's", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo);
  seen.set(`${id}:abc`, "2026-11-02T09:00:00.000Z");
  seen.set(`${id}:xyz`, "2026-11-02T11:00:00.000Z");

  const loaded = await loadSheet("10000", repo, id, undefined, "abc");

  expect(loaded.lastSeenAt).toBe("2026-11-02T09:00:00.000Z");
});

test("a load with no user has no last seen time", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo);
  seen.set(`${id}:abc`, "2026-11-02T09:00:00.000Z");

  expect((await loadSheet("10000", repo, id)).lastSeenAt).toBeNull();
});

test("marking a sheet seen saves the visit for that user only", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo);

  expect(await markProjectSheetSeen("10000", "abc", id, repo)).toEqual({ ok: true });

  expect([...seen.keys()]).toEqual([`${id}:abc`]);
  const loaded = await loadSheet("10000", repo, id, undefined, "abc");
  expect(loaded.lastSeenAt).toBe(seen.get(`${id}:abc`));
});

test("can't mark another project's sheet seen", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo, "99999");

  await expect(markProjectSheetSeen("10000", "abc", id, repo))
    .rejects.toThrow("Sheet not found.");
  expect(seen.size).toBe(0);
});

test("marking a sheet seen with no user saves nothing", async () => {
  const { repo, seen } = fakeRepo();
  const id = await newSheet(repo);

  expect(await markProjectSheetSeen("10000", null, id, repo)).toEqual({ ok: true });
  expect(seen.size).toBe(0);
});

test("From Jira sheets load row storage and reject ordinary cell writes", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await addSheet("10000", "from_jira", repo);
  await expect(saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "no" },
  ], repo)).rejects.toThrow("row inputs");
  const loaded = await loadSheet("10000", repo, sheet.id, {
    listJiraRows: async () => [],
    listRowInputs: async () => [],
  });
  expect(loaded.cells).toEqual([]);
  expect(loaded.rows).toEqual([]);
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
    [calls.upserts, calls.clears, calls.formats, calls.touches],
    [0, 0, 0, 0],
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
    isStrikethrough: true,
    fillColor: null,
    hAlign: null,
    fontFamily: null,
    borders: null,
    cachedResult: null,
    syncedAt: null,
    updatedBy: null,
    updatedAt: "2026-10-12T00:00:00.000Z",
  });

  assert.equal(cell.kind, "jql");
  assert.equal(cell.isStrikethrough, true);
  // saved before editorMode existed, so it opens in basic
  assert.deepStrictEqual(cell.value, {
    jql: "status = Done",
    metric: "count",
    editorMode: "basic",
  });
  assert.equal(cell.sheetId, "s1");
  // nothing saved yet
  if (cell.kind !== "jql") return;
  assert.equal(cell.result, null);
  assert.equal(cell.syncedAt, null);
});

test("rowToCell turns a saved jql result back into a number", () => {
  const cell = rowToCell("s1", {
    ...blankRow(0, 0),
    kind: "jql",
    value: '{"jql":"status = Done","metric":"timeSpent"}',
    cachedResult: "12.5",
    syncedAt: "2026-10-30T04:12:00.000Z",
  });

  assert.equal(cell.kind, "jql");
  if (cell.kind !== "jql") return;
  assert.equal(cell.result, 12.5);
  assert.equal(cell.syncedAt, "2026-10-30T04:12:00.000Z");
});

test("rowToCell leaves the result off non-jql cells", () => {
  const cell = rowToCell("s1", { ...blankRow(0, 0), kind: "manual", value: "5" });

  assert.equal("result" in cell, false);
  assert.equal("syncedAt" in cell, false);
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

// the four format fields of each saved cell, in sheet order
const formatsOf = (cells: Cell[]) =>
  cells.map(({ isBold, isItalic, fontSize, fontColor }) =>
    [isBold, isItalic, fontSize, fontColor]);

test("formatting on a cell saves and reloads", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0, colIdx: 0, kind: "manual", value: "Metric",
      isBold: true, isItalic: true, fontSize: 14, fontColor: "#1F6FEB",
    },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(formatsOf(cells), [[true, true, 14, "#1F6FEB"]]);
  assert.equal(cells[0].value, "Metric");
});

test("a style-only change keeps each kind's content", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  const jql: JqlCellValue = {
    jql: "status = Done", metric: "count", editorMode: "raw",
  };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "5" },
    { rowIdx: 1, colIdx: 0, kind: "formula", value: "=A1*2" },
    { rowIdx: 2, colIdx: 0, kind: "jql", value: jql },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, isBold: true },
    { rowIdx: 1, colIdx: 0, isBold: true },
    { rowIdx: 2, colIdx: 0, isBold: true },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value, cell.isBold]),
    [["manual", "5", true], ["formula", "=A1*2", true], ["jql", jql, true]],
  );
});

test("a value change keeps the style", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "old", fontSize: 18 },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "new" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.value, cell.fontSize]),
    [["new", 18]],
  );
});

test("left out fields keep their style and null resets one", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", isBold: true },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "b", fontSize: 24 },
    { rowIdx: 0, colIdx: 2, kind: "manual", value: "c", fontColor: "#FF0000" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, isItalic: true },
    { rowIdx: 0, colIdx: 1, fontSize: null },
    { rowIdx: 0, colIdx: 2, fontColor: null },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(formatsOf(cells), [
    [true, true, null, null],
    [false, false, null, null],
    [false, false, null, null],
  ]);
});

test("clearing a formatted cell keeps an empty styled cell", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", isBold: true },
    { rowIdx: 0, colIdx: 1, kind: "formula", value: "=1", isItalic: true },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "empty", value: null },
    { rowIdx: 0, colIdx: 1, kind: "formula", value: "" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value, cell.isBold, cell.isItalic]),
    [["empty", null, true, false], ["empty", null, false, true]],
  );
});

test("styling an empty position makes a formatted empty cell", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 4, colIdx: 3, fontColor: "#00AA00" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.rowIdx, cell.colIdx, cell.kind, cell.fontColor]),
    [[4, 3, "empty", "#00AA00"]],
  );
});

test("content and style for one cell in one save both apply", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "first" },
    { rowIdx: 0, colIdx: 0, isBold: true },
    { rowIdx: 0, colIdx: 1, isItalic: true },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "second" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.value, cell.isBold, cell.isItalic]),
    [["first", true, false], ["second", false, true]],
  );
});

test("a style-only save touches the sheet", async () => {
  const { repo, calls } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, isBold: true },
  ], repo);

  assert.deepStrictEqual(
    [calls.upserts, calls.clears, calls.formats, calls.touches],
    [0, 0, 1, 1],
  );
});

test("cells with the same formatting are saved in one call", async () => {
  const { repo, calls } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, isBold: true },
    { rowIdx: 0, colIdx: 1, isBold: true },
    { rowIdx: 0, colIdx: 2, isBold: true, fontSize: null },
  ], repo);

  // the third one also resets the size, so it's its own group
  assert.equal(calls.formats, 2);
});

test("bad formatting is rejected one by one, the rest still save", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "ok", fontSize: 72 },
    { rowIdx: 1, colIdx: 0, isBold: "yes" },
    { rowIdx: 2, colIdx: 0, fontSize: 7 },
    { rowIdx: 3, colIdx: 0, fontSize: 73 },
    { rowIdx: 4, colIdx: 0, fontSize: 12.5 },
    { rowIdx: 5, colIdx: 0, fontSize: "12" },
    { rowIdx: 6, colIdx: 0, fontColor: "red" },
    { rowIdx: 7, colIdx: 0, fontColor: "#fff" },
    { rowIdx: 8, colIdx: 0 },
    { rowIdx: 9, colIdx: 0, isItalic: 1 },
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, false, false, false, false, false, false, false, false, false],
  );

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.value, cell.fontSize]),
    [["ok", 72]],
  );
});

test("valid content with bad formatting isn't saved at all", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "5", fontSize: 7 },
  ], repo);

  assert.equal(results[0].ok, false);
  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells, []);
});

// the toolbar's newer styles of each saved cell, in sheet order
const newStylesOf = (cells: Cell[]) =>
  cells.map(({ isStrikethrough, fillColor, hAlign, fontFamily }) =>
    [isStrikethrough, fillColor, hAlign, fontFamily]);

test("strikethrough, fill, alignment and font save and reload", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0, colIdx: 0, kind: "manual", value: "Target",
      isStrikethrough: true, fillColor: "#FFF59D", hAlign: "center",
      fontFamily: "Times New Roman",
    },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(newStylesOf(cells), [
    [true, "#FFF59D", "center", "Times New Roman"],
  ]);
});

test("a new style on its own keeps the cell's content", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "formula", value: "=B2-C2" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, isStrikethrough: true },
    { rowIdx: 0, colIdx: 0, fillColor: "#FFF59D" },
    { rowIdx: 0, colIdx: 0, hAlign: "right" },
    { rowIdx: 0, colIdx: 0, fontFamily: "Arial" },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value]),
    [["formula", "=B2-C2"]],
  );
  assert.deepStrictEqual(newStylesOf(cells), [
    [true, "#FFF59D", "right", "Arial"],
  ]);
});

test("clearing a cell with only a fill keeps an empty filled cell", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", fillColor: "#FFF59D" },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "empty", value: null },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.fillColor]),
    [["empty", "#FFF59D"]],
  );
});

test("null resets alignment and font to the grid default", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0, colIdx: 0, kind: "manual", value: "a",
      hAlign: "center", fontFamily: "Georgia",
    },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, hAlign: null, fontFamily: null },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(newStylesOf(cells), [[false, null, null, null]]);
});

test("bad new styles are rejected one by one, the rest still save", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "ok", hAlign: "left" },
    { rowIdx: 1, colIdx: 0, isStrikethrough: "yes" },
    { rowIdx: 2, colIdx: 0, fillColor: "yellow" },
    { rowIdx: 3, colIdx: 0, hAlign: "justify" },
    { rowIdx: 4, colIdx: 0, fontFamily: "" },
    { rowIdx: 5, colIdx: 0, fontFamily: "Arial;color:red" },
    { rowIdx: 6, colIdx: 0, fontFamily: "A".repeat(65) },
    { rowIdx: 7, colIdx: 0, fontFamily: " Arial" },
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, false, false, false, false, false, false, false],
  );

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.value, cell.hAlign]),
    [["ok", "left"]],
  );
});

const thin = { color: "#000000", style: "thin" } as const;
const red = { color: "#FF0000", style: "dashed" } as const;

test("a full and a one-side border set save and reload", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    {
      rowIdx: 0, colIdx: 0, kind: "manual", value: "a",
      borders: { top: thin, right: thin, bottom: thin, left: thin },
    },
    { rowIdx: 0, colIdx: 1, borders: { bottom: red } },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.borders), [
    { top: thin, right: thin, bottom: thin, left: thin },
    { bottom: red },
  ]);
});

test("borders on their own keep the cell's content and other styles", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", isBold: true },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, borders: { top: thin } },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.value, cell.isBold, cell.borders]),
    [["manual", "a", true, { top: thin }]],
  );
});

test("null and an empty object both clear the borders", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", borders: { top: thin } },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "b", borders: { top: thin } },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, borders: null },
    { rowIdx: 0, colIdx: 1, borders: {} },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.borders), [null, null]);
});

test("clearing a cell with only borders keeps an empty bordered cell", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };
  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a", borders: { left: thin } },
  ], repo);

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, kind: "empty", value: null },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(
    cells.map((cell) => [cell.kind, cell.borders]),
    [["empty", { left: thin }]],
  );
});

test("cells with different borders in one save each keep their own", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, borders: { top: thin } },
    { rowIdx: 0, colIdx: 1, borders: { bottom: red } },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.borders), [
    { top: thin },
    { bottom: red },
  ]);
});

test("border sides are saved in top, right, bottom, left order", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, borders: { left: red, top: thin } },
  ], repo);

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(Object.keys(cells[0].borders ?? {}), ["top", "left"]);
});

test("bad borders are rejected one by one, the rest still save", async () => {
  const { repo } = fakeRepo();
  const sheet = { id: await newSheet(repo) };

  const { results } = await saveSheetCells("10000", null, sheet.id, [
    { rowIdx: 0, colIdx: 0, borders: { top: thin } },
    { rowIdx: 1, colIdx: 0, borders: "all" },
    { rowIdx: 2, colIdx: 0, borders: [] },
    { rowIdx: 3, colIdx: 0, borders: { diagonal: thin } },
    { rowIdx: 4, colIdx: 0, borders: { top: { color: "#000000" } } },
    { rowIdx: 5, colIdx: 0, borders: { top: { ...thin, width: 2 } } },
    { rowIdx: 6, colIdx: 0, borders: { top: { color: "red", style: "thin" } } },
    { rowIdx: 7, colIdx: 0, borders: { top: { color: "#000000", style: "wavy" } } },
  ], repo);

  assert.deepStrictEqual(
    results.map((result) => result.ok),
    [true, false, false, false, false, false, false, false],
  );

  const { cells } = await loadSheet("10000", repo, sheet.id);
  assert.deepStrictEqual(cells.map((cell) => cell.borders), [{ top: thin }]);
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


test.each([
  ["blank", undefined, undefined],
  ["import_csv", undefined, undefined],
  ["sprint_capacity", { sprintId: 42, ignored: true }, { sprintId: 42 }],
  ["sprint_capacity", { sprintId: 42, sprintName: "Sprint 2" }, { sprintId: 42, sprintName: "Sprint 2" }],
  ["from_jira", undefined, { jql: "", editorMode: "basic" }],
])("%s sheets retain normalized configuration when loaded", async (type, config, expected) => {
  const { repo } = fakeRepo();
  const { sheet } = await addSheet("10000", type, repo, config);
  expect(sheet).toMatchObject({ type, name: "Sheet 1", order: 0 });
  expect(await repo.findSheet(sheet.id)).toMatchObject({ config: expected });
  const loaded = await loadSheet("10000", repo, sheet.id, {
    listJiraRows: async () => [],
    listRowInputs: async () => [],
  });
  expect(loaded.config).toEqual(expected);
  expect(loaded.cells).toEqual([]);
  expect(await listProjectSheets("10000", repo)).toEqual({ sheets: [sheet] });
});

test.each([
  ["blank", {}], ["import_csv", null],
  ["sprint_capacity", undefined], ["sprint_capacity", null],
  ["sprint_capacity", []], ["sprint_capacity", {}],
  ["sprint_capacity", { sprintId: "42" }], ["sprint_capacity", { sprintId: 0 }],
  ["sprint_capacity", { sprintId: -1 }], ["sprint_capacity", { sprintId: 1.5 }],
  ["sprint_capacity", { sprintId: Number.MAX_SAFE_INTEGER + 1 }],
  ["sprint_capacity", { sprintId: 42, sprintName: "" }],
  ["sprint_capacity", { sprintId: 42, sprintName: "   " }],
  ["sprint_capacity", { sprintId: 42, sprintName: 2 }],
  ["sprint_capacity", { sprintId: 42, sprintName: "x".repeat(256) }],
  ["from_jira", {}], ["from_jira", { jql: "status = Open" }],
])("invalid %s configuration is rejected before number allocation", async (type, config) => {
  const { repo, counters, calls } = fakeRepo();
  await expect(addSheet("10000", type, repo, config)).rejects.toThrow();
  expect(counters.size).toBe(0);
  expect(calls.inserts).toBe(0);
});

// fills a blank tab through saveCells, then deletes column C
const sheetWithColumns = async (repo: SheetRepo) => {
  const sheetId = await newSheet(repo);
  await saveSheetCells("10000", "abc", sheetId, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "a" },
    { rowIdx: 0, colIdx: 2, kind: "manual", value: "c" },
    { rowIdx: 0, colIdx: 4, kind: "manual", value: "e", isBold: true },
    { rowIdx: 1, colIdx: 0, kind: "formula", value: "=SUM(B1:E1)" },
    { rowIdx: 1, colIdx: 4, kind: "formula", value: "=C1+E1" },
    { rowIdx: 2, colIdx: 4, kind: "formula", value: "=A1" },
  ], repo);
  return sheetId;
};

const cellAt = (cells: Cell[], rowIdx: number, colIdx: number) =>
  cells.find((cell) => cell.rowIdx === rowIdx && cell.colIdx === colIdx);

test("deleting a column moves the cells right of it left", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithColumns(repo);

  const { cells } = await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 2, count: 1 }, repo,
  );

  assert.equal(cellAt(cells, 0, 0)?.value, "a");
  assert.equal(cellAt(cells, 0, 3)?.value, "e");
  assert.equal(cellAt(cells, 0, 3)?.isBold, true);
  assert.equal(cellAt(cells, 0, 4), undefined);
  assert.isFalse(cells.some((cell) => cell.value === "c"));
});

test("deleting a column rewrites formulas and saves them where they moved", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithColumns(repo);

  const { cells } = await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 2, count: 1 }, repo,
  );

  assert.equal(cellAt(cells, 1, 0)?.value, "=SUM(B1:D1)");
  assert.equal(cellAt(cells, 1, 3)?.value, "=#REF!+D1");
  assert.equal(cellAt(cells, 2, 3)?.value, "=A1");
});

test("unchanged formulas aren't saved again", async () => {
  const { repo, calls } = fakeRepo();
  const sheetId = await newSheet(repo);
  await saveSheetCells("10000", "abc", sheetId, [
    { rowIdx: 0, colIdx: 4, kind: "formula", value: "=A1" },
  ], repo);
  const upserts = calls.upserts;

  await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 2, count: 1 }, repo,
  );

  assert.equal(calls.upserts, upserts);
});

test("the response is the sheet as getSheet would load it", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithColumns(repo);

  const deleted = await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 2, count: 1 }, repo,
  );

  assert.deepStrictEqual(deleted, await loadSheet("10000", repo, sheetId));
});

test("columns can't be deleted on template sheets", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await addSheet("10000", "from_jira", repo);

  await expect(
    deleteSheetColumns("10000", "abc", sheet.id, { startCol: 0, count: 1 }, repo),
  ).rejects.toThrow("Columns can only be deleted on Blank and Import CSV sheets.");
});

test.each([
  { startCol: 0, count: 0 },
  { startCol: 25, count: 2 },
  { startCol: -1, count: 1 },
  { startCol: 1.5, count: 1 },
  { startCol: "2", count: 1 },
  null,
])("a bad column range is rejected: %j", async (input) => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  await expect(
    deleteSheetColumns("10000", "abc", sheetId, input, repo),
  ).rejects.toThrow("Choose columns inside the grid.");
});

test("another project's sheet isn't found", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo, "20000");

  await expect(
    deleteSheetColumns("10000", "abc", sheetId, { startCol: 0, count: 1 }, repo),
  ).rejects.toThrow("Sheet not found.");
});

test("inserting a column moves cells, formulas and widths right", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithColumns(repo);
  await saveSheetLayout("10000", sheetId, { "2": 240 }, repo);

  const { cells, columnWidths } = await insertSheetColumns(
    "10000", "abc", sheetId, { startCol: 2, count: 1 }, repo,
  );

  assert.equal(cellAt(cells, 0, 0)?.value, "a");
  assert.equal(cellAt(cells, 0, 2), undefined);
  assert.equal(cellAt(cells, 0, 3)?.value, "c");
  assert.equal(cellAt(cells, 0, 5)?.value, "e");
  assert.equal(cellAt(cells, 0, 5)?.isBold, true);
  assert.equal(cellAt(cells, 1, 0)?.value, "=SUM(B1:F1)");
  assert.equal(cellAt(cells, 1, 5)?.value, "=D1+F1");
  assert.equal(cellAt(cells, 2, 5)?.value, "=A1");
  assert.deepStrictEqual(columnWidths, { "3": 240 });
});

test("inserting a row is refused when the last row has a value", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);
  await saveSheetCells("10000", "abc", sheetId, [
    { rowIdx: 199, colIdx: 0, kind: "manual", value: "last" },
  ], repo);

  await expect(
    insertSheetRows("10000", "abc", sheetId, { startRow: 0, count: 1 }, repo),
  ).rejects.toThrow("Clear the last row first.");
  const { cells } = await loadSheet("10000", repo, sheetId);
  assert.equal(cellAt(cells, 199, 0)?.value, "last");
});

test("a sheet with no saved widths loads them as {}", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  const { columnWidths } = await loadSheet("10000", repo, sheetId);

  assert.deepStrictEqual(columnWidths, {});
});

test("a saved column width comes back on load", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  const saved = await saveSheetLayout("10000", sheetId, { "2": 240 }, repo);

  assert.deepStrictEqual(saved.columnWidths, { "2": 240 });
  const { columnWidths } = await loadSheet("10000", repo, sheetId);
  assert.deepStrictEqual(columnWidths, { "2": 240 });
});

test("saving a width keeps the other columns and null resets one", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);
  await saveSheetLayout("10000", sheetId, { "2": 240 }, repo);

  const kept = await saveSheetLayout("10000", sheetId, { "3": 100 }, repo);
  assert.deepStrictEqual(kept.columnWidths, { "2": 240, "3": 100 });

  const reset = await saveSheetLayout("10000", sheetId, { "2": null }, repo);
  assert.deepStrictEqual(reset.columnWidths, { "3": 100 });
});

test.each([
  [{}, "Send at least one column width."],
  [[240], "Column widths must be an object."],
  [null, "Column widths must be an object."],
  [{ "26": 240 }, "Choose columns inside the grid."],
  [{ "-1": 240 }, "Choose columns inside the grid."],
  [{ "01": 240 }, "Choose columns inside the grid."],
  [{ A: 240 }, "Choose columns inside the grid."],
  [{ "0": 23 }, "Column widths must be whole numbers from 24 to 1000."],
  [{ "0": 1001 }, "Column widths must be whole numbers from 24 to 1000."],
  [{ "0": 120.5 }, "Column widths must be whole numbers from 24 to 1000."],
  [{ "0": "120" }, "Column widths must be whole numbers from 24 to 1000."],
])("bad column widths are rejected: %j", (input, message) => {
  expect(() => parseColumnWidths(input)).toThrow(message);
});

test("a bad width saves nothing", async () => {
  const { repo, calls } = fakeRepo();
  const sheetId = await newSheet(repo);

  await expect(
    saveSheetLayout("10000", sheetId, { "0": 120, "1": 5 }, repo),
  ).rejects.toThrow("Column widths must be whole numbers");
  assert.equal(calls.layouts, 0);
});

test("another project's sheet can't save widths", async () => {
  const { repo, calls } = fakeRepo();
  const sheetId = await newSheet(repo, "20000");

  await expect(
    saveSheetLayout("10000", sheetId, { "0": 240 }, repo),
  ).rejects.toThrow("Sheet not found.");
  assert.equal(calls.layouts, 0);
});

test("stored widths split off from the sheet's settings", () => {
  assert.deepStrictEqual(
    readStoredLayout("blank", { columnWidths: { "0": 240 } }),
    { columnWidths: { "0": 240 } },
  );
  assert.deepStrictEqual(
    readStoredLayout("sprint_capacity", {
      sprintId: 42,
      columnWidths: { "1": 80 },
    }),
    { config: { sprintId: 42 }, columnWidths: { "1": 80 } },
  );
  assert.deepStrictEqual(
    readStoredLayout("from_jira", { jql: "", editorMode: "raw" }),
    { config: { jql: "", editorMode: "raw" } },
  );
});

test("deleting a column moves the widths left with it", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);
  await saveSheetLayout("10000", sheetId, { "0": 50, "2": 300, "25": 80 }, repo);

  const { columnWidths } = await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 1, count: 1 }, repo,
  );

  assert.deepStrictEqual(columnWidths, { "0": 50, "1": 300, "24": 80 });
});

test("deleting a row leaves the widths alone", async () => {
  const { repo, calls } = fakeRepo();
  const sheetId = await newSheet(repo);
  await saveSheetLayout("10000", sheetId, { "2": 300 }, repo);

  const { columnWidths } = await deleteSheetRows(
    "10000", "abc", sheetId, { startRow: 1, count: 1 }, repo,
  );

  assert.deepStrictEqual(columnWidths, { "2": 300 });
  assert.equal(calls.layouts, 1);
});

test("deleting a column with no saved widths saves no layout", async () => {
  const { repo, calls } = fakeRepo();
  const sheetId = await newSheet(repo);

  await deleteSheetColumns(
    "10000", "abc", sheetId, { startCol: 1, count: 1 }, repo,
  );

  assert.equal(calls.layouts, 0);
});

// fills column A and B through saveCells, for the row tests
const sheetWithRows = async (repo: SheetRepo) => {
  const sheetId = await newSheet(repo);
  await saveSheetCells("10000", "abc", sheetId, [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "1" },
    { rowIdx: 2, colIdx: 0, kind: "manual", value: "3" },
    { rowIdx: 4, colIdx: 0, kind: "manual", value: "5", isBold: true },
    { rowIdx: 0, colIdx: 1, kind: "formula", value: "=SUM(A1:A5)" },
    { rowIdx: 4, colIdx: 1, kind: "formula", value: "=A3+A5" },
    { rowIdx: 5, colIdx: 1, kind: "formula", value: "=B1" },
  ], repo);
  return sheetId;
};

test("deleting a row moves the cells below it up", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithRows(repo);

  const { cells } = await deleteSheetRows(
    "10000", "abc", sheetId, { startRow: 2, count: 1 }, repo,
  );

  assert.equal(cellAt(cells, 0, 0)?.value, "1");
  assert.equal(cellAt(cells, 3, 0)?.value, "5");
  assert.equal(cellAt(cells, 3, 0)?.isBold, true);
  assert.equal(cellAt(cells, 4, 0), undefined);
  assert.isFalse(cells.some((cell) => cell.value === "3"));
});

test("deleting a row rewrites formulas and saves them where they moved", async () => {
  const { repo } = fakeRepo();
  const sheetId = await sheetWithRows(repo);

  const { cells } = await deleteSheetRows(
    "10000", "abc", sheetId, { startRow: 2, count: 1 }, repo,
  );

  assert.equal(cellAt(cells, 0, 1)?.value, "=SUM(A1:A4)");
  assert.equal(cellAt(cells, 3, 1)?.value, "=#REF!+A4");
  assert.equal(cellAt(cells, 4, 1)?.value, "=B1");
});

test("rows can't be deleted on template sheets", async () => {
  const { repo } = fakeRepo();
  const { sheet } = await addSheet("10000", "from_jira", repo);

  await expect(
    deleteSheetRows("10000", "abc", sheet.id, { startRow: 0, count: 1 }, repo),
  ).rejects.toThrow("Rows can only be deleted on Blank and Import CSV sheets.");
});

test.each([
  { startRow: 0, count: 0 },
  { startRow: 199, count: 2 },
  { startRow: 1.5, count: 1 },
  { startCol: 0, count: 1 },
])("a bad row range is rejected: %j", async (input) => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  await expect(
    deleteSheetRows("10000", "abc", sheetId, input, repo),
  ).rejects.toThrow("Choose rows inside the grid.");
});

test("deleting rows on another project's sheet isn't found", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo, "20000");

  await expect(
    deleteSheetRows("10000", "abc", sheetId, { startRow: 0, count: 1 }, repo),
  ).rejects.toThrow("Sheet not found.");
});

const jqlInput = (extra: Record<string, unknown> = {}) => ({
  rowIdx: 0,
  colIdx: 0,
  kind: "jql",
  value: { jql: "status = Done", metric: "count" },
  ...extra,
});

test("a jql cell can come with a finite result, negative included", () => {
  for (const result of [7, -2]) {
    const parsed = parseCellInput(jqlInput({ result }));
    assert.equal(parsed.ok && parsed.cell.kind === "jql" && parsed.cell.result, result);
  }

  const missing = parseCellInput(jqlInput());
  assert.equal(missing.ok && missing.cell.kind === "jql" && missing.cell.result, undefined);
});

test("a jql result that isn't a finite number is rejected", () => {
  for (const result of ["7", NaN, Infinity]) {
    assert.deepStrictEqual(parseCellInput(jqlInput({ result })), {
      ok: false,
      error: "Jira result must be a number.",
    });
  }
});

test("a jql cell saved with its result reloads with it", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  await saveSheetCells("10000", null, sheetId, [jqlInput({ result: 53 })], repo);
  const [cell] = (await loadSheet("10000", repo, sheetId)).cells;

  assert.equal(cell.kind, "jql");
  if (cell.kind !== "jql") return;
  assert.equal(cell.result, 53);
  assert.equal(cell.syncedAt, "2026-10-30T00:00:00.000Z");
});

test("a later jql save without a result doesn't keep an earlier one", async () => {
  const { repo } = fakeRepo();
  const sheetId = await newSheet(repo);

  await saveSheetCells("10000", null, sheetId, [
    jqlInput({ result: 53 }),
    jqlInput({ value: { jql: "status != Done", metric: "count" } }),
  ], repo);
  const [cell] = (await loadSheet("10000", repo, sheetId)).cells;

  assert.equal(cell.kind === "jql" && cell.result, null);
});
