import type { CellChange, ChangeSource } from 'handsontable'
import { changesToInputs } from './grid'
import { SAVED_STATUS } from './saveQueue'
import type { CellInput } from './types'
import type { SheetLoad, WorkbookState, WorksheetSession } from '@/features/workbook/workbookState'

const idle: { state: 'idle' } = { state: 'idle' }

/** Adapt the active retained session to the existing grid/status components. */
export const useSheet = (session: WorksheetSession | null, workbook: WorkbookState) => {
  const enqueue = (inputs: CellInput[]) => {
    const edits = inputs.map(input => {
      let display: string
      if (input.kind !== 'jql') {
        display = input.value ?? ''
      } else if (input.result === undefined || input.result === null) {
        display = `JQL: ${input.value.jql}`
      } else {
        display = String(input.result)
      }
      return { input, display }
    })
    session?.cells?.apply(edits)
  }
  return {
    load: (session?.load ?? idle) as SheetLoad | typeof idle,
    cells: session?.cells ?? null,
    saveError: session?.saveStatus.error ?? null,
    saveStatus: session?.saveStatus ?? SAVED_STATUS,
    retryLoad: () => { if (session) workbook.retryLoad(session.id) },
    retrySave: () => (session?.queue ?? session?.table)?.retry(),
    enqueue,
    onAfterChange: (changes: CellChange[] | null, source: ChangeSource) => enqueue(changesToInputs(changes, source)),
  }
}
