# Workbook behaviour and implementation status

This living document owns workbook behaviour, feature-specific interactions and current frontend/backend implementation status. Shared frontend architecture and development guidance belong in [FRONTEND.md](FRONTEND.md). Each numbered subsection states the **target behaviour**; its two bullets describe the **current frontend and backend**, each with **Status**, **How** (the implementation path, or “Not implemented yet”) and **Why**. Unimplemented approaches are explicitly labelled as target/proposed rationale, not completed work.

**How to read each frontend/backend entry:**

- **Status:** Is the functionality implemented?
- **How:** How does the code implement it? Identify the existing implementation, or state “Not implemented yet”.
- **Why:** Why was the approach described in **How** chosen? Explain the problem it solves or the tradeoff behind that implementation, rather than simply why the feature is useful. If no implementation exists, state “Not implemented yet” or explicitly label any proposed rationale.

**Status meanings:**
- **✅ Implemented** means the described frontend or backend capability exists; it does not imply end-to-end integration or verification inside Jira or on hosted Forge SQL.
- **❌ Not implemented** includes UI placeholders: controls without backend integration do not count as an implemented workflow.
- **❌ Not fully implemented** means some functionality exists but the described capability remains incomplete.
- **✅ No backend work required** means the action is frontend-only, not that a backend operation exists. Details beside each status explain the remaining gaps.

**Current integration boundary:** Saved Blank Grid listing, creation, loading, switching, saves and Count query/refresh use explicit worksheet IDs. One active grid uses retained per-sheet sessions. Persisted rename/delete use typed errors and pending-save coordination; the other three creation workflows remain placeholders. Development and deployment use the same backend-connected frontend. Deployed-build integration, full-workspace visual parity, concurrent hosted creation, hosted partial-failure recovery and cross-browser races remain unverified in Jira. Each installation must complete its database prerequisites; see [BACKEND.md](BACKEND.md).

**References and ownership:**
- [FRONTEND.md](FRONTEND.md) describes shared frontend structure, implementation boundaries and verification guidance
- [BACKEND.md](BACKEND.md) describes SQL and backend details
- [shared/api.ts](shared/api.ts) owns request/response contracts

**Unresolved import scope:** The existing UI and former section 9 name **Import CSV**; the target presenter workflows name **Import Excel** (and call Blank Grid **Blank Workbook**). Keep this distinction explicit until the team resolves import scope. The immediate integration milestone remains saved Blank Grids; the other three creation workflows are deferred.

**Change policy:** Update implementation descriptions/statuses when code changes. Change target behaviour only when the team agrees a requirement change; do not rewrite it to match unfinished code. Preserve meaningful failure and concurrency requirements. Verification limits belong beside the relevant status.


**Page organisation:** Sections 1–5 describe the creation chooser and each worksheet page, including its toolbar behaviour. “Page” describes a user-visible view, not a separate implemented route or component. Sections 6–7 cover shared header/tab behaviour and data operations so they are not duplicated under every page. Placeholder screens are not implemented worksheet pages.

## 1. Creation chooser

One shared chooser has two states, determined by whether any worksheets exist. Both show the same four cards: Blank Grid, From Jira, Sprint Capacity Planning and Import CSV. Navigation within an option’s own screen is documented under that worksheet page, not here.

### 1.1 No worksheets

**Target:** Show the four creation cards with **no bottom tabs and no Back button**. Do not automatically create a Blank Grid. This state applies whenever the workspace is empty, including after deleting the last worksheet. Keep the shared toolbar visible; header Refresh and Export are hidden because no worksheet exists. Successful Blank Grid creation opens the first worksheet and reveals its tab. If creation fails, keep the chooser visible, show an error and do not add a tab.

- **Frontend:** Connected startup shows the empty chooser only after a successful empty list response. Tabs, Back and header actions are absent. The toolbar remains visible but inert. List failure shows Retry; creation failure preserves the chooser.
  - **Status:** ✅ Implemented — connected code; live Jira verification pending.
  - **How:** `useWorkbook` subscribes to `workbookState`, which calls `listSheets` and distinguishes loading, error and empty states. `WorkbookShell` conditionally supplies Back and renders tabs/header actions from the returned list.
  - **Why:** A separate list state prevents failed requests from being mistaken for an empty project; conditional navigation avoids a Back action with no worksheet destination.
- **Backend:** `listSheets` returns an empty array for a project with no worksheets and never creates one. `createSheet` creates a Blank Grid only when explicitly requested and returns success after insertion; failures propagate to the caller.
  - **Status:** ✅ Implemented — list/create operations exist; frontend integrated for Blank Grids; live verification pending.
  - **How:** The `listSheets` resolver gets the trusted project context and calls `listProjectSheets`; the repository filters by `project_id`, returning `{ sheets: [] }` when empty. `createSheet` calls `addSheet`, which returns only after insertion and retries only recognised name/order conflicts. See section 2.1 for the creation implementation. Displaying the chooser/toolbar requires no additional backend operation.
  - **Why:** A read-only list lets the frontend distinguish an empty workspace without creating unwanted data. Returning creation success only after insertion prevents a failed request from being represented as a saved tab; unrelated database errors must surface rather than be hidden by retries.

