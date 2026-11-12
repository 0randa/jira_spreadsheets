import type { CellFormat } from "../../shared/api";
import type {
  ImportRepo,
  ImportedCellWrite,
} from "../../src/services/importCsv";
import type { CellRow, SheetRow } from "../../src/services/sheet";

const emptyCell = (rowIdx: number, colIdx: number): CellRow => ({
  rowIdx,
  colIdx,
  kind: "empty",
  value: null,
  valueType: null,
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
  updatedAt: "2026-10-30T00:00:00.000Z",
});

/** Cells can be staged before publication, but only published sheets can be loaded. */
export const importFixture = () => {
  const sheets: SheetRow[] = [];
  const cells = new Map<string, Map<string, CellRow>>();
  const events: string[] = [];
  const counters = new Map<string, number>();
  const positionKey = (row: { rowIdx: number; colIdx: number }) =>
    `${row.rowIdx}:${row.colIdx}`;

  const stage = (
    sheetId: string,
    writes: ImportedCellWrite[],
    accountId: string | null,
  ) => {
    const stored = cells.get(sheetId) ?? new Map<string, CellRow>();
    for (const cell of writes) {
      stored.set(positionKey(cell), {
        ...emptyCell(cell.rowIdx, cell.colIdx),
        ...structuredClone(cell),
        updatedBy: accountId,
      });
    }
    cells.set(sheetId, stored);
  };

  const repo: ImportRepo = {
    findSheet: async (id) => sheets.find((sheet) => sheet.id === id) ?? null,
    listSheets: async (projectId) =>
      sheets.filter((sheet) => sheet.projectId === projectId),
    readSheetNumber: async (projectId) => counters.get(projectId) ?? 1,
    claimSheetNumber: async (projectId, number) => {
      if ((counters.get(projectId) ?? 1) !== number) {
        return false;
      }
      counters.set(projectId, number + 1);
      return true;
    },
    insertSheet: async (sheet) => {
      events.push("publish");
      if (
        sheets.some(
          (existing) =>
            existing.projectId === sheet.projectId &&
            (existing.name === sheet.name || existing.order === sheet.order),
        )
      ) {
        return false;
      }
      sheets.push(structuredClone(sheet));
      return true;
    },
    updateSheetName: async () => true,
    removeSheetData: async (projectId, sheetId) => {
      const index = sheets.findIndex(
        (sheet) => sheet.id === sheetId && sheet.projectId === projectId,
      );
      if (index !== -1) {
        sheets.splice(index, 1);
        cells.delete(sheetId);
      }
    },
    touchSheet: async () => {},
    listCells: async (sheetId) => [...(cells.get(sheetId)?.values() ?? [])],
    upsertCells: async (sheetId, writes, accountId) => {
      const stored = cells.get(sheetId) ?? new Map<string, CellRow>();
      for (const cell of writes) {
        stored.set(positionKey(cell), {
          ...(stored.get(positionKey(cell)) ??
            emptyCell(cell.rowIdx, cell.colIdx)),
          ...cell,
          valueType: null,
          updatedBy: accountId,
        });
      }
      cells.set(sheetId, stored);
    },
    clearCells: async (sheetId, positions) => {
      for (const position of positions) {
        cells.get(sheetId)?.delete(positionKey(position));
      }
    },
    formatCells: async (sheetId, positions, format: CellFormat) => {
      const stored = cells.get(sheetId) ?? new Map<string, CellRow>();
      for (const position of positions) {
        stored.set(positionKey(position), {
          ...(stored.get(positionKey(position)) ??
            emptyCell(position.rowIdx, position.colIdx)),
          ...format,
        });
      }
      cells.set(sheetId, stored);
    },
    deleteLines: async () => {},
    insertLines: async () => {},
    saveColumnWidths: async () => {},
    // like the real one, only cells still holding the query that ran
    saveResults: async (sheetId, saves) => {
      const stored = cells.get(sheetId);
      let changed = 0;
      for (const save of saves) {
        const row = stored?.get(positionKey(save));
        if (row?.kind !== "jql" || row.value !== save.value) continue;
        row.cachedResult = String(save.result);
        if (save.changed) changed++;
      }
      return changed;
    },
    markJiraSync: async () => {},
    readLastSeen: async () => null,
    markSeen: async () => {},
    insertImportedCells: async (sheetId, writes, accountId) => {
      events.push("cells");
      stage(sheetId, writes, accountId);
    },
    removeImportData: async (projectId, sheetId) => {
      events.push("cleanup");
      const existing = sheets.find((sheet) => sheet.id === sheetId);
      if (
        existing &&
        (existing.projectId !== projectId || existing.type !== "import_csv")
      ) {
        return;
      }
      cells.delete(sheetId);
      const index = sheets.findIndex((sheet) => sheet.id === sheetId);
      if (index !== -1) {
        sheets.splice(index, 1);
      }
    },
  };

  return { repo, sheets, cells, counters, events, stage };
};
