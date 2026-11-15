import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState,
} from 'react'

import type { RowInput, RowInputFormat } from '../../../../shared/api'
import type { CellPosition, FontProperty } from '@/features/grid/types'
import { ROW_HEADER_WIDTH } from '@/features/grid/types'
import { selectOnOpen } from '@/features/grid/grid'
import type { CapacityState } from './capacityState'
import { AVAILABLE, BUILT_IN, FIXED, derived, missingEstimateHint, rowValues } from './capacityCells'

import { WorksheetActionsDialog } from '@/features/workbook/WorksheetActionsDialog'
import { nextColumnName } from '@/features/jira-table/table'

import styles from './CapacityGrid.module.css'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'

export type CapacityGridHandle = {
  copy: () => void
  paste: () => Promise<void>
  commitEdit: () => void
  // a person's edit from outside the grid, e.g. the formula bar,
  // saved and undoable like typing in the cell
  editCell: (position: CellPosition, text: string) => void
  undo: () => void
  redo: () => void
  getFormat: (position: CellPosition | null) => RowInputFormat | undefined
  toggleFormat: (
    position: CellPosition,
    property: FontProperty,
    font: string | null,
    fontSize: number | null,
    fontColor: string | null,
  ) => void
}

type Props = {
  capacity: CapacityState
  // the sheet's remembered cell, selected when the table first shows
  selectedCell?: CellPosition | null
  onSelection?: (position: CellPosition) => void
}

const DERIVED_SOURCE = 'capacity-derived'

const USER_SOURCES: ReadonlySet<string> = new Set([
  'edit',
  'CopyPaste.paste',
  'CopyPaste.cut',
  'Autofill.fill',
  'UndoRedo.undo',
  'UndoRedo.redo',
])

// Last in-app copy, used by the Paste button when the browser blocks reading
// the clipboard. Module-level so it also works between capacity sheets.
let copiedValues: string[][] | null = null