### 1.2 Existing worksheets

**Target:** Clicking `+` opens the same four creation cards with **existing tabs and a Back button visible**. Back returns to the previously active worksheet; clicking a tab opens that worksheet. Opening or leaving the chooser creates nothing and preserves existing data. Successful Blank Grid creation appends and activates the new worksheet. If creation fails, keep the chooser and existing tabs/data intact and show an error. Keep the shared toolbar visible; its current interaction differences are recorded below.

- **Frontend:** The chooser preserves existing saved tabs and the previous worksheet. Back/tab selection returns without creating. Creation blocks repeat submissions and navigation; uncertain outcomes reload the list. The toolbar and Refresh are disabled while choosing.
  - **Status:** ✅ Implemented for connected Blank Grids — live verification pending.
  - **How:** `workbookState` retains `activeId` and sessions while `isChoosing` is true. `WorkbookShell` commits the editor before navigation; creation and reconciliation guards disable controls until the outcome is known. Sessions are not disposed on tab switches.
  - **Why:** Retaining sessions makes the chooser temporary navigation without losing pending writes. Blocking creation until reconciliation prevents an automatic duplicate after a lost response.
- **Backend:** Entering or leaving the chooser does not mutate saved worksheets. Existing list/load operations support retrieving tabs and a selected worksheet; explicit `createSheet` requests append a persisted Blank Grid. Navigation alone does not call creation.
  - **Status:** ✅ Implemented — list/load/create operations exist; frontend integrated for Blank Grids; live verification pending. No backend mutation is required for opening the chooser or pressing Back.
  - **How:** `listSheets` returns stable saved order; `getSheet({ sheetId })` checks project ownership and loads that sheet’s cells. `createSheet({ type: "blank" })` inserts at the end and returns metadata only after success. Its bounded retries handle name/order collisions; other failures propagate. No chooser-open or Back resolver exists or is needed.
  - **Why:** Explicit sheet IDs keep loads associated with the selected worksheet. Separating navigation from creation avoids accidental writes when users return to an existing sheet; database-controlled append positions handle concurrent creation safely, subject to the migration and verification requirements in section 2.1.

## 2. Blank Grid page

### 2.1 Creating a Blank Grid

**Target:** First worksheet created successfully: Open the new worksheet and display the bottom tab bar. Create an additional worksheet successfully: Append its tab at the end of the existing tab order and automatically activate it.

- **Frontend:** Blank Grid invokes persisted creation once, appends the returned tab and opens it. A load failure after successful creation retains the tab and retries loading that ID.
  - **Status:** ✅ Implemented — mocked integration verified; hosted SQL/Jira pending.
  - **How:** `workbookState.createBlank` guards repeated calls, invokes `createSheet({ type: "blank" })`, adds the returned metadata in backend order and creates/loads its session. On an uncertain failure it reconciles with `listSheets` before permitting another attempt.
  - **Why:** Separate creation and loading states prevent a failed load from creating an extra worksheet. Reconciliation avoids blindly replaying an uncertain mutation.
- **Backend:** `createSheet({ type: "blank" })` claims a project-specific `Sheet N` name and inserts after the current last position. Unique name/position indexes reject collisions; each retry claims a fresh name and rereads the end, up to five attempts. Success is returned only after insertion. Name numbers may have gaps.
  - **Status:** ✅ Implemented — requires the `v3_008` unique-position migration; simultaneous creation on hosted Forge SQL remains unverified.
  - **How:** `addSheet` in [sheet.ts](src/services/sheet.ts) rejects non-blank types, claims `projects.next_sheet_number` through a conditional update in [sheets.ts](src/repositories/sheets.ts), reads the current last order and inserts a UUID-backed sheet at `last.order + 1` (or 0). The unique name/order indexes reject collisions; a retry repeats the claim and order lookup.
  - **Why:** Concurrent requests can read the same last position. Database uniqueness arbitrates competing inserts; rereading on retry appends after intervening creations. Bounded retries surface contention instead of looping indefinitely. See BACKEND.md for duplicate-position preflight before running the migration.

### 2.2 Blank Grid worksheet behaviour

**Target:** Open Blank Grid: Shared editable grid and cell-level Jira Query, including Metric when that control is implemented.

