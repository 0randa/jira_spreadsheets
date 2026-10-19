# Frontend guide

The frontend is a React 18 + TypeScript application built with Vite and embedded in Jira through Forge Custom UI. It currently displays one project sheet: a fixed 200 × 26 Handsontable grid, a toolbar, and a Basic/raw JQL filter popup. Atlaskit supplies controls such as buttons, selects, and the sum popup.

The application loads saved cells, saves user edits, inserts Jira issue counts into selected cells, and refreshes saved queries automatically after loading or when Refresh is clicked. Multiple sheet tabs, spreadsheet calculations, and import/export are not implemented.

This guide describes the code in this branch. Backend details are in [BACKEND.md](BACKEND.md); environment installation and deployment ownership are in [README.md](README.md#3-forge-workflow).

## 1. Finding the code

- **UI**: a React component that renders something.
- **HOOK**: React state and request lifecycle logic.
- **LOGIC**: ordinary TypeScript transformations or operations.
- **API**: frontend wrappers around Forge backend calls.
- **TYPES**: TypeScript data definitions; no runtime behaviour.
- **STYLE**: component layout and appearance.

Paths below are relative to `frontend/`:

```text
src/
├── main.tsx                         # STARTUP: mounts App in React StrictMode
├── app/
│   ├── App.tsx                      # UI: error boundary and single-sheet screen
│   └── ErrorBoundary.tsx            # UI: fallback for unexpected rendering errors
├── api/
│   ├── bridge.ts                    # API: lazy Forge Bridge loading
│   ├── host.ts                      # API: ping and project context helpers
│   ├── sheets.ts                    # API: getSheet
│   ├── cells.ts                     # API: saveCells
│   ├── queries.ts                   # API: runQuery
│   ├── filters.ts                   # API: getFilterOptions
│   └── sync.ts                      # API: refreshSheet
├── features/
│   ├── workbook/
│   │   ├── WorkbookShell.tsx         # UI: connects sheet, selection, query, and refresh
│   │   ├── WorkbookShell.module.css # STYLE: screen and status-message layout
│   │   └── SheetStatus.tsx           # UI: loading/errors, refresh message, retry buttons
│   ├── grid/
│   │   ├── SpreadsheetGrid.tsx       # UI: Handsontable wrapper and typed write interface
│   │   ├── SpreadsheetGrid.css       # STYLE: selected-cell highlight
│   │   ├── useSheet.ts               # HOOK: loads the sheet and owns its save queue
│   │   ├── useSheetSync.ts           # HOOK: initial/manual refresh and request feedback
│   │   ├── grid.ts                   # LOGIC: grid/edit conversion and cell references
│   │   ├── saveQueue.ts              # LOGIC: ordered saves, batching, and retries
│   │   └── types.ts                  # TYPES: shared re-exports, grid handle, dimensions
│   ├── toolbar/
│   │   ├── SpreadsheetToolbar.tsx    # UI: controls, query slot, and Refresh callback
│   │   └── SpreadsheetToolbar.module.css
│   └── jira-query/
│       ├── CellQueryDialog.tsx       # UI: Filter trigger, popup dismissal, Save/Cancel
│       ├── QueryBuilder.tsx          # UI: Basic/JQL tabs and disabled Saved filters
│       ├── BasicFilter.tsx           # UI: field list and add/remove/clear actions
│       ├── FilterOptions.tsx         # UI: field search, options, loading/errors
│       ├── FilterIcon.tsx            # UI: existing inline SVG glyphs
│       ├── JqlEditor.tsx             # UI: raw text and Run query action/status
│       ├── QueryBuilder.module.css   # STYLE: shared filter components
│       ├── useCellQuery.ts           # HOOK: Basic/raw query execution and cell targeting
│       ├── useFilterOptions.ts       # HOOK: option lookup, debounce, cache, retry
│       ├── fields.ts                 # LOGIC: supported fields and pinned choices
│       ├── jql.ts                    # LOGIC: Basic selections → JQL string
│       └── types.ts                  # TYPES: filter state and component contracts
├── styles/
│   └── global.css                   # STYLE: existing root typography and colours
└── assets/                          # Existing copy/paste/font-colour/sum PNGs

test/
├── grid.test.ts                     # Cell conversion, change sources, refresh references
├── saveQueue.test.ts                # Ordering, merging, retry, rejection handling
├── filter.test.ts                   # Basic filter → JQL generation
└── sheetHooks.test.ts               # Query targeting and refresh/load/save lifecycles
```

`index.html`, the Vite/TypeScript/ESLint configuration, `package.json`, and `public/` remain in the frontend root. The generated build is `frontend/dist/`.

Root `src/` is the Forge backend. Root [shared/api.ts](shared/api.ts) defines request/response types used by both frontend and backend; frontend files import these with `import type`. Root `vitest.config.ts` configures the test runner.

## 2. Components and state ownership

```text
main.tsx
└── App
    └── ErrorBoundary
        └── WorkbookShell
            ├── SpreadsheetToolbar
            │   └── CellQueryDialog
            │       └── QueryBuilder
            │           ├── BasicFilter → FilterOptions
            │           └── JqlEditor
            ├── SheetStatus
            └── SpreadsheetGrid (only after loading succeeds)
```

“WorkbookShell” means the component assembling the spreadsheet screen. There is no workbook library, tab bar, or multi-sheet session provider in this implementation.

| Owner | State/responsibility |
|---|---|
| `WorkbookShell` | Instantiates `useSheet` once; holds selected-cell state/ref and the grid handle |
| `useSheet` | Load state, retry attempt, save errors, the save queue, query-definition map |
| `useCellQuery` | Basic filter selections, Basic request status, stale-request counter; executes both query modes |
| `useSheetSync` | Refresh request state and automatic refresh for each loaded grid |
| `CellQueryDialog` | Popup visibility and outside-click/Escape listeners |
| `QueryBuilder` / `BasicFilter` | Active tab and open field pane |
| `FilterOptions` / `useFilterOptions` | Search text, fetched options, cache and lookup failures |
| `JqlEditor` | Raw text, raw-query pending state, and raw-query errors |
| `SpreadsheetToolbar` | Sum popup visibility; other actions come through props |
| `SpreadsheetGrid` | Handsontable instance and translation of grid events into callbacks |

The grid receives one array built when loading succeeds. Handsontable mutates this array in place. Ordinary React rerenders retain the same array; constructing a fresh blank array during rendering would discard edits.

Only the grid wrapper accesses the Handsontable instance. Its `SpreadsheetGridHandle` exposes `isReady()` and `writeCell(position, value, source)`. Query/refresh hooks use this interface instead of reaching into the grid library.

## 3. Loading and editing

```text
useSheet → api/sheets → invoke('getSheet') → backend
         ← { sheet: { id, name }, cells }
         → cellsToGrid → stable grid array → SpreadsheetGrid
```

The backend derives the project from Forge context and loads or creates its first sheet. `cellsToGrid` fills a 200 × 26 array. Manual and formula cells display their stored text; JQL cells initially display `JQL: <query>`. Query definitions are also collected in a map. That map is bookkeeping, not a read-only enforcement mechanism.

`useSheet` ignores obsolete load responses, including the extra effect setup/cleanup in development StrictMode. Loading failures show Retry. The grid is not mounted until loading succeeds.

```text
User edit → Handsontable afterChange
          → changesToInputs → enqueue → saveQueue
          → api/cells → invoke('saveCells', { sheetId, cells })
```

Only `edit`, `CopyPaste.paste`, `CopyPaste.cut`, `Autofill.fill`, `UndoRedo.undo`, and `UndoRedo.redo` are saved through this event path. Unchanged values are skipped. Blank values become `kind: 'empty'`; other values become manual strings. Editing a JQL cell replaces it with manual text (or clears it).

Programmatic `jql-result` and `refresh` writes are ignored by this conversion, so displayed counts do not overwrite query definitions. A paste arrives as one change batch.

The save queue sends the first edit immediately and allows one request at a time. Pending changes are merged by cell position; the latest pending edit wins. After a successful request, the next batch is sent.

A whole-request failure retains the affected edits, preserving newer pending values. It waits for another edit or Retry before sending again. A per-cell backend rejection retains an error but does not requeue the rejected value; the user must correct that cell. Retry cannot repair invalid data. Errors remain until the failed cells save successfully. Edits stay visible on save failure; there is no rollback or Saved indicator.

## 4. Basic filters and raw JQL

The Filter button opens `CellQueryDialog`. Basic offers Parent, Assignee, Status, Work type, and Labels, with Priority, Reporter, Components, and Fix versions under Add field.

Option lists come from `getFilterOptions`. Parent, Assignee, and Reporter use remote searches with a 250 ms delay for nonempty uncached queries. Other fields load a list and filter it in the browser. Stale replies are ignored. The cache belongs to a mounted field component: switching fields remounts it and discards its cache.

`jql.ts` quotes ordinary values, escapes quotes/backslashes, groups choices within a field using `IN`, and joins fields with `AND`. Pinned `currentUser()` and `EMPTY` choices are emitted as JQL expressions. An empty Basic selection produces an empty string; the backend scopes all queries to the current project.

The popup footer's **Save** action:

1. Captures the selected destination cell and generates Basic JQL.
2. Calls `runQuery({ metric: 'count', jql })`.
3. Ignores the response if the Basic selections changed or another Basic request superseded it.
4. Displays the returned count with source `jql-result`.
5. Enqueues `{ kind: 'jql', value: { jql, metric: 'count' } }` through the existing save queue.

The displayed result and saved definition are different data. Showing a count does not mean the asynchronous save has finished. The API marks counts as approximate; the UI displays the value without an approximation indicator.

The **JQL** tab contains an independent text editor. **Run query** trims the input, rejects empty text, and executes it against the cell selected when the request starts. It displays the count and saves the definition through the same queue. Its pending/error feedback stays in the editor.

Current interaction details:

- Basic and raw JQL are not converted or synchronised with each other.
- The footer Save still submits Basic selections even while the JQL tab is visible.
- Cancel closes the popup; it does not revert Basic selections already held by the query hook.
- Closing the popup or switching away from raw JQL unmounts its editor and loses the unsaved raw text.
- Opening a query popup does not restore the selected cell's saved query into the controls.
- Changing selection while a query runs does not redirect that request to another cell.
- Saved filters is disabled. Count is the only implemented metric.

## 5. Refresh

After a grid loads, `useSheetSync` requests `refreshSheet`. The same backend operation is available through Refresh in the toolbar. The button is disabled while a refresh is pending.

The backend reruns saved JQL cells and returns results such as `{ cell: 'A1', ok: true, count: 7 }`. `cellReferenceToPosition` converts the address to zero-based coordinates. Successful results display a number; failed results display `#ERROR: <reason>`. Invalid address strings are skipped.

Writes use source `refresh` and do not enter the save queue. Request failure displays “Refresh failed. Please try again.” and logs the underlying error. There is no success banner.

Automatic refresh derives its pending state from the newly loaded array and publishes state when the request completes. Cleanup ignores obsolete automatic responses. Manual refresh uses an in-flight guard to avoid duplicate refresh requests.

Refresh reads definitions already saved on the backend. It does not drain the save queue, periodically poll Jira, merge other users' edits, or implement collaboration conflict handling. A count can change on screen before a query definition has finished saving.

## 6. Backend boundary and styling

| Frontend API file | Resolver | Purpose |
|---|---|---|
| `sheets.ts` | `getSheet` | Load the current project's first sheet |
| `cells.ts` | `saveCells` | Persist changed cells |
| `queries.ts` | `runQuery` | Return a project-scoped issue count |
| `filters.ts` | `getFilterOptions` | Look up filter choices |
| `sync.ts` | `refreshSheet` | Recalculate saved JQL cells |
| `host.ts` | `ping`, `getContext` | Helpers; not used by the current screen |

Only `api/bridge.ts` imports `@forge/bridge`. It imports lazily so bridge initialisation failures are rejected requests that existing UI error handling can display. The frontend does not access Forge SQL directly.

CSS Modules sit beside their owning components; query components share `QueryBuilder.module.css`. `SpreadsheetGrid.css` scopes the selected-cell highlight under the grid wrapper. `global.css` retains the existing active root styling. Toolbar PNGs and filter SVG glyphs remain in use. Host-theme integration and a visual redesign are not part of this refactor.

## 7. Development and verification

Use Node 24 (`nvm use` from the repository root). There are separate root and frontend dependency installations; use `npm run install:all` for a clean setup.

Run these commands from the repository root:

```bash
npm run lint
npm run build
npm test
npm run typecheck:backend
forge lint
```

- `lint` delegates to frontend ESLint.
- `build` delegates to `build:frontend`, then frontend `tsc -b && vite build`.
- `test` runs backend and frontend Vitest suites. `test:backend` excludes `frontend/**`; `test:frontend` selects `frontend/test`.
- `typecheck:backend` checks backend and shared TypeScript.
- `forge lint` requires a working Forge login. It does not replace the frontend checks.

For local development, use separate terminals:

```bash
npm run dev --prefix frontend
```

```bash
forge tunnel
```

Open the installed development app in Jira. Direct `localhost:5173` has no Jira bridge: it can exercise the shell and request-error UI, but cannot load real sheet data.

After the checks pass, deploy this branch to the development environment:

```bash
forge deploy
```

Authentication, network access, and an installation on the Jira site are prerequisites. A successful build or deploy is not evidence that UI behaviour was exercised in Jira. Follow the [README Forge workflow](README.md#3-forge-workflow) for installation and other environments.

The unit tests cover grid conversion, change-source filtering, refresh references, save ordering/retries, and Basic JQL generation. Headless React tests exercise the extracted hooks with fake APIs and grid handles. They do not verify Handsontable rendering, CSS, or actual Forge/Jira integration.

Browser smoke-check checklist:

- Load the sheet and observe automatic query refresh.
- Type, clear, paste, and reload to check persistence.
- Select a cell and verify its highlight and Basic/raw query destinations.
- Change a Basic filter while its request runs; the old result must be ignored.
- Refresh manually; check both successful counts and failed-query messages.
- Exercise load/save retry states.
- Open/close the filter, change tabs/fields, and check toolbar and grid layout.

Record browser and deployment results separately from automated test results.

## 8. Current boundaries

- One fixed-size sheet; no tab management or additional sheet types.
- Copy/paste toolbar buttons, bold, italic, and font colour have no action handlers. Font size logs its selection; the sum popup displays “Content”. Grid clipboard handling remains Handsontable's responsibility.
- Formula cells display text; no formula engine is configured.
- Formatting fields exist in returned cell types, but this UI does not apply or save formatting.
- Query cells are editable, and raw/Basic query settings are not restored from the selected cell.
- No periodic synchronisation, collaboration merge, save-completion indicator, or import/export.
- Pending saves live in memory; leaving or reloading the page can lose unfinished work.
- The build can warn about the large Handsontable-containing bundle. The warning is not suppressed.

When changing behaviour, update its owning section and relevant tests in the same change. Describe implemented behaviour here; keep proposed features in their own specifications.
