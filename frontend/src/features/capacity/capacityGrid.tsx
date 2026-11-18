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

import type { CustomColumn, RowInput, RowInputFormat } from '../../../../shared/api'
import type { CellPosition, FontProperty } from '@/features/grid/types'
import { ROW_HEADER_WIDTH } from '@/features/grid/types'
import { USER_SOURCES, selectOnOpen } from '@/features/grid/grid'
import type { CapacityState } from './capacityState'
import {
  ALLOCATED_COL,
  ASSIGNEE_COL,
  AVAILABLE_COL,
  BUILT_IN,
  FIXED,
  availableHoursInput,
  columnKeyAt,
  customColumnInput,
  formatAt,
  headerRename,
  isValidAvailableHours,
  missingEstimateHint,
  rowValues,
} from './capacityCells'
import type { CellUpdate } from './capacityCells'
import { DeleteColumnsDialog } from './DeleteColumnsDialog'

import { nextColumnName } from '@/features/jira-table/table'

import styles from './CapacityGrid.module.css'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import '@/features/grid/SpreadsheetGrid.css'
import '@/features/grid/registerHandsontable'

/** What the toolbar and formula bar can ask the capacity grid to do. */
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

/** The capacity grid's props. */
type Props = {
  capacity: CapacityState
  // the sheet's remembered cell, selected when the table first shows
  selectedCell?: CellPosition | null
  onSelection?: (position: CellPosition) => void
}

/** Change source for cells the grid fills in itself, kept out of undo. */
const DERIVED_SOURCE = 'capacity-derived'

// Last in-app copy, used by the Paste button when the browser blocks reading
// the clipboard. Module-level so it also works between capacity sheets.
let copiedValues: string[][] | null = null

/**
 * Copied cells as tab-separated text, the way the clipboard holds them.
 * cells with tabs, newlines or quotes get quoted, like a spreadsheet does
 *
 * @param values the copied cells, row by row
 * @returns the text to paste
 */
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

/**
 * Keeps an in-app copy of copied or cut cells, as text.
 *
 * @param values the copied cells, row by row
 */
const remember = (values: unknown[][]) => {
  copiedValues = values.map(row => row.map(cell => String(cell ?? '')))
}

/**
 * Handsontable validator for Available (hrs): blank or a number 0 or more.
 *
 * @param value what was typed or pasted
 * @param done called with whether it's allowed
 */
const nonNegative = (
  value: unknown,
  done: (valid: boolean) => void,
) => done(isValidAvailableHours(value))

/**
 * Applies a cell's saved bold, italic, font and colour to its element.
 * a missing format clears them, since Handsontable reuses cell elements
 *
 * @param td the cell element
 * @param format the cell's saved format, if any
 */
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
// Utilisation is the built-in column named Utilisation (either spelling),
// falling back to the last built-in column
const foundUtilisation = BUILT_IN.findIndex(name => /^utili[sz]ation/i.test(name))
const UTILISATION_COL = foundUtilisation >= 0 ? foundUtilisation : FIXED - 1

// over OVER_PERCENT is overloaded, FULL_PERCENT up to that is full, below has room
const OVER_PERCENT = 100
const FULL_PERCENT = 90

const TONES = {
  danger: { background: 'var(--ds-background-accent-red-subtler, #ffd5d2)', text: 'var(--ds-text-danger, #ae2e24)' },
  warning: { background: 'var(--ds-background-accent-yellow-subtler, #f8e6a0)', text: 'var(--ds-text, #172b4d)' },
  success: { background: 'var(--ds-background-accent-green-subtler, #baf3db)', text: 'var(--ds-text, #172b4d)' },
}

/**
 * Colours a Utilisation cell by how full the person is.
 * reads the percentage from the cell's value, and clears the colour when
 * there isn't one, since Handsontable reuses cell elements.
 * !important so a stylesheet rule can't hide the colour
 *
 * @param td the cell element, already drawn
 * @param shown the cell's value, or null for the header row
 */
