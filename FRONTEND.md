# Frontend guide

The frontend is a React 18 + TypeScript application built with Vite and embedded in Jira through Forge Custom UI. It currently displays one project sheet: a fixed 200 × 26 Handsontable grid, a toolbar, a Basic/raw JQL filter popup, and a bottom worksheet bar. Atlaskit supplies controls such as buttons, selects, and the sum popup.

The application loads saved cells, saves user edits, inserts Jira issue counts into selected cells, and refreshes saved queries automatically after loading or when Refresh is clicked. The worksheet bar shows the existing saved sheet and an Add button. The four-option chooser is UI only; creating additional worksheets, spreadsheet calculations, and import/export are not implemented.

This guide describes the implemented frontend. Backend details are in [BACKEND.md](BACKEND.md). Setup, command references, validation, Docker, Git, and deployment workflows live in [README.md](README.md).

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
│   │   ├── WorksheetChooser.tsx      # UI: creation cards and availability state
│   │   ├── WorksheetChooser.module.css
│   │   ├── WorksheetTabs.tsx         # UI: saved sheet, Add button and count
│   │   ├── WorksheetTabs.module.css
│   │   ├── icons.ts                 # Unwrap Atlaskit CommonJS icon exports for Vite 8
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
├── cellQueryDialog.test.ts           # Basic/JQL tab-specific actions
├── grid.test.ts                     # Cell conversion, change sources, refresh references
├── saveQueue.test.ts                # Ordering, merging, retry, rejection handling
├── filter.test.ts                   # Basic filter → JQL generation
├── sheetHooks.test.ts               # Query targeting and refresh/load/save lifecycles
├── bridgeTheme.test.ts              # Host theme initialisation and failure propagation
├── workbookShell.test.ts            # Chooser navigation preserves mounted sheet operations
├── worksheetComponents.test.ts      # Real Atlaskit component server rendering
└── worksheetIcons.test.ts           # Vite browser bundle icon export regression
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
            ├── SpreadsheetGrid (only after loading succeeds; stays mounted under chooser)
            ├── WorksheetChooser (when Add is clicked)
            └── WorksheetTabs
```

“WorkbookShell” means the component assembling the spreadsheet screen. The bottom bar represents the one real worksheet. There is no multi-sheet session provider or additional worksheet persistence.

| Owner | State/responsibility |
|---|---|
| `WorkbookShell` | Instantiates `useSheet` once; holds selected-cell state/ref, the grid handle, and chooser visibility |
| `useSheet` | Load state, retry attempt, save errors, the save queue, query-definition map |
| `useCellQuery` | Basic filter selections, Basic request status, stale-request counter; executes both query modes |
| `useSheetSync` | Refresh request state and automatic refresh for each loaded grid |
| `CellQueryDialog` | Popup visibility, active Basic/JQL tab, and outside-click/Escape listeners |
| `QueryBuilder` | Renders the tab selected by the dialog |
| `BasicFilter` | Owns the open field pane |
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

CSS Modules sit beside their owning components; query components share `QueryBuilder.module.css`. Toolbar PNGs and filter SVG glyphs remain in use. `SpreadsheetGrid.css`, Handsontable's base/theme styles and grid configuration are unchanged.

`main.tsx` imports the official `@atlaskit/css-reset` before application/component styles and awaits `enableHostTheme()` before mounting React. The helper uses `view.theme.enable()` through the existing Bridge module, with an eight-second deadline so an unresponsive host cannot block startup indefinitely. Standalone Vite development (a top-level window) skips the host call; Vite embedded through Forge tunnel still enables theming. A host failure or timeout is logged and displays an appearance warning while allowing the spreadsheet to render. A standalone Vite page still needs Jira for real sheet APIs; there is no mock persistence.

`global.css` keeps a normal 100% root size and applies token-based body typography, text and surfaces. Workspace/query styles use design tokens, and Refresh uses Atlaskit's own appearance and interaction states. No custom font download is configured. The host's actual injected typography tokens and rendered font must be verified inside Jira; the presence of an Atlassian Sans font-family name alone does not prove that font was loaded.

### Worksheet chooser (Phase 1 UI)

The initial view remains the saved Blank Grid. Its tab uses the name returned by `getSheet`. Add opens **Blank Grid**, **From Jira**, **Sprint Capacity Planning**, and **Import CSV** cards. Every card currently opens **Not yet available**; Back returns to the cards, then to the sheet. Clicking the saved tab returns directly to the sheet. Escape follows the same Back behaviour.

The chooser covers the grid with its dimensions retained (`visibility: hidden`); it does not unmount or reload the grid, replace its data, or recreate the hooks/save queue. Toolbar interaction is disabled while choosing; save and query errors remain visible. Pending sheet operations continue. No creation resolver is called.

For manual refinement, card copy and Pressable interaction tokens live in `WorksheetChooser.tsx`; layout/illustrations live in its CSS Module. The card layout wraps from four to two to one column. `WorksheetTabs` uses Atlaskit Button/IconButton. Existing grid/query/toolbar functionality is retained; new metric, import, template and multi-sheet behaviours are deferred.

The two worksheet icons are imported through local `icons.ts`. Their Atlaskit entry points use CommonJS; Vite 8 can expose `{ default: Icon }` to this ESM application, while Node tests return the component directly. The adapter accepts either form. The browser-bundle regression test checks the actual Vite output, since Node-only rendering did not catch the resulting `IconRenderer` crash.

### Visual verification boundary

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

Dialog tests cover the tab-specific Save action; hook tests include project-wide Basic queries and blank raw-JQL protection. Actual browser rendering and Jira integration need separate verification.

## 8. Current boundaries

- One fixed-size sheet with a presentation-only tab/chooser; no additional sheet creation, switching, renaming or deletion.
- Copy/paste toolbar buttons, bold, italic, and font colour have no action handlers. Font size logs its selection; the sum popup displays “Content”. Grid clipboard handling remains Handsontable's responsibility.
- Formula cells display text; no formula engine is configured.
- Formatting fields exist in returned cell types, but this UI does not apply or save formatting.
- Query cells are editable, and raw/Basic query settings are not restored from the selected cell.
- No periodic synchronisation, collaboration merge, save-completion indicator, or import/export.
- Pending saves live in memory; leaving or reloading the page can lose unfinished work.
- The build can warn about the large Handsontable-containing bundle. The warning is not suppressed.

## 9. Target multi-sheet workspace behaviour (MVP, not yet implemented)

**Planned behaviour, not current functionality.** The current Phase 1 UI has one real saved Blank Grid and a presentation-only worksheet chooser/tab bar. The behaviours below describe the intended multi-sheet experience once the corresponding backend and frontend features are implemented. The four creation options are **Blank Grid**, **From Jira**, **Sprint Capacity Planning**, and **Import CSV**.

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
| Create an additional worksheet successfully | Add its tab and automatically activate the new worksheet. |
| Rename a worksheet | Update and persist the worksheet name and tab label. |
| Click Delete on any worksheet (including an empty one) | Display a confirmation dialog stating that deletion is permanent and cannot be undone. |
| Cancel worksheet deletion | Close the confirmation dialog without changing data or tabs. |
| Confirm worksheet deletion | Delete only that worksheet and its associated saved data, after handling pending saves. |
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

**Scope:** Actual worksheet management, independent per-sheet state, supported templates and import, and Strategy A realtime/return notifications require later implementation work. This table does not assert those behaviours are already built.

Update this guide when an implemented change materially affects how the frontend is understood; routine internal changes do not require documentation edits. Describe implemented behaviour here and keep proposed features in their own specifications.
