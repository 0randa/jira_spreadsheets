// React and Handsontable: the From Jira table. Lettered like a normal sheet; row 1 names the columns.
// Jira columns are read-only, custom columns take values and formulas
import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import { HyperFormula } from 'hyperformula'
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import type { CustomColumn, FromJiraRow, RowInput } from '../../../../shared/api'
import type { CellPosition, RowFormatHandle, SpreadsheetGridHandle } from '@/features/grid/types'
import { ROW_HEADER_WIDTH } from '@/features/grid/types'
import { applyStyle, rowFormatToFormatting, selectOnOpen, selectedRangesOf } from '@/features/grid/grid'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'
import '@/features/grid/registerHandsontable'
import { JIRA_COLUMNS, changesToRenames, changesToRowInputs, rowCellAt } from './table'
import type { TableState } from './tableState'

/**
 * What the table needs from its owner: table state, its rows, and the remembered cell.
 * just the parts of the snapshot the grid draws, so a save-status change
 * doesn't redraw the whole table
 */
type Props = {
  table: TableState
  data: string[][]
  rows: FromJiraRow[]
  customColumns: CustomColumn[]
  // the sheet's remembered cell, selected when the table opens
  selectedCell: CellPosition | null
  onSelection: (position: CellPosition) => void
}

/** How many leading columns are read-only Jira fields. */
const JIRA_COUNT = JIRA_COLUMNS.length

/** Summary is wide, every other column the same. Module-level so it never changes. */
const columnWidth = (colIdx: number) => colIdx === 1 ? 320 : 140

/** What the toolbar and formula bar can ask the From Jira table to do. */
export type TableGridHandle = SpreadsheetGridHandle & RowFormatHandle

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
export const JiraTableGrid = memo(forwardRef<TableGridHandle, Props>(
  function JiraTableGrid({ table, data, rows, customColumns, selectedCell, onSelection }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    /** The mounted Handsontable instance, if any. */
    const hot = () => hotRef.current?.hotInstance
    const engine = useMemo(() => HyperFormula.buildEmpty({ licenseKey: 'internal-use-in-handsontable' }), [])

    /**
     * A cell's saved formatting, from the latest snapshot.
     *
     * @param position the cell, or null
     * @returns its format, or undefined for Jira cells and cells with none
     */
    const formatOf = useCallback((position: CellPosition | null) => {
      if (!position) return undefined
      const { rows, customColumns } = table.getSnapshot()
      const keys = rowCellAt(rows, customColumns, position)
      if (!keys) return undefined
      return rows[position.rowIdx - 1].formats?.[keys.columnKey]
    }, [table])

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
            const ids = customColumns.slice(columns.first - JIRA_COUNT, columns.last - JIRA_COUNT + 1).map(column => column.id)
            void table.deleteColumns(ids)
          },
        },
      },
    }), [table, customColumns])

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
      getSelectedRanges: () => selectedRangesOf(hot()),
      // reads the latest snapshot, since this handle is only built once
      getFormat: position => formatOf(position),
      formatCells: changes => {
        const { rows, customColumns } = table.getSnapshot()
        const inputs: RowInput[] = []
        for (const { position, format } of changes) {
          const keys = rowCellAt(rows, customColumns, position)
          if (keys) inputs.push({ ...keys, format })
        }
        table.format(inputs)
        return inputs.length
      },
    }), [table, formatOf])

    // repaint when a format change or reload gives new rows
    useEffect(() => { hot()?.render() }, [rows])

    // stable, so a re-render with the same rows doesn't hand Handsontable new settings
    const cellSettings = useCallback((row: number, col: number) => ({
      // custom column names are edited in place, like an Excel table header
      readOnly: col < JIRA_COUNT,
      className: row === 0 ? 'jira-name-row' : '',
    }), [])
    const afterRenderer = useCallback((td: HTMLTableCellElement, rowIdx: number, colIdx: number) =>
      applyStyle(td, rowFormatToFormatting(formatOf({ rowIdx, colIdx }))), [formatOf])
    const afterSelection = useCallback((rowIdx: number, colIdx: number) => {
      if (rowIdx >= 0 && colIdx >= 0) onSelection({ rowIdx, colIdx })
    }, [onSelection])
    const afterChange = useCallback((changes: Handsontable.CellChange[] | null, source: Handsontable.ChangeSource) => {
      table.edit(changesToRowInputs(changes, source, rows, customColumns))
      void table.renameColumns(changesToRenames(changes, source, customColumns))
    }, [table, rows, customColumns])

    return (
      <HotTable
        ref={hotRef}
        className="spreadsheet-grid"
        data={data}
        colHeaders
        rowHeaders
        rowHeaderWidth={ROW_HEADER_WIDTH}
        fixedRowsTop={1}
        width="100%"
        height="100%"
        colWidths={columnWidth}
        licenseKey="non-commercial-and-evaluation"
        cells={cellSettings}
        afterRenderer={afterRenderer}
        undoRedo
        formulas={{ engine }}
        outsideClickDeselects={false}
        afterSelection={afterSelection}
        contextMenu={contextMenu}
        afterChange={afterChange}
      />
    )
  },
))
