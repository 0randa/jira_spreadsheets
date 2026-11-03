import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'
import { forwardRef, useImperativeHandle, useMemo, useRef, useSyncExternalStore } from 'react'
import type { RowInput, SprintCapacityRow } from '../../../../shared/api'
import type { CapacityState } from './capacityState'
import { AddColumnPopup } from './AddColumnPopup'
import styles from './CapacityGrid.module.css'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'

export type CapacityGridHandle = {
  copy: () => void
  paste: () => Promise<void>
  commitEdit: () => void
}

const AVAILABLE = 'available_hours'
const FIXED = 5 // Assignee, Available, Allocated, Remaining, Utilisation
const USER_SOURCES: ReadonlySet<string> = new Set(['edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill'])

const hours = (n: number) => String(Math.round(n * 100) / 100)

const derived = (
  { allocatedHours, hasMissingEstimates }: SprintCapacityRow['jiraValues'],
  available: number | null,
): [string, string] => {
  if (available === null || (hasMissingEstimates && allocatedHours === 0)) return ['', '']
  return [
    hours(available - allocatedHours),
    available > 0 ? `${((allocatedHours / available) * 100).toFixed(1)}%` : '—',
  ]
}

const rowValues = (row: SprintCapacityRow, customColumns: { id: string }[]) => {
  const { name, allocatedHours, hasMissingEstimates } = row.jiraValues
  const raw = row.inputs['available_hours']
  const available = typeof raw === 'number' ? raw : null
  const allocated = !hasMissingEstimates ? hours(allocatedHours)
    : allocatedHours === 0 ? '⚠ No estimate' : `${hours(allocatedHours)} ⚠`
  return [name, available, allocated, ...derived(row.jiraValues, available),
    ...customColumns.map(column => row.inputs[column.id] ?? '')]
}

const nonNegative = (value: unknown, done: (valid: boolean) => void) =>
  done(value === null || value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0))

// Last in-app copy, used when the browser blocks reading the clipboard.
// Module-level so it also works between capacity sheets.
let copiedValues: string[][] | null = null

