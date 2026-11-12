import type { Cell, SheetSummary, GetSheetResponse, RefreshSheetResponse } from '../../../../shared/api'
import { createSheet, getSheet, importCsv, listSheets, markSheetSeen, renameSheet, deleteSheet } from '@/api/sheets'
import { csvToImport } from '@/features/import-export/csvImport'
import { saveCells } from '@/api/cells'
import { subscribeSheetEvents } from '@/api/realtime'
import { cellsToSnapshots, createCellState } from '@/features/grid/cellState'
import type { CellState } from '@/features/grid/cellState'
import { cellsToGrid } from '@/features/grid/grid'
import { createSaveQueue, SAVED_STATUS } from '@/features/grid/saveQueue'
import type { SaveHandle, SaveStatus } from '@/features/grid/saveQueue'
import type { CellPosition } from '@/features/grid/types'
import { createQueryController } from '@/features/jira-query/useCellQuery'
import type { QueryController } from '@/features/jira-query/useCellQuery'
import { createRefreshController } from '@/features/grid/useSheetSync'
import type { RefreshController } from '@/features/grid/useSheetSync'
import { createCapacityState } from '@/features/capacity/capacityState'
import type { CapacityState } from '@/features/capacity/capacityState'
import { createCapacityRefreshController } from '@/features/capacity/capacitySync'
import { createTableState } from '@/features/jira-table/tableState'
import type { TableState } from '@/features/jira-table/tableState'
import type { SheetVisit } from './updateNotice'

export type SheetLoad =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; grid: string[][]; cells: Cell[]; sheet: SheetSummary }
  | { state: 'capacity-ready'; template: GetSheetResponse; sheet: SheetSummary }
  