- **Frontend:** Blank Grid reuses Handsontable, the toolbar and Basic/raw cell-level Count queries. The Metric dropdown and other missing spreadsheet features remain unfinished.
  - **Status:** ❌ Not fully implemented — connected Blank Grid editing/Count works; additional metrics remain pending.
  - **How:** `WorkbookShell` renders only the active grid using a retained session from `workbookState`; `useSheet` adapts that session to grid changes and status controls. Existing query/refresh hooks use its retained controllers.
  - **Why:** The session outlives the grid instance, allowing the existing UI to be reused without losing worksheet-specific state.
- **Backend:** The creation contract accepts only `type: "blank"`; loading, manual/JQL saves and Count query execution exist.
  - **Status:** ❌ Not fully implemented — Blank Grid backend operations exist; other metrics and formula saving are not implemented.
  - **How:** [sheet.ts](src/resolvers/sheet.ts) exposes create/load/save operations backed by [sheet.ts](src/services/sheet.ts); `runCountQuery` in [query.ts](src/services/query.ts) supplies scoped Count results. Other metrics and formula writes are not implemented yet.
  - **Why:** The minimum persisted worksheet type can use the existing cell model without inventing results for unfinished features.

### 2.3 Blank Grid toolbar behaviour

**Target:** Use the shared editing toolbar with cell-level Basic/raw Jira Query and a Metric control when implemented. Keep header Refresh/Export distinct from the editing toolbar.

- **Frontend:** The toolbar displays Copy, Paste, Bold, Italic, font size, font colour, Filter and Sum. These visible controls are not all functional: formatting/clipboard buttons have no action handlers, font size only logs a selection, and Sum opens placeholder content. Filter uses the active worksheet’s cell query callbacks.
  - **Status:** ❌ Not fully implemented — toolbar UI and existing Count query handling exist; editing actions and Metric remain unfinished; connected sessions are integrated.
  - **How:** [SpreadsheetToolbar.tsx](frontend/src/features/toolbar/SpreadsheetToolbar.tsx) composes Atlaskit controls and accepts `queryControl`. `WorkbookShell` injects `CellQueryDialog` with callbacks from `useCellQuery`. Grid-native editing/clipboard behaviour is separate from these unimplemented toolbar buttons. Filter opens Basic. Save appears only on Basic and permits empty criteria to count the current project's issues; raw JQL uses Run query, trims input and rejects empty text. The modes are not synchronised. Cancel closes the popup without reverting Basic selections; closing it or leaving raw JQL loses unsaved raw text. Opening the popup does not restore the selected cell's saved query. Saved filters is disabled. Basic/JQL use linked tab panels and one tab stop, with Left/Right/Home/End navigation. Escape/Cancel restore Filter focus; outside clicks retain their destination focus.
  - **Why:** An injected query control allows the same toolbar presentation to be reused while its enclosing worksheet owns query actions and cell state. A visible button alone does not establish an editing implementation.
- **Backend:** Existing Count queries and manual/JQL cell saves support part of the intended toolbar workflow. There are no separate Copy/Paste/Bold/Sum resolvers.
  - **Status:** ❌ Not fully implemented — Count and existing saves are available; other metrics and formula writes are missing.
  - **How:** `runQuery` invokes `runCountQuery` for project-scoped counts; `saveCells` validates and saves supported cell inputs. See the shared saving/query section for execution and persistence details. Missing toolbar operations are not implemented yet.
  - **Why:** Jira execution and persistence remain behind validated backend operations, while local editing controls belong to the frontend; missing operations must not be inferred from toolbar appearance.

## 3. From Jira page

### 3.1 From Jira worksheet behaviour

**Target:** Open From Jira worksheet: Jira-owned fields are read-only; custom columns are editable; a sheet-level Jira filter is available without a Metric dropdown.

- **Frontend:** The From Jira card opens Not yet available with Back; it does not create a table.
  - **Status:** ❌ Not implemented — placeholder only.
  - **How:** Not implemented yet — the card only opens the shared Not yet available state.
  - **Why:** Target rationale: read-only Jira-owned fields and separate editable custom columns make ownership clear; a sheet filter differs from a cell aggregate query.
- **Backend:** No From Jira worksheet creation workflow exists. The current creation contract supports only Blank Grid.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — no From Jira worksheet creation or issue-table persistence workflow exists.
  - **Why:** Proposed rationale: this sheet type needs Jira row ownership and custom-data preservation rules; the existing Count query endpoint is not a full issue-table implementation.

### 3.2 From Jira toolbar behaviour

**Target:** Provide a sheet-level Jira filter without a Metric dropdown. Jira-owned fields stay read-only; editing actions must respect custom-column ownership.

- **Frontend:** There is no From Jira worksheet page or sheet-level filter toolbar. Selecting the card shows the chooser’s unavailable state, not an implemented Jira-table toolbar.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — the surrounding shared toolbar on the placeholder is not a From Jira toolbar.
  - **Why:** Proposed rationale: a sheet-level filter changes the issue table, whereas a cell query inserts an aggregate into one cell; those actions need different controls.
