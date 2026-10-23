# Frontend guide

Jira Project Spreadsheets is a React + TypeScript application embedded in Jira through Atlassian Forge Custom UI. It uses Handsontable for spreadsheet interactions and Atlaskit for standard UI controls.

This guide covers shared frontend architecture, code ownership and development conventions. Detailed feature behaviour, interaction rules and implementation status belong in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md). Backend implementation is documented in [BACKEND.md](BACKEND.md); setup, commands, Docker, Git and deployment workflows are in [README.md](README.md).

**General rule:**
- Update this guide when shared architecture or development practices change.
- Keep documentation focused on architecture, developer guidance, current status and agreed behaviour.
- This document is not a 'feature log'. Only document crucial design decision and high level system architecture
- Do not record routine code changes, minor UI adjustments, individual test runs or debugging history.
- Do record test suites available and strong verification system every teammate must follow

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
│   ├── App.tsx                      # UI: error boundary and backend-connected workbook
│   └── ErrorBoundary.tsx            # UI: fallback for unexpected rendering errors
├── api/
│   ├── bridge.ts                    # API: lazy Forge Bridge loading
│   ├── host.ts                      # API: ping and project context helpers
│   ├── sheets.ts                    # API: listSheets, createSheet, getSheet(sheetId)
│   ├── cells.ts                     # API: saveCells
│   ├── queries.ts                   # API: runQuery
│   ├── filters.ts                   # API: getFilterOptions
│   └── sync.ts                      # API: refreshSheet
├── features/
│   ├── workbook/
│   │   ├── WorkbookShell.tsx         # UI: active grid, chooser, tabs and session feedback
│   │   ├── workbookState.ts          # STATE: saved tab list and retained worksheet sessions
│   │   ├── useWorkbook.ts            # HOOK: subscribes to workbook state and owns its lifetime
│   │   ├── WorkbookHeader.tsx        # UI: React page heading and existing Refresh action
│   │   ├── WorkbookShell.module.css # STYLE: screen and status-message layout
│   │   ├── WorksheetChooser.tsx      # UI: creation cards and availability state
│   │   ├── WorksheetChooser.module.css
│   │   ├── WorksheetTabs.tsx         # UI: saved sheet, Add button and count
│   │   ├── WorksheetTabs.module.css
│   │   ├── WorksheetDialogs.module.css
│   │   ├── WorksheetActionsDialog.tsx # UI: deletion confirmation
│   │   ├── WorksheetRenameConflictDialog.tsx # UI: duplicate-name alert
│   │   ├── icons.ts                 # Unwrap Atlaskit CommonJS icon exports for Vite 8
│   │   └── SheetStatus.tsx           # UI: loading/errors, refresh message, retry buttons
│   ├── grid/
│   │   ├── SpreadsheetGrid.tsx       # UI: Handsontable wrapper and typed write interface
│   │   ├── SpreadsheetGrid.css       # STYLE: selected-cell highlight
│   │   ├── useSheet.ts               # HOOK: adapts the active retained worksheet session
│   │   ├── useSheetSync.ts           # HOOK: initial/manual refresh and request feedback
│   │   ├── useUnsavedChangesWarning.ts # HOOK: draft/save feedback and supported unload warnings
│   │   ├── cellState.ts              # LOGIC: semantic cell values and request revisions
│   │   ├── cellHistory.ts            # LOGIC: complete cell actions in Handsontable history
│   │   ├── grid.ts                   # LOGIC: grid/edit conversion and cell references
│   │   ├── saveQueue.ts              # LOGIC: ordered saves, batching, and retries
│   │   └── types.ts                  # TYPES: shared re-exports, grid handle, dimensions
│   ├── toolbar/
│   │   ├── SpreadsheetToolbar.tsx    # UI: controls and query slot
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
├── cellQueryDialog.test.ts           # Basic/JQL tab-specific actions
├── grid.test.ts                     # Cell conversion, change sources, refresh references
├── saveQueue.test.ts                # Ordering, merging, retry, rejection handling
├── filter.test.ts                   # Basic filter → JQL generation
├── sheetHooks.test.ts               # Query targeting and refresh/load/save lifecycles
├── bridgeTheme.test.ts              # Host theme initialisation and failure propagation
├── workbookShell.test.ts            # Chooser navigation preserves mounted sheet operations
├── worksheetComponents.test.ts      # Real Atlaskit component server rendering
├── worksheetInteractions.test.ts    # Connected UI actions, independent values and reload
└── worksheetIcons.test.ts           # Vite browser bundle icon export regression
```

`index.html`, the Vite/TypeScript/ESLint configuration, `package.json`, and `public/` remain in the frontend root. The generated build is `frontend/dist/`.

Root `src/` is the Forge backend. Root [shared/api.ts](shared/api.ts) defines request/response types used by both frontend and backend; frontend files import these with `import type`. Root `vitest.config.ts` configures the test runner.

## 2. Components and state ownership

Development and deployment use the same backend-connected application. `App` mounts `WorkbookShell` inside the rendering error boundary.

```text
main.tsx
└── App
    └── ErrorBoundary
        └── WorkbookShell
            ├── WorkbookHeader
            │   └── SheetStatus (and workbook operation messages)
            ├── SpreadsheetToolbar
            │   └── CellQueryDialog
            │       └── QueryBuilder
            │           ├── BasicFilter → FilterOptions
            │           └── JqlEditor
            ├── SpreadsheetGrid (only after loading succeeds; stays mounted under chooser)
            ├── WorksheetChooser (when Add is clicked)
            └── WorksheetTabs
