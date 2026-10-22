import type { SheetSummary } from '../../../../shared/api'
import { createSheet, getSheet, listSheets } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import { createCellState } from '@/features/grid/cellState'
import type { CellState } from '@/features/grid/cellState'
import { cellsToGrid } from '@/features/grid/grid'
import { createSaveQueue, SAVED_STATUS } from '@/features/grid/saveQueue'
import type { SaveQueue, SaveStatus } from '@/features/grid/saveQueue'
import type { CellPosition } from '@/features/grid/types'
import { createQueryController } from '@/features/jira-query/useCellQuery'
import type { QueryController } from '@/features/jira-query/useCellQuery'
import { createRefreshController } from '@/features/grid/useSheetSync'
import type { RefreshController } from '@/features/grid/useSheetSync'

export type SheetLoad =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; grid: string[][]; sheet: SheetSummary }
export type WorksheetSession = {
  id: string
  load: SheetLoad
  cells: CellState | null
  queue: SaveQueue | null
  saveStatus: SaveStatus
  selection: CellPosition | null
  query: QueryController | null
  sync: RefreshController | null
  cleanup: (() => void)[]
}
type Workspace = {
  state: 'loading' | 'ready' | 'error'
  error: string
  sheets: SheetSummary[]
  activeId: string | null
  isChoosing: boolean
  creating: boolean
  createError: string
  needsReconcile: boolean
  revision: number
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Workbook-lifetime ownership. A tab switch detaches a grid, never its pending work. */
export function createWorkbookState() {
  let state: Workspace = { state: 'loading', error: '', sheets: [], activeId: null,
    isChoosing: false, creating: false, createError: '', needsReconcile: false, revision: 0 }
  const sessions = new Map<string, WorksheetSession>()
  const listeners = new Set<() => void>()
  let alive = false
  let generation = 0
  let listRequest = 0
  const publish = (patch: Partial<Workspace> = {}) => {
    if (!alive) return
    state = { ...state, ...patch, revision: state.revision + 1 }
    listeners.forEach(listener => listener())
  }
  const load = async (session: WorksheetSession) => {
    const generationAtStart = generation
    session.load = { state: 'loading' }
    publish()
    try {
      const response = await getSheet(session.id)
      if (!alive || generationAtStart !== generation) return
      if (response.sheet.id !== session.id) throw new Error('The server returned a different worksheet.')
      const { data, jql } = cellsToGrid(response.cells)
      const queue = createSaveQueue(inputs => saveCells(session.id, inputs))
      const cells = createCellState(data, jql, queue)
      session.cells = cells
      session.queue = queue
      session.query = createQueryController(cells)
      session.sync = createRefreshController(session.id, cells)
      session.cleanup.push(queue.onChange(status => { session.saveStatus = status; publish() }),
        session.query.subscribe(publish), session.sync.subscribe(publish))
      session.load = { state: 'ready', grid: data, sheet: response.sheet }
      publish()
    } catch (error) {
      if (!alive || generationAtStart !== generation) return
      session.load = { state: 'error', message: message(error) }
      publish()
    }
  }
  const ensureSession = (id: string) => {
    if (sessions.has(id)) return
    const session: WorksheetSession = { id, load: { state: 'loading' }, cells: null, queue: null,
      saveStatus: SAVED_STATUS, selection: null, query: null, sync: null, cleanup: [] }
    sessions.set(id, session)
    void load(session)
  }
  const list = async () => {
    const ticket = ++listRequest
    const generationAtStart = generation
    publish({ state: 'loading', error: '' })
    try {
      const { sheets } = await listSheets()
      if (!alive || generationAtStart !== generation || ticket !== listRequest) return
      const activeId = sheets[0]?.id ?? null
      publish({ state: 'ready', sheets, activeId, isChoosing: !activeId })
      if (activeId) ensureSession(activeId)
    } catch (error) {
      if (alive && generationAtStart === generation && ticket === listRequest) publish({ state: 'error', error: message(error) })
    }
  }
  const reconcile = async () => {
    if (state.creating) return
    const generationAtStart = generation
    publish({ creating: true, needsReconcile: true })
    try {
      const { sheets } = await listSheets()
      if (!alive || generationAtStart !== generation) return
      const activeId = sheets.some(sheet => sheet.id === state.activeId) ? state.activeId : null
      publish({ sheets, activeId, needsReconcile: false })
    } catch {
      if (alive && generationAtStart === generation) publish({ createError: 'Could not confirm creation or reload worksheets. Reload the list before trying to create another worksheet.' })
    } finally {
      if (alive && generationAtStart === generation) publish({ creating: false })
    }
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    getSession: (id: string | null) => id ? sessions.get(id) ?? null : null,
    getSessions: () => [...sessions.values()],
    start() { if (!alive) { alive = true; void list() } },
    retryList: list,
    retryLoad(id: string) {
      const session = sessions.get(id)
      if (session?.load.state === 'error') void load(session)
    },
    select(id: string) {
      if (!alive || state.creating || !state.sheets.some(sheet => sheet.id === id)) return
      publish({ activeId: id, isChoosing: false })
      ensureSession(id)
    },
    selectCell(id: string, selection: CellPosition) {
      const session = sessions.get(id)
      if (!session || (session.selection?.rowIdx === selection.rowIdx && session.selection.colIdx === selection.colIdx)) return
      session.selection = selection
      publish()
    },
    openChooser() { if (state.state === 'ready' && !state.creating) publish({ isChoosing: true, createError: state.needsReconcile ? state.createError : '' }) },
    closeChooser() { if (state.activeId && !state.creating) publish({ isChoosing: false }) },
    reconcile,
    async createBlank() {
      if (!alive || state.state !== 'ready' || state.creating || state.needsReconcile) return
      const generationAtStart = generation
      publish({ creating: true, createError: '' })
      try {
        const { sheet } = await createSheet({ type: 'blank' })
        if (!alive || generationAtStart !== generation) return
        const sheets = [...state.sheets.filter(item => item.id !== sheet.id), sheet].sort((a, b) => a.order - b.order)
        publish({ sheets, activeId: sheet.id, isChoosing: false, creating: false })
        ensureSession(sheet.id)
      } catch {
        if (!alive || generationAtStart !== generation) return
        publish({ creating: false, needsReconcile: true,
          createError: 'Could not confirm worksheet creation. Check the reloaded tabs before trying again.' })
        await reconcile()
      }
    },
    dispose() {
      alive = false
      generation++
      for (const session of sessions.values()) {
        session.cleanup.forEach(cleanup => cleanup())
        session.query?.dispose()
        session.sync?.dispose()
        session.cells?.dispose()
      }
      sessions.clear()
    },
  }
}
export type WorkbookState = ReturnType<typeof createWorkbookState>
