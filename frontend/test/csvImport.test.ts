import { test, expect } from 'vitest'
import { csvToImport } from '@/features/import-export/csvImport'

test('csvToImport turns rows into cells and skips empties', () => {
  expect(csvToImport('data.csv', 'name,note\n"Smith, J",\n')).toEqual({
    fileName: 'data.csv',
    cells: [
      { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'name' },
      { rowIdx: 0, colIdx: 1, kind: 'manual', value: 'note' },
      { rowIdx: 1, colIdx: 0, kind: 'manual', value: 'Smith, J' },
    ],
  })
})

test('csvToImport marks plain numbers and keeps other text', () => {
  const result = csvToImport('data.csv', '123,00123,=A1')
  expect('cells' in result && result.cells).toEqual([
    { rowIdx: 0, colIdx: 0, kind: 'manual', value: '123', valueType: 'number' },
    { rowIdx: 0, colIdx: 1, kind: 'manual', value: '00123' },
    { rowIdx: 0, colIdx: 2, kind: 'manual', value: '=A1' },
  ])
})

test('csvToImport rejects files that do not fit', () => {
  expect(csvToImport('data.xlsx', 'a')).toEqual({ error: 'Choose a .csv file.' })
  expect(csvToImport('data.csv', 'a\n'.repeat(201))).toEqual({ error: 'The CSV has more than 200 rows.' })
})