- **Backend:** No From Jira sheet-filter/update workflow exists.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet.
  - **Why:** Proposed rationale: applying a table filter must preserve the defined ownership and custom-data rules; the existing Count endpoint cannot implement issue-row updates.

## 4. Sprint Capacity Planning page

### 4.1 Sprint Capacity Planning behaviour

**Target:** Open Sprint Capacity Planning: Predefined Jira-derived sprint/assignee fields, manual-only Available Hours and editable custom columns; no generic Jira Query control or Metric dropdown.

- **Frontend:** The Sprint Capacity Planning card opens Not yet available with Back; no planning worksheet is created.
  - **Status:** ❌ Not implemented — placeholder only.
  - **How:** Not implemented yet — the card only opens the shared Not yet available state.
  - **Why:** Target rationale: a dedicated planning interface distinguishes Jira-derived fields from manually entered capacity instead of presenting generic query/metric controls.
- **Backend:** No sprint-capacity worksheet creation workflow exists. The current creation contract supports only Blank Grid.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — no sprint-capacity worksheet workflow exists.
  - **Why:** Proposed rationale: sprint-derived data and editable capacity have different ownership rules that cannot be supplied by creating an ordinary blank sheet alone.

### 4.2 Sprint Capacity Planning toolbar behaviour

**Target:** Do not expose a generic Jira Query or Metric control on the planning worksheet. Editing controls must respect Jira-derived fields and the manual-only Available Hours/custom columns.

- **Frontend:** No planning worksheet toolbar is implemented. The placeholder is still part of the chooser and does not establish sprint-specific control availability.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet.
  - **Why:** Proposed rationale: the worksheet’s sprint configuration owns its Jira-derived data; a generic cell-query control would not represent that workflow.
- **Backend:** No sprint-specific toolbar/data-update workflow exists.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet.
  - **Why:** Proposed rationale: sprint-derived values and manual capacity require distinct update rules rather than a generic aggregate write.

## 5. Import page — CSV / Excel scope unresolved

### 5.1 Import worksheet behaviour — format unresolved

**Target:** Open Import CSV worksheet: Independent editable grid; cell-level Jira Query and Metric when implemented. CSV contains values, not Excel formatting.

- **Frontend:** The card is currently labelled Import CSV and opens Not yet available with Back. No import parser or imported worksheet is created.
  - **Status:** ❌ Not implemented — placeholder only.
  - **How:** Not implemented yet — the card only opens the shared Not yet available state; there is no import parser.
  - **Why:** Target rationale: imported values should become an independent editable sheet. CSV versus Excel scope must be resolved before implementation, not silently decided by the card label.
- **Backend:** No import creation workflow is implemented; `createSheet` accepts only Blank Grid.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — no import workflow exists.
  - **Why:** Proposed rationale: imported content needs a defined format and validated persistence path. The target presenter workflows specify Import Excel, while the moved section 9 requirement specifies CSV.

### 5.2 Import worksheet toolbar behaviour

**Target:** For the existing CSV target, use the shared editable-grid toolbar with cell-level Jira Query and Metric when implemented. Import format remains unresolved; no Excel formatting support is implied.

- **Frontend:** There is no imported worksheet toolbar. The Import CSV card opens a placeholder; the surrounding chooser toolbar is not evidence of a working imported grid.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet.
  - **Why:** Proposed rationale: an imported editable worksheet should reuse the ordinary grid controls rather than have a duplicate editing implementation.
- **Backend:** No import-specific creation/persistence path exists to connect to the shared editing/query operations.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet.
  - **Why:** Proposed rationale: import needs validated worksheet data before the existing sheet-specific editing and query operations can be used.

## 6. Shared workspace, header and tabs

### 6.1 Reopening and reloading a project

**Target:** Reopen project with one worksheet: Automatically open the existing worksheet. Reopen project with multiple worksheets: Open the first worksheet by saved `sheet_order` (ascending). Reload Jira: Restore all persisted worksheets and open the first worksheet in saved tab order.

- **Frontend:** Startup loads saved tabs and opens the first in backend order; reload rebuilds sessions from saved data. A failed list/load has its own Retry state and does not create a sheet.
  - **Status:** ✅ Implemented — mocked integration verified; Jira pending.
  - **How:** `workbookState.start` lists tabs and selects the first metadata entry. `getSheet(sheetId)` creates its session; load responses never change later tab selections. Retry loading addresses the same ID.
  - **Why:** Separate listing/loading makes the startup choice explicit and keeps errors distinct from an empty workspace.
