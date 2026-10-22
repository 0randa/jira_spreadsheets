# Frontend guide

Jira Project Spreadsheets is a React + TypeScript application embedded in Jira through Atlassian Forge Custom UI. It uses Handsontable for spreadsheet interactions and Atlaskit for standard UI controls.

Backend implementation details are in [BACKEND.md](BACKEND.md). Setup, commands, validation, Docker, Git, and deployment workflows are in [README.md](README.md).

## Document sections and change policy

All sections are living documents, but each has a distinct purpose and reason to change.

| Section | Purpose | When to update |
|---|---|---|
| Project overview | What the application is | When fundamental project information changes |
| Current development status | What is implemented and unfinished | As development progresses |
| Sections 1–8 | Current architecture, code structure and development guidance | When meaningful implementation changes occur |
| Section 9: Target MVP behaviour | What the finished application should do | When the team agrees on changes to intended behaviour |
| Appendix A: Future architecture | Proposed frontend structure | When architectural decisions change |

**General rule:** Update only the sections materially affected by the task. Keep documentation focused on architecture, developer guidance, current status and agreed behaviour. Do not record routine code changes, minor UI adjustments or debugging history.

## Current development status (living)

Keep temporary implementation details here rather than in the project introduction. Update or remove them as the relevant work is completed.

The frontend and backend are under active development, with the backend being rebuilt separately. “Implemented” below describes current capabilities, not final architecture or production readiness.

- **Connected mode:** One saved 200 × 26 Blank Grid with editing, Basic/raw Count JQL, saved cells, and on-open/manual refresh. Multi-sheet creation and persistence are not yet integrated.
- **Development preview:** Multiple editable Blank Grids support local creation, selection, renaming and confirmed deletion; their data stays in memory and resets on reload. Preview does not call Forge data resolvers.
- **Provisional implementation:** The multi-sheet tab UI is developed but awaits backend integration. The toolbar and Basic/raw JQL UI are unfinished; query logic requires substantial changes. Their current component boundaries and behaviour may evolve.
- **Planned functionality:** Persistent multi-sheet integration, working From Jira and Sprint Capacity Planning worksheets, import/export, formatting actions and formula calculation remain unimplemented. See Section 9 and Appendix A for target behaviour and the existing import-format distinction.
- **Current code and limitations:** Sections 1–8 document actual structure, behaviour and known gaps. **Section 9 describes the intended completed MVP**, regardless of what preview mode currently supports.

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
│   ├── App.tsx                      # UI: error boundary and connected/preview selection
│   ├── previewMode.ts               # CONFIG: development-only local preview flag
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
│   │   ├── WorkbookHeader.tsx        # UI: React page heading and existing Refresh action
│   │   ├── WorkbookShell.module.css # STYLE: screen and status-message layout
│   │   ├── WorksheetChooser.tsx      # UI: creation cards and availability state
│   │   ├── WorksheetChooser.module.css
│   │   ├── WorksheetTabs.tsx         # UI: saved sheet, Add button and count
│   │   ├── WorksheetTabs.module.css
│   │   ├── PreviewWorkbook.tsx       # UI: local workspace, reusing grid/toolbar/query UI
│   │   ├── PreviewWorkbook.module.css
│   │   ├── usePreviewWorkbook.ts     # STATE: independent in-memory worksheets
│   │   ├── WorksheetActionsDialog.tsx # UI: deletion confirmation
│   │   ├── WorksheetRenameConflictDialog.tsx # UI: duplicate-name alert
│   │   ├── icons.ts                 # Unwrap Atlaskit CommonJS icon exports for Vite 8
│   │   └── SheetStatus.tsx           # UI: loading/errors, refresh message, retry buttons
│   ├── grid/
│   │   ├── SpreadsheetGrid.tsx       # UI: Handsontable wrapper and typed write interface
│   │   ├── SpreadsheetGrid.css       # STYLE: selected-cell highlight
│   │   ├── useSheet.ts               # HOOK: loads the sheet and owns its save queue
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
├── previewWorkbook.test.ts          # Local independence, navigation, no data requests, mode gate
└── worksheetIcons.test.ts           # Vite browser bundle icon export regression
```

`index.html`, the Vite/TypeScript/ESLint configuration, `package.json`, and `public/` remain in the frontend root. The generated build is `frontend/dist/`.

Root `src/` is the Forge backend. Root [shared/api.ts](shared/api.ts) defines request/response types used by both frontend and backend; frontend files import these with `import type`. Root `vitest.config.ts` configures the test runner.

## 2. Components and state ownership

The following tree describes connected mode. In preview, `App` lazily mounts `PreviewWorkbook` instead of `WorkbookShell`; it never mounts the connected loading, saving, query-execution or refresh hooks.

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
            ├── SpreadsheetGrid (only after loading succeeds; stays mounted under chooser)
            ├── WorksheetChooser (when Add is clicked)
            └── WorksheetTabs
```

