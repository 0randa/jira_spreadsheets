import { cellKey } from '@/features/grid/types'
import type { CellFormatting } from '@/features/grid/types'

export type ExportFormat = 'csv' | 'pdf'

type Value = unknown

const isBlank = (value: Value) => value === null || value === undefined || value === ''

export const columnLabel = (colIdx: number): string => {
  let label = ''
  for (let n = colIdx + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label
  }
  return label
}

export const trimGrid = (data: readonly (readonly Value[])[]): string[][] => {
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

const csvField = (value: string) => /[",\r\n]/.test(value) || /^\s|\s$/.test(value)
  ? `"${value.replaceAll('"', '""')}"`
  : value

export const gridToCsv = (data: readonly (readonly Value[])[]): string =>
  trimGrid(data).map(row => row.map(csvField).join(',')).join('\r\n')

export const exportFileName = (sheetName: string, format: ExportFormat) => {
  const base = sheetName.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'worksheet'
  return `${base}.${format}`
}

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

export const downloadCsv = (data: readonly (readonly Value[])[], sheetName: string) => {
  saveBlob(new Blob(['﻿', gridToCsv(data)], { type: 'text/csv;charset=utf-8' }),
    exportFileName(sheetName, 'csv'))
}

export const downloadPdf = async (
  data: readonly (readonly Value[])[],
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