- **Backend:** `listSheets` returns metadata in `sheet_order, created_at, id` order. `getSheet({ sheetId })` checks project ownership and returns the requested metadata and saved cells without creating a sheet.
  - **Status:** ✅ Implemented — list/load APIs exist; connected callers now pass explicit worksheet IDs; live verification pending.
  - **How:** [sheets.ts](src/repositories/sheets.ts) sorts by `sheet_order, created_at, id`. `loadSheet` in [sheet.ts](src/services/sheet.ts) calls `findProjectSheet`, loads cells by sheet ID and converts stored rows with `rowToCell`; missing and wrong-project sheets both return “Sheet not found.”.
  - **Why:** Stable sorting makes reopening predictable. Explicit IDs and ownership checks prevent silently loading the wrong sheet or another project’s data.

### 6.2 Shared header actions

**Target:** Keep the Spreadsheets heading and logo in the shared header, with Refresh and Export on the right when a worksheet exists. These are header actions, separate from the page’s editing toolbar; unfinished actions must remain identified as such.

- **Frontend:** Refresh and Export render only when `hasWorksheet` is true. Refresh disables during a refresh, while the chooser is open, or when worksheet work is blocked. Export is currently a visible icon button without a handler.
  - **Status:** ❌ Not fully implemented — shared header UI exists; connected refresh is integrated; Export remains pending.
  - **How:** [WorkbookHeader.tsx](frontend/src/features/workbook/WorkbookHeader.tsx) receives worksheet availability and refresh callbacks/state from its shell. It displays “Refreshing...” while pending and renders Export without an `onClick` callback.
  - **Why:** Keeping shell-owned actions separate from cell editing avoids duplicating the header per worksheet type. Availability comes from the shell that knows which worksheet is open.
- **Backend:** The explicit-sheet refresh endpoint exists. The current Export button performs no operation and sends no request.
  - **Status:** ❌ Not fully implemented — refresh support exists; the Export workflow is not implemented.
  - **How:** `refreshSheet({ sheetId })` loads that worksheet’s saved JQL definitions and returns query results; the frontend wrapper passes the selected sheet ID. No export operation is wired to the button.
  - **Why:** Refresh must target a specific saved worksheet. The placeholder Export button does not justify inventing an export API or claiming a download occurred.

### 6.3 Selecting worksheets and navigating tabs

**Target:** Click another worksheet tab: Switch to the selected worksheet and display its content and worksheet-specific toolbar. Reorder worksheet tabs: Not supported in the MVP. Tabs stay in their saved order; drag-and-drop reordering is out of scope.

- **Frontend:** Connected tabs select saved worksheets and retain their sessions. Fixed arrows scroll without selecting; the count follows saved metadata. Only the active grid mounts. Creating disables tab selection until completion. No reorder control exists.
  - **Status:** ✅ Implemented for saved Blank Grids — other worksheet types remain unavailable.
  - **How:** `WorkbookShell` commits the editor before `workbookState.select(id)`. The owner loads an unopened session or reuses one, while the grid is keyed by worksheet ID. `WorksheetTabs` continues to manage strip scrolling independently.
  - **Why:** Keeping data ownership outside the mounted grid preserves pending work and keeps scroll gestures separate from worksheet selection.
- **Backend:** Scrolling makes no request. `getSheet({ sheetId })` supports explicit loading; creation assigns order and `listSheets` returns it. There is no reorder resolver.
  - **Status:** ✅ Implemented — loading/ordering support exists; frontend integrated for Blank Grids; live verification pending. Reordering is intentionally out of scope.
  - **How:** `getSheet` in [sheet.ts](src/resolvers/sheet.ts) validates the supplied ID and calls `loadSheet`; [sheets.ts](src/repositories/sheets.ts) provides saved order for listing. There is no request for scrolling and no reorder implementation.
  - **Why:** Display scrolling does not alter persisted order. Backend-assigned append positions provide the required stable sequence without a reordering workflow.

### 6.4 Renaming worksheets

Rename/delete are persisted operations. Their local save and request safeguards do not coordinate other browsers; hosted partial-failure and cross-browser race scenarios remain unverified.

**Target:** Rename a worksheet: Update and persist the worksheet name and tab label.

- **Frontend:** Double-click or menu Rename opens the existing inline field. Enter/blur submits once; Escape cancels before submission, empty/unchanged input restores the name, and acknowledged renames update the tab and session metadata. Opening an inactive tab's menu does not select it; outside clicks or Escape dismiss the menu without an action.
  - **Status:** ✅ Implemented — persisted workflow; basic rename/conflict flow passed the user-run Jira checks.
  - **How:** `WorksheetTabs` accepts an asynchronous callback to `workbookState.rename`. Conflicts use the existing modal; OK, close or Escape returns to the attempted name for correction. Other errors retain the entry for correction/retry. After Enter, focus returns to the tab group and the next Tab reaches the name button; Escape restores the name button. Lost responses reconcile metadata before another mutation, without replacing cell sessions.
  - **Why:** The saved name must not be presented as changed before acknowledgement; retaining the entry avoids losing the user's attempted name.