“WorkbookShell” means the component assembling the spreadsheet screen. The bottom bar represents the one real worksheet. There is no multi-sheet session provider or additional worksheet persistence.

| Owner | State/responsibility |
|---|---|
| `WorkbookShell` | Instantiates `useSheet` once; holds selected-cell state/ref, the grid handle, and chooser visibility |
| `useSheet` | Load state, retry attempt, save status, the save queue and semantic cell state |
| `useCellQuery` | Basic filter selections, Basic request status, stale-request counter; executes both query modes |
| `useSheetSync` | Refresh request state and automatic refresh for each loaded grid |
| `CellQueryDialog` | Popup visibility, active Basic/JQL tab, and outside-click/Escape listeners |
| `QueryBuilder` | Renders the tab selected by the dialog |
| `BasicFilter` | Owns the open field pane |
| `FilterOptions` / `useFilterOptions` | Search text, fetched options, cache and lookup failures |
| `JqlEditor` | Raw text, raw-query pending state, and raw-query errors |
| `SpreadsheetToolbar` | Sum popup visibility and the query-control slot; other toolbar actions are unfinished |
| `SpreadsheetGrid` | Handsontable instance and translation of grid events into callbacks |

The grid receives one array built when loading succeeds. Handsontable mutates this array in place. Ordinary React rerenders retain the same array; constructing a fresh blank array during rendering would discard edits.

Only the grid wrapper accesses the Handsontable instance. Its `SpreadsheetGridHandle` exposes `isReady()`, `commitEdit()` and `writeCell(position, value, source)`. Preview navigation uses `commitEdit()` before changing views. Connected query/refresh hooks use semantic cell commands; the grid wrapper attaches their display/history adapter without exposing the Handsontable instance.

## 3. Loading and editing

```text
useSheet → api/sheets → invoke('getSheet') → backend
         ← { sheet: { id, name }, cells }
         → cellsToGrid → stable grid array → SpreadsheetGrid
```

The backend derives the project from Forge context and loads or creates its first sheet. `cellsToGrid` fills a 200 × 26 array. Manual and formula cells display their stored text; JQL cells initially display `JQL: <query>`. Query definitions are also collected in a map. The loaded definitions initialise `cellState`, which keeps semantic values separate from the mutable display array. Editing a JQL cell is still permitted.

`useSheet` ignores obsolete load responses, including the extra effect setup/cleanup in development StrictMode. Loading failures show Retry. The grid is not mounted until loading succeeds.

```text
User edit → Handsontable afterChange
          → changesToInputs → enqueue → saveQueue
          → api/cells → invoke('saveCells', { sheetId, cells })
```

User `edit`, `CopyPaste.paste`, `CopyPaste.cut` and `Autofill.fill` batches enter the semantic cell state and save queue. Unchanged values are skipped. Blank values become `kind: 'empty'`; other values become manual strings. Editing a JQL cell replaces it with manual text (or clears it).

The connected grid suppresses native value-only history entries for managed changes. One custom Handsontable action records each edit, paste or successful query, including its definition and displayed value. Undo/redo restores and saves the complete cell state. Refresh writes neither enqueue counts nor add history entries or clear redo. Preview retains its existing native value history.

The save queue sends the first edit immediately and allows one request at a time. Pending changes are merged by cell position; the latest pending edit wins. After a successful request, the next batch is sent.

A whole-request failure retains the affected edits, preserving newer pending values. It waits for another edit or Retry before sending again. A per-cell backend rejection retains an error but does not requeue the rejected value; the user must correct that cell. Retry cannot repair invalid data. Errors remain until the failed cells save successfully. Edits stay visible on save failure; there is no rollback. The status distinguishes uncommitted drafts, saving, failed saves and acknowledged saved changes. A pending older acknowledgement cannot mark newer edits saved.