export type WorksheetSession = {
  id: string
  load: SheetLoad
  cells: CellState | null
  queue: SaveHandle | null
  capacity: CapacityState | null
  saveStatus: SaveStatus
  selection: CellPosition | null
  query: QueryController | null
  sync: RefreshController | null
  // From Jira sheets only; their cells/queue/query/sync stay null
  table: TableState | null
  // the visit times from the first load, for the header's update notice
  visit: SheetVisit | null
  cleanup: (() => void)[]
}
export type RenameFailure = { kind: 'conflict' | 'error'; message: string }
type Workspace = {
  mutating: boolean
  deletionErrors: Record<string, string>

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
  let state: Workspace = { mutating: false, deletionErrors: {}, state: 'loading', error: '', sheets: [], activeId: null,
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
  /**
   * Moves the header's sync times to the ones a refresh or refetch sent back.
   * lastSeenAt stays, so the changed-since-last-visit notice doesn't change while open
   *
   * @param session the sheet that was refreshed
   * @param times the sheet's times after it, from refreshSheet or getSheet
   */
  const updateSyncTimes = (session: WorksheetSession, times: Pick<RefreshSheetResponse, 'lastSyncedAt' | 'jiraChangedAt'>) => {
    if (!session.visit) return
    session.visit = {
      ...session.visit,
      lastSyncedAt: times.lastSyncedAt ?? session.visit.lastSyncedAt,
      jiraChangedAt: times.jiraChangedAt ?? session.visit.jiraChangedAt,
    }
    publish()
  }
  const load = async (session: WorksheetSession) => {
    const generationAtStart = generation
    session.load = { state: 'loading' }
    publish()
    try {
      const response = await getSheet(session.id)
      if (!alive || generationAtStart !== generation || sessions.get(session.id) !== session || state.deletionErrors[session.id]) return
      if (response.sheet.id !== session.id) throw new Error('The server returned a different worksheet.')
      const sheet = state.sheets.find(item => item.id === session.id) ?? response.sheet

      // keep the first load's times: once marked seen, a retry would get this
      // visit back as lastSeenAt and the notice would disappear
      const isFirstVisit = session.visit === null
      if (isFirstVisit) {
        session.visit = {
          lastSeenAt: response.lastSeenAt ?? null,
          jiraChangedAt: response.jiraChangedAt ?? null,
          lastSyncedAt: response.lastSyncedAt ?? null,
        }
      }

      /** Shows the loaded sheet, then records the visit the first time. */
      const showLoaded = () => {
        publish()
        // a failed mark only means the notice shows again next visit
        if (isFirstVisit) markSheetSeen(session.id).catch(() => {})
      }

      if (response.sheet.type === 'sprint_capacity') {
        const capacity = createCapacityState(session.id, response)
        session.capacity = capacity
        session.queue = capacity.queue
        session.sync = createCapacityRefreshController(session.id, capacity, times => updateSyncTimes(session, times))

        session.cleanup.push(
          capacity.queue.onChange(status => {
            session.saveStatus = status
            publish()
          }),
          session.sync.subscribe(publish),
        )

        session.load = {
          state: 'capacity-ready',
          template: response,
          sheet,
        }

        showLoaded()
        return
      }

      if (response.sheet.type === 'from_jira') {
        const table = createTableState(session.id, response, times => updateSyncTimes(session, times))
        session.table = table

        session.cleanup.push(
          table.subscribe(() => {
            session.saveStatus = table.getSnapshot().saveStatus
            publish()
          }),
        )

        session.load = {
          state: 'ready',
          grid: [],
          cells: [],
          sheet,
        }

        showLoaded()
        return
      }

      const { data, jql, results } = cellsToGrid(response.cells)

      const queue = createSaveQueue(inputs => saveCells(session.id, inputs))
      const cells = createCellState(data, jql, queue, results)
      session.cells = cells
      session.queue = queue
      session.query = createQueryController(cells)
      session.sync = createRefreshController(session.id, cells, times => updateSyncTimes(session, times))
      session.cleanup.push(queue.onChange(status => { session.saveStatus = status; publish() }),
        session.query.subscribe(publish), session.sync.subscribe(publish))
      session.load = {
        state: 'ready',
        grid: data,
        cells: response.cells,
        sheet,
      }
      showLoaded()
    } catch (error) {
      if (!alive || generationAtStart !== generation || sessions.get(session.id) !== session) return
      session.load = { state: 'error', message: message(error) }
      publish()
    }
  }
  const ensureSession = (id: string) => {
    if (sessions.has(id) || state.deletionErrors[id]) return
    const session: WorksheetSession = {
      id,
      load: { state: 'loading' },
      cells: null,
      queue: null,
      saveStatus: SAVED_STATUS,
      selection: null,
      query: null,
      sync: null,
      capacity: null,
      table: null,
      visit: null,
      cleanup: [],
    }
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
  const disposeSession = (id: string) => {
    const session = sessions.get(id)
    if (!session) return
    session.cleanup.forEach(cleanup => cleanup())
    session.query?.dispose()
    session.sync?.dispose()
    session.table?.dispose()
    session.cells?.dispose()
    session.capacity?.dispose()
    sessions.delete(id)
  }
  const remove = (id: string) => {
    const index = state.sheets.findIndex(sheet => sheet.id === id)
    const sheets = state.sheets.filter(sheet => sheet.id !== id)
    const activeId = state.activeId === id ? (sheets[index] ?? sheets[index - 1])?.id ?? null : state.activeId
    const deletionErrors = { ...state.deletionErrors }
    delete deletionErrors[id]
    disposeSession(id)
    publish({ sheets, activeId, deletionErrors,
      isChoosing: !activeId || (state.activeId !== id && state.isChoosing) })
    if (activeId) ensureSession(activeId)
  }
  const updateMetadata = (sheet: SheetSummary) => {
    const session = sessions.get(sheet.id)
    if (session?.load.state === 'ready' || session?.load.state === 'capacity-ready' ) session.load = { ...session.load, sheet }
    publish({ sheets: state.sheets.map(item => item.id === sheet.id ? sheet : item) })
  }
  // Reconcile only metadata for this operation: never replace retained cell sessions.
  const reconcileTarget = async (id: string) => {
    const { sheets } = await listSheets()
    return sheets.find(sheet => sheet.id === id)
  }
  const uncertainRenames = new Set<string>()
  // An { error } result means nothing was made; a throw means we can't tell, so reconcile.
  const create = async (send: () => Promise<{ sheet: SheetSummary } | { error: { message: string } }>) => {
    if (!alive || state.state !== 'ready' || state.creating || state.mutating || state.needsReconcile) return
    const generationAtStart = generation
    publish({ creating: true, createError: '' })
    try {
      const result = await send()
      if (!alive || generationAtStart !== generation) return
      if ('error' in result) { publish({ creating: false, createError: result.error.message }); return }
      const { sheet } = result
      const sheets = [...state.sheets.filter(item => item.id !== sheet.id), sheet].sort((a, b) => a.order - b.order)
      publish({ sheets, activeId: sheet.id, isChoosing: false, creating: false })
      ensureSession(sheet.id)
    } catch {
      if (!alive || generationAtStart !== generation) return
      publish({ creating: false, needsReconcile: true,
        createError: 'Could not confirm worksheet creation. Check the reloaded tabs before trying again.' })
      await reconcile()
    }
  }

  // Live edits: one project subscription. An event only says which sheet changed,
  // so a loaded session refetches it. One run per sheet; an event mid-run reruns once.
  const rerun = new Map<string, boolean>()

  const syncRemote = async (id: string) => {
    if (rerun.has(id)) {
      rerun.set(id, true)
      return
    }
    try {
      do {
        rerun.set(id, false)

        const session = sessions.get(id)
        if (session?.table && !state.deletionErrors[id]) { await session.table.remote(); continue }
        if (!session?.cells || state.deletionErrors[id]) break

        const cells = session.cells
        const seen = await cells.prepareRemote()
        const response = await getSheet(id)

        if (!alive || sessions.get(id) !== session) break

        cells.remote(seen, cellsToSnapshots(response.cells))
        updateSyncTimes(session, response)
      } while (rerun.get(id))
    } catch {
      // A missed update; the next event, resubscription or reload catches up.
    } finally {
      rerun.delete(id)
    }
  }

  let subscription: { unsubscribe: () => Promise<void> } | null = null
  let renewTimer: ReturnType<typeof setTimeout> | undefined

  const unlisten = () => {
    clearTimeout(renewTimer)
    subscription?.unsubscribe().catch(() => {})
    subscription = null
  }

  const listen = async () => {
    const generationAtStart = generation
    try {
      const next = await subscribeSheetEvents(
        event => void syncRemote(event.sheetId),
        () => void relisten()
      )

      // Closed meanwhile, or another resubscribe already won.
      if (!alive || generationAtStart !== generation || subscription) {
        next.unsubscribe().catch(() => {})
        return
      }

      subscription = next

      // Renew a minute before the token expires.
      renewTimer = setTimeout(
        () => void relisten(),
        Math.max(next.expiresAt * 1000 - Date.now() - 60_000, 10_000)
      )
    } catch {
      if (alive && generationAtStart === generation) {
        renewTimer = setTimeout(() => void relisten(), 30_000)
      }
    }
  }

  // Events may have been missed while unsubscribed, so refetch every loaded sheet.
  const relisten = async () => {
    unlisten()
    await listen()

    for (const id of sessions.keys()) {
      void syncRemote(id)
    }
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    getSession: (id: string | null) => id ? sessions.get(id) ?? null : null,
    getSessions: () => [...sessions.values()],
    createBlank: () => create(() => createSheet({ type: 'blank' })),
    createSprint: (sprintId: number) =>
      create(() => createSheet({ type: 'sprint_capacity', config: { sprintId } })),
    // the backend searches Jira before it makes the sheet, so this can take a moment
    createFromJira: () => create(() => createSheet({ type: 'from_jira' })),

    start() {
      if (!alive) {
        alive = true
        void list()
        void listen()
      }
    },
    retryList: list,
    retryLoad(id: string) {
      const session = sessions.get(id)
      if (session?.load.state === 'error' && !state.deletionErrors[id]) void load(session)
    },
    select(id: string) {
      if (!alive || state.creating || state.mutating || !state.sheets.some(sheet => sheet.id === id)) return
      publish({ activeId: id, isChoosing: false })
      ensureSession(id)
    },
    selectCell(id: string, selection: CellPosition) {
      const session = sessions.get(id)
      if (!session || (session.selection?.rowIdx === selection.rowIdx && session.selection.colIdx === selection.colIdx)) return
      session.selection = selection
      publish()
    },
    openChooser() { if (state.state === 'ready' && !state.creating && !state.mutating) publish({ isChoosing: true, createError: state.needsReconcile ? state.createError : '' }) },
    closeChooser() { if (state.activeId && !state.creating && !state.mutating) publish({ isChoosing: false }) },
    reconcile,
    // parse problems are shown straight away and nothing is sent
    async importCsvFile(file: File) {
      const parsed = csvToImport(file.name, await file.text())
      if ('error' in parsed) { if (!state.creating) publish({ createError: parsed.error }); return }
      await create(() => importCsv(parsed))
    },
    async rename(id: string, input: string): Promise<RenameFailure | null> {
      if (!alive || state.mutating || state.creating || state.deletionErrors[id]) return { kind: 'error', message: 'Finish the current worksheet operation first.' }
      const name = input.trim()
      if (!name) return null
      if ([...name].length > 255) return { kind: 'error', message: 'Use no more than 255 characters.' }
      const generationAtStart = generation
      publish({ mutating: true })
      try {
        if (uncertainRenames.has(id)) {
          const current = await reconcileTarget(id)
          if (!alive || generation !== generationAtStart) return null
          uncertainRenames.delete(id)
          if (!current) return { kind: 'error', message: 'Sheet no longer exists. Reload the workbook.' }
          updateMetadata(current)
        }
        if (state.sheets.find(sheet => sheet.id === id)?.name === name) return null
        uncertainRenames.add(id)
        const response = await renameSheet({ sheetId: id, name })
        if (!alive || generation !== generationAtStart) return null
        uncertainRenames.delete(id)
        if ('error' in response) return { kind: response.error.code === 'NAME_CONFLICT' ? 'conflict' : 'error', message: response.error.message }
        if (response.sheet.id !== id) throw new Error('Unexpected worksheet response.')
        updateMetadata(response.sheet)
        return null
      } catch {
        if (!alive || generation !== generationAtStart) return null
        uncertainRenames.add(id)
        try {
          const current = await reconcileTarget(id)
          if (!alive || generation !== generationAtStart) return null
          uncertainRenames.delete(id)
          if (current) {
            updateMetadata(current)
            if (current.name === name) return null
          }
        } catch { /* Keep the reconciliation requirement before another mutation. */ }
        return { kind: 'error', message: 'Could not confirm the rename. Your entry is retained; press Enter to check and retry.' }
      } finally {
        if (alive && generation === generationAtStart) publish({ mutating: false })
      }
    },
    async delete(id: string): Promise<boolean> {
      if (!alive || state.mutating || state.creating || !state.sheets.some(sheet => sheet.id === id)) return false
      const generationAtStart = generation
      const session = sessions.get(id)
      const previouslyBlocked = Boolean(state.deletionErrors[id])
      publish({ mutating: true })
      session?.cells?.suspend(true)
      session?.query?.cancelPending()
      session?.sync?.cancelPending()
      try {
        try { await (session?.queue ?? session?.table)?.whenSaved() } catch {
          if (alive && generation === generationAtStart) {
            session?.cells?.suspend(false)
            return false
          }
          return false
        }
        if (!alive || generation !== generationAtStart) return false
        publish({ deletionErrors: { ...state.deletionErrors, [id]: 'Deletion is pending. This worksheet is read-only.' } })
        // Retry always checks whether the earlier request already removed the parent.
        if (previouslyBlocked) {
          const current = await reconcileTarget(id)
          if (!alive || generation !== generationAtStart) return false
          if (!current) { remove(id); return true }
        }
        const response = await deleteSheet(id)
        if (!alive || generation !== generationAtStart) return false
        if ('error' in response) {
          if (response.error.code === 'NOT_FOUND') {
            const current = await reconcileTarget(id)
            if (!alive || generation !== generationAtStart) return false
            if (!current) { remove(id); return true }
          }
          publish({ deletionErrors: { ...state.deletionErrors, [id]: response.error.message } })
          return false
        }
        if (response.deletedSheetId !== id) throw new Error('Unexpected worksheet response.')
        remove(id)
        return true
      } catch {
        if (!alive || generation !== generationAtStart) return false
        try {
          const current = await reconcileTarget(id)
          if (!alive || generation !== generationAtStart) return false
          if (!current) { remove(id); return true }
        } catch { /* An uncertain deletion remains read-only until a successful retry. */ }
        if (alive && generation === generationAtStart) publish({ deletionErrors: { ...state.deletionErrors,
          [id]: 'Could not confirm deletion. Some data may have been removed. Retry deletion to check and finish cleanup.' } })
        return false
      } finally {
        if (alive && generation === generationAtStart) publish({ mutating: false })
      }
    },
    dispose() {
      alive = false
      generation++
      unlisten()
      for (const id of sessions.keys()) disposeSession(id)
      uncertainRenames.clear()
      sessions.clear()
    },
  }
}
export type WorkbookState = ReturnType<typeof createWorkbookState>
