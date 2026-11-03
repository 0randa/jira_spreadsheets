// React and Handsontable: the From Jira table. Lettered like a normal sheet; row 1 names the columns.
// Jira columns are read-only, custom columns take values and formulas
import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import { HyperFormula } from 'hyperformula'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
// the blank grid's module registers every Handsontable plugin; registering twice throws
import '@/features/grid/SpreadsheetGrid'
import { JIRA_COLUMNS, changesToRowInputs } from './table'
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
    const engine = useMemo(() => HyperFormula.buildEmpty({ licenseKey: 'internal-use-in-handsontable' }), [])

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
        colHeaders
        rowHeaders
        fixedRowsTop={1}
        width="100%"
        height="100%"
        colWidths={(colIdx: number) => colIdx === 1 ? 320 : 140}
        licenseKey="non-commercial-and-evaluation"
        cells={(row, col) => ({
          readOnly: row === 0 || col < JIRA_COLUMNS.length,
          className: row === 0 ? 'jira-name-row' : '',
        })}
        undoRedo
        formulas={{ engine }}
        afterChange={(changes, source) =>
          table.edit(changesToRowInputs(changes, source, snapshot.rows, snapshot.customColumns))}
        afterSelection={(rowIdx, colIdx) => { if (rowIdx >= -1 && colIdx >= 0) onSelectColumn(colIdx) }}
      />
    )
  },
)