const toTsv = (values: string[][]) =>
  values
    .map(row =>
      row
        .map(cell =>
          /[\t\n\r"]/.test(cell)
            ? `"${cell.replace(/"/g, '""')}"`
            : cell,
        )
        .join('\t'),
    )
    .join('\n')

const remember = (values: unknown[][]) => {
  copiedValues = values.map(row => row.map(cell => String(cell ?? '')))
}

const nonNegative = (
  value: unknown,
  done: (valid: boolean) => void,
) =>
  done(
    value === null ||
      value === '' ||
      (Number.isFinite(Number(value)) && Number(value) >= 0),
  )

const styleCell = (
  td: HTMLTableCellElement,
  format: RowInputFormat | undefined,
) => {
  td.style.fontWeight = format?.isBold ? 'bold' : ''
  td.style.fontStyle = format?.isItalic ? 'italic' : ''
  td.style.textDecoration = format?.isStrikethrough ? 'line-through' : ''
  td.style.fontFamily = format?.fontFamily ?? ''
  td.style.fontSize = format?.fontSize ? `${format.fontSize}px` : ''
  td.style.color = format?.fontColor ?? ''
}

export const CapacityGrid = forwardRef<CapacityGridHandle, Props>(
  function CapacityGrid({ capacity, selectedCell = null, onSelection }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    const snapshot = useSyncExternalStore(
      capacity.subscribe,
      capacity.getSnapshot,
    )

    // the table only shows once someone has work, so select the cell then
    const hasRows = snapshot.rows.length > 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { if (hasRows) selectOnOpen(hotRef.current?.hotInstance, selectedCell) }, [hasRows])

    const [pendingDelete, setPendingDelete] = useState<{
      ids: string[]
      names: string[]
    } | null>(null)

    const [deleting, setDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState('')

    // Only Available Hours and custom columns are editable,
    // so only they can be formatted.
    // Grid row 0 is reserved for column names.
    const columnKeyAt = (col: number): string | null => {
      if (col === 1) return AVAILABLE
      if (col >= FIXED) {
        return capacity.getSnapshot().customColumns[col - FIXED]?.id ?? null
      }
      return null
    }

    const formatAt = (
      rowIdx: number,
      colIdx: number,
    ): RowInputFormat | undefined => {
      if (rowIdx < 1) return undefined

      const key = columnKeyAt(colIdx)

      return key
        ? capacity.getSnapshot().rows[rowIdx - 1]?.formats?.[key]
        : undefined
    }

    const contextMenu = useMemo(() => {
      const selected = () => {
        const range = hotRef.current?.hotInstance?.getSelectedRangeLast()

        if (!range || range.from.col === null || range.to.col === null) {
          return null
        }

        return {
          first: Math.min(range.from.col, range.to.col),
          last: Math.max(range.from.col, range.to.col),
        }
      }

      const columns = () => capacity.getSnapshot().customColumns

      // a failed add leaves the columns as they were, so only say why
      const insert = (index: number) => {
        void capacity.insertColumn(nextColumnName(columns()), index).then(message => {
          if (message) capacity.setNotice(message)
        })
      }

      return {
        items: {
          copy: {},

          separator: { name: '---------' },

          insert_left: {
            name: 'Insert column left',
            disabled: () => (selected()?.first ?? 0) < FIXED,
            callback: () => {
              const range = selected()
              if (range) insert(range.first - FIXED)
            },
          },

          insert_right: {
            name: 'Insert column right',
            disabled: () => (selected()?.last ?? 0) < FIXED - 1,
            callback: () => {
              const range = selected()
              if (range) insert(range.last - FIXED + 1)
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

              setDeleteError('')
              setPendingDelete({
                ids: doomed.map(column => column.id),
                names: doomed.map(column => column.name),
              })
            },
          },
        },
      }
    }, [capacity])

    useImperativeHandle(
      ref,
      () => ({
        commitEdit: () =>
          hotRef.current?.hotInstance
            ?.getActiveEditor()
            ?.finishEditing(),

        copy: () => {
          hotRef.current?.hotInstance?.getPlugin('copyPaste').copy()
        },

        editCell: ({ rowIdx, colIdx }, text) => {
          hotRef.current?.hotInstance?.setDataAtCell(rowIdx, colIdx, text, 'edit')
        },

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
          const plugin = hotRef.current?.hotInstance
            ?.getPlugin('undoRedo') as
              | Handsontable.plugins.UndoRedo
              | undefined

          if (plugin?.isUndoAvailable()) plugin.undo()
        },

        redo: () => {
          const plugin = hotRef.current?.hotInstance
            ?.getPlugin('undoRedo') as
              | Handsontable.plugins.UndoRedo
              | undefined

          if (plugin?.isRedoAvailable()) plugin.redo()
        },

        getFormat: position =>
          position
            ? formatAt(position.rowIdx, position.colIdx)
            : undefined,

        toggleFormat: (
          { rowIdx, colIdx },
          property,
          font,
          fontSize,
          fontColor,
        ) => {
          const row = capacity.getSnapshot().rows[rowIdx - 1]
          const columnKey = columnKeyAt(colIdx)

          if (!row || !columnKey) return

          const current = row.formats?.[columnKey] ?? {}

          let format: RowInputFormat

          if (property === 'fontFamily') {
            format = { fontFamily: font }
          } else if (property === 'fontSize') {
            format = { fontSize }
          } else if (property === 'fontColor') {
            format = { fontColor }
          } else {
            format = {
              [property]: !current[property],
            } as RowInputFormat
          }

          capacity.setInputs([
            {
              rowKey: row.rowKey,
              columnKey,
              format,
            },
          ])
        },
      }),
      [capacity],
    )

    // Repaint when values or formatting change locally.
    useEffect(() => {
      hotRef.current?.hotInstance?.render()
    }, [snapshot.rows])

    // Row 0 contains column names.
    // All actual capacity data starts at grid row 1.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const data = useMemo(() => {
      const { rows, customColumns } = capacity.getSnapshot()

      return [
        [
          ...BUILT_IN,
          ...customColumns.map(column => column.name),
        ],
        ...rows.map(row => rowValues(row, customColumns)),
      ]
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [snapshot.version])

    const cells = useCallback(
      (row: number, col: number): Handsontable.CellMeta => {
        if (row === 0) {
          return {
            type: 'text',
            readOnly: col < FIXED,
            className: col < FIXED ? 'cell-locked' : '',
          }
        }

        if (col === 1) {
          return {
            type: 'numeric',
            allowInvalid: false,
            validator: nonNegative,
          }
        }

        if (col < FIXED) {
          return {
            readOnly: true,
            className: col === 0
              ? 'cell-locked'
              : 'cell-locked htRight',
          }
        }

        return { type: 'text' }
      },
      [],
    )

    const widths = useMemo(
      () => [
        180,
        130,
        150,
        170,
        120,
        ...snapshot.customColumns.map(() => 160),
      ],
      [snapshot.customColumns],
    )

    /**
     * Renames a custom column, putting the old name back if the save fails.
     * the header only goes back if it still shows this rename,
     * so a newer edit isn't overwritten
     *
     * @param columnKey the column's id
     * @param col its grid column
     * @param oldName the saved name
     * @param name the name typed into the header
     */
    const renameColumn = async (columnKey: string, col: number, oldName: string, name: string) => {
      const message = await capacity.renameColumn(columnKey, name)
      if (!message) return
      capacity.setNotice(message)
      const hot = hotRef.current?.hotInstance
      if (hot && hot.getDataAtCell(0, col) === name) hot.setDataAtCell(0, col, oldName, DERIVED_SOURCE)
    }

    const onChange = (
      changes: CellChange[] | null,
      source: ChangeSource,
    ) => {
      const hot = hotRef.current?.hotInstance

      if (!changes || !hot || !USER_SOURCES.has(source)) return

      const { rows, customColumns } = capacity.getSnapshot()

      const inputs: RowInput[] = []
      const updates: [number, number, string][] = []

      for (const [rowIdx, prop, , next] of changes) {
        if (typeof prop !== 'number') continue

        // Row 0: rename custom columns.
        if (rowIdx === 0) {
          const column = customColumns[prop - FIXED]
          if (!column) continue

          const name = String(next ?? '').trim()

          const taken = new Set(
            [
              ...BUILT_IN,
              ...customColumns
                .filter(c => c.id !== column.id)
                .map(c => c.name),
            ].map(n => n.toLowerCase()),
          )

          if (!name || taken.has(name.toLowerCase())) {
            updates.push([0, prop, column.name])
            continue
          }

          if (name !== String(next)) {
            updates.push([0, prop, name])
          }

          if (name !== column.name) {
            void renameColumn(column.id, prop, column.name, name)
          }

          continue
        }

        // Grid row n maps to capacity row n - 1.
        const row = rows[rowIdx - 1]
        if (!row) continue

        if (prop === 1) {
          const value =
            next === null || next === ''
              ? null
              : Number(next)

          if (value !== null && !Number.isFinite(value)) continue

          inputs.push({
            rowKey: row.rowKey,
            columnKey: AVAILABLE,
            value,
          })

          const [remaining, utilisation] = derived(
            row.jiraValues,
            value,
          )

          updates.push(
            [rowIdx, 3, remaining],
            [rowIdx, 4, utilisation],
          )
        } else if (
          prop >= FIXED &&
          customColumns[prop - FIXED]
        ) {
          inputs.push({
            rowKey: row.rowKey,
            columnKey: customColumns[prop - FIXED].id,
            value: next === null || next === ''
              ? null
              : String(next),
          })
        }
      }

      if (inputs.length) {
        capacity.setInputs(inputs)
      }

      if (updates.length) {
        hot.setDataAtCell(updates, DERIVED_SOURCE)
      }
    }

    return (
      <div className={styles.root}>
        <div className={styles.table}>
          {snapshot.rows.length === 0 ? (
            <p
              role="status"
              className={styles.notice}
              style={{ padding: 16 }}
            >
              No one has work assigned in this sprint yet.
            </p>
          ) : (
            <HotTable
              ref={hotRef}
              className="spreadsheet-grid"
              data={data}
              colHeaders
              fixedRowsTop={1}
              cells={cells}
              rowHeaders
              rowHeaderWidth={ROW_HEADER_WIDTH}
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
                if (source === DERIVED_SOURCE) return false
              }}
              afterRenderer={(td, row, col) => {
                styleCell(td, row === 0 ? undefined : formatAt(row, col))

                td.style.background = row === 0 ? '#f4f5f7' : ''

                if (row === 0) {
                  td.style.fontWeight = '600'
                }

                if (col === 2) {
                  // per person, so it says whose issues and how many
                  const person = row > 0 ? capacity.getSnapshot().rows[row - 1] : undefined
                  const hint = person ? missingEstimateHint(person.jiraValues) : ''

                  if (hint) {
                    td.title = hint
                  } else {
                    td.removeAttribute('title')
                  }
                }
              }}
              afterSelection={(row, col) => {
                if (row >= 0 && col >= 0) {
                  onSelection?.({
                    rowIdx: row,
                    colIdx: col,
                  })
                }
              }}
              beforeCopy={values => remember(values)}
              beforeCut={values => remember(values)}
              afterChange={onChange}
            />
          )}
        </div>

        {pendingDelete && (
          <WorksheetActionsDialog
            title={
              pendingDelete.ids.length === 1
                ? 'Delete column?'
                : `Delete ${pendingDelete.ids.length} columns?`
            }
            message={`${pendingDelete.names.map(n => `“${n}”`).join(', ')} and everything entered in ${
              pendingDelete.ids.length === 1 ? 'it' : 'them'
            } will be permanently deleted.`}
            detail="This cannot be undone."
            isPending={deleting}
            error={deleteError}
            onClose={() => {
              if (!deleting) {
                setPendingDelete(null)
                setDeleteError('')
              }
            }}
            onDelete={async () => {
              setDeleting(true)
              // deleteColumns returns why it failed instead of throwing
              const message = await capacity.deleteColumns(pendingDelete.ids)
              setDeleting(false)
              if (message) {
                setDeleteError(message)
                return false
              }
              return true
            }}
          />
        )}
      </div>
    )
  },
)