Browser-supported unload paths warn while committed changes are unsaved or the active cell editor contains a changed draft. No save is attempted during unload. This cannot guarantee interception of Jira parent-page navigation. The chooser preserves the mounted sheet and does not discard pending work.

## 4. Basic filters and raw JQL

The Filter button opens `CellQueryDialog` and focuses its Basic tab. Basic/JQL tabs use linked tab panels, a single tab stop and Left/Right/Home/End navigation. Escape and Cancel restore the Filter trigger; outside clicks retain their destination focus. Basic offers Parent, Assignee, Status, Work type, and Labels, with Priority, Reporter, Components, and Fix versions under Add field.

Option lists come from `getFilterOptions`. Parent, Assignee, and Reporter use remote searches with a 250 ms delay for nonempty uncached queries. Other fields load a list and filter it in the browser. Stale replies are ignored. The cache belongs to a mounted field component: switching fields remounts it and discards its cache.

`jql.ts` quotes ordinary values, escapes quotes/backslashes, groups choices within a field using `IN`, and joins fields with `AND`. Pinned `currentUser()` and `EMPTY` choices are emitted as JQL expressions. An empty Basic selection produces an empty string; the backend scopes all queries to the current project.

The popup footer's **Save** action:

1. Captures the selected destination cell and generates Basic JQL.
2. Calls `runQuery({ metric: 'count', jql })`.
3. Checks the sheet session, cell revision and request identity; newer edits or queries invalidate an outstanding response. Basic selection changes also cancel its pending result.
4. Applies the returned count and query definition as one semantic cell action.
5. Enqueues `{ kind: 'jql', value: { jql, metric: 'count' } }` through the existing save queue.

The displayed result and saved definition are different data. Showing a count does not mean the asynchronous save has finished. The API marks counts as approximate; the UI displays the value without an approximation indicator.

The **JQL** tab contains an independent text editor. **Run query** trims the input, rejects empty text, and executes it against the cell selected when the request starts. It displays the count and saves the definition through the same queue. Its pending/error feedback stays in the editor.

Current interaction details:

- Basic and raw JQL are not converted or synchronised with each other.
- The footer Save appears only on the Basic tab. Empty Basic criteria are allowed and count the current project's issues; raw JQL uses its own Run query action.
- Cancel closes the popup; it does not revert Basic selections already held by the query hook.
- Closing the popup or switching away from raw JQL unmounts its editor and loses the unsaved raw text.
- Opening a query popup does not restore the selected cell's saved query into the controls.
- Changing selection while a query runs does not redirect that request to another cell.
- Saved filters is disabled. Count is the only implemented metric.

## 5. Refresh

After a grid loads, `useSheetSync` requests `refreshSheet`. The same backend operation is available through Refresh in the toolbar. The button is disabled while a refresh is pending.

The backend reruns saved JQL cells and returns results such as `{ cell: 'A1', ok: true, count: 7 }`. `cellReferenceToPosition` converts the address to zero-based coordinates. Successful results display a number; failed results display `#ERROR: <reason>`. Invalid address strings are skipped.

Writes use source `refresh` and do not enter the save queue. Request failure displays “Refresh failed. Please try again.” and logs the underlying error. There is no success banner.

Automatic refresh derives its pending state from the newly loaded array and publishes state when the request completes. Cleanup ignores obsolete automatic responses. Manual refresh uses an in-flight guard to avoid duplicate refresh requests. Both refresh paths wait for successful saves and capture per-cell revisions; responses apply only to unchanged JQL cells in the same session. An active editor is protected. Failed saves block refresh against stale stored definitions.

Refresh reads definitions already saved on the backend. It does not periodically poll Jira, merge other users' edits, or implement collaboration conflict handling. A count can change on screen before a query definition has finished saving.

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

CSS Modules sit beside their owning components; query components share `QueryBuilder.module.css`. Toolbar PNGs and filter SVG glyphs remain in use. `SpreadsheetGrid.css`, Handsontable's base/theme styles and grid configuration are unchanged.

