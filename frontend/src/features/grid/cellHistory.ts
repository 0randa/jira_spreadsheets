import type Handsontable from 'handsontable'
import type { CellAction, CellState } from './cellState'

/**
 * Records one cell-state action as a single undo step.
 * uses the public history API, never maintains a second stack alongside Handsontable.
 * undo and redo re-apply the action's cells and put the selection back
 *
 * @param hot the grid
 * @param state the cell state that applies the action
 * @param action the cells before and after the user's change
 */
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

/**
 * Records a change made outside the cell data, like toolbar formatting, as one undo step.
 * it sits on the same stack as edits, so undo goes back in the order things happened
 *
 * @param hot the grid
 * @param undo puts the change back
 * @param redo makes the change again
 */
export function recordUndoStep(hot: Handsontable, undo: () => void, redo: () => void) {
  const selection = hot.getSelected()?.map(range => [...range])
  hot.getPlugin('undoRedo').done(() => ({
    actionType: 'formatting',
    undo(_instance: Handsontable, done: () => void) {
      undo()
      if (selection) hot.selectCells(selection, false, false)
      done()
    },
    redo(_instance: Handsontable, done: () => void) {
      redo()
      if (selection) hot.selectCells(selection, false, false)
      done()
    },
  }), 'formatting-history')
}

/**
 * Change sources whose native undo entry is suppressed.
 * the native DataChangeAction records display values only, so it's stopped
 * before it pushes or clears redo, and the action above records each user batch once
 */
export const managedHistorySources = new Set([
  'edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill',
  'cell-state', 'jql-result', 'refresh',
])
