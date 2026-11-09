import { expect, test, vi } from "vitest";
import { MAX_IMPORT_BYTES } from "../../shared/api";
import {
  importProjectCsv,
  parseImportCsv,
} from "../../src/services/importCsv";
import { loadSheet, saveSheetCells } from "../../src/services/sheet";
import { refreshProjectSheet } from "../../src/services/refresh";
import { importFixture } from "../helpers/importCsv";

const payload = {
  fileName: "report.csv",
  cells: [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "00123" },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "123", valueType: "number" },
    {
      rowIdx: 1,
      colIdx: 1,
      kind: "formula",
      value: "=B1*2",
      isBold: true,
      fontColor: "#123456",
    },
    { rowIdx: 2, colIdx: 0, kind: "manual", value: "=literal CSV text" },
    { rowIdx: 3, colIdx: 0, kind: "empty", value: null, fillColor: "#FFFFFF" },
  ],
};

test("CSV import publishes only after persistence, preserves scalar meaning and reloads independently", async () => {
  const { repo, sheets, events } = importFixture();
  const result = await importProjectCsv("10000", "viewer", payload, repo);
  expect(result).toMatchObject({
    sheet: { type: "import_csv", name: "Sheet 1" },
    importedCells: 5,
  });
  if (!("sheet" in result)) {
    throw new Error("Expected a successful import");
  }
  expect(events).toEqual(["cells", "publish"]);
  expect(sheets[0].config).toBeUndefined();
  expect(sheets[0].lastSyncedAt).toBeUndefined();
  expect(sheets[0].jiraChangedAt).toBeUndefined();

  const loaded = await loadSheet("10000", repo, result.sheet.id);
  expect(loaded.cells).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "manual",
        value: "00123",
        valueType: "text",
        updatedBy: "viewer",
      }),
      expect.objectContaining({
        kind: "manual",
        value: "123",
        valueType: "number",
      }),
      expect.objectContaining({
        kind: "formula",
        value: "=B1*2",
        isBold: true,
        fontColor: "#123456",
      }),
      expect.objectContaining({ kind: "manual", value: "=literal CSV text" }),
      expect.objectContaining({
        kind: "empty",
        value: null,
        fillColor: "#FFFFFF",
      }),
    ]),
  );
  expect(loaded.cells.some((cell) => cell.kind === "jql")).toBe(false);
  await expect(loadSheet("99999", repo, result.sheet.id)).rejects.toThrow(
    "Sheet not found",
  );

  const save = await saveSheetCells(
    "10000",
    "viewer",
    result.sheet.id,
    [{ rowIdx: 0, colIdx: 1, kind: "manual", value: "00456" }],
    repo,
  );
  expect(save.results[0].ok).toBe(true);
  const edited = (await loadSheet("10000", repo, result.sheet.id)).cells[1];
  expect(edited).toMatchObject({ value: "00456" });
  expect(edited).not.toHaveProperty("valueType");
});

test("style-only edits keep imported numeric type; subsequent JQL refresh leaves imported values alone", async () => {
  const { repo } = importFixture();
  const result = await importProjectCsv("10000", null, payload, repo);
  if (!("sheet" in result)) throw new Error("Expected success");

  await saveSheetCells(
    "10000",
    null,
    result.sheet.id,
    [
      { rowIdx: 0, colIdx: 1, isItalic: true },
      {
        rowIdx: 4,
        colIdx: 0,
        kind: "jql",
        value: { jql: "status = Done", metric: "count" },
      },
    ],
    repo,
  );
  const countIssues = vi.fn(async () => 7);
  const response = await refreshProjectSheet("10000", result.sheet.id, repo, {
    countIssues,
    searchPage: async () => ({ values: [], nextPageToken: null }),
    listFields: async () => [],
  });
  expect(response.results).toEqual([{ cell: "A5", ok: true, count: 7 }]);
  expect(countIssues).toHaveBeenCalledOnce();
  const loaded = await loadSheet("10000", repo, result.sheet.id);
  expect(loaded.cells[0]).toMatchObject({ value: "00123", kind: "manual" });
  expect(loaded.cells[1]).toMatchObject({
    value: "123",
    valueType: "number",
    isItalic: true,
  });
});

test.each([
  null,
  { ...payload, fileName: "report.xlsx" },
  { ...payload, cells: "unparsed CSV" },
  {
    ...payload,
    cells: [
      {
        rowIdx: 0,
        colIdx: 0,
        kind: "jql",
        value: { jql: "", metric: "count" },
      },
    ],
  },
  {
    ...payload,
    cells: [{ rowIdx: 200, colIdx: 0, kind: "manual", value: "outside" }],
  },
  {
    ...payload,
    cells: [{ rowIdx: 0, colIdx: 26, kind: "manual", value: "outside" }],
  },
  { ...payload, cells: [payload.cells[0], payload.cells[0]] },
  { ...payload, cells: [{ ...payload.cells[0], fontSize: 999 }] },
  { ...payload, cells: [{ ...payload.cells[0], valueType: "number" }] },
  {
    ...payload,
    cells: [{ ...payload.cells[0], value: "NaN", valueType: "number" }],
  },
  {
    ...payload,
    cells: [{ ...payload.cells[0], value: "1e999", valueType: "number" }],
  },
  { ...payload, cells: [{ ...payload.cells[0], valueType: "boolean" }] },
  {
    ...payload,
    cells: [
      { rowIdx: 0, colIdx: 0, kind: "empty", value: "must not be discarded" },
    ],
  },
])(
  "invalid import is rejected before allocation or persistence: %j",
  async (invalid) => {
    const { repo, events, counters } = importFixture();
    await expect(
      importProjectCsv("10000", null, invalid, repo),
    ).rejects.toThrow();
    expect(events).toEqual([]);
    expect(counters.size).toBe(0);
  },
);

