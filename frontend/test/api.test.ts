import { beforeEach, expect, test, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@forge/bridge', () => ({ invoke }))

import { listSprints } from '@/api/capacity'
import { saveCells } from '@/api/cells'
import { getFilterOptions } from '@/api/filters'
import {
  addCustomColumn, deleteCustomColumn, renameCustomColumn, saveRowInputs, setFromJiraFilter,
} from '@/api/jiraSheets'
import { runQuery } from '@/api/queries'
import {
  createSheet, deleteColumns, deleteRows, deleteSheet, getSheet, importCsv,
  insertColumns, insertRows, listSheets, markSheetSeen, renameSheet,
} from '@/api/sheets'
import { refreshSheet } from '@/api/sync'

beforeEach(() => {
  vi.clearAllMocks()
})

/** A resolver error reply, which some wrappers hand back instead of throwing. */
const errorReply = { error: { code: 'NAME_TAKEN', message: 'That name is taken.' } }

/** Wrappers that check the reply has their key, and throw if it doesn't. */
const checkedCalls = [
  { name: 'listSheets', call: () => listSheets(), resolver: 'listSheets', payload: undefined, reply: { sheets: [] } },
  { name: 'createSheet', call: () => createSheet({ type: 'blank' }), resolver: 'createSheet', payload: { type: 'blank' }, reply: { sheet: { id: 's1' } } },
  { name: 'getSheet', call: () => getSheet('s1'), resolver: 'getSheet', payload: { sheetId: 's1' }, reply: { sheet: { id: 's1' } } },
  { name: 'markSheetSeen', call: () => markSheetSeen('s1'), resolver: 'markSheetSeen', payload: { sheetId: 's1' }, reply: { ok: true } },
  { name: 'deleteRows', call: () => deleteRows('s1', 2, 3), resolver: 'deleteRows', payload: { sheetId: 's1', startRow: 2, count: 3 }, reply: { sheet: { id: 's1' } } },
  { name: 'deleteColumns', call: () => deleteColumns('s1', 1, 2), resolver: 'deleteColumns', payload: { sheetId: 's1', startCol: 1, count: 2 }, reply: { sheet: { id: 's1' } } },
  { name: 'insertRows', call: () => insertRows('s1', 4, 1), resolver: 'insertRows', payload: { sheetId: 's1', startRow: 4, count: 1 }, reply: { sheet: { id: 's1' } } },
  { name: 'insertColumns', call: () => insertColumns('s1', 0, 5), resolver: 'insertColumns', payload: { sheetId: 's1', startCol: 0, count: 5 }, reply: { sheet: { id: 's1' } } },
  { name: 'refreshSheet', call: () => refreshSheet('s1'), resolver: 'refreshSheet', payload: { sheetId: 's1' }, reply: { results: [] } },
  { name: 'listSprints', call: () => listSprints(), resolver: 'listSprints', payload: undefined, reply: { sprints: [], usedSprintIds: [] } },
  {
    name: 'setFromJiraFilter',
    call: () => setFromJiraFilter({ sheetId: 's1', jql: 'status = Done', editorMode: 'raw' }),
    resolver: 'setFromJiraFilter',
    payload: { sheetId: 's1', jql: 'status = Done', editorMode: 'raw' },
    reply: { rowCount: 4, changed: true },
  },
  { name: 'saveRowInputs', call: () => saveRowInputs({ sheetId: 's1', inputs: [] }), resolver: 'saveRowInputs', payload: { sheetId: 's1', inputs: [] }, reply: { saved: 0 } },
  { name: 'addCustomColumn', call: () => addCustomColumn({ sheetId: 's1', name: 'Notes' }), resolver: 'addCustomColumn', payload: { sheetId: 's1', name: 'Notes' }, reply: { customColumns: [] } },
  {
    name: 'renameCustomColumn',
    call: () => renameCustomColumn({ sheetId: 's1', columnKey: 'c1', name: 'Risk' }),
    resolver: 'renameCustomColumn',
    payload: { sheetId: 's1', columnKey: 'c1', name: 'Risk' },
    reply: { customColumns: [] },
  },
  { name: 'deleteCustomColumn', call: () => deleteCustomColumn({ sheetId: 's1', columnKey: 'c1' }), resolver: 'deleteCustomColumn', payload: { sheetId: 's1', columnKey: 'c1' }, reply: { customColumns: [] } },
]

test.each(checkedCalls)('$name calls its resolver and returns the reply', async ({ call, resolver, payload, reply }) => {
  invoke.mockResolvedValue(reply)

  await expect(call()).resolves.toBe(reply)
  // listSheets and listSprints send no payload at all
  if (payload === undefined) expect(invoke).toHaveBeenCalledExactlyOnceWith(resolver)
  else expect(invoke).toHaveBeenCalledExactlyOnceWith(resolver, payload)
})

test.each(checkedCalls)('$name throws on a reply without its key', async ({ call }) => {
  invoke.mockResolvedValue({})

  await expect(call()).rejects.toThrow(/^Unexpected .* response\.$/)
})

/** Wrappers that pass a resolver error back so the caller can show why. */
const errorCalls = [
  { name: 'importCsv', call: () => importCsv({ fileName: 'a.csv', cells: [] }), resolver: 'importCsv', payload: { fileName: 'a.csv', cells: [] }, reply: { sheet: { id: 's1' }, importedCells: 0 } },
  { name: 'renameSheet', call: () => renameSheet({ sheetId: 's1', name: 'Plan' }), resolver: 'renameSheet', payload: { sheetId: 's1', name: 'Plan' }, reply: { sheet: { id: 's1' } } },
  { name: 'deleteSheet', call: () => deleteSheet('s1'), resolver: 'deleteSheet', payload: { sheetId: 's1' }, reply: { deletedSheetId: 's1' } },
]

test.each(errorCalls)('$name returns a good reply or an error reply, and throws on anything else', async ({ call, resolver, payload, reply }) => {
  invoke.mockResolvedValueOnce(reply)
  await expect(call()).resolves.toBe(reply)
  expect(invoke).toHaveBeenCalledWith(resolver, payload)

  invoke.mockResolvedValueOnce(errorReply)
  await expect(call()).resolves.toBe(errorReply)

  invoke.mockResolvedValueOnce({})
  await expect(call()).rejects.toThrow('Unexpected worksheet response.')
})

test('saveCells, runQuery and getFilterOptions forward the request and return the reply as is', async () => {
  // these leave checking the reply to the caller, e.g. saveCells' per-cell results
  const reply = { anything: true }
  invoke.mockResolvedValue(reply)

  const cells = [{ rowIdx: 0, colIdx: 0, kind: 'manual' as const, value: 'hi' }]
  await expect(saveCells('s1', cells)).resolves.toBe(reply)
  expect(invoke).toHaveBeenLastCalledWith('saveCells', { sheetId: 's1', cells })

  await expect(runQuery({ metric: 'count', jql: 'status = Done' })).resolves.toBe(reply)
  expect(invoke).toHaveBeenLastCalledWith('runQuery', { metric: 'count', jql: 'status = Done' })

  await expect(getFilterOptions('assignee', 'an')).resolves.toBe(reply)
  expect(invoke).toHaveBeenLastCalledWith('getFilterOptions', { field: 'assignee', query: 'an' })
})

test('a failed call reaches the caller unchanged, so nothing is reported as saved', async () => {
  const failure = new Error('Network down')
  invoke.mockRejectedValue(failure)

  await expect(saveCells('s1', [])).rejects.toBe(failure)
  await expect(getSheet('s1')).rejects.toBe(failure)
})
