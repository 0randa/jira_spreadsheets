import type { Cell, SheetSummary, GetSheetResponse, RefreshSheetResponse } from '../../../../shared/api'
import { createSheet, getSheet, importCsv, listSheets, markSheetSeen, renameSheet, deleteSheet, deleteRows, deleteColumns, insertRows, insertColumns } from '@/api/sheets'
import { csvToImport } from '@/features/import-export/csvImport'
import { saveCells } from '@/api/cells'
import { errorMessage } from '@/utils'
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

// ---- types ----

/**
 * Where one worksheet's load is up to.
 * From Jira sheets use 'ready' with an empty grid; their rows live in session.table
 */
export type SheetLoad =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; grid: string[][]; cells: Cell[]; sheet: SheetSummary }
  | { state: 'capacity-ready'; template: GetSheetResponse; sheet: SheetSummary }

/**
 * Everything one open worksheet owns. It outlives the mounted grid, so
 * switching tabs never drops pending saves, queries or refreshes
 */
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
  // a row or column insert or delete is running; the grid stays read-only until it's done
  changingLines: boolean
  // why the last row or column insert or delete failed, '' when it didn't
  lineError: string
  cleanup: (() => void)[]
}

/** Whether rows or columns are being inserted or deleted. */
export type LineChange = 'insert' | 'delete'

/** Why a rename didn't go through: a name clash, or anything else. */
export type RenameFailure = { kind: 'conflict' | 'error'; message: string }

/** The workbook-wide state the UI reads: the tab list and what's in progress. */
type Workspace = {
  // a rename or sheet delete is running
  mutating: boolean
  // sheets a delete failed on, by id; they stay read-only until a retry works
  deletionErrors: Record<string, string>
  state: 'loading' | 'ready' | 'error'
  error: string
  sheets: SheetSummary[]
  activeId: string | null
  isChoosing: boolean
  creating: boolean
  createError: string
  // a create may or may not have happened, so the list must be reloaded first
  needsReconcile: boolean
  // bumps on every publish, so React sees a new snapshot
  revision: number
}

/**
 * Makes the store that owns the workbook for its whole life.
 * a tab switch detaches a grid, never its pending work
 *
 * @returns the store's read and action methods
 */
