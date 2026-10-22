import type Handsontable from 'handsontable'
import type { CellAction, CellState } from './cellState'

/** Use the public history API, never maintain a second stack alongside Handsontable. */
export function recordCellAction(hot: Handsontable, state: CellState, action: CellAction) {
  const selection = hot.getSelected()?.map(range => [...range])
  hot.getPlugin('undoRedo').done(() => ({
    actionType: 'cell-state',
    undo(_instance: Handsontable, done: () => void) {
      state.apply(action.before, false)
      if (selection) hot.selectCells(selection, false, false)
      done()
    },
    redo(_instance: Handsontable, done: () => void) {
      state.apply(action.after, false)
      if (selection) hot.selectCells(selection, false, false)
      done()
    },
  }), 'cell-state-history')
}

// Native DataChangeAction records display values only. Suppress it before it
// pushes/clears redo; the semantic action above records each user batch once.
export const managedHistorySources = new Set([
  'edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill',
  'cell-state', 'jql-result', 'refresh',
])
