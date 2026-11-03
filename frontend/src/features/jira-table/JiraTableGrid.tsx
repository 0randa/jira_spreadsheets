// React and Handsontable: the From Jira table. Jira columns are read-only, custom columns editable
import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
// the blank grid's module registers every Handsontable plugin; registering twice throws
import '@/features/grid/SpreadsheetGrid'
import { JIRA_COLUMNS, changesToRowInputs, columnHeaders } from './table'
import type { TableSnapshot, TableState } from './tableState'

type Props = {
  table: TableState
  snapshot: TableSnapshot
  onSelectColumn: (colIdx: number) => void
}

export const JiraTableGrid = forwardRef<SpreadsheetGridHandle, Props>(
  function JiraTableGrid({ table, snapshot, onSelectColumn }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    const hot = () => hotRef.current?.hotInstance

    // remote reloads wait while a custom value is being typed
    useEffect(() => table.attach(() => Boolean(hot()?.getActiveEditor()?.isOpened())), [table])

    const history = (action: 'undo' | 'redo') => {
      const plugin = hot()?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
      if (action === 'undo' ? plugin?.isUndoAvailable() : plugin?.isRedoAvailable()) plugin?.[action]()
    }

    useImperativeHandle(ref, () => ({
      isReady: () => Boolean(hot()),
      commitEdit: () => hot()?.getActiveEditor()?.finishEditing(),
      getData: () => hot()?.getData() ?? [],
      undo: () => history('undo'),
      redo: () => history('redo'),
      writeCell: ({ rowIdx, colIdx }, value, source) => {
        const instance = hot()
        if (!instance) throw new Error('Table is not ready.')
        instance.setDataAtCell(rowIdx, colIdx, value, source)
      },
    }), [])

    return (
      <HotTable
        ref={hotRef}
        className="spreadsheet-grid"
        data={snapshot.data}
        colHeaders={columnHeaders(snapshot.customColumns)}
        rowHeaders
        width="100%"
        height="100%"
        colWidths={(colIdx: number) => colIdx === 1 ? 320 : 140}
        licenseKey="non-commercial-and-evaluation"
        cells={(_row, col) => ({ readOnly: col < JIRA_COLUMNS.length })}
        undoRedo
        afterChange={(changes, source) =>
          table.edit(changesToRowInputs(changes, source, snapshot.rows, snapshot.customColumns))}
        afterSelection={(rowIdx, colIdx) => { if (rowIdx >= -1 && colIdx >= 0) onSelectColumn(colIdx) }}
      />
    )
  },
)