`main.tsx` imports the official `@atlaskit/css-reset` before application/component styles and awaits `enableHostTheme()` before mounting React. The helper uses `view.theme.enable()` through the existing Bridge module, with an eight-second deadline so an unresponsive host cannot block startup indefinitely. Standalone Vite development (a top-level window) skips the host call; Vite embedded through Forge tunnel still enables theming. A host failure or timeout is logged and displays an appearance warning while allowing the spreadsheet to render. A standalone Vite page still needs Jira for real sheet APIs; there is no mock persistence.

`global.css` keeps a normal 100% root size and applies token-based body typography, text and surfaces. Workspace/query styles use design tokens, and Refresh uses Atlaskit's own appearance and interaction states. No custom font download is configured. The host's actual injected typography tokens and rendered font must be verified inside Jira; the presence of an Atlassian Sans font-family name alone does not prove that font was loaded.

### Worksheet chooser (connected mode)

The initial view remains the saved Blank Grid. Its tab uses the name returned by `getSheet`. Add opens **Blank Grid**, **From Jira**, **Sprint Capacity Planning**, and **Import CSV** cards. Every card currently opens **Not yet available**; Back returns to the cards, then to the sheet. Clicking the saved tab returns directly to the sheet. Escape follows the same Back behaviour.

The chooser covers the grid with its dimensions retained (`visibility: hidden`); it does not unmount or reload the grid, replace its data, or recreate the hooks/save queue. Toolbar interaction and the header's Refresh button are disabled while choosing; save and query errors remain visible. Pending sheet operations continue. No creation resolver is called.

For manual refinement, card copy and Pressable interaction tokens live in `WorksheetChooser.tsx`; layout/illustrations live in its CSS Module. The card layout wraps from four to two to one column. `WorksheetTabs` uses Atlaskit Button/IconButton. The bar orders fixed left-scroll/Add controls, a horizontally scrolling tab strip, then a fixed right-scroll control and live sheet count. Arrows scroll one strip width without selecting a worksheet and disable at the ends; trackpad scrolling and keyboard focus remain available. Selection/creation reveals the active tab, and resize observation updates overflow state. Only the strip scrolls; it does not call `scrollIntoView` or alter workbook sizing. The selected tab stays light blue with blue text in every interaction state and a 2px blue left-edge indicator; only its three-dot button darkens on hover. Inactive tabs turn light grey across the name and actions on hover, with a darker grey hover on the three-dot button. These styles use design tokens; no worksheet icon is added. Existing grid/query/toolbar functionality is retained; new metric, import, template and multi-sheet behaviours are deferred.

The worksheet icons are imported through local `icons.ts`. Their Atlaskit entry points use CommonJS; Vite 8 can expose `{ default: Icon }` to this ESM application, while Node tests return the component directly. The adapter accepts either form. The browser-bundle regression test checks the actual Vite output, since Node-only rendering did not catch the resulting `IconRenderer` crash.

### Development-only worksheet preview

Set `VITE_WORKSPACE_PREVIEW=true` in the Git-ignored `frontend/.env.development.local` and restart Vite (or `docker compose up` after stopping development). The flag also requires `import.meta.env.DEV`; production builds always use connected mode. See README for the full activation steps. No browser storage is used.

Preview starts with zero worksheets and the chooser. Blank Grid immediately creates `Sheet 1`, `Sheet 2`, etc. and activates it. From Jira, Sprint Capacity Planning and Import CSV only display “Not yet available”; Back returns to the chooser without creating a sheet. With sheets present, Back returns to the last active sheet, and the bottom tabs provide Add and per-sheet actions. Each three-dot popup opens upwards, right-aligned to its trigger and extending left. It shows Delete first (in red), then Rename, with grey item hover backgrounds and no sheet-name heading. Clicking outside or pressing Escape dismisses the popup without running either action. Opening an inactive tab’s popup does not select it. Double-clicking a tab name or choosing Rename from its popup edits it directly in the same Atlaskit text field with a blue focus border. Blur or Enter saves a valid name; an empty or whitespace-only inline edit cancels and restores the original name. Escape also cancels. Duplicate names (ignoring case and surrounding whitespace) open a “There was a problem” dialog: “A sheet with the name ‘{name}’ already exists. Please enter another name.” OK, close or Escape dismisses it and selects the attempted name in the inline field for correction; the stored name and worksheet data remain unchanged. Renaming an inactive tab through its popup does not switch worksheets; ordinary single-click selection is unchanged. These actions are available only when preview callbacks are supplied; connected mode remains unchanged.

