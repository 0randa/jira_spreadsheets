// React and Handsontable: the From Jira table. Lettered like a normal sheet; row 1 names the columns.
// Jira columns are read-only, custom columns take values and formulas
import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import { HyperFormula } from 'hyperformula'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { ROW_HEADER_WIDTH } from '@/features/grid/types'
import { selectOnOpen } from '@/features/grid/grid'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'
import '@/features/grid/registerHandsontable'
import { JIRA_COLUMNS, changesToRenames, changesToRowInputs } from './table'
import type { TableSnapshot, TableState } from './tableState'

/** What the table needs from its owner: table state, a snapshot, and the remembered cell. */
type Props = {
  table: TableState
  snapshot: TableSnapshot
  // the sheet's remembered cell, selected when the table opens
  selectedCell: CellPosition | null
  onSelection: (position: CellPosition) => void
}

/** How many leading columns are read-only Jira fields. */
const JIRA_COUNT = JIRA_COLUMNS.length

/**
 * Undoes or redoes the last user action, if there is one.
 *
 * @param instance the Handsontable instance, if it's mounted
 * @param action 'undo' or 'redo'
 */
const runHistory = (instance: Handsontable | null | undefined, action: 'undo' | 'redo') => {
  const plugin = instance?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
  if (action === 'undo' ? plugin?.isUndoAvailable() : plugin?.isRedoAvailable()) plugin?.[action]()
}

/**
 * Finds the selected columns, left to right. Jira columns come first and never move.
 *
 * @param instance the Handsontable instance, if it's mounted
 * @returns the first and last selected column, or null with nothing selected
 */
const selectedColumnsOf = (instance: Handsontable | null | undefined) => {
  const range = instance?.getSelectedRangeLast()
  if (!range || range.from.col === null || range.to.col === null) return null
  return { first: Math.min(range.from.col, range.to.col), last: Math.max(range.from.col, range.to.col) }
}

/**
 * The From Jira table. Lettered like a normal sheet; row 1 names the columns.
 * Jira columns are read-only, custom columns take values and formulas
 */
export const JiraTableGrid = forwardRef<SpreadsheetGridHandle, Props>(
  function JiraTableGrid({ table, snapshot, selectedCell, onSelection }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    /** The mounted Handsontable instance, if any. */
    const hot = () => hotRef.current?.hotInstance
    const engine = useMemo(() => HyperFormula.buildEmpty({ licenseKey: 'internal-use-in-handsontable' }), [])

    // remote reloads wait while a custom value is being typed
    useEffect(() => table.attach(() => Boolean(hot()?.getActiveEditor()?.isOpened())), [table])

    // only when the table opens; later selections come from the user
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => selectOnOpen(hot(), selectedCell), [])

    // right-click like Excel/Sheets: insert as many columns as are selected, delete every selected one
    // memoised so Handsontable doesn't rebuild its menu on every render
    const contextMenu = useMemo(() => ({
      items: {
        cut: {},
        copy: {},
        separator: { name: '---------' },
        insert_left: {
          name: 'Insert column left',
          disabled: () => (selectedColumnsOf(hot())?.first ?? 0) < JIRA_COUNT,
          callback: () => {
            const columns = selectedColumnsOf(hot())
            if (columns) void table.insertColumns(columns.last - columns.first + 1, columns.first - JIRA_COUNT)
          },
        },
        insert_right: {
          name: 'Insert column right',
          disabled: () => (selectedColumnsOf(hot())?.last ?? 0) < JIRA_COUNT - 1,
          callback: () => {
            const columns = selectedColumnsOf(hot())
            if (columns) void table.insertColumns(columns.last - columns.first + 1, columns.last - JIRA_COUNT + 1)
          },
        },
        // opens the column's name cell, same as double-clicking it
        rename_column: {
          name: 'Rename column',
          disabled: () => {
            const columns = selectedColumnsOf(hot())
            return !columns || columns.first !== columns.last || columns.first < JIRA_COUNT
          },
          callback: () => {
            const columns = selectedColumnsOf(hot())
            if (!columns) return
            hot()?.selectCell(0, columns.first)
            hot()?.getActiveEditor()?.beginEditing()
          },
        },
        delete_columns: {
          name: 'Delete column',
          disabled: () => (selectedColumnsOf(hot())?.first ?? 0) < JIRA_COUNT,
          callback: () => {
            const columns = selectedColumnsOf(hot())
            if (!columns) return
            const ids = snapshot.customColumns.slice(columns.first - JIRA_COUNT, columns.last - JIRA_COUNT + 1).map(column => column.id)
            void table.deleteColumns(ids)
          },
        },
      },
    }), [table, snapshot.customColumns])

    useImperativeHandle(ref, () => ({
      isReady: () => Boolean(hot()),
      commitEdit: () => hot()?.getActiveEditor()?.finishEditing(),
      getData: () => hot()?.getData() ?? [],
      undo: () => runHistory(hot(), 'undo'),
      redo: () => runHistory(hot(), 'redo'),
      writeCell: ({ rowIdx, colIdx }, value, source) => {
        const instance = hot()
        if (!instance) throw new Error('Table is not ready.')
        instance.setDataAtCell(rowIdx, colIdx, value, source)
      },
      // plain text only; Handsontable skips the read-only Jira columns on paste
      copy: () => hot()?.getPlugin('copyPaste').copy(),
      paste: async () => {
        const text = await navigator.clipboard.readText().catch(() => '')
        if (text) hot()?.getPlugin('copyPaste').paste(text)
      },
      // From Jira can't save formatting yet, so the toolbar never formats a range here
      getSelectedRanges: () => [],
    }), [])

    return (
      <HotTable
        ref={hotRef}
        className="spreadsheet-grid"
        data={snapshot.data}
        colHeaders
        rowHeaders
        rowHeaderWidth={ROW_HEADER_WIDTH}
        fixedRowsTop={1}
        width="100%"
        height="100%"
        colWidths={(colIdx: number) => colIdx === 1 ? 320 : 140}
        licenseKey="non-commercial-and-evaluation"
        cells={(row, col) => ({
          // custom column names are edited in place, like an Excel table header
          readOnly: col < JIRA_COUNT,
          className: row === 0 ? 'jira-name-row' : '',
        })}
        undoRedo
        formulas={{ engine }}
        outsideClickDeselects={false}
        afterSelection={(rowIdx, colIdx) => {
          if (rowIdx >= 0 && colIdx >= 0) onSelection({ rowIdx, colIdx })
        }}
        contextMenu={contextMenu}
        afterChange={(changes, source) => {
          table.edit(changesToRowInputs(changes, source, snapshot.rows, snapshot.customColumns))
          void table.renameColumns(changesToRenames(changes, source, snapshot.customColumns))
        }}
      />
    )
  },
)
