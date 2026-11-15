import { useEffect, useState, useSyncExternalStore } from 'react'
import { createWorkbookState } from './workbookState'

/**
 * Creates the workbook state once and keeps the component in sync with it.
 * Starts it on mount and disposes it on unmount.
 *
 * @returns the workbook, its latest state, and the active session and sessions
 */
export function useWorkbook() {
  const [workbook] = useState(createWorkbookState)
  const state = useSyncExternalStore(workbook.subscribe, workbook.getSnapshot)
  useEffect(() => {
    workbook.start()
    return () => workbook.dispose()
  }, [workbook])
  return { workbook, ...state, session: workbook.getSession(state.activeId), sessions: workbook.getSessions() }
}
