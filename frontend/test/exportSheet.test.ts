import { test, expect } from 'vitest'
import { columnLabel, exportFileName, gridToCsv, trimGrid } from '@/features/import-export/exportSheet'

test('columnLabel matches the grid headers', () => {
  expect([0, 25, 26, 51, 52, 701, 702].map(columnLabel)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
})

test('trimGrid keeps the used area from A1 and drops trailing blanks', () => {
  const data = [
    ['', '', '', ''],
    ['', 'x', null, ''],
    ['', '', 3, ''],
    ['', '', '', ''],
  ]
  expect(trimGrid(data)).toEqual([['', '', ''], ['', 'x', ''], ['', '', '3']])
  expect(trimGrid([['', null], [undefined, '']])).toEqual([])
})

test('gridToCsv quotes fields that need it', () => {
  const data = [
    ['plain', 'a,b', 'say "hi"'],
    ['line\nbreak', ' padded', 42],
  ]
  expect(gridToCsv(data)).toBe('plain,"a,b","say ""hi"""\r\n"line\nbreak"," padded",42')
  expect(gridToCsv([['', '']])).toBe('')
})

test('exportFileName strips characters file systems reject', () => {
  expect(exportFileName('Q3: plan/review', 'csv')).toBe('Q3 plan review.csv')
  expect(exportFileName('  ', 'pdf')).toBe('worksheet.pdf')
})
