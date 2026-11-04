import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useSyncExternalStore, useState } from 'react'
import type { RowInput, RowInputFormat, SprintCapacityRow } from '../../../../shared/api'
import type { CellFormatting, CellPosition } from '@/features/grid/types'
import type { CapacityState } from './capacityState'
import { ColumnDialog } from './ColumnDialog'
import type { ColumnDialogConfig } from './ColumnDialog'
import styles from './CapacityGrid.module.css'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'

export type CapacityGridHandle = {
  copy: () => void
  paste: () => Promise<void>
  commitEdit: () => void
  undo: () => void
  redo: () => void
  getFormat: (position: CellPosition | null) => RowInputFormat | undefined
  toggleFormat: (
    position: CellPosition,
    property: keyof CellFormatting,
    font: string | null,
    fontSize: number | null,
    fontColor: string | null,
  ) => void
}

type Props = {
  capacity: CapacityState
  onSelection?: (position: CellPosition) => void
}

const AVAILABLE = 'available_hours'
const FIXED = 5 // Assignee, Available, Allocated, Remaining, Utilisation
const DERIVED_SOURCE = 'capacity-derived'
const USER_SOURCES: ReadonlySet<string> = new Set([
  'edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill', 'UndoRedo.undo', 'UndoRedo.redo',
])

// Last in-app copy, used by the Paste button when the browser blocks reading
// the clipboard. Module-level so it also works between capacity sheets.
let copiedValues: string[][] | null = null