const paintUtilisation = (td: HTMLTableCellElement, shown: unknown) => {
  const match = /(-?\d+(?:\.\d+)?)\s*%/.exec(String(shown ?? ''))
  const percent = match ? parseFloat(match[1]) : NaN
  const tone = Number.isNaN(percent)
    ? null
    : percent > OVER_PERCENT ? TONES.danger
    : percent >= FULL_PERCENT ? TONES.warning
    : TONES.success

  if (tone) {
    td.style.setProperty('background-color', tone.background, 'important')
    td.style.setProperty('color', tone.text, 'important')
    if (tone === TONES.danger) td.style.setProperty('font-weight', '600', 'important')
  } else {
    td.style.removeProperty('background-color')
    td.style.removeProperty('color')
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const roundHours = (n: number) => Math.round(n * 100) / 100

/**
 * The Sprint Capacity table: one row per person, then custom columns.
 * row 1 names the columns; only Available (hrs) and custom columns are editable
 */
export const CapacityGrid = forwardRef<CapacityGridHandle, Props>(
  function CapacityGrid({ capacity, selectedCell = null, onSelection }, ref) {
    const hotRef = useRef<HotTableRef>(null)
    const snapshot = useSyncExternalStore(
      capacity.subscribe,
      capacity.getSnapshot,
    )

    // the table only shows once someone has work, so select the cell then
    const hasRows = snapshot.rows.length > 0
    // only when the table first shows, not each time the remembered cell changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { if (hasRows) selectOnOpen(hotRef.current?.hotInstance, selectedCell) }, [hasRows])

    // the columns waiting on the delete confirm, null when it's closed
    const [pendingDelete, setPendingDelete] = useState<CustomColumn[] | null>(null)

    /**
     * The saved format of a grid cell, read from the latest snapshot.
     *
     * @param rowIdx the grid row
     * @param colIdx the grid column
     * @returns the cell's format, or undefined when it has none
     */
    const cellFormat = useCallback((rowIdx: number, colIdx: number) => {
      const { rows, customColumns } = capacity.getSnapshot()
      return formatAt(rows, customColumns, rowIdx, colIdx)
    }, [capacity])

    const contextMenu = useMemo(() => {
      /**
       * The selected grid columns, for the right-click menu.
       *
       * @returns the first and last selected column, or null with no selection
       */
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

      /** The latest custom columns. */
      const columns = () => capacity.getSnapshot().customColumns

      /**
       * Adds a new custom column at a position.
       * a failed add leaves the columns as they were, so only say why
       *
       * @param index where it goes among the custom columns
       */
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

              setPendingDelete(doomed)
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
            ? cellFormat(position.rowIdx, position.colIdx)
            : undefined,

        toggleFormat: (
          { rowIdx, colIdx },
          property,
          font,
          fontSize,
          fontColor,
        ) => {
          const { rows, customColumns } = capacity.getSnapshot()
          const row = rows[rowIdx - 1]
          const columnKey = columnKeyAt(customColumns, colIdx)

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
      [capacity, cellFormat],
    )

    // Repaint when values or formatting change locally.
    useEffect(() => {
      hotRef.current?.hotInstance?.render()
    }, [snapshot.rows])

    // Row 0 contains column names.
    // All actual capacity data starts at grid row 1.
    const data = useMemo(() => {
      const { rows, customColumns } = capacity.getSnapshot()

      return [
        [
          ...BUILT_IN,
          ...customColumns.map(column => column.name),
        ],
        ...rows.map(row => rowValues(row, customColumns)),
      ]
      // version only bumps when the table must be rebuilt, so local edits
      // don't reload the data and wipe undo
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [snapshot.version])

    /**
     * Handsontable cell settings: which cells are locked, numeric or text.
     *
     * @param row the grid row
     * @param col the grid column
     * @returns the cell's settings
     */
    const cells = useCallback(
      (row: number, col: number): Handsontable.CellMeta => {
        if (row === 0) {
          let className = styles.headerCell
          if (col < FIXED) className = `cell-locked ${styles.headerCell}`
          return {
            type: 'text',
            readOnly: col < FIXED,
            className,
          }
        }

        if (col === AVAILABLE_COL) {
          return {
            type: 'numeric',
            allowInvalid: false,
            validator: nonNegative,
          }
        }

        if (col < FIXED) {
          return {
            readOnly: true,
            className: col === ASSIGNEE_COL
              ? 'cell-locked'
              : 'cell-locked htRight',
          }
        }

        return { type: 'text' }
      },
      [],
    )

    // pixel widths of the built-in columns, then each custom one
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

    /**
     * Checks a name typed into a custom column's header and saves it.
     *
     * @param customColumns the custom columns, in order
     * @param col the grid column
     * @param typed the new header value
     * @returns the header text to show instead, or null to leave it as typed
     */
    const renameHeaderCell = (
      customColumns: CustomColumn[],
      col: number,
      typed: unknown,
    ): CellUpdate | null => {
      // built-in names can't change, and the grid locks them anyway
      const column = customColumns[col - FIXED]
      if (!column) return null

      const { shownName, newName } = headerRename(customColumns, column, typed)

      if (newName !== null) {
        void renameColumn(column.id, col, column.name, newName)
      }

      if (shownName === null) return null
      return [0, col, shownName]
    }

    /**
     * Saves what people typed or pasted, then fills in the cells that follow
     * from it (Remaining and Utilisation, or a tidied header name).
     *
     * @param changes Handsontable's [row, column, old, new] list
     * @param source what made the change; the grid's own writes are skipped
     */
    const onChange = (
      changes: CellChange[] | null,
      source: ChangeSource,
    ) => {
      const hot = hotRef.current?.hotInstance

      if (!changes || !hot || !USER_SOURCES.has(source)) return

      const { rows, customColumns } = capacity.getSnapshot()

      const inputs: RowInput[] = []
      const updates: CellUpdate[] = []

      for (const [rowIdx, prop, , next] of changes) {
        if (typeof prop !== 'number') continue

        // row 0: rename custom columns
        if (rowIdx === 0) {
          const headerUpdate = renameHeaderCell(customColumns, prop, next)
          if (headerUpdate) updates.push(headerUpdate)
          continue
        }

        // grid row n maps to capacity row n - 1
        const row = rows[rowIdx - 1]
        if (!row) continue

        if (prop === AVAILABLE_COL) {
          const change = availableHoursInput(row, rowIdx, next)
          if (change) {
            inputs.push(change.input)
            updates.push(...change.updates)
          }
        } else if (prop >= FIXED && customColumns[prop - FIXED]) {
          inputs.push(customColumnInput(row, customColumns[prop - FIXED], next))
        }
      }

      if (inputs.length) {
        capacity.setInputs(inputs)
      }

      if (updates.length) {
        hot.setDataAtCell(updates, DERIVED_SOURCE)
      }
    }

    /**
     * Styles a cell after Handsontable draws it: saved formatting,
     * plus the per-person missing-estimate hover text on Allocated (hrs).
     *
     * @param td the cell element
     * @param row the grid row
     * @param col the grid column
     */
     const styleCapacityCell = (
      td: HTMLTableCellElement,
      row: number,
      col: number,
      _prop: string | number,
      value: unknown,
    ) => {
      // row 0's look comes from the headerCell class
      let format: RowInputFormat | undefined
      if (row > 0) format = cellFormat(row, col)
      styleCell(td, format)

      if (col === UTILISATION_COL) paintUtilisation(td, row > 0 ? value : null)

      if (col !== ALLOCATED_COL) return

      // per person, so it says whose issues and how many
      const person = row > 0 ? capacity.getSnapshot().rows[row - 1] : undefined
      const hint = person ? missingEstimateHint(person.jiraValues) : ''

      if (hint) {
        td.title = hint
      } else {
        td.removeAttribute('title')
      }
    }
    const { rows, unassigned } = snapshot
    const assignedTickets = rows.reduce(
      (sum, row) => sum + (row.jiraValues.issueCount ?? 0),
      0,
    )
    // false until a sheet saved before counts existed has refreshed once
    const countsKnown = rows.every(
      row => typeof row.jiraValues.issueCount === 'number',
    )
    const totalTickets = assignedTickets + (unassigned?.tickets ?? 0)
    const unassignedDetail = unassigned
      ? [
          unassigned.hours > 0 ? `${roundHours(unassigned.hours)}h estimated` : '',
          unassigned.missing > 0 ? `${unassigned.missing} without an estimate` : '',
        ]
          .filter(Boolean)
          .join(', ')
      : ''
    return (
      <div className={styles.root}>
        {countsKnown && totalTickets > 0 && (
          <div className={styles.summary}>
            <p className={styles.notice}>
              {plural(totalTickets, 'ticket')} in this sprint
              {rows.length > 0 && ` · ${assignedTickets} assigned to ${plural(rows.length, 'person', 'people')}`}
            </p>
            {unassigned && unassigned.tickets > 0 && (
              <p role="status" className={`${styles.notice} ${styles.warn}`}>
                ⚠ {plural(unassigned.tickets, 'unassigned ticket')}
                {unassignedDetail && ` (${unassignedDetail})`}, not counted in anyone's hours
              </p>
            )}
          </div>
        )}
        <div className={styles.table}>
          {snapshot.rows.length === 0 ? (
            <p
              role="status"
              className={`${styles.notice} ${styles.emptyNotice}`}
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
              afterRenderer={styleCapacityCell}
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
          <DeleteColumnsDialog
            columns={pendingDelete}
            deleteColumns={capacity.deleteColumns}
            onClose={() => setPendingDelete(null)}
          />
        )}
      </div>
    )
  },
)
