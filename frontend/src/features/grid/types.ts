// The request/reply types come from shared/api.ts, the contract the backend
// uses too. Only frontend-side values live here.
// No @forge/bridge import here, so tests can load it outside Jira.

export type {
  Cell,
  CellInput,
  GetSheetResponse,
  JqlCellValue as JqlValue,
  SaveCellResult,
  SaveCellsResponse,
  HAlign,
} from '../../../../shared/api'
import type { HAlign } from '../../../../shared/api'

// must match ROW_COUNT / COL_COUNT in src/services/sheet.ts
export const ROW_COUNT = 200
export const COL_COUNT = 26

export const cellKey = (rowIdx: number, colIdx: number) => `${rowIdx}:${colIdx}`

export type CellPosition = { rowIdx: number; colIdx: number }

export type CellFormatting = {
  isBold: boolean;
  isItalic: boolean;
  isStrikethrough: boolean;
  fontFamily: string | null | undefined;
  fontSize: number | null | undefined;
  fontColor: string | null | undefined;
  fillColor: string | null;
  hAlign: HAlign | null;
}

// the font settings toggleFormatting changes; fill and align have their own setters
export type FontProperty = 'isBold' | 'isItalic' | 'isStrikethrough' | 'fontFamily' | 'fontSize' | 'fontColor'

export type GridWriteSource = 'jql-result' | 'refresh'

/** The only imperative grid operations exposed outside the Handsontable wrapper. */
export type SpreadsheetGridHandle = {
  isReady: () => boolean
  commitEdit: () => void
  getData: () => unknown[][]
  undo: () => void
  redo: () => void
  writeCell: (position: CellPosition, value: string | number, source: GridWriteSource) => void
  copy: () => void
  paste: () => Promise<void>
}