export function createWorkbookState() {
  // ---- store state ----

  let state: Workspace = {
    mutating: false,
    deletionErrors: {},
    state: 'loading',
    error: '',
    sheets: [],
    activeId: null,
    isChoosing: false,
    creating: false,
    createError: '',
    needsReconcile: false,
    revision: 0,
  }
  const sessions = new Map<string, WorksheetSession>()
  const listeners = new Set<() => void>()
  let alive = false
  // bumped on dispose, so work from a StrictMode mount/unmount/mount counts as stale
  let generation = 0
  let listRequest = 0

  /**
   * Applies a change and tells every listener. Does nothing once disposed.
   *
   * @param patch the fields to change, or nothing to just re-render
   */
  const publish = (patch: Partial<Workspace> = {}) => {
    if (!alive) return
    state = { ...state, ...patch, revision: state.revision + 1 }
    listeners.forEach(listener => listener())
  }

  /**
   * Whether async work may still change the store.
   * false once the store is disposed or restarted since the work began
   *
   * @param generationAtStart the generation when the work started
   * @returns true if it's still safe to apply the result
   */
  const isCurrent = (generationAtStart: number) => alive && generation === generationAtStart

  // ---- sessions ----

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

  /**
   * Sets up a Sprint Capacity session: its own state, save queue and refresh.
   *
   * @param session the session to fill
   * @param response the sheet from getSheet
   * @param sheet the tab's details
   */
  const startCapacitySession = (session: WorksheetSession, response: GetSheetResponse, sheet: SheetSummary) => {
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
  }

  /**
   * Sets up a From Jira session. Its rows live in the table state,
   * so load gets an empty grid
   *
   * @param session the session to fill
   * @param response the sheet from getSheet
   * @param sheet the tab's details
   */
  const startTableSession = (session: WorksheetSession, response: GetSheetResponse, sheet: SheetSummary) => {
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
  }

  /**
   * Sets up a Blank Grid or Import CSV session: cells, save queue, Jira queries and refresh.
   *
   * @param session the session to fill
   * @param response the sheet from getSheet
   * @param sheet the tab's details
   */
  const startGridSession = (session: WorksheetSession, response: GetSheetResponse, sheet: SheetSummary) => {
    const { data, jql, results } = cellsToGrid(response.cells)

    const queue = createSaveQueue(inputs => saveCells(session.id, inputs))
    const cells = createCellState(data, jql, queue, results)
    session.cells = cells
    session.queue = queue
    session.query = createQueryController(cells)
    session.sync = createRefreshController(session.id, cells, times => updateSyncTimes(session, times))
    session.cleanup.push(
      queue.onChange(status => {
        session.saveStatus = status
        publish()
      }),
      session.query.subscribe(publish),
      session.sync.subscribe(publish),
    )

    session.load = {
      state: 'ready',
      grid: data,
      cells: response.cells,
      sheet,
    }
  }

  /**
   * Fetches a sheet and sets up its session for its type.
   * a late answer for a closed, replaced or deleted sheet is dropped
   *
   * @param session the session to fill
   */
  const load = async (session: WorksheetSession) => {
    const generationAtStart = generation
    session.load = { state: 'loading' }
    publish()
    try {
      const response = await getSheet(session.id)
      const isStale = !isCurrent(generationAtStart) || sessions.get(session.id) !== session
      if (isStale || state.deletionErrors[session.id]) return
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

      if (response.sheet.type === 'sprint_capacity') {
        startCapacitySession(session, response, sheet)
      } else if (response.sheet.type === 'from_jira') {
        startTableSession(session, response, sheet)
      } else {
        startGridSession(session, response, sheet)
      }
      publish()
      // a failed mark only means the notice shows again next visit
      if (isFirstVisit) markSheetSeen(session.id).catch(() => {})
    } catch (error) {
      if (!isCurrent(generationAtStart) || sessions.get(session.id) !== session) return
      session.load = { state: 'error', message: errorMessage(error) }
      publish()
    }
  }

  /**
   * Opens a session for a sheet and starts loading it, unless it's already open
   * or blocked by a failed delete.
   *
   * @param id the sheet
   */
  const ensureSession = (id: string) => {
    if (sessions.has(id) || state.deletionErrors[id]) return
    const session: WorksheetSession = {
      id,
      load: { state: 'loading' },
      cells: null,
      queue: null,
      saveStatus: SAVED_STATUS,
      // every sheet opens on A1, like Excel
      selection: { rowIdx: 0, colIdx: 0 },
      query: null,
      sync: null,
      capacity: null,
      table: null,
      visit: null,
      changingLines: false,
      lineError: '',
      cleanup: [],
    }
    sessions.set(id, session)
    void load(session)
  }

  /**
   * Stops everything a session runs and forgets it.
   *
   * @param id the sheet
   */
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

  // ---- sheet list and tabs ----

  /** Loads the tab list and opens the first sheet, or the chooser if there are none. */
  const list = async () => {
    const ticket = ++listRequest
    const generationAtStart = generation
    publish({ state: 'loading', error: '' })
    try {
      const { sheets } = await listSheets()
      // a newer list call wins
      if (!isCurrent(generationAtStart) || ticket !== listRequest) return
      const activeId = sheets[0]?.id ?? null
      publish({ state: 'ready', sheets, activeId, isChoosing: !activeId })
      if (activeId) ensureSession(activeId)
    } catch (error) {
      if (isCurrent(generationAtStart) && ticket === listRequest) {
        publish({ state: 'error', error: errorMessage(error) })
      }
    }
  }

  /**
   * Reloads the tab list after a create we couldn't confirm.
   * creating stays blocked until it works
   */
  const reconcile = async () => {
    if (state.creating) return
    const generationAtStart = generation
    publish({ creating: true, needsReconcile: true })
    try {
      const { sheets } = await listSheets()
      if (!isCurrent(generationAtStart)) return
      const activeId = sheets.some(sheet => sheet.id === state.activeId) ? state.activeId : null
      publish({ sheets, activeId, needsReconcile: false })
    } catch {
      if (isCurrent(generationAtStart)) {
        publish({ createError: 'Could not confirm creation or reload worksheets. Reload the list before trying to create another worksheet.' })
      }
    } finally {
      if (isCurrent(generationAtStart)) publish({ creating: false })
    }
  }

  /**
   * Makes a sheet with the given request and opens it.
   * an { error } result means nothing was made; a throw means we can't tell, so reconcile
   *
   * @param send the create or import call
   */
  const create = async (send: () => Promise<{ sheet: SheetSummary } | { error: { message: string } }>) => {
    if (!alive || state.state !== 'ready' || state.creating || state.mutating || state.needsReconcile) return
    const generationAtStart = generation
    publish({ creating: true, createError: '' })
    try {
      const result = await send()
      if (!isCurrent(generationAtStart)) return
      if ('error' in result) {
        publish({ creating: false, createError: result.error.message })
        return
      }
      const { sheet } = result
      const otherSheets = state.sheets.filter(item => item.id !== sheet.id)
      const sheets = [...otherSheets, sheet].sort((a, b) => a.order - b.order)
      publish({ sheets, activeId: sheet.id, isChoosing: false, creating: false })
      ensureSession(sheet.id)
    } catch {
      if (!isCurrent(generationAtStart)) return
      publish({ creating: false, needsReconcile: true,
        createError: 'Could not confirm worksheet creation. Check the reloaded tabs before trying again.' })
      await reconcile()
    } finally {
      syncTabsIfStale()
    }
  }

  /**
   * Drops a deleted sheet's tab and session, and picks the tab to show next.
   *
   * @param id the deleted sheet
   */
  const remove = (id: string) => {
    const index = state.sheets.findIndex(sheet => sheet.id === id)
    const sheets = state.sheets.filter(sheet => sheet.id !== id)
    const wasActive = state.activeId === id

    // the deleted tab's right neighbour takes its place, else its left one
    let nextActiveId = state.activeId
    if (wasActive) {
      const neighbour = sheets[index] ?? sheets[index - 1]
      nextActiveId = neighbour?.id ?? null
    }

    const deletionErrors = { ...state.deletionErrors }
    delete deletionErrors[id]
    disposeSession(id)
    publish({
      sheets,
      activeId: nextActiveId,
      deletionErrors,
      isChoosing: !nextActiveId || (!wasActive && state.isChoosing),
    })
    if (nextActiveId) ensureSession(nextActiveId)
  }

  /**
   * Puts a sheet's new name and details into its tab and its open session.
   *
   * @param sheet the sheet as the backend now has it
   */
  const updateMetadata = (sheet: SheetSummary) => {
    const session = sessions.get(sheet.id)
    if (session?.load.state === 'ready' || session?.load.state === 'capacity-ready') {
      session.load = { ...session.load, sheet }
    }
    publish({ sheets: state.sheets.map(item => item.id === sheet.id ? sheet : item) })
  }

  /**
   * Looks up a sheet in a fresh tab list. Only the metadata is reconciled;
   * open cell sessions are never replaced
   *
   * @param id the sheet
   * @returns the sheet, or undefined if it no longer exists
   * @throws if the list can't be loaded
   */
  const reconcileTarget = async (id: string) => {
    const { sheets } = await listSheets()
    return sheets.find(sheet => sheet.id === id)
  }

  /**
   * Checks the tab list and drops the sheet's tab if the backend no longer has it.
   * used when a delete may already have happened without us hearing back
   *
   * @param id the sheet
   * @param generationAtStart the generation when the delete started
   * @returns true if the sheet was gone and is now removed, false if the store
   * was disposed meanwhile, or null if the sheet is still there
   * @throws if the list can't be loaded
   */
  const finishIfGone = async (id: string, generationAtStart: number): Promise<boolean | null> => {
    const current = await reconcileTarget(id)
    if (!isCurrent(generationAtStart)) return false
    if (current) return null
    remove(id)
    return true
  }

  // renames that failed without an answer; the next try checks the list first
  const uncertainRenames = new Set<string>()

  /**
   * Checks a sheet against the tab list after a rename that may have happened.
   * a sheet that's still there gets its name and details updated
   *
   * @param id the sheet
   * @param generationAtStart the generation when the rename started
   * @returns the sheet as the backend has it, 'missing' if it no longer exists,
   * or 'stale' if the store was disposed meanwhile and nothing was changed
   * @throws if the list can't be loaded
   */
  const reconcileRename = async (id: string, generationAtStart: number): Promise<SheetSummary | 'missing' | 'stale'> => {
    const current = await reconcileTarget(id)
    if (!isCurrent(generationAtStart)) return 'stale'
    uncertainRenames.delete(id)
    if (!current) return 'missing'
    updateMetadata(current)
    return current
  }

  // ---- live updates ----
  // one project subscription. An event only says which sheet changed, so a
  // loaded session refetches it. One run per sheet; an event mid-run reruns once.
  // a tabs_changed event reloads the tab list instead

  // set when another user's tab change arrives while our own create, rename or
  // delete runs; that one syncs the tabs when it finishes, so the two can't mix
  let tabsStale = false
  let tabsRequest = 0

  /**
   * Reloads the tab list after another user created, renamed or deleted a tab.
   * gone tabs are removed, renamed ones get their new name, and new ones are
   * added without opening them. A failed reload is a missed update; the next
   * event, resubscription or reload catches up
   */
  const syncTabs = async () => {
    if (state.state !== 'ready') return
    if (state.creating || state.mutating) {
      tabsStale = true
      return
    }
    tabsStale = false
    const ticket = ++tabsRequest
    const generationAtStart = generation

    let latest: SheetSummary[]
    try {
      latest = (await listSheets()).sheets
    } catch {
      return
    }
    // a newer sync wins; if our own change started meanwhile, sync after it
    if (!isCurrent(generationAtStart) || ticket !== tabsRequest) return
    if (state.creating || state.mutating) {
      tabsStale = true
      return
    }

    const latestById = new Map(latest.map(sheet => [sheet.id, sheet]))
    const knownIds = new Set(state.sheets.map(sheet => sheet.id))
    for (const known of state.sheets) {
      const current = latestById.get(known.id)
      if (!current) remove(known.id)
      else if (current.name !== known.name) updateMetadata(current)
    }
    const added = latest.filter(sheet => !knownIds.has(sheet.id))
    if (added.length > 0) {
      publish({ sheets: [...state.sheets, ...added].sort((a, b) => a.order - b.order) })
    }
  }

  /** Runs the tab sync that waited for our own create, rename or delete. */
  const syncTabsIfStale = () => {
    if (tabsStale) void syncTabs()
  }

  const rerun = new Map<string, boolean>()

  /**
   * Refetches one loaded sheet once and shows the other viewers' changes.
   * cells and capacity inputs edited here since the refetch began are left alone
   *
   * @param id the sheet to refetch
   * @returns false when there was nothing to refetch or the sheet changed meanwhile, so the caller stops
   * @throws if the refetch fails
   */
  const refetchOnce = async (id: string): Promise<boolean> => {
    const session = sessions.get(id)
    if (!session || state.deletionErrors[id]) return false

    if (session.table) {
      await session.table.remote()
      return true
    } else if (session.capacity) {
      const capacity = session.capacity
      // our own edits land first, so the refetch includes them
      await capacity.queue.whenSaved()
      const response = await getSheet(id)
      if (!alive || sessions.get(id) !== session) return false

      // keeps unsaved inputs, and does nothing if the rows didn't change
      capacity.applyServer(response)
      updateSyncTimes(session, response)
      return true
    } else if (session.cells) {
      const cells = session.cells
      const seen = await cells.prepareRemote()
      const response = await getSheet(id)
      if (!alive || sessions.get(id) !== session) return false

      cells.remote(seen, cellsToSnapshots(response.cells))
      // formatting is read from load.cells, so it moves when someone deletes lines
      if (session.load.state === 'ready') session.load = { ...session.load, cells: response.cells }
      updateSyncTimes(session, response)
      return true
    }
    return false
  }

  /**
   * Refetches a loaded sheet after a Realtime event.
   * an event that arrives mid-run makes it run once more, not once each
   *
   * @param id the sheet the event was about
   */
  const syncRemote = async (id: string) => {
    if (rerun.has(id)) {
      rerun.set(id, true)
      return
    }
    try {
      while (true) {
        rerun.set(id, false)
        const shouldContinue = await refetchOnce(id)
        if (!shouldContinue || !rerun.get(id)) break
      }
    } catch {
      // A missed update; the next event, resubscription or reload catches up.
    } finally {
      rerun.delete(id)
    }
  }

  let subscription: { unsubscribe: () => Promise<void> } | null = null
  let renewTimer: ReturnType<typeof setTimeout> | undefined

  /** Stops the Realtime subscription and its renew timer. */
  const unlisten = () => {
    clearTimeout(renewTimer)
    subscription?.unsubscribe().catch(() => {})
    subscription = null
  }

  /** Subscribes to the project's sheet events, and renews before the token runs out. */
  const listen = async () => {
    const generationAtStart = generation
    try {
      const next = await subscribeSheetEvents(
        event => {
          if (event.type === 'tabs_changed') void syncTabs()
          else void syncRemote(event.sheetId)
        },
        () => void relisten()
      )

      // Closed meanwhile, or another resubscribe already won.
      if (!isCurrent(generationAtStart) || subscription) {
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
      if (isCurrent(generationAtStart)) {
        renewTimer = setTimeout(() => void relisten(), 30_000)
      }
    }
  }

  /** Resubscribes, then refetches the tabs and every loaded sheet, since events may have been missed. */
  const relisten = async () => {
    unlisten()
    await listen()

    void syncTabs()
    for (const id of sessions.keys()) {
      void syncRemote(id)
    }
  }

  // ---- the store's API ----

  return {
    /** The current workspace, for useSyncExternalStore. */
    getSnapshot: () => state,

    /**
     * Calls the listener after every change.
     *
     * @param listener called with no arguments
     * @returns a function that stops it
     */
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },

    /** The open session for a sheet, or null. */
    getSession: (id: string | null) => id ? sessions.get(id) ?? null : null,

    /** Every open session, e.g. to show other tabs' errors. */
    getSessions: () => [...sessions.values()],

    /** Makes and opens a Blank Grid sheet. */
    createBlank: () => create(() => createSheet({ type: 'blank' })),

    /** Makes and opens a Sprint Capacity sheet for a sprint, keeping its name to show on the sheet. */
    createSprint: (sprintId: number, sprintName: string) =>
      create(() => createSheet({ type: 'sprint_capacity', config: { sprintId, sprintName } })),

    /**
     * Makes and opens a From Jira sheet.
     * the backend searches Jira before it makes the sheet, so this can take a moment
     */
    createFromJira: () => create(() => createSheet({ type: 'from_jira' })),

    /** Loads the tab list and starts live updates. Safe to call twice. */
    start() {
      if (!alive) {
        alive = true
        void list()
        void listen()
      }
    },

    /** Loads the tab list again after it failed. */
    retryList: list,

    /**
     * Inserts or deletes rows or columns on a Blank Grid or Import CSV sheet and shows the result.
     * our pending saves go first, so they land before the cells move.
     * on an error the sheet is reloaded, not retried, since some lines may have moved
     *
     * @param id the sheet
     * @param change 'insert' or 'delete'
     * @param axis 'row' or 'col'
     * @param start where to insert, or the first row or column to delete, 0-based
     * @param count how many to insert or delete
     */
    async changeLines(id: string, change: LineChange, axis: 'row' | 'col', start: number, count: number) {
      const session = sessions.get(id)
      if (!alive || !session?.cells || session.changingLines || state.deletionErrors[id]) return
      const cells = session.cells
      const lines = axis === 'row' ? 'rows' : 'columns'
      session.changingLines = true
      session.lineError = ''
      publish()

      try {
        // an unsaved or rejected cell would move away from its error, so it comes first
        try {
          await session.queue?.whenSaved()
        } catch {
          session.lineError = `Save or fix your changes before you ${change} ${lines}.`
          return
        }
        // their cells are about to move, so a late answer would land on the wrong row
        session.query?.cancelPending()
        session.sync?.cancelPending()
        const seen = await cells.prepareRemote()
        let response
        if (change === 'insert' && axis === 'row') response = await insertRows(id, start, count)
        else if (change === 'insert') response = await insertColumns(id, start, count)
        else if (axis === 'row') response = await deleteRows(id, start, count)
        else response = await deleteColumns(id, start, count)
        if (!alive || sessions.get(id) !== session) return

        cells.remote(seen, cellsToSnapshots(response.cells))
        if (session.load.state === 'ready') session.load = { ...session.load, cells: response.cells }
      } catch {
        if (!alive || sessions.get(id) !== session) return
        session.lineError = `Couldn't ${change} the ${lines}. The sheet was reloaded.`
        void syncRemote(id)
      } finally {
        session.changingLines = false
        publish()
      }
    },

    /**
     * Loads a sheet again after its load failed.
     *
     * @param id the sheet
     */
    retryLoad(id: string) {
      const session = sessions.get(id)
      if (session?.load.state === 'error' && !state.deletionErrors[id]) void load(session)
    },

    /**
     * Switches to a sheet's tab and opens it.
     * blocked while a create, rename or delete runs
     *
     * @param id the sheet
     */
    select(id: string) {
      const isBusy = state.creating || state.mutating
      if (!alive || isBusy || !state.sheets.some(sheet => sheet.id === id)) return
      publish({ activeId: id, isChoosing: false })
      ensureSession(id)
    },

    /**
     * Remembers the selected cell for a sheet. Only publishes when it changed.
     *
     * @param id the sheet
     * @param selection the selected cell
     */
    selectCell(id: string, selection: CellPosition) {
      const session = sessions.get(id)
      if (!session) return
      const isSameCell = session.selection?.rowIdx === selection.rowIdx && session.selection.colIdx === selection.colIdx
      if (isSameCell) return
      session.selection = selection
      publish()
    },

    /** Shows the new-worksheet chooser. */
    openChooser() {
      if (state.state !== 'ready' || state.creating || state.mutating) return
      // a create we couldn't confirm keeps its message until the list is reloaded
      const createError = state.needsReconcile ? state.createError : ''
      publish({ isChoosing: true, createError })
    },

    /** Hides the chooser, if there's a sheet to go back to. */
    closeChooser() {
      if (!state.activeId || state.creating || state.mutating) return
      publish({ isChoosing: false })
    },

    reconcile,

    /**
     * Imports a CSV file as a new sheet.
     * parse problems are shown straight away and nothing is sent
     *
     * @param file the chosen .csv file
     */
    async importCsvFile(file: File) {
      const parsed = csvToImport(file.name, await file.text())
      if ('error' in parsed) {
        if (!state.creating) publish({ createError: parsed.error })
        return
      }
      await create(() => importCsv(parsed))
    },

    /**
     * Renames a sheet. A rename that got no answer is checked against the
     * tab list before it's tried again
     *
     * @param id the sheet
     * @param input the name as typed
     * @returns null when done or nothing to do, or why it failed
     */
    async rename(id: string, input: string): Promise<RenameFailure | null> {
      const isBusy = !alive || state.mutating || state.creating || Boolean(state.deletionErrors[id])
      if (isBusy) return { kind: 'error', message: 'Finish the current worksheet operation first.' }
      const name = input.trim()
      if (!name) return null
      if ([...name].length > 255) return { kind: 'error', message: 'Use no more than 255 characters.' }

      const generationAtStart = generation
      publish({ mutating: true })
      try {
        // the last try got no answer, so check whether it already happened
        if (uncertainRenames.has(id)) {
          const checked = await reconcileRename(id, generationAtStart)
          const isStale = checked === 'stale'
          const isMissing = checked === 'missing'
          if (isStale) return null
          if (isMissing) return { kind: 'error', message: 'Sheet no longer exists. Reload the workbook.' }
        }
        if (state.sheets.find(sheet => sheet.id === id)?.name === name) return null

        uncertainRenames.add(id)
        const response = await renameSheet({ sheetId: id, name })
        if (!isCurrent(generationAtStart)) return null
        uncertainRenames.delete(id)
        if ('error' in response) {
          const kind = response.error.code === 'NAME_CONFLICT' ? 'conflict' : 'error'
          return { kind, message: response.error.message }
        }
        if (response.sheet.id !== id) throw new Error('Unexpected worksheet response.')
        updateMetadata(response.sheet)
        return null
      } catch {
        if (!isCurrent(generationAtStart)) return null
        uncertainRenames.add(id)
        try {
          // the rename may have gone through after all
          const checked = await reconcileRename(id, generationAtStart)
          if (checked === 'stale') return null
          if (checked !== 'missing' && checked.name === name) return null
        } catch { /* Keep the reconciliation requirement before another mutation. */ }
        return { kind: 'error', message: 'Could not confirm the rename. Your entry is retained; press Enter to check and retry.' }
      } finally {
        if (isCurrent(generationAtStart)) publish({ mutating: false })
        syncTabsIfStale()
      }
    },

    /**
     * Deletes a sheet after its pending saves land.
     * while it runs, and after a failure, the sheet is read-only
     *
     * @param id the sheet
     * @returns true if the sheet is gone
     */
    async delete(id: string): Promise<boolean> {
      const isBusy = state.mutating || state.creating
      if (!alive || isBusy || !state.sheets.some(sheet => sheet.id === id)) return false
      const generationAtStart = generation
      const session = sessions.get(id)
      const previouslyBlocked = Boolean(state.deletionErrors[id])
      publish({ mutating: true })
      session?.cells?.suspend(true)
      session?.query?.cancelPending()
      session?.sync?.cancelPending()
      try {
        // our pending saves land first; a failed one stops the delete
        let isSaved = true
        try {
          await (session?.queue ?? session?.table)?.whenSaved()
        } catch {
          isSaved = false
        }
        if (!isSaved) {
          // the sheet stays, so make it editable again
          if (isCurrent(generationAtStart)) session?.cells?.suspend(false)
          return false
        }
        if (!isCurrent(generationAtStart)) return false
        publish({ deletionErrors: { ...state.deletionErrors, [id]: 'Deletion is pending. This worksheet is read-only.' } })

        // a retry first checks whether the earlier request already removed the sheet
        if (previouslyBlocked) {
          const result = await finishIfGone(id, generationAtStart)
          if (result !== null) return result
        }

        const response = await deleteSheet(id)
        if (!isCurrent(generationAtStart)) return false
        if ('error' in response) {
          if (response.error.code === 'NOT_FOUND') {
            const result = await finishIfGone(id, generationAtStart)
            if (result !== null) return result
          }
          publish({ deletionErrors: { ...state.deletionErrors, [id]: response.error.message } })
          return false
        }
        if (response.deletedSheetId !== id) throw new Error('Unexpected worksheet response.')
        remove(id)
        return true
      } catch {
        if (!isCurrent(generationAtStart)) return false
        try {
          const result = await finishIfGone(id, generationAtStart)
          if (result !== null) return result
        } catch { /* An uncertain deletion remains read-only until a successful retry. */ }
        if (isCurrent(generationAtStart)) {
          const message = 'Could not confirm deletion. Some data may have been removed. Retry deletion to check and finish cleanup.'
          publish({ deletionErrors: { ...state.deletionErrors, [id]: message } })
        }
        return false
      } finally {
        if (isCurrent(generationAtStart)) publish({ mutating: false })
        syncTabsIfStale()
      }
    },

    /** Stops everything: live updates, every session, and any late async work. */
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

/** The workbook store's type, for components that take it as a prop. */
export type WorkbookState = ReturnType<typeof createWorkbookState>