```

`WorkbookShell` assembles the spreadsheet screen. `workbookState` owns a map of opened sessions keyed by worksheet ID; only the active grid is mounted.

| Owner | State/responsibility |
|---|---|
| `WorkbookShell` / `useWorkbook` | Workbook lifetime/subscription, active grid handle and chooser/tab composition |
| `workbookState` | List/create/load states; one retained cell state, queue, selection and query/refresh controller per opened worksheet |
| `useSheet` | Adapts the active session to grid changes and existing status/retry controls; it does not own session lifetime |
| `useCellQuery` | Uses the session-owned query controller; captures target cells, retains Basic filter/error state, and executes both modes |
| `useSheetSync` | Uses the session-owned refresh controller; automatic refresh once per opened session and explicit refresh thereafter |
| `CellQueryDialog` | Popup visibility, active Basic/JQL tab, and outside-click/Escape listeners |
| `QueryBuilder` | Renders the tab selected by the dialog |
| `BasicFilter` | Owns the open field pane |
| `FilterOptions` / `useFilterOptions` | Search text, fetched options, cache and lookup failures |
| `JqlEditor` | Raw text, raw-query pending state, and raw-query errors |
| `SpreadsheetToolbar` | Sum popup visibility and the query-control slot; other toolbar actions are unfinished |
| `SpreadsheetGrid` | Handsontable instance and translation of grid events into callbacks |

The grid receives one array built when loading succeeds. Handsontable mutates this array in place. Ordinary React rerenders retain the same array; constructing a fresh blank array during rendering would discard edits.

Only the grid wrapper accesses the Handsontable instance. Its `SpreadsheetGridHandle` exposes `isReady()`, `commitEdit()` and `writeCell(position, value, source)`. Worksheet navigation uses `commitEdit()` before changing views. Connected query/refresh hooks use semantic cell commands; the grid wrapper attaches their display/history adapter without exposing the Handsontable instance.

## 3. Loading and editing

```text
useWorkbook → listSheets → getSheet({ sheetId }) → worksheet session → active grid
User edit → Handsontable afterChange → changesToInputs → cellState → saveQueue
          → api/cells → invoke('saveCells', { sheetId, cells })