test("payload and dimension limits reject rather than truncate; empty CSV can create an empty sheet", async () => {
  expect(() =>
    parseImportCsv({
      fileName: "data.csv",
      cells: Array(5201).fill(payload.cells[0]),
    }),
  ).toThrow();
  const cells = Array.from({ length: 20 }, (_, rowIdx) => ({
    rowIdx,
    colIdx: 0,
    kind: "manual",
    value: "é".repeat(12000),
  }));
  expect(
    new TextEncoder().encode(JSON.stringify(cells)).byteLength,
  ).toBeGreaterThan(MAX_IMPORT_BYTES);
  expect(() => parseImportCsv({ fileName: "data.csv", cells })).toThrow(
    "400 KiB",
  );

  const { repo } = importFixture();
  expect(
    await importProjectCsv(
      "10000",
      null,
      { fileName: "EMPTY.CSV", cells: [] },
      repo,
    ),
  ).toMatchObject({ importedCells: 0, sheet: { type: "import_csv" } });
});

test("a failed later cell batch never publishes and cleans already staged data", async () => {
  const { repo, sheets, cells, stage, events } = importFixture();
  vi.spyOn(repo, "insertImportedCells").mockImplementationOnce(
    async (id, writes, accountId) => {
      stage(id, writes.slice(0, 2), accountId);
      throw new Error("Second SQL chunk failed");
    },
  );
  const result = await importProjectCsv("10000", null, payload, repo);
  expect(result).toMatchObject({ error: { code: "IMPORT_FAILED" } });
  expect(sheets).toEqual([]);
  expect(cells.size).toBe(0);
  expect(events).not.toContain("publish");
});

test("another import appends a new sheet and a failed import leaves existing sheets unchanged", async () => {
  const { repo, sheets, cells, stage } = importFixture();
  const first = await importProjectCsv("10000", "viewer", payload, repo);
  if (!("sheet" in first)) {
    throw new Error("Expected the first import to succeed");
  }
  const existingCells = structuredClone(cells.get(first.sheet.id));

  vi.spyOn(repo, "insertImportedCells").mockImplementationOnce(
    async (id, writes, accountId) => {
      stage(id, writes.slice(0, 1), accountId);
      throw new Error("Later import failed");
    },
  );
  expect(
    await importProjectCsv("10000", "viewer", payload, repo),
  ).toMatchObject({
    error: { code: "IMPORT_FAILED" },
  });
  expect(sheets).toHaveLength(1);
  expect(cells.get(first.sheet.id)).toEqual(existingCells);

  const next = await importProjectCsv("10000", "viewer", payload, repo);
  if (!("sheet" in next)) {
    throw new Error("Expected the next import to succeed");
  }
  expect(next.sheet.id).not.toBe(first.sheet.id);
  expect(next.sheet.order).toBe(1);
  expect(cells.get(first.sheet.id)).toEqual(existingCells);
});

test("an uncertain publication failure is cleaned up, including the parent", async () => {
  const { repo, sheets, cells } = importFixture();
  vi.spyOn(repo, "insertSheet").mockImplementationOnce(async (sheet) => {
    sheets.push(sheet);
    throw new Error("Publication acknowledgement lost");
  });
  expect(await importProjectCsv("10000", null, payload, repo)).toMatchObject({
    error: { code: "IMPORT_FAILED" },
  });
  expect(sheets).toEqual([]);
  expect(cells.size).toBe(0);
});

test("an append conflict discards its staging and retries with a new sheet ID", async () => {
  const { repo, sheets, cells } = importFixture();
  vi.spyOn(repo, "insertSheet").mockResolvedValueOnce(false);
  const cleanup = vi.spyOn(repo, "removeImportData");
  const result = await importProjectCsv("10000", null, payload, repo);
  expect(result).toMatchObject({
    sheet: { name: "Sheet 2" },
    importedCells: 5,
  });
  expect(cleanup).toHaveBeenCalledOnce();
  expect(sheets).toHaveLength(1);
  expect(cells.size).toBe(1);
});

test("cleanup retries transient failures and reports persistent failures without claiming success", async () => {
  const first = importFixture();
  vi.spyOn(first.repo, "insertImportedCells").mockRejectedValueOnce(
    new Error("SQL failed"),
  );
  const cleanup = vi
    .spyOn(first.repo, "removeImportData")
    .mockRejectedValueOnce(new Error("Transient cleanup error"));
  expect(
    await importProjectCsv("10000", null, payload, first.repo),
  ).toMatchObject({ error: { code: "IMPORT_FAILED" } });
  expect(cleanup).toHaveBeenCalledTimes(2);

  const second = importFixture();
  vi.spyOn(second.repo, "insertImportedCells").mockRejectedValueOnce(
    new Error("SQL failed"),
  );
  vi.spyOn(second.repo, "removeImportData").mockRejectedValue(
    new Error("Database offline"),
  );
  expect(
    await importProjectCsv("10000", null, payload, second.repo),
  ).toMatchObject({
    error: { code: "IMPORT_CLEANUP_INCOMPLETE", sheetId: expect.any(String) },
  });
  expect(second.sheets).toEqual([]);
});
