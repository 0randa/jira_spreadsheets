import { columnLabel } from '@/features/grid/grid'
import { cellKey } from '@/features/grid/types'
import type { CellFormatting } from '@/features/grid/types'

/** The file types a worksheet can be exported as. */
export type ExportFormat = 'csv' | 'pdf'

/**
 * Whether a value counts as empty, so trailing blank rows and columns can be cut.
 *
 * @param value a cell value
 * @returns true for null, undefined or an empty string
 */
const isBlank = (value: unknown) => value === null || value === undefined || value === ''

/**
 * Cuts the empty rows and columns off the bottom and right of a grid.
 * every cell comes back as text, so the export holds no raw numbers or nulls
 *
 * @param data the grid's values, row by row
 * @returns a rectangle of text that ends at the last filled cell
 */
export const trimGrid = (data: readonly (readonly unknown[])[]): string[][] => {
  let rows = 0
  let cols = 0
  data.forEach((row, rowIdx) => row.forEach((value, colIdx) => {
    if (isBlank(value)) return
    rows = Math.max(rows, rowIdx + 1)
    cols = Math.max(cols, colIdx + 1)
  }))
  return data.slice(0, rows).map(row =>
    Array.from({ length: cols }, (_, colIdx) => isBlank(row[colIdx]) ? '' : String(row[colIdx])))
}

/**
 * Quotes a value for a CSV file when it needs it.
 * values with a comma, quote or newline, or spaces at either end, get quoted
 * so a spreadsheet app reads them back exactly
 *
 * @param value one cell's text
 * @returns the value, quoted if needed
 */
const csvField = (value: string) => /[",\r\n]/.test(value) || /^\s|\s$/.test(value)
  ? `"${value.replaceAll('"', '""')}"`
  : value

/**
 * Turns a grid into CSV text, trimmed of empty rows and columns.
 *
 * @param data the grid's values, row by row
 * @returns the CSV, rows split with CRLF
 */
export const gridToCsv = (data: readonly (readonly unknown[])[]): string =>
  trimGrid(data).map(row => row.map(csvField).join(',')).join('\r\n')

/**
 * Makes a safe download name from a worksheet's name.
 * characters a file name can't hold become spaces, and an empty name becomes "worksheet"
 *
 * @param sheetName the worksheet's name
 * @param format the file type
 * @returns the file name with its extension
 */
export const exportFileName = (sheetName: string, format: ExportFormat) => {
  const base = sheetName.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'worksheet'
  return `${base}.${format}`
}

/**
 * Starts a browser download of some data.
 * uses a temporary link, and frees the object URL after the click has started
 *
 * @param blob the file's contents
 * @param fileName the name to save it as
 */
const saveBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Downloads a worksheet as a CSV file.
 * starts with a byte order mark so Excel reads it as UTF-8
 *
 * @param data the grid's values, row by row
 * @param sheetName the worksheet's name, used for the file name
 */
export const downloadCsv = (data: readonly (readonly unknown[])[], sheetName: string) => {
  saveBlob(new Blob(['﻿', gridToCsv(data)], { type: 'text/csv;charset=utf-8' }),
    exportFileName(sheetName, 'csv'))
}

/**
 * Downloads a worksheet as a PDF table, with its cell formatting.
 *
 * @param data the grid's values, row by row
 * @param sheetName the worksheet's name, used as the title and file name
 * @param formatting each cell's formatting, by cell key
 * @throws when the PDF libraries can't load
 */
export const downloadPdf = async (
  data: readonly (readonly unknown[])[],
  sheetName: string,
  formatting: ReadonlyMap<string, CellFormatting>,
) => {
  // jsPDF is large, so load it only when someone exports a PDF
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const body = trimGrid(data)
  const columns = body[0]?.length ?? 0
  const doc = new jsPDF({ orientation: columns > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })

  doc.setFontSize(14)
  doc.text(sheetName, 40, 40)
  if (body.length === 0) {
    doc.setFontSize(10)
    doc.text('This worksheet is empty.', 40, 64)
  } else {
    autoTable(doc, {
      startY: 56,
      margin: { left: 40, right: 40 },
      head: [['', ...Array.from({ length: columns }, (_, colIdx) => columnLabel(colIdx))]],
      body: body.map((row, rowIdx) => [String(rowIdx + 1), ...row]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [240, 241, 242], textColor: [41, 42, 46], halign: 'center' },
      columnStyles: { 0: { fillColor: [240, 241, 242], textColor: [41, 42, 46], halign: 'center', cellWidth: 28 } },
      didParseCell: ({ cell, column, row, section }) => {
        if (section !== 'body' || column.index === 0) return
        const format = formatting.get(cellKey(row.index, column.index - 1))
        if (format?.isBold && format.isItalic) cell.styles.fontStyle = 'bolditalic'
        else if (format?.isBold) cell.styles.fontStyle = 'bold'
        else if (format?.isItalic) cell.styles.fontStyle = 'italic'
      },
    })
  }
  saveBlob(doc.output('blob'), exportFileName(sheetName, 'pdf'))
}