- **Backend:** `renameSheet` updates only metadata within the trusted project.
  - **Status:** ✅ Implemented — basic persistence passed the user-run Jira checks; direct child-table inspection was not performed.
  - **How:** Validate ownership and a trimmed 1–255 character name, check case-insensitive duplicates, update the name and return its saved summary. Return typed failures, including database unique-name collisions.
  - **Why:** Server validation prevents bypassing UI checks. The unique index arbitrates database conflicts; the preliminary case-insensitive check is not a distributed lock and index collation still governs concurrent uniqueness.

### 6.5 Confirming or cancelling deletion

**Target:** Click Delete on any worksheet (including an empty one): Display a confirmation dialog stating that deletion is permanent and cannot be undone. Cancel worksheet deletion: Close the confirmation dialog without changing data or tabs.

- **Frontend:** Delete opens the existing Atlaskit confirmation naming the target and warning that deletion is permanent. Cancel, close or Escape before submission preserves all data and selection.
  - **Status:** ✅ Implemented — persisted workflow; cancellation and confirmation passed the user-run Jira checks.
  - **How:** `WorkbookShell` retains the target ID and renders `WorksheetActionsDialog`. Confirmation starts the asynchronous operation; pending state disables repeated submission and dismissal. Failures keep the dialog open with an error.
  - **Why:** Opening a menu must not delete data or change the active worksheet, and network failures must remain visible.
- **Backend:** Opening or cancelling the prompt makes no mutation request.
  - **Status:** ✅ No backend work required for the prompt.
  - **How:** Only confirmed deletion calls `deleteSheet`.
  - **Why:** Confirmation is a frontend interaction preceding the destructive action.

### 6.6 Deleting a worksheet and choosing the next tab

**Target:** Confirm worksheet deletion: Delete only that worksheet and its associated saved data, after handling pending saves. Preserve the relative order of all remaining tabs. Delete an inactive worksheet: Keep the current active worksheet open. Delete the active worksheet, with other worksheets remaining: Open the tab immediately to the right; if none exists, open the tab to the left. Delete the active worksheet, with no other worksheets remaining: Display the four worksheet creation options. No worksheet tabs remain.

- **Frontend:** Confirmed success removes only the targeted tab/session. Inactive deletion preserves selection; active deletion selects right, then left, otherwise the empty chooser.
  - **Status:** ✅ Implemented — basic deletion/reload passed the user-run Jira checks; neighbour and final-sheet selection are covered by automated tests.
  - **How:** `workbookState.delete` disposes the target's controllers/subscriptions and removes its session only after server acknowledgement or successful reconciliation proving it absent. Remaining order and cell sessions are retained.
  - **Why:** Removing the UI before confirming deletion would conceal failures; preserving sessions avoids losing unrelated pending work.
- **Backend:** Delete checks ownership and removes dependent rows before the worksheet row.
  - **Status:** ✅ Implemented — basic persistence passed the user-run Jira checks; direct child-table inspection was not performed.
  - **How:** Delete `jira_row_inputs`, `jira_rows`, `sheet_user_state`, `cells`, then `sheets`, with worksheet/project predicates. Preserve project numbering and other tab positions.
  - **Why:** Forge SQL has no cascading deletes. Parent-last cleanup retains an ownership anchor for retry after a partial failure.

### 6.7 Deletion failures and outstanding saves

**Target:** Worksheet deletion fails: Keep the tab visible and show an actionable error/retry option. Delete a worksheet with pending saves: Wait for the outstanding saves or require the user to resolve save failures; never silently discard unsaved edits.

- **Frontend:** Wait for pending saves; failed saves block deletion and preserve correction/retry controls. Partial/uncertain deletion retains the tab and cached data read-only with Retry deletion.
  - **Status:** ✅ Implemented for this workbook; cross-browser coordination remains outside the approved MVP.
  - **How:** Commit the editor, suspend target edits, invalidate query/refresh callbacks and await the existing queue. Reconcile uncertain requests before retry; never automatically resend cached data after partial cleanup. Ignore late loads/results for disposed sessions. Creation, navigation and repeated mutations are disabled while a mutation is pending.
  - **Why:** Outstanding work must not recreate deleted data, and a lost response must not be mistaken for success or rollback. The recovery marker is local to the current workbook lifetime.
- **Backend:** Cleanup stops on failure and returns `DELETE_INCOMPLETE`; repeating it safely handles already-removed child rows.
  - **Status:** ✅ Implemented with the agreed non-atomic MVP limitation; hosted verification pending.
  - **How:** Run scoped statements sequentially, keeping the parent until all child statements succeed. Missing/cross-project targets return `NOT_FOUND` without deleting anything.
  - **Why:** No transaction or distributed deletion lock is introduced. Another browser can race writes with cleanup; this milestone does not claim atomicity or cross-browser exclusion.

### 6.8 Returning to a worksheet