`usePreviewWorkbook` owns a separate cell array and stable ID for every worksheet. Only the active Handsontable grid mounts, keyed by sheet ID; the chooser mounts no grid. Before navigation, the grid handle commits the current edit. Tab switches recreate the grid from that worksheet's array, preserving values and the selected-cell marker; undo/redo history may reset. Renaming trims whitespace and rejects empty or case-insensitively duplicate names. Deletion always requires a confirmation dialog: “Delete {worksheet name}?” and “Are you sure you want to delete this sheet?”, with a red warning icon, close button, a standard Atlaskit subtle Cancel button (neutral text, no border, grey hover) and red Delete. Cancel, close and Escape preserve the worksheet; only the confirmation’s Delete removes it. Both deletion and duplicate-name dialogs now use `@atlaskit/modal-dialog` with its header, title, body, footer, blanket and focus management. They retain custom close buttons on the right and a standard subtle Cancel action and locally styled OK action. Their shared Atlaskit backdrop covers the Forge canvas, not Jira’s parent navigation. Both dialogs are vertically centred within the Forge canvas, using a CSS override scoped to their Atlaskit positioners; Atlaskit still controls responsive size limits. An inactive deletion preserves the active sheet; an active deletion selects the right neighbour, then the left, or returns to the empty chooser. Reload discards all preview worksheets.

The existing toolbar and Basic/Raw JQL popup stay accessible, including while choosing a sheet. Query drafts are UI-only and are not saved as cell queries. Optional availability props disable Basic Save, Run query and Refresh; field/search UI and built-in pinned choices remain, with an explanation that Jira-backed choices are unavailable. `FilterOptions` passes a null field to the unchanged lookup hook, so it makes no request. Preview does not load/save sheets, execute queries, refresh, or fetch filter options, and never fabricates Jira results. Forge theme initialisation remains enabled inside Jira; it is host appearance integration, not a data request.

`main.tsx` configures `@atlaskit/platform-feature-flags` before React starts, enabling only `platform_design_system_team_portal_logic_r18_fix`. The installed portal's default path removes its container during React 18 StrictMode effect replay; the enabled Atlaskit path reattaches it correctly. StrictMode remains enabled. The feature-flag package is an explicit pinned frontend dependency (2.2.1), already present transitively; no installed package versions changed. This configuration applies to Atlaskit portals throughout the Custom UI. The installed modal's `react-scrolllock` currently emits a development-only `LockToggle.defaultProps` deprecation warning; rendering and dismissal were verified despite it.

Dialog styling is local to `PreviewWorkbook.module.css`; tab styling stays in `WorksheetTabs.module.css`. Rename uses the installed Atlaskit textfield; both confirmation dialogs use the installed Atlaskit modal. Shared components retain connected defaults when optional preview props are omitted.

### Visual verification boundary

The Forge project page uses `layout: blank`. The Spreadsheets heading is our own React heading in `WorkbookHeader`, with a bordered Refresh Jira data button and an icon-only Export button on the right. Export is a visual placeholder with no action; both buttons are hidden until a worksheet exists. Refresh is hidden until a worksheet exists, disabled in preview, and retains its connected callback and loading state. The chooser uses an `h2` beneath the page heading.

`global.css` gives the root `height: 100vh` with `box-sizing: border-box` and 24px padding included in that height. The header and workbook form a flex column; toolbar, status messages and tabs retain their natural heights, while the grid area takes the remaining space with `min-height: 0`. Handsontable keeps its existing internal scrolling and configuration. The bottom padding reserves a 24px gap below the workbook. There are no JavaScript viewport calculations or iframe-resizer API calls. The temporary ruler/rectangle and sizing helper have been removed. The user verified that the blank-layout diagnostic fit inside Jira without outer scrolling; the restored full workspace still requires visual verification there.

Automated tests cover navigation, persistence/request continuity, and theming startup. They do not establish visual parity with Jira. Compare reset-before/reset-after rendering inside Jira at the same viewport and zoom: actual font family/weights, control heights, spacing, popup position, grid selection/editing, hover/focus states, and host light/dark changes. Handsontable retains its existing theme and may differ from native Jira. No connected browser was available during this implementation, so these visual checks remain unverified.

