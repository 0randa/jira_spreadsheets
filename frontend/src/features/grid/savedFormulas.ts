// Saves formula refs by row and column key instead of position, so they follow
// their cell when rows reorder. Used by the From Jira and Sprint Capacity grids.
import { cellReferenceToPosition, columnLabel } from './grid'

/** Same A1 pattern as src/services/formulaRefs.ts: a "quoted string", or a ref with an optional :B2 end. */
const REFERENCE =
  /"(?:[^"]|"")*"|(?<![A-Za-z0-9_.!$])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])/g

/** A saved ref, {{column key@row key}}, with an optional :{{…}} end. */
const SAVED_REF =
  /"(?:[^"]|"")*"|\{\{(\$?)([^@}]+)@(\$?)([^}]+)\}\}(?::\{\{(\$?)([^@}]+)@(\$?)([^}]+)\}\})?/g

/** Where each column and row sits right now, by its stable key. */
export type Layout = { columnKeys: string[]; rowKeys: string[]; columnAt: Map<string, number>; rowAt: Map<string, number> }

/**
 * Works out where every column and row sits right now.
 *
 * @param columnKeys every grid column's key, left to right
 * @param rowKeys every grid row's key, top to bottom
 * @returns the keys in order, plus a key to index lookup for each axis
 */
export const layoutOf = (columnKeys: string[], rowKeys: string[]): Layout => ({
  columnKeys,
  rowKeys,
  columnAt: new Map(columnKeys.map((key, index) => [key, index])),
  rowAt: new Map(rowKeys.map((key, index) => [key, index])),
})

/**
 * Saves a typed formula's refs by row and column key instead of position, e.g.
 * =C2*2 → ={{jira:status@issue:7}}*2, so they follow the cell when rows reorder.
 * refs outside the grid stay as typed
 *
 * @param text the formula as typed, with A1 refs
 * @param layout where each column and row sits now
 * @returns the formula with refs by row and column key
 */
export const toSavedFormula = (text: string, layout: Layout) => {
  const save = (d1: string, col: string, d2: string, row: string) => {
    const position = cellReferenceToPosition(`${col.toUpperCase()}${row}`)
    const columnKey = position && layout.columnKeys[position.colIdx]
    const rowKey = position && layout.rowKeys[position.rowIdx]
    return columnKey && rowKey ? `{{${d1}${columnKey}@${d2}${rowKey}}}` : `${d1}${col}${d2}${row}`
  }
  return text.replace(REFERENCE, (match, d1, c1, d2, r1, d3, c2, d4, r2) => {
    if (c1 === undefined) return match // a quoted string
    const first = save(d1, c1, d2, r1)
    return c2 === undefined ? first : `${first}:${save(d3, c2, d4, r2)}`
  })
}

/**
 * Turns saved refs back into A1 refs for where things sit now. A deleted column or departed row is #REF!.
 *
 * @param saved the saved formula, with refs by row and column key
 * @param layout where each column and row sits now
 * @returns the formula with A1 refs
 */
export const toShownFormula = (saved: string, layout: Layout) => {
  const show = (d1: string, columnKey: string, d2: string, rowKey: string) => {
    const colIdx = layout.columnAt.get(columnKey)
    const rowIdx = layout.rowAt.get(rowKey)
    return colIdx === undefined || rowIdx === undefined ? null : `${d1}${columnLabel(colIdx)}${d2}${rowIdx + 1}`
  }
  return saved.replace(SAVED_REF, (match, d1, k1, d2, r1, d3, k2, d4, r2) => {
    if (k1 === undefined) return match // a quoted string
    const first = show(d1, k1, d2, r1)
    const last = k2 === undefined ? first : show(d3, k2, d4, r2)
    if (first === null || last === null) return '#REF!'
    return k2 === undefined ? first : `${first}:${last}`
  })
}

/**
 * Whether a saved or typed value is a formula.
 *
 * @param value the value to check
 * @returns true for text that starts with =
 */
export const isFormula = (value: unknown): value is string => typeof value === 'string' && value.startsWith('=')