**Target:** Return to a previously opened worksheet: Restore its saved and pending content, with per-sheet selection where practical. Switching may reset Handsontable undo/redo history for the MVP.

- **Frontend:** Connected worksheets retain values, pending edits, cell selection and operation state across switches. The selected grid remounts from that session; undo/redo may reset.
  - **Status:** ✅ Implemented — browser and mocked backend coverage; Jira pending.
  - **How:** `workbookState` caches sessions by ID. `cellState` updates the retained display array when detached, and `WorkbookShell` supplies that array and selection when the grid mounts again.
  - **Why:** Retained sessions avoid reloading over pending edits, while a single mounted grid avoids multiple hidden Handsontable instances.
- **Backend:** `getSheet({ sheetId })` returns persisted cells. Unsaved client edits, selection and undo history are not returned by this API.
  - **Status:** ✅ Implemented for saved content; not applicable to client-only pending state and undo history.
  - **How:** `loadSheet` in [sheet.ts](src/services/sheet.ts) verifies project ownership, calls `listCells(sheet.id)` and maps stored rows into the shared response. This returns saved values and definitions, not client pending edits or selection.
  - **Why:** Loading saved data cannot reconstruct unacknowledged edits. The frontend retains those edits separately in its worksheet sessions.

## 7. Shared saving, Jira queries and synchronisation

### 7.1 Editing and saving cells

**Target:**  Edits belong to their worksheet; successful writes are acknowledged and failed saves remain visible and retryable.

- **Frontend:** Connected edits save through each worksheet’s own ordered queue. Manual edits, paste, cut and autofill use the same cell-state and save path. Unchanged values are skipped; blank values become `kind: 'empty'`, and other values become manual strings. Errors remain unsaved; transport failures can be retried. Inactive failures are shown by worksheet name. Editing a JQL cell replaces its query definition with manual text or clears it. Undo/redo restores and saves both the definition and displayed value; refresh adds no history entry and does not clear redo.
  - **Status:** ✅ Implemented for supported manual/JQL inputs — formula saving remains unsupported.
  - **How:** `workbookState` constructs a queue whose callback captures the session ID. `useSheet` forwards edits to `cellState`; queue subscriptions update retained save status. The first edit sends immediately, with one request at a time and the latest pending value retained per cell. A whole-request failure retains edits and waits for another edit or Retry before resending; per-cell rejection requires correction rather than replaying the invalid value. Failed edits remain visible without rollback, and older acknowledgements cannot mark newer edits saved. Managed edits and successful queries record complete cell state in Handsontable history. Unload warnings check every session and the active cell draft, but cannot guarantee interception of Jira parent-page navigation. No save is attempted during unload.
  - **Why:** A fixed worksheet ID prevents a tab switch from redirecting writes. Retaining errors prevents another sheet’s successful save from hiding a failure.
- **Backend:** `saveCells` validates project ownership and each input, writes manual values/JQL definitions or clears cells, and returns per-cell results. Formula saving is not implemented.
  - **Status:** ❌ Not fully implemented — manual/JQL save path exists; formula persistence is not implemented.
  - **How:** `saveCells` in [sheet.ts](src/resolvers/sheet.ts) checks payload shape and batch size. `saveSheetCells` in [sheet.ts](src/services/sheet.ts) checks ownership, validates each input, keeps the last valid input per cell position, deletes cleared cells, upserts manual values/JSON JQL definitions and touches the sheet timestamp before returning results. Database failures reject the request; formula writes are not implemented yet.
  - **Why:** Explicit sheet IDs scope writes to the intended worksheet. Per-cell results distinguish successful writes from rejected inputs; saves are not an all-or-nothing batch.

### 7.2 Switching while saving and handling inactive-sheet errors

**Target:** Switch worksheets while autosaving: Pending/in-flight saves remain associated with the original `sheetId` and are not discarded. Save fails for an inactive worksheet: Retain that worksheet's error and retry state; do not show the error as belonging to another sheet.

- **Frontend:** Pending/in-flight saves continue for the originating worksheet after switching. Its failures remain retained and a sheet-named Open action leads to its correction/retry controls.
  - **Status:** ✅ Implemented — controlled delayed-request tests cover switching and retry.
  - **How:** The workbook owns queues and their subscriptions until teardown. Grid unmount only detaches the display adapter. `WorkbookShell` reports inactive errors and `useSheet` retries the selected session’s queue.
  - **Why:** Queue lifetime must not be tied to which grid is mounted; this keeps pending writes and errors with their worksheet.
- **Backend:** `saveCells` receives an explicit sheet ID, checks project ownership and acknowledges individual cells. It does not own frontend tab selection or client retry state.
  - **Status:** ✅ Implemented — sheet-specific save endpoint; frontend session integration implemented; live verification pending.
  - **How:** `saveCells` passes the supplied `sheetId` and trusted context into `saveSheetCells` in [sheet.ts](src/services/sheet.ts); repository writes use that ID, independent of frontend tab selection.
  - **Why:** Addressing writes by sheet ID keeps them independent of whichever tab is visible when a response arrives.

