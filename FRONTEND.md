# Frontend guide

Jira Project Spreadsheets is a React + TypeScript application embedded in Jira through Atlassian Forge Custom UI. It uses Handsontable for spreadsheet interactions and Atlaskit for standard UI controls.

- This guide covers frontend folder organisation, architecture, API boundaries, UI standards, verification and future structure.
- Detailed feature behaviour, implementation status, failure handling and implementation justification belong in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).
- Backend and SQL implementation is documented in [BACKEND.md](BACKEND.md).
- Setup, commands, Docker, Git and deployment workflows are in [README.md](README.md).

**General rule:**
- Update this guide when shared frontend architecture or development practices change.
- Do not use this file as a feature log.
- Put feature-specific behaviour, status, edge cases, concurrency handling and user-facing failure behaviour in `WORKBOOK_BEHAVIOUR.md`.
- Keep routine code changes, minor UI adjustments, individual test runs and debugging history out of this guide.
- Record shared verification expectations that every teammate should follow.

## Table of contents

- [1. Folder organisation](#1-folder-organisation)
- [2. Frontend architecture](#2-frontend-architecture)
  - [2.1 Component hierarchy](#21-component-hierarchy)
  - [2.2 State ownership](#22-state-ownership)
  - [2.3 Worksheet sessions and Handsontable boundary](#23-worksheet-sessions-and-handsontable-boundary)
  - [2.4 Worksheet-type capabilities and toolbar dispatch](#24-worksheet-type-capabilities-and-toolbar-dispatch)
- [3. API boundary](#3-api-boundary)
- [4. UI standards](#4-ui-standards)
  - [4.1 Atlassian Design System](#41-atlassian-design-system)
  - [4.2 CSS and component conventions](#42-css-and-component-conventions)
  - [4.3 Host theming and layout](#43-host-theming-and-layout)
- [5. Verification](#5-verification)
  - [5.1 Production-build verification](#51-production-build-verification)
- [6. Future architecture direction](#6-future-architecture-direction)
  - [6.1 Intended feature boundaries](#61-intended-feature-boundaries)
  - [6.2 Illustrative complete target tree](#62-illustrative-complete-target-tree)

## 1. Folder organisation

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
│   ├── sheets.ts                    # API: listSheets, createSheet, getSheet, renameSheet, deleteSheet
│   ├── cells.ts                     # API: saveCells
│   ├── queries.ts                   # API: runQuery
│   ├── filters.ts                   # API: getFilterOptions
│   ├── realtime.ts                  # API: getRealtimeToken and the sheet-event subscription
│   └── sync.ts                      # API: refreshSheet
├── features/
│   ├── workbook/
│   │   ├── WorkbookShell.tsx         # UI: active grid, chooser, tabs and session feedback
│   │   ├── workbookState.ts          # STATE: saved tab list and retained worksheet sessions
│   │   ├── useWorkbook.ts            # HOOK: subscribes to workbook state and owns its lifetime
│   │   ├── WorkbookHeader.tsx        # UI: React page heading, Refresh action and CSV/PDF Export menu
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
│   ├── jira-query/
│   │   ├── CellQueryDialog.tsx       # UI: Filter trigger, popup dismissal, Save/Cancel
│   │   ├── QueryBuilder.tsx          # UI: Basic/JQL tabs and disabled Saved filters
│   │   ├── BasicFilter.tsx           # UI: field list and add/remove/clear actions
│   │   ├── FilterOptions.tsx         # UI: field search, options, loading/errors
│   │   ├── FilterIcon.tsx            # UI: existing inline SVG glyphs
│   │   ├── JqlEditor.tsx             # UI: raw text and Run query action/status
│   │   ├── QueryBuilder.module.css   # STYLE: shared filter components
│   │   ├── useCellQuery.ts           # HOOK: Basic/raw query execution and cell targeting
│   │   ├── useFilterOptions.ts       # HOOK: option lookup, debounce, cache, retry
│   │   ├── fields.ts                 # LOGIC: supported fields and pinned choices
│   │   ├── jql.ts                    # LOGIC: Basic selections → JQL string
│   │   └── types.ts                  # TYPES: filter state and component contracts
│   └── import-export/
│       └── exportSheet.ts            # LOGIC: trimmed grid → CSV text / PDF (lazy-loaded jsPDF), browser download
├── styles/
│   └── global.css                   # STYLE: existing root typography and colours
└── assets/                          # Existing copy/paste/font-colour/sum PNGs

test/
├── cellQueryDialog.test.ts           # Basic/JQL tab-specific actions
├── exportSheet.test.ts              # CSV escaping, grid trimming, column labels, file names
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

## 2. Frontend architecture

### 2.1 Component hierarchy

Development and deployment use the same backend-connected application. `App` mounts `WorkbookShell` inside the rendering error boundary.

```text
main.tsx
└── App
    └── ErrorBoundary
        └── WorkbookShell
            ├── WorkbookHeader
            │   ├── ExportMenu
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

### 2.2 State ownership

| Owner | State/responsibility |
|---|---|
| `WorkbookShell` / `useWorkbook` | Workbook lifetime/subscription, active grid handle, chooser/tab composition and export error |
| `ExportMenu` | Export popup visibility; passes the chosen format to `WorkbookShell` |
| `workbookState` | List/create/load states; one retained cell state, queue, selection and query/refresh controller per opened worksheet; the project's live-edit subscription |
| `useSheet` | Adapts the active session to grid changes and existing status/retry controls; it does not own session lifetime |
| `useCellQuery` | Uses the session-owned query controller; captures target cells, retains Basic filter/error state, and executes both modes |
| `useSheetSync` | Uses the session-owned refresh controller; automatic refresh once per opened session and explicit refresh thereafter |
| `CellQueryDialog` | Popup visibility, active Basic/JQL tab, and outside-click/Escape listeners |
| `QueryBuilder` | Renders the tab selected by the dialog |
| `BasicFilter` | Owns the open field pane |
| `FilterOptions` / `useFilterOptions` | Search text, fetched options, cache and lookup failures |
| `JqlEditor` | Raw text, raw-query pending state, and raw-query errors |
| `SpreadsheetToolbar` | Sum popup visibility and the query-control slot |
| `SpreadsheetGrid` | Handsontable instance and translation of grid events into callbacks |

### 2.3 Worksheet sessions and Handsontable boundary

The grid receives one array built when loading succeeds. Handsontable mutates this array in place. Ordinary React rerenders retain the same array; constructing a fresh blank array during rendering would discard edits.

Only the grid wrapper and its private grid-adapter helpers, such as `cellHistory.ts`, access the Handsontable instance. Workbook, toolbar and query components use callbacks and the typed `SpreadsheetGridHandle`, which exposes `isReady()`, `commitEdit()`, `getData()` and `writeCell(position, value, source)`. Worksheet navigation uses `commitEdit()` before changing views; export calls `commitEdit()` before `getData()` so an in-progress edit is included. Connected query/refresh hooks use semantic cell commands; the grid wrapper attaches their display/history adapter without exposing the Handsontable instance.

The formula bar follows it too: it reads the selected cell's text from `cellState.snapshot()` and saves edits through `useSheet().enqueue`, the same path as an in-cell edit, so it never touches Handsontable.

Live edits follow the same rule. `workbookState` subscribes once per workbook. On an event for a loaded session it calls `cellState.prepareRemote()` (waits for this session's saves, notes cell revisions), refetches with `getSheet`, then `cellState.remote()` writes only cells untouched since, not being edited and with no query in flight. Remote writes skip the save queue and undo history. Resubscribing (token renewal or a subscription error) refetches every loaded session.

### 2.4 Worksheet-type capabilities and toolbar dispatch

The grid and toolbar are shared UI infrastructure, but they must not assume every worksheet has the same editing or Jira-query model.

`WorkbookShell` / worksheet session state should expose the active worksheet type and derive a capability/configuration object for shared UI components. The toolbar consumes capabilities and callbacks; it should not decide backend semantics by inspecting button visibility.

Target capability split:

| Worksheet type | Shared grid | Jira Query capability | Query target |
|---|---|---|---|
| Blank Grid | Editable | Cell-level Basic/raw + Metric | Selected cell |
| Import CSV | Editable after import | Same cell-level capability as Blank Grid | Selected cell |
| From Jira | Jira-owned cells locked; custom columns editable | Sheet-level Basic/raw filter; no Metric | Whole Jira issue table |
| Sprint Capacity | Predefined Jira fields locked; Available Hours/custom columns editable | No generic Jira Query in MVP | Sprint-specific backend logic |

Architecture rules:
- Reuse the query-editor UI where practical, but dispatch cell-level and sheet-level query submission through different handlers/contracts.
- Do not implement From Jira by routing its filter through `useCellQuery`; its filter replaces/reconciles a whole Jira-backed result set.
- A `from_jira` session holds a `table` controller (`jira-table/tableState.ts`) instead of `cells`/`queue`/`query`/`sync`. `WorkbookShell` swaps in `JiraTableGrid` for it and keeps `SpreadsheetToolbar` with `canFormat={false}` and `SheetFilterControl` in the query slot. Column insert/rename/delete live in the grid's right-click menu and the editable name row, which call the table controller. The table's data array is rebuilt only when rows or columns change, so Handsontable keeps its in-place edits. Custom values save one batch at a time; filter, refresh and column operations wait for saves first. After any of them, or a live event, the table refetches `getSheet`; a live reload is dropped if the user typed or is typing since it started.
- From Jira formulas are saved with references by stable key, `{{<column key>@<row key>}}` (column key `jira:<field>` or the custom column id; row key the issue's or `header` for the name row), and turned back into A1 references for the current layout on load (`jira-table/table.ts`). That keeps references on their issue across Jira reorders and inserted or deleted columns without rewriting saved values.
- Sprint Capacity does not use the generic Jira Query action. Its Jira data comes from the saved sprint configuration.
- Per-worksheet selection, query draft/pending state and async request identity stay with the worksheet session rather than the mounted toolbar.
- Changing worksheet type changes both control visibility and operation semantics. Hiding Metric alone is not sufficient.
- User-facing toolbar behaviour belongs in `WORKBOOK_BEHAVIOUR.md`.

CSV/PDF export ownership (implemented):
- `ExportMenu` in `WorkbookHeader` calls `WorkbookShell`, which reads the active grid through `getData()` and passes it, with the current cell formatting, to `import-export/exportSheet.ts`.
- Generation and download happen entirely in the browser from the currently selected, already-authorised worksheet state; no resolver is involved.
- `jspdf` and `jspdf-autotable` are dynamically imported so they load only when a PDF is exported.
- The MVP does not require a dedicated backend export-history or file-generation service.

CSV import ownership (implemented):
- `WorksheetChooser` owns the hidden `.csv` file input; `workbookState.importCsvFile` reads the file and sends it through the shared creation path.
- `import-export/csvImport.ts` parses with papaparse into ordinary `importCsv` cells and rejects anything the backend would reject before sending.
- The backend owns creating the imported worksheet, validating cell writes and storing those cells.
- XLSX import/export is outside the MVP.

## 3. API boundary

| Frontend API file | Resolver | Purpose |
|---|---|---|
| `sheets.ts` | `listSheets`, `createSheet`, `getSheet`, `renameSheet`, `deleteSheet` | Worksheet listing/loading, creation, persisted renaming and deletion |
| `cells.ts` | `saveCells` | Cell persistence boundary |
| `queries.ts` | `runQuery` | Jira query execution boundary |
| `filters.ts` | `getFilterOptions` | Jira filter-option lookup |
| `sync.ts` | `refreshSheet` | Worksheet refresh boundary |
| `jiraSheets.ts` | `setFromJiraFilter`, `saveRowInputs`, `addCustomColumn`, `renameCustomColumn`, `deleteCustomColumn` | From Jira sheet filter, custom values and custom columns |
| `realtime.ts` | `getRealtimeToken` | Subscribe-only token and `subscribeGlobal` for sheet-change events |
| `host.ts` | `ping`, `getContext` | Helpers; not used by the current screen |


The current API wrappers support Blank Grid workflows. As worksheet types are added, keep distinct semantic contracts rather than overloading the cell-query path:

- **Cell aggregate query:** Blank Grid and Import CSV selected-cell Jira aggregates.
- **From Jira filter/reconciliation:** one saved sheet-level filter that replaces/reconciles Jira rows.
- **Sprint Capacity:** sprint-specific creation/refresh logic; no user-authored JQL contract in the MVP.
- **CSV import:** frontend parses the file; backend creation/persistence uses worksheet/cell APIs.
- **CSV/PDF export:** implemented client-side from current authorised worksheet state; makes no Forge calls unless a later requirement needs server-side generation.

Exact resolver names should be added to this table when the corresponding backend contracts are implemented.

Only `api/bridge.ts` imports `@forge/bridge`. It imports lazily so bridge initialisation failures are rejected requests that existing UI error handling can display. The frontend does not access Forge SQL directly.

## 4. UI standards

### 4.1 Atlassian Design System

Prioritise ADS and native Jira conventions when building or changing the UI. Use Atlaskit controls and design tokens for typography, spacing, colours and interaction states. Reuse existing components and patterns before introducing custom controls or styling.

### 4.2 CSS and component conventions

Keep CSS Modules beside their owning components. `global.css` owns document sizing, base typography and themed surfaces; Handsontable styles and `SpreadsheetGrid.css` own grid presentation. Check the actual rendered appearance inside Jira, including keyboard focus and light/dark themes; Handsontable's own theme may differ from native Jira.

### 4.3 Host theming and layout

`main.tsx` loads the Atlaskit CSS reset before application styles and enables Forge host theming before mounting React. Host initialisation has a timeout and displays a warning on failure while allowing the app to render. The theme call runs when embedded in Forge, including through the tunnel. Standalone Vite skips it but still needs Jira for real sheet APIs.

The Forge page uses `layout: blank`, with the heading and workspace rendered by React. The root uses viewport height and a flex column; the grid takes the remaining space with `min-height: 0` and keeps its own scrolling. Keep page layout and grid scrolling separate.

Atlaskit portal compatibility is configured in `main.tsx`; icon export compatibility is handled in `features/workbook/icons.ts`. Check these adapters when changing dependency imports or startup. Keep CSS Module classes referenced by their components so production builds retain the styles, and keep compatibility overrides scoped to their owning components.

## 5. Verification

See [README.md](README.md) for commands. Unit and hook tests cover data transformations, state and request handling with fake APIs. The Playwright suite in `frontend/browser-tests/` exercises real components and Handsontable with controlled Forge responses. These checks do not establish real Jira integration or visual parity.

When changing frontend behaviour or styling:

- Check rendering inside Jira against Atlassian Design System conventions: typography, spacing, colours, sizing, hover, keyboard focus and host light/dark themes.
- Verify the affected workflow against [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md), including its failure and pending-request behaviour.
- Run relevant regression, lint, type and build checks. Update expectations when agreed behaviour changes, while preserving regression coverage.

### 5.1 Production-build verification

The deployable production build is the final verification target. Vite processes dependency imports and CSS differently during development and production bundling, so a working development server or Forge tunnel does not guarantee the same behaviour after deployment. Verify the built application's interactions and appearance as well as successful compilation. PDF export loads jsPDF as a separate dynamic-import chunk, so check it in the built application rather than only the development server or tunnel.

From `frontend/`, run `PLAYWRIGHT_PRODUCTION=true npm run test:browser` for production-mode browser regression coverage. It builds a test harness using application components, a separate entry point and mocked Forge Bridge APIs; it does not execute the exact `frontend/dist` artifact or normal host-theme startup. These checks are opt-in and are not enforced by CI.

The final check is the deployed application in the development Jira installation with the tunnel stopped. Follow the README deployment workflow only when deployment is authorised. Local harness checks do not replace this verification. “Production build” refers to compiled assets, not the Forge `production` environment.

## 6. Future architecture direction

### 6.1 Intended feature boundaries

This is proposed guidance, not an inventory of implemented features. Add modules when their functionality is implemented; do not create empty files to match a plan. Existing components can fulfil these roles without being renamed.

| Area | Intended responsibility |
|---|---|
| `workbook/` | Compose the screen, tabs, creation controls, status and worksheet management |
| `grid/` | Shared grid wrapper, worksheet sessions, edit commands, rendering, formulas and save queues |
| `toolbar/` | Shared editing controls driven by worksheet capabilities/callbacks; no worksheet-specific backend semantics inside the toolbar |
| `jira-query/` | Reusable Basic/raw query-editor UI; cell-level and sheet-level owners provide different submission handlers |
| `jira-table/` | Issue-row mapping, Jira-owned fields and editable custom-data rules |
| `sprint-capacity/` | Sprint selection, assignee rows and capacity calculations |
| `import-export/` | Client-side CSV/PDF export (`exportSheet.ts`) and CSV import parsing (`csvImport.ts`); imported cells reuse shared worksheet infrastructure. The Export menu UI stays in `WorkbookHeader` |

Preserve these principles as the application grows:

- Keep each feature's components, hooks, logic, types and styles together.
- Reuse one grid and toolbar across worksheet types; keep type-specific rules with the relevant feature.
- Keep sessions and pending work associated with their worksheet across tab changes.
- Let query builders edit drafts and enclosing dialogs own submission. Toolbar controls receive commands instead of accessing Forge or Handsontable directly.
- Keep Forge Bridge access in `api/`. Add operations only when supported backend contracts exist; Jira execution, project scoping and persistence remain in the backend.
- Extend the existing tests as behaviour is implemented.

Import scope is fixed as CSV. The frontend parses `.csv` values into the ordinary editable worksheet model, then persists them through backend worksheet/cell contracts. Imported worksheets reuse Blank Grid editing and cell-level Jira-query capabilities after import. CSV/PDF export is implemented client-side in `import-export/exportSheet.ts` from the selected authorised worksheet state. User-facing behaviour is documented in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md), section 2.5.

### 6.2 Illustrative complete target tree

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
│   │   ├── sheets.ts                    # API: list, load, create/import, rename, and delete sheets
│   │   ├── cells.ts                     # API: save changed cells and supported formatting
│   │   ├── queries.ts                   # API: selected-cell Jira aggregates for Blank/Import CSV
│   │   ├── filters.ts                   # API: load selectable Jira filter options
│   │   ├── jiraSheets.ts                # API: From Jira sheet-level filter/reconciliation contracts
│   │   ├── sprints.ts                   # API: Sprint Capacity creation/refresh contracts
│   │   └── sync.ts                      # API: request refreshed sheet data and updates
│   │
│   ├── features/
│   │   ├── workbook/                    # Project-level screen containing all sheet tabs
│   │   │   ├── WorkbookShell.tsx        # UI: arranges toolbar, grid, status, tabs, and dialogs
│   │   │   ├── WorkbookShell.module.css # STYLE: page layout and available grid space
│   │   │   ├── WorkbookHeader.tsx       # UI: heading, Refresh and CSV/PDF Export menu (implemented)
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
│   │   │   ├── JiraTableGrid.tsx        # UI: Handsontable table; Jira columns read-only, custom columns editable
│   │   │   ├── SheetFilterControl.tsx   # UI: sheet-level filter and replacement confirm, in the toolbar's query slot
│   │   │   ├── table.ts                 # LOGIC: rows → display data, edits → row inputs keyed by issue
│   │   │   └── tableState.ts            # STATE: session-owned rows, row-input saves, filter/refresh/remote reload
│   │   │
│   │   ├── sprint-capacity/             # Behaviour specific to sprint-planning sheets
│   │   │   ├── SprintPicker.tsx         # UI: choose the fixed sprint during sheet creation
│   │   │   ├── capacity.ts              # LOGIC: assignee rows, capacity calculations, warnings
│   │   │   └── types.ts                 # TYPES: sprint configuration and capacity-row models
│   │   │
│   │   └── import-export/
│   │       ├── exportSheet.ts           # LOGIC: sheet snapshot → CSV / PDF file (implemented)
│   │       └── csvImport.ts             # LOGIC: CSV text → importCsv request, limits checked (implemented)
│   │
│   ├── assets/                          # ASSETS: retain existing images until consumers are replaced
│   │
│   └── styles/
│       └── global.css                   # STYLE: document sizing, resets, typography, themed background
│
└── test/
    ├── grid.test.ts                     # TEST: grid data and edit conversion
    ├── saveQueue.test.ts                # TEST: batching, ordering, failures, and retries
    ├── exportSheet.test.ts              # TEST: CSV escaping, grid trimming, and file names
    ├── sheetSessions.test.tsx           # TEST: tab switching while requests/saves are pending
    ├── jql.test.ts                      # TEST: JQL generation and supported conversion
    ├── queryBuilder.test.tsx            # TEST: editing drafts, mode switching, and validation
    ├── jiraTable.test.ts                # TEST: row identity and custom-data preservation/removal
    ├── capacity.test.ts                 # TEST: capacity calculations and missing estimates
    └── fixtures/
        └── sheets.ts                   # TEST DATA: representative sheets and cells
```
