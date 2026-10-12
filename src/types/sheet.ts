import type { Cell } from "./cell";

export type JqlCellValue = { jql: string; metric: "count" };

// what the frontend sends for one changed cell
export type CellInput =
  | { rowIdx: number; colIdx: number; kind: "manual"; value: string }
  | { rowIdx: number; colIdx: number; kind: "jql"; value: JqlCellValue }
  | { rowIdx: number; colIdx: number; kind: "empty"; value: null };

export type GetSheetResponse = {
  sheet: { id: string; name: string };
  cells: Cell[];
};

export type SaveCellsRequest = {
  sheetId: string;
  cells: CellInput[];
};

export type SaveCellResult =
  | { rowIdx: number; colIdx: number; ok: true }
  | { rowIdx: number; colIdx: number; ok: false; error: string };

export type SaveCellsResponse = {
  results: SaveCellResult[];
};
