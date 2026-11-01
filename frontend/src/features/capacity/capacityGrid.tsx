import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'
import { useMemo, useRef, useSyncExternalStore } from 'react'
import type { RowInput, SprintCapacityRow } from '../../../../shared/api'
import type { CapacityState } from './capacityState'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'

const AVAILABLE = 'available_hours'
const FIXED = 5 // Assignee, Available, Allocated, Remaining, Utilisation
const USER_SOURCES: ReadonlySet<string> = new Set(['edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill'])

const hours = (n: number) => String(Math.round(n * 100) / 100)

// Remaining and Utilisation; blank until availability is entered, or when
// the workload is unknown (no estimates at all), never a fake zero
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
  const raw = row.inputs[AVAILABLE]
  const available = typeof raw === 'number' ? raw : null
  const allocated = !hasMissingEstimates ? hours(allocatedHours)
    : allocatedHours === 0 ? '⚠ No estimate' : `${hours(allocatedHours)} ⚠`
  return [name, available, allocated, ...derived(row.jiraValues, available),
    ...customColumns.map(column => row.inputs[column.id] ?? '')]
}

const nonNegative = (value: unknown, done: (valid: boolean) => void) =>
  done(value === null || value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0))

export function CapacityGrid({ capacity }: { capacity: CapacityState }) {
  const hotRef = useRef<HotTableRef>(null)
  const snapshot = useSyncExternalStore(capacity.subscribe, capacity.getSnapshot)

  // Rebuild the table only when Jira data or the column set changes, not on edits
  const structure = JSON.stringify([snapshot.rows.map(row => [row.rowKey, row.jiraValues]), snapshot.customColumns])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => snapshot.rows.map(row => rowValues(row, snapshot.customColumns)), [structure])

  const columns: Handsontable.ColumnSettings[] = useMemo(() => [
    { readOnly: true, className: 'cell-locked' },
    { type: 'numeric', allowInvalid: false, validator: nonNegative },
    { readOnly: true, className: 'cell-locked htRight' },
    { readOnly: true, className: 'cell-locked htRight' },
    { readOnly: true, className: 'cell-locked htRight' },
    ...snapshot.customColumns.map(() => ({ type: 'text' as const })),
  ], [snapshot.customColumns])

  const headers = ['Assignee 🔒', 'Available Hours', 'Allocated Hours 🔒', 'Remaining Capacity 🔒', 'Utilisation 🔒',
    ...snapshot.customColumns.map(column => column.name)]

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

  if (snapshot.rows.length === 0) {
    return <p role="status" style={{ padding: 16 }}>No one has work assigned in this sprint yet.</p>
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {snapshot.rows.some(row => row.jiraValues.hasMissingEstimates) && (
        <p role="status" style={{ margin: 0, padding: '8px 12px' }}>
          ⚠ Some issues have no Original Estimate, so those hours may be understated.
        </p>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <HotTable
          ref={hotRef}
          className="spreadsheet-grid"
          data={data}
          columns={columns}
          colHeaders={headers}
          rowHeaders
          width="100%"
          height="100%"
          colWidths={[180, 130, 150, 170, 120, ...snapshot.customColumns.map(() => 140)]}
          licenseKey="non-commercial-and-evaluation"
          undo={false}
          allowInsertRow={false}
          allowRemoveRow={false}
          allowInsertColumn={false}
          allowRemoveColumn={false}
          contextMenu={['copy']}
          afterChange={onChange}
        />
      </div>
    </div>
  )
}