## 7. Test coverage

See the README for commands and test commands.

While the Phase 1 UI design is being refined, prioritise these checks:

- Render the app inside Jira and compare typography, spacing, colours, sizing, hover and keyboard focus with native Jira and Atlassian Design System conventions.
- Preserve the existing Blank Grid: load saved data, select/edit cells, save and reload, and exercise the existing query popup and refresh behaviour.
- Smoke-test the saved worksheet tab, Add button, four creation cards, unavailable states and Back navigation; returning to the grid must retain its data.
- Run focused regression checks and applicable lint/type/build checks. Report actual failures and identify expectations made outdated by approved UI changes; update those expectations only to reflect the approved behaviour, never to conceal regressions.

Defer a comprehensive frontend test review, restructuring and broad coverage expansion until the UI design stabilises. Report Jira/browser verification separately from automated checks, including any browser access limitations. Continue the Phase 1 UI and Atlassian Design System work without unrelated infrastructure or testing refactors.

The unit tests cover grid conversion, change-source filtering, refresh references, save ordering/retries, and Basic JQL generation. Headless React tests exercise the extracted hooks with fake APIs and grid handles. They do not verify Handsontable rendering, CSS, or actual Forge/Jira integration.

Dialog tests cover the tab-specific Save action; hook tests include project-wide Basic queries and blank raw-JQL protection. The separate Playwright suite in `frontend/browser-tests/` mounts real components and Handsontable with controlled Forge responses, covering history, races, save feedback and DOM keyboard/focus behaviour. Jira integration still needs separate verification; see README.md for browser commands and Docker limitations.

## 8. Current boundaries

- Connected mode has one fixed-size saved sheet and a presentation-only chooser. Development preview supports multiple Blank Grids only in memory; no persistent multi-sheet backend exists.
- Copy/paste toolbar buttons, bold, italic, and font colour have no action handlers. Font size logs its selection; the sum popup displays “Content”. Grid clipboard handling remains Handsontable's responsibility.
- Formula cells display text; no formula engine is configured.
- Formatting fields exist in returned cell types, but this UI does not apply or save formatting.
- Query cells are editable, and raw/Basic query settings are not restored from the selected cell.
- No periodic synchronisation, collaboration merge, or import/export.
- Pending saves live in memory; leaving or reloading the page can lose unfinished work.
- The build can warn about the large Handsontable-containing bundle. The warning is not suppressed.

## 9. Target MVP multi-sheet behaviour (living)

**Current target behaviour for the completed MVP, not a record of what is currently implemented.** The four creation options are **Blank Grid**, **From Jira**, **Sprint Capacity Planning**, and **Import CSV**. This section may evolve as frontend and backend integration decisions are made.

