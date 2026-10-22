import { useEffect, useState, useSyncExternalStore } from 'react'
import { createWorkbookState } from './workbookState'

export function useWorkbook() {
  const [workbook] = useState(createWorkbookState)
  const state = useSyncExternalStore(workbook.subscribe, workbook.getSnapshot)
  useEffect(() => {
    workbook.start()
    return () => workbook.dispose()
  }, [workbook])
  return { workbook, ...state, session: workbook.getSession(state.activeId), sessions: workbook.getSessions() }
}