### 7.3 Switching while a Jira query runs

**Target:** Switch worksheets while a JQL query runs: The result remains associated with the originating worksheet and target; it must not write into the newly active worksheet.

- **Frontend:** Queries capture their original worksheet and cell. Valid late results update/save that session even when inactive; newer cell revisions invalidate stale results. Basic filter state and query errors are retained per session. Changing selection does not redirect an in-flight query; changing Basic criteria invalidates its pending result.
  - **Status:** ✅ Implemented for supported Count queries — additional metrics remain pending.
  - **How:** `createQueryController` in `useCellQuery.ts` belongs to the session and captures a cell revision ticket before execution. It calls that session’s `finishQuery`; detached `cellState` updates its own array and queue. Basic and raw loading/error states remain separate. The returned count and query definition form one cell action; the definition is then saved through the queue. A displayed result does not mean saving has finished. The API marks counts as approximate, but the UI currently shows no approximation indicator.
  - **Why:** Session ownership prevents a late response from following the active tab. Revision tickets protect newer edits, and separate query-mode feedback preserves the ability to supersede an outstanding raw query with Basic.
- **Backend:** `runQuery` evaluates supported Count JQL within the trusted project scope. The caller applies the result to a cell; query execution alone does not choose or persist a worksheet cell.
  - **Status:** ❌ Not fully implemented — scoped Count execution exists; other metrics are unfinished.
  - **How:** `runCountQuery` in [query.ts](src/services/query.ts) calls `buildProjectScopedJql`, which groups the supplied filter under the trusted project clause, then obtains a count through the Jira client. It returns the count without writing a worksheet cell.
  - **Why:** Backend project enforcement protects query scope, while the frontend must preserve the originating worksheet/cell identity when applying the result.

### 7.4 Refreshing and switching during refresh

**Target:** Switch worksheets while Jira refresh runs: Obsolete responses must not overwrite the active worksheet or its unsaved manual edits. Click Refresh Jira data: Refresh only the active Jira-connected worksheet, preserving unsaved manual edits.

- **Frontend:** Refresh uses the selected worksheet ID, waits for its saves and retains pending/error state when switching. Late results affect only unchanged query cells in the originating session, never another worksheet or newer manual input. There is no periodic polling or merging of other users' edits.
  - **Status:** ✅ Implemented — mocked integration and existing browser regressions; hosted Jira pending.
  - **How:** `createRefreshController` captures the worksheet ID and `cellState`, starts once when that loaded session is first shown, and calls `refreshSheet(sheetId)` after `prepareRefresh`. Cell tickets gate writes even with no attached grid, and an active editor is protected. Workbook teardown invalidates pending responses. Successful cells display counts; failed cells display `#ERROR: <reason>`, and invalid cell references are skipped. Request failure shows “Refresh failed. Please try again.”; there is no success banner. Refresh writes do not enter the save queue.
  - **Why:** Capturing the session rather than the visible grid keeps late results correctly scoped; waiting for saves avoids refreshing old query definitions.
- **Backend:** `refreshSheet({ sheetId })` verifies project ownership, loads the requested worksheet and evaluates its saved JQL cells within that project.
  - **Status:** ✅ Implemented — explicit-sheet refresh exists; connected frontend now passes the worksheet ID; live verification pending.
  - **How:** `refreshProjectSheet` in [refresh.ts](src/services/refresh.ts) calls `loadSheet`, extracts saved JQL cells and scopes each query to the project. `refreshCells` uses `Promise.allSettled` to return per-cell counts/errors while allowing designated errors such as consent failures to propagate. It does not persist refreshed counts.
  - **Why:** Refresh uses the requested worksheet’s saved definitions rather than another sheet’s queries, and keeps project enforcement on the backend.

### 7.5 Jira changes while a worksheet is closed

**Target:** Jira data changes while a worksheet is closed: Store the updated Jira-derived data and show an updated-since-last-visit notification when the relevant user returns, per approved Strategy A.

- **Frontend:** There is no updated-since-last-visit notification workflow. Current manual/on-open refresh code is not the planned closed-sheet notification system.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — no updated-since-last-visit UI or client lifecycle exists.
  - **Why:** Target rationale: returning users need to know that Jira-derived data changed while they were away.
- **Backend:** Automatic closed-sheet synchronisation and per-user notification tracking are not implemented. The approved Strategy A document describes the target.
  - **Status:** ❌ Not implemented.
  - **How:** Not implemented yet — no background synchronisation or per-user last-seen tracking exists.
  - **Why:** Proposed rationale: background updates and per-user last-seen state are needed to distinguish new changes from data a user already viewed; manual refresh alone cannot provide that behaviour.