| Scenario | Expected behaviour |
|---|---|
| First visit, zero worksheets | Display the four worksheet creation options; do not automatically create a Blank Grid. |
| First worksheet created successfully | Open the new worksheet and display the bottom tab bar. |
| Reopen project with one worksheet | Automatically open the existing worksheet. |
| Reopen project with multiple worksheets | Open the first worksheet by saved `sheet_order` (ascending). |
| Click another worksheet tab | Switch to the selected worksheet and display its content and worksheet-specific toolbar. |
| Click `+` | Display the four worksheet creation options. |
| Click Back from Add Sheet | Return to the previously active worksheet without creating anything. |
| Click Back from a creation configuration screen | Return to the four creation options. |
| Cancel or fail worksheet creation | Preserve all existing worksheets and data; do not add a tab. Show an error for failure. |
| Create an additional worksheet successfully | Append its tab at the end of the existing tab order and automatically activate it. |
| Reorder worksheet tabs | Not supported in the MVP. Tabs stay in their saved order; drag-and-drop reordering is out of scope. |
| Rename a worksheet | Update and persist the worksheet name and tab label. |
| Click Delete on any worksheet (including an empty one) | Display a confirmation dialog stating that deletion is permanent and cannot be undone. |
| Cancel worksheet deletion | Close the confirmation dialog without changing data or tabs. |
| Confirm worksheet deletion | Delete only that worksheet and its associated saved data, after handling pending saves. Preserve the relative order of all remaining tabs. |
| Delete an inactive worksheet | Keep the current active worksheet open. |
| Delete the active worksheet, with other worksheets remaining | Open the tab immediately to the right; if none exists, open the tab to the left. |
| Delete the active worksheet, with no other worksheets remaining | Display the four worksheet creation options. No worksheet tabs remain. |
| Worksheet deletion fails | Keep the tab visible and show an actionable error/retry option. |
| Delete a worksheet with pending saves | Wait for the outstanding saves or require the user to resolve save failures; never silently discard unsaved edits. |
| Switch worksheets while autosaving | Pending/in-flight saves remain associated with the original `sheetId` and are not discarded. |
| Switch worksheets while a JQL query runs | The result remains associated with the originating worksheet and target; it must not write into the newly active worksheet. |
| Switch worksheets while Jira refresh runs | Obsolete responses must not overwrite the active worksheet or its unsaved manual edits. |
| Save fails for an inactive worksheet | Retain that worksheet's error and retry state; do not show the error as belonging to another sheet. |
| Return to a previously opened worksheet | Restore its saved and pending content, with per-sheet selection where practical. Switching may reset Handsontable undo/redo history for the MVP. |
| Click Refresh Jira data | Refresh only the active Jira-connected worksheet, preserving unsaved manual edits. |
| Open Blank Grid | Shared editable grid and cell-level Jira Query, including Metric when that control is implemented. |
| Open Import CSV worksheet | Independent editable grid; cell-level Jira Query and Metric when implemented. CSV contains values, not Excel formatting. |
| Open From Jira worksheet | Jira-owned fields are read-only; custom columns are editable; a sheet-level Jira filter is available without a Metric dropdown. |
| Open Sprint Capacity Planning | Predefined Jira-derived sprint/assignee fields, manual-only Available Hours and editable custom columns; no generic Jira Query control or Metric dropdown. |
| Reload Jira | Restore all persisted worksheets and open the first worksheet in saved tab order. |
| Jira data changes while a worksheet is closed | Store the updated Jira-derived data and show an updated-since-last-visit notification when the relevant user returns, per approved Strategy A. |

**Change policy:** This is a living target-behaviour table. Update it when the team agrees to refine a user-visible requirement or integration behaviour; do not automatically rewrite it to match unfinished code or temporary preview limitations.

## Appendix A. Future architecture direction

**Proposed target, not an inventory of implemented functionality.** This annotated tree shows where responsibilities can belong as the application grows. Create files when their functionality is implemented; do not create empty placeholders to match the tree. Names, file counts, and component boundaries may evolve as the team learns more.

Use the responsibilities as guidance. For example, the existing `WorksheetTabs` and `WorksheetChooser` can fulfil the proposed `SheetTabBar` and `CreateSheetDialog` roles without being renamed. Existing useful files and tests omitted from this illustration, such as `useCellQuery.ts` and `tsconfig.test.json`, should remain unless a specific change makes them unnecessary. This appendix is not a removal checklist or a request for another reorganisation.

**Import scope note:** Section 9 currently describes an Import CSV MVP option. This longer-term tree and [the target presenter workflows](docs/demo3.md) describe Excel import and CSV/PDF export. Keep that distinction explicit and resolve the intended import format before implementing that feature; this appendix does not change the MVP behaviour table.

### Principles to preserve

- Keep a feature's React components, hooks, logic, types, and styles together. Use `workbook/` to compose the screen and coordinate its parts.
- Reuse one grid and toolbar across sheet behaviours: blank/editable, Jira table, and sprint capacity. Imported files produce ordinary editable sheets; feature-specific rules belong with the relevant feature.
- Keep sheet sessions and pending saves associated with their originating sheet across tab changes. Late query or refresh responses must not overwrite another sheet or newer edits.
- Query builders edit drafts; their enclosing dialogs own submission. Toolbar controls receive commands rather than calling Forge or accessing Handsontable directly.
- Keep direct Forge Bridge access in `api/`, and add operations only when supported backend contracts exist. Keep Jira execution, project scoping, and persistence in the backend.
- Keep component styling beside its owner. `global.css` can contain document sizing, resets, base typography, and a theme-aware page background. Retain existing assets until their consumers are replaced or confirmed unused.

### Illustrative complete target tree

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
