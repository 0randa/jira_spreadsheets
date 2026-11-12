import Papa from 'papaparse'
import { MAX_IMPORT_BYTES } from '../../../../shared/api'
import type { ImportCellInput, ImportCsvRequest } from '../../../../shared/api'
import { COL_COUNT, ROW_COUNT } from '@/features/grid/types'

/**
 * Check a value is a plain decimal.
 * 00123, 1e5 and 1,000 stay text.
 * @param value raw CSV value
 * @returns true if it should be stored as a number
 */
const isNumber = (value: string) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)

/**
 * Parse the CSV text into rows.
 * drops the blank row the final newline leaves behind.
 * @param text whole file contents
 * @returns the rows, plus papaparse's first error if it couldn't read them
 */
const readRows = (text: string) => {
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: ',' })
  const rows = [...data]
  while (rows.length && rows[rows.length - 1].every(value => value === '')) rows.pop()
  return { rows, error: errors[0]?.message }
}

/**
 * Check the rows fit the 200 × 26 grid.
 * @param rows parsed CSV rows
 * @returns a message saying what doesn't fit, or null if it all fits
 */
const gridError = (rows: string[][]) => {
  if (rows.length > ROW_COUNT) return `The CSV has more than ${ROW_COUNT} rows.`
  if (rows.some(row => row.length > COL_COUNT)) return `The CSV has more than ${COL_COUNT} columns.`
  return null
}

/**
 * Turn one CSV value into an import cell.
 * @param rowIdx zero-based row
 * @param colIdx zero-based column
 * @param value raw CSV value
 * @returns a manual cell, marked as a number when it is one
 */
const toCell = (rowIdx: number, colIdx: number, value: string): ImportCellInput =>
  isNumber(value)
    ? { rowIdx, colIdx, kind: 'manual', value, valueType: 'number' }
    : { rowIdx, colIdx, kind: 'manual', value }

/**
 * Turn every non-empty value into an import cell.
 * @param rows parsed CSV rows
 * @returns the cells, empties skipped
 */
const rowsToCells = (rows: string[][]) =>
  rows.flatMap((row, rowIdx) => row.flatMap((value, colIdx) =>
    value === '' ? [] : [toCell(rowIdx, colIdx, value)]))

/**
 * Check the request is over the backend's payload limit.
 * @param request the finished importCsv payload
 * @returns true if the backend would reject it
 */
const isTooLarge = (request: ImportCsvRequest) =>
  new TextEncoder().encode(JSON.stringify(request)).byteLength > MAX_IMPORT_BYTES

/**
 * Parse CSV text into an importCsv payload.
 * checks everything the backend checks, so nothing invalid gets sent.
 * @param fileName name of the chosen file
 * @param text whole file contents
 * @returns the payload, or an error saying why it can't be imported
 */
export const csvToImport = (fileName: string, text: string): ImportCsvRequest | { error: string } => {
  if (!/\.csv$/i.test(fileName)) return { error: 'Choose a .csv file.' }
  const { rows, error } = readRows(text)
  if (error) return { error: `Could not read the CSV: ${error}` }
  const tooBig = gridError(rows)
  if (tooBig) return { error: tooBig }
  const request = { fileName, cells: rowsToCells(rows) }
  if (isTooLarge(request)) return { error: 'The CSV is too large to import (400 KiB limit).' }
  return request
}
