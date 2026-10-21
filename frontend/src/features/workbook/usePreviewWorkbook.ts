import { useState } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import { cellsToGrid, changesToInputs } from '@/features/grid/grid'
import type { CellPosition } from '@/features/grid/types'

export type PreviewWorksheet = {
  id: string
  name: string
  data: string[][]
  selection: CellPosition | null
}

type Workspace = {
  sheets: PreviewWorksheet[]
  activeId: string | null
  isChoosing: boolean
  nextNumber: number
}

/** Local UI state only. No persistence, Forge calls, or simulated saves. */
export function usePreviewWorkbook() {
  const [workspace, setWorkspace] = useState<Workspace>({
    sheets: [], activeId: null, isChoosing: true, nextNumber: 1,
  })
  const activeSheet = workspace.sheets.find(sheet => sheet.id === workspace.activeId) ?? null

  const createBlank = () => setWorkspace(current => {
    let number = current.nextNumber
    while (current.sheets.some(sheet => sheet.name.toLowerCase() === `sheet ${number}`)) number++
    const sheet: PreviewWorksheet = {
      id: crypto.randomUUID(), name: `Sheet ${number}`, data: cellsToGrid([]).data, selection: null,
    }
    return { sheets: [...current.sheets, sheet], activeId: sheet.id, isChoosing: false, nextNumber: number + 1 }
  })

  const selectSheet = (id: string) => setWorkspace(current =>
    current.sheets.some(sheet => sheet.id === id)
      ? { ...current, activeId: id, isChoosing: false } : current)

  const openChooser = () => setWorkspace(current => ({ ...current, isChoosing: true }))
  const closeChooser = () => setWorkspace(current =>
    current.activeId ? { ...current, isChoosing: false } : current)

  const renameError = (id: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return 'Enter a worksheet name.'
    if (workspace.sheets.some(sheet => sheet.id !== id && sheet.name.toLowerCase() === trimmed.toLowerCase())) {
      return `A sheet with the name ‘${trimmed}’ already exists. Please enter another name.`
    }
    return null
  }

  const renameSheet = (id: string, name: string) => {
    const error = renameError(id, name)
    if (error) return error
    setWorkspace(current => ({ ...current, sheets: current.sheets.map(sheet =>
      sheet.id === id ? { ...sheet, name: name.trim() } : sheet) }))
    return null
  }

  const deleteSheet = (id: string) => setWorkspace(current => {
    const index = current.sheets.findIndex(sheet => sheet.id === id)
    if (index === -1) return current
    const sheets = current.sheets.filter(sheet => sheet.id !== id)
    const activeId = current.activeId === id
      ? (sheets[index] ?? sheets[index - 1])?.id ?? null : current.activeId
    return { ...current, sheets, activeId, isChoosing: !activeId || (current.activeId !== id && current.isChoosing) }
  })

  const updateCells = (id: string, changes: CellChange[] | null, source: ChangeSource) => {
    const sheet = workspace.sheets.find(item => item.id === id)
    if (!sheet) return
    // Handsontable edits this same array in place. Keep it owned by the worksheet
    // so destroying the active grid on a tab change cannot discard its values.
    for (const cell of changesToInputs(changes, source)) {
      const row = sheet.data[cell.rowIdx]
      if (row && cell.colIdx >= 0 && cell.colIdx < row.length) {
        row[cell.colIdx] = cell.kind === 'manual' ? cell.value : ''
      }
    }
  }

  const selectCell = (id: string, selection: CellPosition) => setWorkspace(current => {
    const sheet = current.sheets.find(item => item.id === id)
    // Handsontable can report the same selection while applying updated props.
    // Avoid feeding that notification back into another grid update.
    if (!sheet || (sheet.selection?.rowIdx === selection.rowIdx && sheet.selection?.colIdx === selection.colIdx)) {
      return current
    }
    return { ...current, sheets: current.sheets.map(item => item.id === id ? { ...item, selection } : item) }
  })

  return { ...workspace, activeSheet, createBlank, selectSheet, openChooser, closeChooser,
    renameError, renameSheet, deleteSheet, updateCells, selectCell }
}