const toTsv = (values: string[][]) =>
  values
    .map(row =>
      row
        .map(cell =>
          /[\t\n\r"]/.test(cell)
            ? `"${cell.replace(/"/g, '""')}"`
            : cell
        )
        .join('\t')
    )
    .join('\n')

const remember = (values: unknown[][]) => {
  copiedValues = values.map(row =>
    row.map(cell => String(cell ?? ''))
  )
}

export const CapacityGrid = forwardRef<CapacityGridHandle, { capacity: CapacityState }>(
  function CapacityGrid({ capacity }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    const snapshot = useSyncExternalStore(capacity.subscribe, capacity.getSnapshot)

    useImperativeHandle(ref, () => ({
      commitEdit: () =>
        hotRef.current?.hotInstance?.getActiveEditor()?.finishEditing(),

      copy: () => {
        const hot = hotRef.current?.hotInstance
        if (!hot) return

        // Explicitly remember the selected cells before copying.
        const ranges = hot.getSelected()

        if (ranges?.length) {
          const [startRow, startCol, endRow, endCol] = ranges[0]

          const values = hot.getData(
            Math.min(startRow, endRow),
            Math.min(startCol, endCol),
            Math.max(startRow, endRow),
            Math.max(startCol, endCol),
          )

          remember(values)
          console.log('[CapacityGrid] Copied values:', copiedValues)
        } else {
          console.warn('[CapacityGrid] Nothing selected to copy')
        }

        hot.getPlugin('copyPaste').copy()
      },

      paste: async () => {
        const hot = hotRef.current?.hotInstance
        if (!hot) return

        const ranges = hot.getSelected()

        if (!ranges?.length) {
          console.warn('[CapacityGrid] No selected cell to paste into')
          return
        }

        // Prefer the last in-app copy.
        let text = copiedValues ? toTsv(copiedValues) : ''

        // Otherwise, try the system clipboard.
        if (!text) {
          try {
            text = await navigator.clipboard.readText()
          } catch {
            console.warn('[CapacityGrid] Browser blocked clipboard reading')
          }
        }

        console.log('[CapacityGrid] Pasting text:', JSON.stringify(text))
        console.log('[CapacityGrid] Selected range:', ranges)

        if (!text) {
          console.warn('[CapacityGrid] No clipboard content available')
          return
        }

        hot.listen()
        hot.getPlugin('copyPaste').paste(text)
      },
    }), [])

    // rebuilt only when server data or the column set changed, never on local edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const data = useMemo(() => snapshot.rows.map(row => rowValues(row, snapshot.customColumns)), [snapshot.version])

    const { columns, headers, widths } = useMemo(() => ({
      columns: [
        { readOnly: true, className: 'cell-locked' },
        { type: 'numeric', allowInvalid: false, validator: nonNegative },
        { readOnly: true, className: 'cell-locked htRight' },
        { readOnly: true, className: 'cell-locked htRight' },
        { readOnly: true, className: 'cell-locked htRight' },
        ...snapshot.customColumns.map(() => ({ type: 'text' as const })),
      ] as Handsontable.ColumnSettings[],
      headers: ['Assignee 🔒', 'Available (hrs)', 'Allocated (hrs) 🔒', 'Remaining (hrs) 🔒', 'Utilisation 🔒',
        ...snapshot.customColumns.map(column => column.name)],
      widths: [180, 130, 150, 170, 120, ...snapshot.customColumns.map(() => 160)],
    }), [snapshot.customColumns])

    const onChange = (changes: CellChange[] | null, source: ChangeSource) => {
      const hot = hotRef.current?.hotInstance
      if (!changes || !hot || !USER_SOURCES.has(source)) return
      const { rows, customColumns } = capacity.getSnapshot()
      const inputs: RowInput[] = []
      const updates: [number, number, string][] = []
      for (const [rowIdx, prop, , next] of changes) {
        const row = rows[rowIdx]
        if (!row || typeof prop !== 'number') continue
        if (prop === 1) {
          const value = next === null || next === '' ? null : Number(next)
          if (value !== null && !Number.isFinite(value)) continue
          inputs.push({ rowKey: row.rowKey, columnKey: AVAILABLE, value })
          const [remaining, utilisation] = derived(row.jiraValues, value)
          updates.push([rowIdx, 3, remaining], [rowIdx, 4, utilisation])
        } else if (prop >= FIXED && customColumns[prop - FIXED]) {
          inputs.push({
            rowKey: row.rowKey,
            columnKey: customColumns[prop - FIXED].id,
            value: next === null || next === '' ? null : String(next),
          })
        }
      }
      capacity.setInputs(inputs)
      if (updates.length) hot.setDataAtCell(updates, 'capacity-derived') // ignored by USER_SOURCES
    }

    const hasMissing = snapshot.rows.some(row => row.jiraValues.hasMissingEstimates)
  
    return (
      <div className={styles.root}>
        <div className={styles.bar}>
          <div className={styles.notices}>
            {hasMissing && (
              <p role="status" className={styles.notice}>
                ⚠ Some issues have no Original Estimate, so those hours may be understated.
              </p>
            )}
            {snapshot.notice && <p role="status" className={styles.notice}>{snapshot.notice}</p>}
          </div>
          <AddColumnPopup existing={snapshot.customColumns.map(column => column.name)} onAdd={capacity.addColumn} />
        </div>
        <div className={styles.table}>
          {snapshot.rows.length === 0 ? (
            <p role="status" className={styles.notice} style={{ padding: 16 }}>
              No one has work assigned in this sprint yet.
            </p>
          ) : (
            <HotTable
              ref={hotRef}
              className="spreadsheet-grid"
              data={data}
              columns={columns}
              colHeaders={headers}
              rowHeaders
              width="100%"
              height="100%"
              colWidths={widths}
              licenseKey="non-commercial-and-evaluation"
              undo={false}
              outsideClickDeselects={false}
              allowInsertRow={false}
              allowRemoveRow={false}
              allowInsertColumn={false}
              allowRemoveColumn={false}
              contextMenu={['copy']}
              afterChange={onChange}
              beforeCopy={values => remember(values)}
              beforeCut={values => remember(values)}
            />
          )}
        </div>
      </div>
    )
  },
)