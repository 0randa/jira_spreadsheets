// Mirrors src/types/cell.ts and src/types/sheet.ts on the backend.
// No @forge/bridge import here, so tests can load it outside Jira.

export const ROW_COUNT = 200
export const COL_COUNT = 26

export type JqlValue = { jql: string; metric: 'count' }

type CellBase = {
  sheetId: string
  rowIdx: number
  colIdx: number
  isBold: boolean
  isItalic: boolean
  fontSize: number | null
  fontColor: string | null
  version: number
  updatedBy: string | null
  updatedAt: string
}

export type Cell =
  | (CellBase & { kind: 'empty'; value: null })
  | (CellBase & { kind: 'manual'; value: string })
  | (CellBase & { kind: 'formula'; value: string })
  | (CellBase & { kind: 'jql'; value: JqlValue })

// what we send for one changed cell
export type CellInput =
  | { rowIdx: number; colIdx: number; kind: 'manual'; value: string }
  | { rowIdx: number; colIdx: number; kind: 'jql'; value: JqlValue }
  | { rowIdx: number; colIdx: number; kind: 'empty'; value: null }

export type GetSheetResponse = {
  sheet: { id: string; name: string }
  cells: Cell[]
}

export type SaveCellResult =
  | { rowIdx: number; colIdx: number; ok: true }
  | { rowIdx: number; colIdx: number; ok: false; error: string }

export type SaveCellsResponse = {
  results: SaveCellResult[]
}

export const cellKey = (rowIdx: number, colIdx: number) => `${rowIdx}:${colIdx}`
