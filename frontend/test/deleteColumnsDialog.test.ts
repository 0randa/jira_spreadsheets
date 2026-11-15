import { createElement } from 'react'
import type { ComponentProps } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, test, vi } from 'vitest'

import { DeleteColumnsDialog } from '@/features/capacity/DeleteColumnsDialog'
import { WorksheetActionsDialog } from '@/features/workbook/WorksheetActionsDialog'

// the shared dialog is Atlaskit's modal; a stub lets the test read and drive its props
vi.mock('@/features/workbook/WorksheetActionsDialog', () => ({
  WorksheetActionsDialog: () => null,
}))

const notes = { id: 'custom:n', name: 'Notes' }
const risk = { id: 'custom:r', name: 'Risk' }

let renderer: ReactTestRenderer | undefined

afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
})

/** Renders the dialog and returns a getter for the shared dialog's latest props. */
const renderDialog = (props: ComponentProps<typeof DeleteColumnsDialog>) => {
  act(() => {
    renderer = create(createElement(DeleteColumnsDialog, props))
  })
  return () => renderer!.root.findByType(WorksheetActionsDialog).props as ComponentProps<typeof WorksheetActionsDialog>
}

test('names one column and calls it "it"', () => {
  const dialog = renderDialog({ columns: [notes], deleteColumns: vi.fn(), onClose: vi.fn() })

  expect(dialog().title).toBe('Delete column?')
  expect(dialog().message).toBe('“Notes” and everything entered in it will be permanently deleted.')
  expect(dialog().detail).toBe('This cannot be undone.')
  expect(dialog().error).toBe('')
  expect(dialog().isPending).toBe(false)
})

test('counts several columns and lists every name', () => {
  const dialog = renderDialog({ columns: [notes, risk], deleteColumns: vi.fn(), onClose: vi.fn() })

  expect(dialog().title).toBe('Delete 2 columns?')
  expect(dialog().message).toBe('“Notes”, “Risk” and everything entered in them will be permanently deleted.')
})

test('a successful delete sends the ids and lets the dialog close', async () => {
  const deleteColumns = vi.fn().mockResolvedValue(null)
  const dialog = renderDialog({ columns: [notes, risk], deleteColumns, onClose: vi.fn() })

  let canClose = false
  await act(async () => {
    canClose = await dialog().onDelete('')
  })

  expect(deleteColumns).toHaveBeenCalledWith(['custom:n', 'custom:r'])
  expect(canClose).toBe(true)
  expect(dialog().isPending).toBe(false)
})

test('a failed delete stays open and shows why', async () => {
  const deleteColumns = vi.fn().mockResolvedValue('Could not delete the column.')
  const dialog = renderDialog({ columns: [notes], deleteColumns, onClose: vi.fn() })

  let canClose = true
  await act(async () => {
    canClose = await dialog().onDelete('')
  })

  expect(canClose).toBe(false)
  expect(dialog().error).toBe('Could not delete the column.')
  expect(dialog().isPending).toBe(false)
})

test('it can\'t be closed while the delete is running', async () => {
  let finishDelete: (message: string | null) => void = () => {}
  const deleteColumns = vi.fn(() => new Promise<string | null>(resolve => { finishDelete = resolve }))
  const onClose = vi.fn()
  const dialog = renderDialog({ columns: [notes], deleteColumns, onClose })

  let pendingDelete: Promise<boolean> = Promise.resolve(false)
  act(() => {
    pendingDelete = dialog().onDelete('')
  })

  expect(dialog().isPending).toBe(true)
  act(() => dialog().onClose())
  expect(onClose).not.toHaveBeenCalled()

  await act(async () => {
    finishDelete(null)
    await pendingDelete
  })

  act(() => dialog().onClose())
  expect(onClose).toHaveBeenCalledTimes(1)
})