const toTsv = (values: string[][]) =>
  values
    .map(row => row.map(cell => (/[\t\n\r"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join('\t'))
    .join('\n')

const remember = (values: unknown[][]) => {
  copiedValues = values.map(row => row.map(cell => String(cell ?? '')))
}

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
  const raw = row.inputs[AVAILABLE]
  const available = typeof raw === 'number' ? raw : null
  const allocated = !hasMissingEstimates ? hours(allocatedHours)
    : allocatedHours === 0 ? '⚠ No estimate' : `${hours(allocatedHours)} ⚠`
  return [name, available, allocated, ...derived(row.jiraValues, available),
    ...customColumns.map(column => row.inputs[column.id] ?? '')]
}

const nonNegative = (value: unknown, done: (valid: boolean) => void) =>
  done(value === null || value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0))

const styleCell = (td: HTMLTableCellElement, format: RowInputFormat | undefined) => {
  td.style.fontWeight = format?.isBold ? 'bold' : ''
  td.style.fontStyle = format?.isItalic ? 'italic' : ''
  td.style.textDecoration = format?.isStrikethrough ? 'line-through' : ''
  td.style.fontFamily = format?.fontFamily ?? ''
  td.style.fontSize = format?.fontSize ? `${format.fontSize}px` : ''
  td.style.color = format?.fontColor ?? ''
}

export const CapacityGrid = forwardRef<CapacityGridHandle, Props>(
  function CapacityGrid({ capacity, onSelection }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    const snapshot = useSyncExternalStore(capacity.subscribe, capacity.getSnapshot)

    // only Available Hours and custom columns are editable, so only they can be formatted
    const columnKeyAt = (col: number): string | null => {
      if (col === 1) return AVAILABLE
      if (col >= FIXED) return capacity.getSnapshot().customColumns[col - FIXED]?.id ?? null
      return null
    }
    const formatAt = (rowIdx: number, colIdx: number): RowInputFormat | undefined => {
      const key = columnKeyAt(colIdx)
      return key ? capacity.getSnapshot().rows[rowIdx]?.formats?.[key] : undefined
    }

    const [dialog, setDialog] = useState<ColumnDialogConfig | null>(null)

    const contextMenu = useMemo(() => {
      const selected = () => {
        const range = hotRef.current?.hotInstance?.getSelectedRangeLast()
        if (!range || range.from.col === null || range.to.col === null) return null

        return {
          first: Math.min(range.from.col, range.to.col),
          last: Math.max(range.from.col, range.to.col),
        }
      }

      const columns = () => capacity.getSnapshot().customColumns

      return {
        items: {
          copy: {},
          separator: { name: '---------' },
          insert_left: {
            name: 'Insert column left',
            disabled: () => (selected()?.first ?? 0) < FIXED,
            callback: () => {
              const range = selected()
              if (!range) return

              const index = range.first - FIXED

              setDialog({
                title: 'Insert column',
                confirmLabel: 'Insert',
                initial: '',
                taken: columns().map(column => column.name),
                onConfirm: name => capacity.insertColumn(name, index),
              })
            },
          },
          insert_right: {
            name: 'Insert column right',
            disabled: () => (selected()?.last ?? 0) < FIXED - 1,
            callback: () => {
              const range = selected()
              if (!range) return

              const index = range.last - FIXED + 1

              setDialog({
                title: 'Insert column',
                confirmLabel: 'Insert',
                initial: '',
                taken: columns().map(column => column.name),
                onConfirm: name => capacity.insertColumn(name, index),
              })
            },
          },
          rename_column: {
            name: 'Rename column',
            disabled: () => {
              const range = selected()
              return !range || range.first !== range.last || range.first < FIXED
            },
            callback: () => {
              const range = selected()
              const column = range ? columns()[range.first - FIXED] : undefined
              if (!column) return

              setDialog({
                title: 'Rename column',
                confirmLabel: 'Rename',
                initial: column.name,
                taken: columns()
                  .filter(other => other.id !== column.id)
                  .map(other => other.name),
                onConfirm: name => capacity.renameColumn(column.id, name),
              })
            },
          },
          delete_columns: {
            name: 'Delete column',
            disabled: () => (selected()?.first ?? 0) < FIXED,
            callback: () => {
              const range = selected()
              if (!range) return

              const doomed = columns().slice(
                range.first - FIXED,
                range.last - FIXED + 1,
              )
              if (!doomed.length) return

              setDialog({
                title: doomed.length === 1 ? 'Delete column?' : `Delete ${doomed.length} columns?`,
                message: `${doomed.map(column => `“${column.name}”`).join(', ')} and everything entered in ${doomed.length === 1 ? 'it' : 'them'} will be permanently deleted.`,
                confirmLabel: 'Delete',
                danger: true,
                onConfirm: () => capacity.deleteColumns(doomed.map(column => column.id)),
              })
            },
          },
        },
      }
    }, [capacity])

    useImperativeHandle(ref, () => ({
      commitEdit: () => hotRef.current?.hotInstance?.getActiveEditor()?.finishEditing(),
      copy: () => { hotRef.current?.hotInstance?.getPlugin('copyPaste').copy() },
      paste: async () => {
        const hot = hotRef.current?.hotInstance
        if (!hot) return
        let text = ''
        try {
          text = await navigator.clipboard.readText()
        } catch {
          // Clipboard access may be blocked inside Jira's iframe.
        }
        if (!text && copiedValues) {
          text = toTsv(copiedValues)
        }
        if (!text) return
        hot.listen()
        hot.getPlugin('copyPaste').paste(text)
      },
      undo: () => {
        const plugin = hotRef.current?.hotInstance?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
        if (plugin?.isUndoAvailable()) plugin.undo()
      },
      redo: () => {
        const plugin = hotRef.current?.hotInstance?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
        if (plugin?.isRedoAvailable()) plugin.redo()
      },
      getFormat: position => (position ? formatAt(position.rowIdx, position.colIdx) : undefined),
      toggleFormat: ({ rowIdx, colIdx }, property, font, fontSize, fontColor) => {
        const row = capacity.getSnapshot().rows[rowIdx]
        const columnKey = columnKeyAt(colIdx)
        if (!row || !columnKey) return // locked columns can't be formatted
        const current = row.formats?.[columnKey] ?? {}
        let format: RowInputFormat
        if (property === 'fontFamily') {
          format = { fontFamily: font }
        } else if (property === 'fontSize') {
          format = { fontSize }
        } else if (property === 'fontColor') {
          format = { fontColor }
        } else {
          format = { [property]: !current[property] } as RowInputFormat
        }
        capacity.setInputs([{ rowKey: row.rowKey, columnKey, format }])
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [capacity])

    // repaint when values or formatting change locally
    useEffect(() => { hotRef.current?.hotInstance?.render() }, [snapshot.rows])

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
      if (updates.length) hot.setDataAtCell(updates, DERIVED_SOURCE) // ignored by USER_SOURCES
    }
    const MISSING_HINT = 'Some issues in this sprint have no Original Estimate, so this total may be understated.'

    return (
      <div className={styles.root}>
        <div className={styles.bar}>
          <div className={styles.notices}>
            {snapshot.notice && <p role="status" className={styles.notice}>{snapshot.notice}</p>}
          </div>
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
              outsideClickDeselects={false}
              allowInsertRow={false}
              allowRemoveRow={false}
              allowInsertColumn={false}
              allowRemoveColumn={false}
              contextMenu={contextMenu}
              beforeUndoStackChange={(_actions, source) => {
                if (source === DERIVED_SOURCE) return false // calculated cells aren't separate undo steps
              }}
              afterRenderer={(td, row, col) => {
                styleCell(td, formatAt(row, col))
                if (col === 2) {
                  const missing = capacity.getSnapshot().rows[row]?.jiraValues.hasMissingEstimates
                  if (missing) td.title = MISSING_HINT
                  else td.removeAttribute('title') // Handsontable reuses cells, so clear stale tooltips
                }
              }}
              afterSelection={(row, col) => {
                if (row >= 0 && col >= 0) onSelection?.({ rowIdx: row, colIdx: col })
              }}
              beforeCopy={values => remember(values)}
              beforeCut={values => remember(values)}
              afterChange={onChange}
            />
          )}
        </div>
          {dialog && <ColumnDialog config={dialog} onClose={() => setDialog(null)} />}
      </div>
    )
  },
)