```

`cellsToGrid` builds a stable 200 × 26 array and JQL-definition map for each opened worksheet. `workbookState` creates its cell state, save queue and query/refresh controllers. Sessions survive tab switches and are disposed when the workbook closes. A detached session can still receive its own pending results without mounting another grid.

`cellState` coordinates the cell definition and displayed value. `cellHistory` records complete cell actions in Handsontable history, so undo/redo restores both together. New editing actions should use this shared path rather than writing only a displayed value or bypassing the save queue.

The save queue allows one request at a time and merges pending changes by cell position, keeping the latest value. Failed requests retain pending edits; rejected inputs require correction. An older acknowledgement must not mark newer edits as saved.

Asynchronous cell operations must retain their originating worksheet, target cells and request identity. Apply responses only while the session and cell revision are still valid; never redirect a late response to whichever tab is currently active.

See [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md) for creation/navigation rules, edit conversion, retry behaviour and unsaved-work handling.

## 4. Basic filters and raw JQL

`useCellQuery` connects the query UI to the worksheet's query controller. `useFilterOptions` loads and caches choices from `getFilterOptions`, ignores stale replies and handles lookup failures. Supported fields and pinned choices are defined in `fields.ts`.

`jql.ts` builds Basic JQL: it quotes and escapes ordinary values, groups choices within a field using `IN`, joins fields with `AND`, and preserves expressions such as `currentUser()` and `EMPTY`. The backend enforces the current project scope.

Query execution and persistence are separate operations. `runQuery` returns a result; the controller applies the result and query definition through `cellState`, then saves the definition through the normal queue. A displayed result does not mean its definition has finished saving.

Popup actions, keyboard behaviour, Basic/raw differences and current query limitations are documented in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).

## 5. Refresh

`useSheetSync` connects the active worksheet to its session-owned refresh controller. Refresh calls `refreshSheet({ sheetId })` using saved query definitions, after pending saves succeed. Failed saves block refresh against stale definitions.

The controller retains its originating session and checks cell revisions before applying results, protecting newer edits and the active cell editor. Refresh writes use source `refresh`; they update displayed values without entering the save queue, adding history entries or clearing redo.

Refresh timing, feedback and synchronisation limits are documented in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).

## 6. Backend boundary

| Frontend API file | Resolver | Purpose |
|---|---|---|
| `sheets.ts` | `listSheets`, `createSheet`, `getSheet` | List saved tabs, create a Blank Grid, and load an explicit worksheet ID |
| `cells.ts` | `saveCells` | Persist changed cells |
| `queries.ts` | `runQuery` | Return a project-scoped issue count |
| `filters.ts` | `getFilterOptions` | Look up filter choices |
| `sync.ts` | `refreshSheet` | Recalculate saved JQL cells |
| `host.ts` | `ping`, `getContext` | Helpers; not used by the current screen |

Only `api/bridge.ts` imports `@forge/bridge`. It imports lazily so bridge initialisation failures are rejected requests that existing UI error handling can display. The frontend does not access Forge SQL directly.

## 7. UI standards and host integration

### Prioritise Atlassian Design System (ADS)

Prioritise ADS and native Jira conventions when building or changing the UI. Use Atlaskit controls and design tokens for typography, spacing, colours and interaction states. Reuse existing components and patterns before introducing custom controls or styling.

Keep CSS Modules beside their owning components. `global.css` owns document sizing, base typography and themed surfaces; Handsontable styles and `SpreadsheetGrid.css` own grid presentation. Check the actual rendered appearance inside Jira, including keyboard focus and light/dark themes; Handsontable's own theme may differ from native Jira.

### Host theming and layout

`main.tsx` loads the Atlaskit CSS reset before application styles and enables Forge host theming before mounting React. Host initialisation has a timeout and displays a warning on failure while allowing the app to render. The theme call runs when embedded in Forge, including through the tunnel. Standalone Vite skips it but still needs Jira for real sheet APIs.

The Forge page uses `layout: blank`, with the heading and workspace rendered by React. The root uses viewport height and a flex column; the grid takes the remaining space with `min-height: 0` and keeps its own scrolling. Keep page layout and grid scrolling separate.

Atlaskit portal compatibility is configured in `main.tsx`; icon export compatibility is handled in `features/workbook/icons.ts`. Check these adapters when changing dependency imports or startup. Keep CSS Module classes referenced by their components so production builds retain the styles, and keep compatibility overrides scoped to their owning components.

## 8. Verification

See [README.md](README.md) for commands. Unit and hook tests cover data transformations, state and request handling with fake APIs. The Playwright suite in `frontend/browser-tests/` exercises real components and Handsontable with controlled Forge responses. These checks do not establish real Jira integration or visual parity.

When changing frontend behaviour or styling:

- Check rendering inside Jira against Atlassian Design System conventions: typography, spacing, colours, sizing, hover, keyboard focus and host light/dark themes.
- Verify the affected workflow against [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md), including its failure and pending-request behaviour.
- Run relevant regression, lint, type and build checks. Update expectations when agreed behaviour changes, while preserving regression coverage.

### Production-build verification

The deployable production build is the final verification target. Vite processes dependency imports and CSS differently during development and production bundling, so a working development server or Forge tunnel does not guarantee the same behaviour after deployment. Verify the built application's interactions and appearance as well as successful compilation.

From `frontend/`, run `PLAYWRIGHT_PRODUCTION=true npm run test:browser` to check the production bundle. These checks are opt-in and are not enforced by CI. Verify affected flows in the development Jira installation with the tunnel stopped, following the README deployment workflow. Local browser tests use mocked Forge APIs and do not replace deployed verification. “Production build” refers to compiled assets, not the Forge `production` environment.

## Appendix A. Future architecture direction

This is proposed guidance, not an inventory of implemented features. Add modules when their functionality is implemented; do not create empty files to match a plan. Existing components can fulfil these roles without being renamed.

| Area | Intended responsibility |
|---|---|
| `workbook/` | Compose the screen, tabs, creation controls, status and worksheet management |
| `grid/` | Shared grid wrapper, worksheet sessions, edit commands, rendering, formulas and save queues |
| `toolbar/` | Shared editing controls that receive commands from their owner |
| `jira-query/` | Reusable Basic/raw query editing, filter options and cell-query dialogs |
| `jira-table/` | Issue-row mapping, Jira-owned fields and editable custom-data rules |
| `sprint-capacity/` | Sprint selection, assignee rows and capacity calculations |
| `import-export/` | Import files into editable sheets and export worksheet snapshots |

Preserve these principles as the application grows:

- Keep each feature's components, hooks, logic, types and styles together.
- Reuse one grid and toolbar across worksheet types; keep type-specific rules with the relevant feature.
- Keep sessions and pending work associated with their worksheet across tab changes.
- Let query builders edit drafts and enclosing dialogs own submission. Toolbar controls receive commands instead of accessing Forge or Handsontable directly.
- Keep Forge Bridge access in `api/`. Add operations only when supported backend contracts exist; Jira execution, project scoping and persistence remain in the backend.
- Extend the existing tests as behaviour is implemented. Retain useful files and assets until their consumers are replaced or confirmed unused.

The import format remains unresolved between CSV and Excel. See [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md) and [the target presenter workflows](docs/demo3.md) before implementing import; this architecture outline does not settle feature scope.


### Guide only, illustrative complete target tree

The comments explain each file's intended responsibility. **STATE** means a React provider owning shared state; **TEST** means behaviour verification. The proposed test list illustrates coverage areas and does not replace the current test suite.

```text
frontend/
├── index.html                           # ENTRY: HTML page containing React's root element
├── package.json                         # CONFIG: dependencies and frontend commands
├── package-lock.json                    # CONFIG: exact dependency versions
├── vite.config.ts                       # CONFIG: React build and development server
├── eslint.config.js                     # CONFIG: code-quality rules
├── tsconfig.json                        # CONFIG: connects TypeScript configurations
├── tsconfig.app.json                    # CONFIG: TypeScript settings for frontend code
├── tsconfig.node.json                   # CONFIG: TypeScript settings for build/config files
│
├── public/
│   └── favicon.svg                      # ASSET: application favicon
│
├── src/
│   ├── main.tsx                         # STARTUP: initialise host integration and mount React
│   │
│   ├── app/
│   │   ├── App.tsx                      # UI: mounts error boundary, sheet state, and main screen
│   │   └── ErrorBoundary.tsx            # UI: fallback for unexpected React rendering errors
│   │
│   ├── api/                             # All direct Forge Bridge access belongs here
│   │   ├── bridge.ts                    # API: shared lazy access to @forge/bridge
│   │   ├── host.ts                      # API: project context, Jira theme setup, ping
│   │   ├── sheets.ts                    # API: list, load, create, rename, and delete sheets
│   │   ├── cells.ts                     # API: save changed cells and supported formatting
│   │   ├── queries.ts                   # API: run Jira aggregates such as count, points, time
│   │   ├── filters.ts                   # API: load selectable Jira filter options
│   │   ├── sprints.ts                   # API: load sprints available for capacity planning
│   │   └── sync.ts                      # API: request refreshed sheet data and updates
│   │
│   ├── features/
│   │   ├── workbook/                    # Project-level screen containing all sheet tabs
│   │   │   ├── WorkbookShell.tsx        # UI: arranges toolbar, grid, status, tabs, and dialogs
│   │   │   ├── WorkbookShell.module.css # STYLE: page layout and available grid space
│   │   │   ├── SheetTabBar.tsx          # UI: switch tabs; add, rename, and delete actions
│   │   │   ├── SheetTabBar.module.css   # STYLE: tab-strip layout and active-tab appearance
│   │   │   ├── CreateSheetDialog.tsx    # UI: Blank / From Jira / Sprint / Import choices
│   │   │   ├── SheetStatus.tsx          # UI: loading, saving, saved, sync status, errors/retry
│   │   │   ├── useWorkbook.ts           # HOOK: sheet list, active sheet ID, sheet management
│   │   │   └── types.ts                 # TYPES: frontend workbook state and creation choices
│   │   │
│   │   ├── grid/                        # Shared spreadsheet behaviour for every sheet type
│   │   │   ├── SpreadsheetGrid.tsx      # UI: the single Handsontable wrapper
│   │   │   ├── SpreadsheetGrid.css      # STYLE: scoped grid headers, locked cells, indicators
│   │   │   ├── SheetSessionsProvider.tsx # STATE: owns sheet sessions and queues by sheet ID
│   │   │   ├── useSheet.ts              # HOOK: accesses one shared sheet session and its actions
│   │   │   ├── useSheetSync.ts          # HOOK: refresh lifecycle and incoming-update handling
│   │   │   ├── grid.ts                  # LOGIC: sheet data ↔ grid values and change events
│   │   │   ├── gridCommands.ts          # LOGIC: selected-range editing and formatting commands
│   │   │   ├── cellRenderers.ts         # GRID UI: draws query indicators and locked-cell markers
│   │   │   ├── saveQueue.ts             # LOGIC: batches, orders, and retries cell saves
│   │   │   ├── formulas.ts              # LOGIC: formula-engine integration and recalculation
│   │   │   └── types.ts                 # TYPES: sheet view data, selections, editing capabilities
│   │   │
│   │   ├── toolbar/
│   │   │   ├── SpreadsheetToolbar.tsx   # UI: formatting, clipboard, formulas, query, refresh
│   │   │   └── SpreadsheetToolbar.module.css # STYLE: toolbar spacing and control groups
│   │   │
│   │   ├── jira-query/                  # Query editing shared by blank and Jira-connected sheets
│   │   │   ├── QueryBuilder.tsx         # UI: coordinates Basic and raw JQL editing modes
│   │   │   ├── BasicFilter.tsx          # UI: field list, add/remove fields, selected choices
│   │   │   ├── FilterOptions.tsx        # UI: field-option search and selection checkboxes
│   │   │   ├── JqlEditor.tsx            # UI: raw JQL text input and validation messages
│   │   │   ├── CellQueryDialog.tsx      # UI: selected-cell metric, Insert/Update/Cancel workflow
│   │   │   ├── QueryBuilder.module.css  # STYLE: query-builder layout and custom presentation
│   │   │   ├── useFilterOptions.ts      # HOOK: fetch, debounce, cache, and retry option loading
│   │   │   ├── fields.ts                # LOGIC: field definitions, labels, and pinned choices
│   │   │   ├── jql.ts                   # LOGIC: generate JQL and parse supported Basic queries
│   │   │   └── types.ts                 # TYPES: query drafts and Basic filter selections
│   │   │
│   │   ├── jira-table/                  # Behaviour specific to “From Jira” sheets
│   │   │   ├── SheetFilterDialog.tsx    # UI: sheet-level filter and replacement confirmation
│   │   │   ├── jiraTable.ts             # LOGIC: issue-row mapping, locked fields, custom-data rules
│   │   │   └── types.ts                 # TYPES: issue-row identities and custom-column models
│   │   │
│   │   ├── sprint-capacity/             # Behaviour specific to sprint-planning sheets
│   │   │   ├── SprintPicker.tsx         # UI: choose the fixed sprint during sheet creation
│   │   │   ├── capacity.ts              # LOGIC: assignee rows, capacity calculations, warnings
│   │   │   └── types.ts                 # TYPES: sprint configuration and capacity-row models
│   │   │
│   │   └── import-export/
│   │       ├── ImportExcelDialog.tsx    # UI: choose file and display import progress/errors
│   │       ├── ExportMenu.tsx           # UI: CSV and PDF export options
│   │       ├── excelImport.ts           # LOGIC: Excel file → ordinary editable-sheet data
│   │       ├── csvExport.ts             # LOGIC: sheet snapshot → CSV file
│   │       └── pdfExport.ts             # LOGIC: sheet snapshot → PDF file
│   │
│   ├── assets/                          # ASSETS: retain existing images until consumers are replaced
│   │
│   └── styles/
│       └── global.css                   # STYLE: document sizing, resets, typography, themed background
│
└── test/
    ├── grid.test.ts                     # TEST: grid data and edit conversion
    ├── saveQueue.test.ts                # TEST: batching, ordering, failures, and retries
    ├── sheetSessions.test.tsx           # TEST: tab switching while requests/saves are pending
    ├── jql.test.ts                      # TEST: JQL generation and supported conversion
    ├── queryBuilder.test.tsx            # TEST: editing drafts, mode switching, and validation
    ├── jiraTable.test.ts                # TEST: row identity and custom-data preservation/removal
    ├── capacity.test.ts                 # TEST: capacity calculations and missing estimates
    └── fixtures/
        └── sheets.ts                   # TEST DATA: representative sheets and cells
```