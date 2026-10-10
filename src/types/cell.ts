export type CellBase = {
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
    | (CellBase & {
        kind: 'jql'
        value: { jql: string; metric: 'count' }
      })