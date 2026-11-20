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
  CellBorders,
  BorderSide,
  BorderStyle,
  RowInputFormat,
} from '../../../../shared/api'
import type { BorderStyle, CellBorders, HAlign, RowInputFormat } from '../../../../shared/api'

/** Rows in a grid, must match ROW_COUNT in src/services/sheet.ts. */
export const ROW_COUNT = 200

/** Columns in a grid, must match COL_COUNT in src/services/sheet.ts. */
export const COL_COUNT = 26

/**
 * Width of the grid's row number column, in px.
 * fixed on every grid so the formula bar's cell name box lines up with it
 */
export const ROW_HEADER_WIDTH = 60

/**
 * Names a cell for the maps that track cells, e.g. row 2 column 3 is "2:3".
 *
 * @param rowIdx the zero-based row
 * @param colIdx the zero-based column
 * @returns the key
 */
export const cellKey =(rowIdx: number, colIdx: number) => `${rowIdx}:${colIdx}`

/** A cell's zero-based row and column. */
export type CellPosition = { rowIdx: number; colIdx: number }

/** A block of selected cells, 0-based, first to last inclusive. */
export type CellRange = { firstRow: number; lastRow: number; firstCol: number; lastCol: number }

/**
 * How one cell looks in the grid.
 * built from the saved cell, then replaced by toolbar changes
 * that haven't been reloaded yet
 */
export type CellFormatting = {
  isBold: boolean;
  isItalic: boolean;
  isStrikethrough: boolean;
  fontFamily: string | null | undefined;
  fontSize: number | null | undefined;
  fontColor: string | null | undefined;
  /** Hex colour like #FFF59D, null for no fill. */
  fillColor: string | null;
  /** Null uses the grid default, text left and numbers right. */
  hAlign: HAlign | null;
  /** The sides that have a line, null for none. */
  borders: CellBorders | null;
}

/**
 * The sides one Borders menu option draws, and their line style.
 * sides left out keep whatever line the cell already has
 */
export type BorderLines = {
  top?: BorderStyle;
  right?: BorderStyle;
  bottom?: BorderStyle;
  left?: BorderStyle;
}

/**
 * The font settings toggleFormatting changes.
 * fill, align and borders have their own setters
 */
export type FontProperty = 'isBold' | 'isItalic' | 'isStrikethrough' | 'fontFamily' | 'fontSize' | 'fontColor'

/**
 * Why the grid is being written to.
 * 'edit' is a person's edit from outside the grid, e.g. the formula bar,
 * so the grid saves it and it can be undone like typing in the cell
 */
export type GridWriteSource = 'jql-result' | 'refresh' | 'edit'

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
  /** Every selected block, Ctrl-click adds more; [] with nothing selected. */
  getSelectedRanges: () => CellRange[]
  /** Adds one undo step for a change made outside the cell data, like formatting. */
  recordUndo: (undo: () => void, redo: () => void) => void
}

/** One cell's toolbar change on a From Jira or capacity sheet: only the parts that change. */
export type RowFormatChange = { position: CellPosition; format: RowInputFormat }

/**
 * What the toolbar's formatting needs from a From Jira or capacity grid.
 * these sheets save formatting per row and column key, not per cell
 */
export type RowFormatHandle = {
  /** Every selected block, [] with nothing selected. */
  getSelectedRanges: () => CellRange[]
  /** A cell's saved formatting, undefined when it has none or can't have any. */
  getFormat: (position: CellPosition | null) => RowInputFormat | undefined
  /** Shows and saves the changes, skipping Jira cells; returns how many it kept. */
  formatCells: (changes: RowFormatChange[]) => number
  /** Adds one undo step for a formatting change. */
  recordUndo: (undo: () => void, redo: () => void) => void
}
