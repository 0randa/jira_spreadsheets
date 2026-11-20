# Workbook behaviour and implementation status

- Quick reference for agreed behaviour and current implementation.
- Update implementation details when code changes. Change Behaviour only when the team agrees.

## Table of contents

- [Entry format](#entry-format)
- [References](#references)
- [1. Header](#1-header)
  - [1.1 Shared header](#11-shared-header)
  - [1.2 Export](#12-export)
  - [1.3 Refresh](#13-refresh)
  - [1.4 Synchronisation and change notifications](#14-synchronisation-and-change-notifications)
- [2. Worksheet space](#2-worksheet-space)
  - [2.1 Creation chooser](#21-creation-chooser)
    - [2.1.1 No worksheets](#211-no-worksheets)
    - [2.1.2 Existing worksheets](#212-existing-worksheets)
  - [2.2 Blank Grid](#22-blank-grid)
    - [2.2.1 Creating a Blank Grid](#221-creating-a-blank-grid)
    - [2.2.2 Blank Grid toolbar](#222-blank-grid-toolbar)
      - [2.2.2.1 Jira Query: Basic / raw JQL](#2221-jira-query-basic--raw-jql)
    - [2.2.3 Blank Grid worksheet](#223-blank-grid-worksheet)
  - [2.3 From Jira](#23-from-jira)
    - [2.3.1 From Jira toolbar](#231-from-jira-toolbar)
    - [2.3.2 From Jira worksheet](#232-from-jira-worksheet)
  - [2.4 Sprint Capacity Planning](#24-sprint-capacity-planning)
    - [2.4.1 Sprint Capacity Planning toolbar](#241-sprint-capacity-planning-toolbar)
    - [2.4.2 Sprint Capacity Planning worksheet](#242-sprint-capacity-planning-worksheet)
  - [2.5 Import CSV](#25-import-csv)
    - [2.5.1 Imported worksheet toolbar](#251-imported-worksheet-toolbar)
    - [2.5.2 Imported worksheet](#252-imported-worksheet)
- [3. Worksheet tabs](#3-worksheet-tabs)
  - [3.1 Selecting and scrolling tabs](#31-selecting-and-scrolling-tabs)
  - [3.2 Returning to an opened worksheet](#32-returning-to-an-opened-worksheet)
  - [3.3 Renaming worksheets](#33-renaming-worksheets)
  - [3.4 Deleting worksheets](#34-deleting-worksheets)
    - [3.4.1 Confirming or cancelling deletion](#341-confirming-or-cancelling-deletion)
    - [3.4.2 Deleting and selecting the next tab](#342-deleting-and-selecting-the-next-tab)
    - [3.4.3 Deletion failures and pending saves](#343-deletion-failures-and-pending-saves)
- [4. Spreadsheet behaviour](#4-spreadsheet-behaviour)
  - [4.1 Opening and reloading the workbook](#41-opening-and-reloading-the-workbook)
  - [4.2 Editing and saving cells](#42-editing-and-saving-cells)
  - [4.3 Switching tabs before autosave finishes](#43-switching-tabs-before-autosave-finishes)

## Entry format

- Behaviour: what the feature should do.
- Status: ✅ Implemented; ❌ Partly implemented; ❌ Not implemented; ✅ Not required.
  - Include supported scope, missing work and verification limits. Implemented does not mean fully verified.
  - Personal development Jira checks refer to user-confirmed basic flows through the tunnel, not deployed-build verification or proof of concurrency/partial-failure handling.
- How: concrete implementation steps, responsible code and important failure handling.
- Justification: the problem addressed and the implementation choice. Compare alternatives when the difference matters.
- Leave How and Justification blank when not implemented.
- Keep bullets short without removing implementation steps, failure handling or concurrency limits.

## References

- [FRONTEND.md](FRONTEND.md): frontend structure, boundaries and verification guidance.
- [BACKEND.md](BACKEND.md): backend and SQL details.
- [shared/api.ts](shared/api.ts) and `openapi.yaml`: request/response contracts.

## 1. Header

### 1.1 Shared header

- Behaviour:
  - Keep the Spreadsheets heading and logo in the shared header.
  - Show Refresh and Export on the right when a worksheet exists.
  - Separate these from editing controls; identify unfinished actions.
  - Next to the heading, name the open sheet's type in a pill with its icon (Blank Grid, From Jira, Sprint Capacity Planning). Import CSV sheets show Blank Grid, since they're an ordinary editable grid once imported. Sprint Capacity sheets also show their sprint (section 2.4.2). A divider splits these from the save status.
  - While the creation chooser is open, show no type pill or sprint, because no sheet is open yet.
- Frontend:
  - Status: ✅ Implemented. Light theme checked in the mocked-bridge browser harness; dark theme not yet checked in Jira.
    - Shared header layout and worksheet-based visibility exist.
  - How:
    - [WorkbookHeader.tsx](frontend/src/features/workbook/WorkbookHeader.tsx) receives worksheet availability from WorkbookShell.
    - Show actions only when hasWorksheet is true.
    - WorkbookShell fills the header's `label` slot with the type pill (from the active tab's `type`) and, on capacity sheets, the sprint lozenge.
  - Justification:
    - The shell knows whether a worksheet exists, so it controls header action visibility.
    - One shared header avoids duplicating layout across worksheet types.
- Backend:
  - Status: ✅ Not required.
    - Header layout needs no dedicated backend operation.
  - How:
    - The header uses existing workbook state to determine which actions are visible.
  - Justification:
    - Rendering the header is a frontend responsibility; worksheet loading already supplies its availability state.

### 1.2 Export

- Behaviour:
  - Provide Export in the shared header when a worksheet exists.
  - Export the **currently selected worksheet** only.
  - Offer **CSV and PDF** in the MVP; do not offer XLSX.
  - Export the worksheet's current displayed/derived data supported by the export implementation.

- Frontend:
  - Status: ✅ Implemented.
    - Unit tests cover CSV escaping, grid trimming, column labels and file names; hosted Jira and deployed-build verification are pending.
  - How:
    - [WorkbookHeader.tsx](frontend/src/features/workbook/WorkbookHeader.tsx): the Export icon button opens a popup with "Export as CSV" and "Export as PDF".
    - Disable Export whenever the toolbar is disabled (choosing a worksheet, no loaded grid, pending create/delete, blocked worksheet).
    - `WorkbookShell` commits any in-progress edit, reads the active grid through `getData()` and passes it to [exportSheet.ts](frontend/src/features/import-export/exportSheet.ts).
    - Trim the grid to the used area from A1, dropping trailing blank rows and columns.
    - CSV: quote fields containing commas, quotes, line breaks or leading/trailing spaces; use CRLF line endings and a UTF-8 BOM so Excel reads non-ASCII text correctly.
    - PDF: dynamically import `jspdf`/`jspdf-autotable`; A4, landscape above 6 columns; worksheet name as title; A/B/C column and 1/2/3 row headers; bold/italic cell formatting preserved.
    - An empty worksheet produces an empty CSV, or a PDF stating "This worksheet is empty."
    - Name the file after the worksheet, replacing characters file systems reject; fall back to `worksheet`.
    - On failure, show "Couldn't export CSV/PDF: <reason>" in the header with a Dismiss button.
  - Justification:
    - The selected worksheet's values are already loaded and authorised in the browser, so generating files client-side avoids a backend round trip and file-generation service.
    - Committing the active edit first means the export matches what the user sees.
    - Lazy-loading jsPDF keeps the large PDF library out of the initial bundle.

- Backend:
  - Status: ✅ Not required.
    - Export is generated in the browser and sends no request.
  - How:
    - Export reuses worksheet data already returned by `getSheet` and kept current by saves and refresh.
  - Justification:
    - The MVP needs no export history or server-side generation; add a resolver only if a later requirement does.

### 1.3 Refresh

- Behaviour:
  - Refresh the selected worksheet's Jira data while preserving unsaved manual edits.
  - Late results must not overwrite another worksheet or newer input.
  - Each JQL cell keeps one saved result shared by everyone, loaded with the sheet. A failed refresh keeps the last saved result; editing or clearing the cell drops it.

- Frontend:
  - Status: ✅ Implemented.
    - Mocked integration and browser regression coverage exist; hosted Jira verification is pending.
    - Other users' edits merge live (§1.4); periodic polling is not implemented.
  - How:
    - [WorkbookHeader.tsx](frontend/src/features/workbook/WorkbookHeader.tsx) receives refresh callbacks and state from `WorkbookShell`.
    - Show "Refreshing..." during the request; disable Refresh while refreshing, choosing a worksheet or worksheet work is blocked.
    - `createRefreshController` captures the worksheet ID and `cellState`; retain pending/error state across tab switches.
    - Start once when the loaded session first appears; header Refresh also uses this worksheet's controller.
    - Call `prepareRefresh` to wait for saves before requesting `refreshSheet(sheetId)`.
    - Use cell revision tickets to update only unchanged query cells in the original session, including when its grid is detached.
    - Protect the active editor, skip invalid cell references and invalidate pending responses when the workbook is torn down.
    - Display counts for successful cells and `#ERROR: <reason>` for failed cells.
    - Show "Refresh failed. Please try again." on request failure; show no success banner.
    - Keep refresh writes outside the save queue.
  - Justification:
    - The shell knows the active worksheet and whether work is blocked, so it controls action availability.
    - Waiting for saves lets the backend read current query definitions; refreshing first could evaluate an older saved definition.
    - Capturing the session keeps results with their original worksheet; using the active tab when results arrive could target another worksheet.
    - Cell tickets protect newer edits. Applying every returned count would overwrite cells changed after refresh started.
    - Keeping refresh outside the edit queue separates recalculation from manual entry; manual-edit handling could replace the saved JQL definition.

- Backend:
  - Status: ✅ Implemented.
    - Explicit-sheet refresh is connected; live verification is pending.
    - The frontend shows a cell's saved `result` on load and sends `result` with every JQL save (run, refresh, paste, undo), so a reload or another viewer's refetch keeps the number. `syncedAt` isn't shown yet.
  - How:
    - The frontend wrapper passes the selected ID to `refreshSheet({ sheetId })`.
    - `refreshSheet({ sheetId })` calls `refreshProjectSheet` in [refresh.ts](src/services/refresh.ts).
    - Check ownership with `findSheet`, then read the worksheet's saved cells with `listCells`.
    - Extract saved JQL cells and scope each query to the trusted project.
    - `refreshCells` uses `Promise.allSettled` to return per-cell values or errors. Each cell runs its own metric through `runMetricQuery`; the Story Points field is looked up at most once per refresh.
    - Propagate designated errors, including consent failures.
    - Save each successful result with `saveResults` before returning, only where the cell still holds the query that ran. Failed cells keep their saved result.
    - `saveCells` saves a JQL cell's `result` when the frontend sends one (its `runQuery` value); any other content write clears the saved result.
  - Justification:
    - Loading saved definitions ties refresh to the requested worksheet's acknowledged state, rather than unsaved frontend input.
    - Backend project scoping keeps every refreshed query within the trusted project, even when a saved definition contains raw JQL.
    - Per-cell results preserve successful counts when another query fails; rejecting the whole result would discard those usable results.
    - Saving results lets a worksheet open with its last known numbers instead of rerunning every query. Skipping cells whose query changed keeps an old result off a new query.

### 1.4 Synchronisation and change notifications

- Behaviour:
  - Follow approved Strategy A: update and store Jira-derived data while the worksheet is closed.
  - Apply this to Jira-derived cells/rows in Blank Grid, Import CSV, From Jira and Sprint Capacity according to each worksheet model.
  - Import CSV values themselves are not Jira-backed; only JQL cells added after import participate in Jira synchronisation.
  - On return, notify the relevant user of changes since their last visit.
  - While a Blank Grid or Import CSV worksheet is open, other users' saved edits and changed Jira results appear without reloading.

- Frontend:
  - Status: ❌ Partly implemented.
    - Live edits are merged into loaded Blank Grid and Import CSV sessions; loaded From Jira and Sprint Capacity sessions reload their rows. Other users' formatting shows with the live update. Column widths aren't saved.
    - Other users' new, renamed and deleted tabs appear without reloading. A new tab is added but not opened. If the open tab is deleted, its right neighbour opens (else its left one), as with a local delete; there's no message saying who deleted it.
    - From Jira and Sprint Capacity hold back a live update while a cell editor is open, so rows can't move under the edit. Sprint Capacity applies it once the editor closes; From Jira catches up on the next update or Refresh.
    - A cell the backend rejected doesn't stop live edits; it keeps the user's value and error until they fix it. A save that failed to send still holds them back until it's resent.
    - Next to Refresh Jira data, every sheet type shows "Last updated HH:MM" (local time) once it has fully refreshed. The time moves after a manual refresh, and after a live Blank Grid or Sprint Capacity update; From Jira live updates don't move it.
    - Checked on `andy-dev`: a cell typed in one browser appears in a second. Live Jira-result updates are not yet checked there.
  - How:
    - `workbookState` gets a subscribe-only token (`getRealtimeToken`) and subscribes to the project's channel; it renews before the token expires.
    - An event names a sheet. If that session is loaded, wait for its own saves, refetch it with `getSheet`, and write only cells nobody has touched locally since.
    - A Sprint Capacity session waits for its row-input saves, refetches, and replaces its rows; inputs still waiting to save stay on top. Rows for assignees no longer in the sprint drop their queued edits.
    - Remote writes are not saved again and are not added to undo. A refetch that changes a cell clears the grid's undo history, since events don't say whether rows or columns moved.
    - A `tabs_changed` event reloads the tab list with `listSheets` and merges it: missing tabs are removed with their sessions, renamed ones get the new name, new ones are added in order. While this user's own create, rename or delete runs, the reload waits until it finishes. Resubscribing also reloads the tab list.
    - A session's first `getSheet` keeps `lastSeenAt`, `jiraChangedAt` and `lastSyncedAt` as `session.visit`, then calls `markSheetSeen` once the sheet is shown. Later loads keep the first times, because they would return the visit just recorded. `refreshSheet` returns the sheet's `lastSyncedAt` and `jiraChangedAt` after the run, and each sheet type's refresh controller hands them to `workbookState`.
  - Justification:
    - Events carry ids only, so data is always read back through the checked `getSheet` resolver.
    - Revision checks keep a late refetch from overwriting a newer local edit.

- Backend:
  - Status: ❌ Partly implemented.
    - Jira issue, worklog and sprint changes queue a refresh of the project's sheets about 10 seconds later, even with every sheet closed.
    - That refresh saves Sprint Capacity rows and the JQL results in every sheet. When two refreshes overlap, a cell keeps the result from the run that started last.
    - Each sheet records when its saved Jira data last changed. Manual edits never move that time.
    - Each user's last visit is tracked per sheet. Opening a sheet returns their previous visit, and the frontend records the new one after showing it. A first visit has no previous one.
    - After saving, changed sheets are announced on the project's Realtime channel (`cell_changed` for edits and row/column inserts and deletes, `jira_changed` for changed results, `tabs_changed` when a tab is created, imported, renamed or deleted). A failed announcement doesn't fail the save.
    - Not yet checked on a hosted Forge environment.
  - How:
    - A Forge trigger reads the project from the event (sprint events look up the Sprint Capacity sheets for that sprint) and pushes it to the `project-refresh` queue with a 10-second delay, one run per project at a time.
    - The queue consumer refreshes every sheet in the project through the same service as manual Refresh, asking Jira as the app.
    - A failed sheet doesn't stop the others; the run then fails so the queue retries.
  - Justification:
    - The trigger has no signed-in user, so it can't ask Jira as one (D2). The shared result already assumes everyone in a project can see the same issues.
    - The delay gives Jira search time to catch up, and one run per project at a time stops overlapping runs saving out of order.

## 2. Worksheet space

### 2.1 Creation chooser

- Use one chooser for empty projects and projects with saved worksheets.

#### 2.1.1 No worksheets

- Behaviour:
  - Show four creation cards whenever no worksheets exist, including after the last deletion.
  - Hide tabs, Back, Refresh and Export. Keep the toolbar visible but inactive.
  - Create nothing automatically. Successful Blank Grid creation opens the worksheet and its tab.
  - Failed creation keeps the chooser open, shows an error and adds no tab.

- Frontend:
  - Status: ✅ Implemented.
    - Basic empty-workspace flow verified in the personal development Jira installation.
  - How:
    - `useWorkbook` subscribes to `workbookState`, which calls `listSheets`.
    - Track loading, error and empty states separately; show the empty chooser only after a successful empty response.
    - `WorkbookShell` uses the saved list to control tabs, Back and header actions.
    - List failures show Retry; creation failures preserve the chooser and show an error.
  - Justification:
    - Loading and failed requests can both lack data. Treating either as an empty list would show the wrong creation screen.
    - Back requires a saved worksheet destination; hiding it avoids an action with nowhere to go.

- Backend:
  - Status: ✅ Implemented.
    - Basic Blank Grid flow verified in the personal development Jira installation.
  - How:
    - `listSheets` gets trusted project context and calls `listProjectSheets`.
    - The repository filters by `project_id` and returns `{ sheets: [] }` when empty.
    - Listing, displaying the chooser and displaying the toolbar perform no creation.
    - Explicit `createSheet` calls `addSheet` and returns success only after insertion.
    - Backend creation accepts all four sheet types. Sprint Capacity requires a sprint ID; From Jira takes no settings and starts on the whole project. Both are saved in `config_json` and returned by `getSheet`. Jira-backed creation fills the Jira rows (sections 2.3, 2.4). The chooser creates Blank Grid and From Jira sheets.
    - Retry recognised name/order conflicts; propagate other failures. See section 2.2.1.
  - Justification:
    - Read-only listing avoids creating unwanted worksheets merely because someone opens the app.
    - Trusted project context determines which data can be read, instead of accepting an arbitrary project from the client.
    - Waiting for insertion prevents a failed write from being reported as a saved worksheet.

#### 2.1.2 Existing worksheets

- Behaviour:
  - `+` opens the four cards with saved tabs and Back visible.
  - Back returns to the previous worksheet; selecting a tab opens that worksheet.
  - Entering or leaving the chooser preserves data and creates nothing.
  - Successful Blank Grid creation appends and activates it; failure preserves the chooser, tabs and data, and shows an error.
  - Keep the toolbar visible but inactive.

- Frontend:
  - Status: ✅ Implemented.
    - Basic chooser navigation and Blank Grid creation verified in the personal development Jira installation.
  - How:
    - `workbookState` retains `activeId` and worksheet sessions while `isChoosing` is true.
    - `WorkbookShell` commits the cell editor before navigation; tab switches retain sessions.
    - Keep saved tabs visible; disable toolbar actions and Refresh while choosing.
    - Back and tab selection return to a worksheet without creating one.
    - Creation guards block repeat submissions and navigation until the outcome is known.
    - Reload the saved list after an uncertain creation outcome before allowing another attempt.
  - Justification:
    - Committing the editor moves its draft into worksheet state before the view changes.
    - Retained sessions preserve pending writes; rebuilding them on each navigation could lose that pending state.
    - A lost response can follow a successful insert. Rechecking the list avoids blindly sending another creation request.

- Backend:
  - Status: ✅ Implemented.
    - Basic Blank Grid flow verified in the personal development Jira installation.
  - How:
    - `listSheets` returns saved order.
    - `getSheet({ sheetId })` checks project ownership and loads that worksheet's cells.
    - `createSheet({ type: "blank" })` appends a worksheet and returns metadata after insertion.
    - Bounded retries handle name/order collisions; other failures propagate.
    - Opening the chooser or pressing Back requires no mutation or dedicated resolver.
  - Justification:
    - Explicit IDs tie each load to the requested worksheet, independently of later frontend selection changes.
    - Separate reads and creation prevent navigation from accidentally writing data.
    - Database-controlled ordering handles competing creation requests; frontend tab order alone cannot coordinate other requests.

### 2.2 Blank Grid

#### 2.2.1 Creating a Blank Grid

- Behaviour:
  - Create and open the worksheet, append its tab and show the tab bar.
  - If loading then fails, keep the saved tab and retry the same worksheet.

- Frontend:
  - Status: ✅ Implemented.
    - Basic creation verified in the personal development Jira installation; uncertain-response and load-failure recovery remain covered by mocked checks, not hosted verification.
  - How:
    - `workbookState.createBlank` guards repeat submissions.
    - Call `createSheet({ type: "blank" })`.
    - Add returned metadata in backend order, then create and load the worksheet session.
    - A later load failure keeps the tab and retries the same worksheet ID.
    - After an uncertain creation failure, reconcile with `listSheets` before another attempt.
  - Justification:
    - The local guard prevents repeated clicks from sending concurrent requests from this workbook; backend checks handle competing requests.
    - Creation and loading are separate outcomes. Retrying `getSheet` preserves a created worksheet; calling `createSheet` again would add another.
    - A lost response does not prove insertion failed. Rechecking the saved list avoids blindly replaying a request that may have succeeded.

- Backend:
  - Status: ✅ Implemented.
    - Simultaneous hosted creation remains unverified.
  - How:
    - `addSheet` in [sheet.ts](src/services/sheet.ts) rejects non-blank types.
    - Claim `projects.next_sheet_number` through a conditional update in [sheets.ts](src/repositories/sheets.ts).
    - Use the claimed number for the project-specific `Sheet N` name; numbers may have gaps. A caller-supplied name (capacity sheets use the sprint name) replaces it when valid and not already used by another tab, ignoring case.
    - Read the last saved position; insert a UUID-backed worksheet at `last.order + 1`, or 0 for the first worksheet.
    - Unique name/position indexes reject collisions.
    - On a recognised conflict, claim a fresh name and reread the last position. Retry up to five attempts.
    - Return metadata only after insertion; propagate other failures.
  - Justification:
    - A conditional counter claim detects competing updates; an unchecked read-then-write could allocate the same `Sheet N` twice.
    - Two requests can read the same last position. Unique indexes enforce the final database check; a lookup before insertion alone cannot prevent this race.
    - Fresh claims and position reads account for intervening creations. Retrying the same stale values would keep colliding.
    - Five attempts bound persistent contention; unbounded retries could leave the request running indefinitely.

#### 2.2.2 Blank Grid toolbar

- Behaviour:
  - Use the shared editing toolbar with cell-level Basic/raw Jira Query and Metric when implemented.
  - Keep header Refresh and Export separate.

- Frontend:
  - Status: ❌ Partly implemented.
    - Undo/redo and copy/paste work. Each toolbar formatting change is one undo step, in order with edits, on every sheet type; undo and redo put back only the fields that change set, and save like a toolbar click.
    - Font, font size, bold, italic, strikethrough, text colour, fill colour, borders and left/centre/right align apply to every selected cell (a dragged range, a row or column header, or several Ctrl-click ranges), show straight away and are saved in one request. "No fill", the first row of the fill popup above the colours, clears the fill.
    - On Blank Grid and Import CSV, formatting saves through the same queue as typing, so the two land in order and a format and an edit to one cell go out together. A failed formatting save stays shown, appears in the save status and is resent like an edit. When the sheet is refetched (another viewer's change, or an insert or delete), the saved cells replace formatting that has already saved, so other viewers' formatting shows too; formatting still waiting to save stays on top. Formatting a cell the backend rejected resends its value too, so the cell stays marked unsaved until it's fixed.
    - Bold, italic and strikethrough follow the active cell, as in Excel: if it has the style, it's removed from the whole selection, otherwise it's added to all of it.
    - Sprint Capacity sheets still format one cell at a time.
    - Controls are grouped with separators (undo/redo/copy/paste | font and size | bold/italic/strikethrough/text colour | fill and borders | text align menu | Sum | Jira query), and every control shows a tooltip on hover. When the toolbar is too narrow, formatting groups that don't fit fold, from the right, into a ⋮ More tools popup; the Jira query control always stays in the row.
    - The Borders button opens a compact popup of 13 icon-only options in three rows, with each name shown on hover: single sides; No / All / Outside / Thick Box; and double, thick and top-and-bottom combinations. On a range, an option draws only the edges of the range it names, as in Excel: Bottom Border is the bottom row's bottom, Outside Borders and Thick Box are the outline, and All Borders also draws every line between the cells, each once. Sides an option doesn't draw keep their line. No Border clears every selected cell, plus the lines neighbouring cells outside the selection draw along its edges, saved in one request. Lines are grey: thin, thick or double.
    - The Sum button (Blank Grid and Import CSV only) offers Sum, Average, Count, Max and Min. With one cell selected it sums the numbers directly above it (else to its left) into that cell; with a column or row range it writes below or to the right of the range. With no numbers found it shows a dismissable message.
    - The text align menu shows an icon for each option, and its button shows the selected cell's alignment.
    - On the selected cell, the blue selection outline hides that cell's borders until another cell is selected.
    - Sum opens placeholder content.
  - How:
    - [SpreadsheetToolbar.tsx](frontend/src/features/toolbar/SpreadsheetToolbar.tsx) composes Atlaskit controls and accepts `queryControl`.
    - Fill swatches save the colour as a hex code; `null` means no fill, so the cell follows the theme background.
    - Borders are drawn as inset shadows so cells stay in line with the headers: thin 1px, medium 2px, thick 3px, and double as two 1px lines with a gap in the cell's fill or the theme surface. Dashed and dotted (API-only) are drawn 1px solid.
    - Grid-native editing and clipboard handling operate separately from the toolbar buttons.
  - Justification:
    - Injected query controls let worksheets reuse the toolbar while retaining their own query and cell state.

- Backend:
  - Status: ❌ Partly implemented.
    - Manual, formula and JQL saving exist.
    - `saveCells` saves cell borders (per side, with a colour and line style).
    - No separate Copy/Paste/Bold/Sum resolvers exist.
  - How:
    - `saveCells` validates and persists supported inputs.
    - See section 4.2 for saving and section 2.2.2.1 for Jira query execution.
  - Justification:
    - The backend owns Jira execution and validated persistence; local editing controls belong to the frontend.
    - Shared `saveCells` avoids needing a separate persistence contract for each supported editing action.

##### 2.2.2.1 Jira Query: Basic / raw JQL

- Behaviour:
  - Provide cell-level Basic/raw Jira Query and Metric when implemented.
  - Keep each result with its original worksheet and cell, including after tab or selection changes.
  - Newer edits must not be overwritten by older query results.

- Frontend:
  - Status: ✅ Implemented.
    - The Metric control offers Count of work items, Story points and Time taken (hours); all three run and are saved.
    - The toolbar button is **Insert Metric** with a + icon. Hovering it explains what it does and what each metric adds up; the Metric control shows a one-line hint for the chosen metric. From Jira sheets keep a plain **Filter** button.
    - Saved filters remains disabled.
    - The API marks counts as approximate; the UI has no approximation indicator.
  - How:
    - `WorkbookShell` injects `CellQueryDialog` through `queryControl`, using `useCellQuery` callbacks from the active worksheet.
    - `useFilterOptions` loads and caches selectable filter values, ignores stale replies and surfaces lookup failures.
    - `jql.ts` builds supported Basic JQL by quoting/escaping ordinary values, grouping choices within a field with `IN`, joining fields with `AND`, and preserving expressions such as `currentUser()` and `EMPTY`.
    - Insert Metric opens Basic; Save appears only on Basic. Empty Basic criteria count the current project's issues.
    - Metric descriptions live with the options in `fields.ts`, so the tooltip and the hint use the same wording.
    - Raw JQL uses Run query, trims input and rejects empty text.
    - Basic and raw JQL remain independent; they do not synchronise.
    - Cancel closes the popup but retains Basic selections.
    - Closing the popup or leaving raw JQL discards unsaved raw text.
    - Opening the popup does not restore the selected cell's saved query.
    - Basic/JQL use linked tab panels and one tab stop, with Left/Right/Home/End navigation.
    - Escape/Cancel restores Filter focus; outside clicks keep their destination focus.
    - Each worksheet session owns a controller created by `createQueryController` in `useCellQuery.ts`.
    - Capture a cell revision ticket before execution, then call that session's `finishQuery`.
    - Apply valid late results to the original session, including when it is inactive.
    - Newer cell revisions invalidate stale results. Changing Basic criteria invalidates its pending result; selection changes do not redirect it.
    - Detached `cellState` updates its own display array and save queue.
    - Retain Basic filter state and query errors per session; keep Basic/raw loading and error states separate.
    - Apply the count and query definition as one undoable cell action, then save the definition through the queue.
    - Displaying a result does not mean saving its definition has finished.
  - Justification:
    - Independent Basic/raw inputs avoid an implicit conversion between the two formats; the tradeoff is that switching modes does not transfer the filter.
    - Linked panels and arrow-key navigation let keyboard users switch modes without adding a Tab stop for every tab.
    - Returning focus after Escape/Cancel keeps keyboard users at the trigger; restoring it after an outside click would steal focus from the clicked control.
    - Session ownership fixes the destination before the request starts; applying results to the active tab could change another worksheet.
    - Revision checks protect edits made while Jira responds. Blindly applying a late result could overwrite newer manual input or query criteria.
    - Applying value and definition together keeps undo/redo consistent; changing only the display would separate the count from its query.
    - Separate Basic/raw feedback lets Basic supersede an outstanding raw query without sharing its loading or error state.

- Backend:
  - Status: ❌ Partly implemented.
    - Scoped Count, Story Points and Time Spent execution works through `runQuery`; JQL cells save, reload and refresh with their own metric.
  - How:
    - `runQuery` delegates every metric to `runMetricQuery` in [query.ts](src/services/query.ts). Story Points and Time Spent page through Jira search and add up the field; Time Spent returns hours.
    - Validate raw filter structure, then `buildProjectScopedJql` groups it under the trusted project clause.
    - The Jira client executes through `api.asUser()`, so results respect the viewing user's Jira permissions.
    - Use Jira's approximate-count API and return `approximate: true`.
    - Jira validation/consent errors are allowed to propagate so Forge can surface its access prompt when required.
    - Obtain the count and return it without writing a worksheet cell.
    - `getFilterOptions` supports `parent`, `assignee`, `status`, `type`, `labels`, `priority`, `reporter`, `component` and `fixVersion`.
    - `assignee`, `reporter` and `parent` use text search; other fields load their available list.
    - Parent lookup sanitises its search text and remains project-scoped; app/bot accounts are skipped from user choices.
    - Unexpected Jira response shapes return no options; Jira errors propagate through the shared Jira response handler.
    - The frontend chooses the destination cell and saves the query definition separately.
  - Justification:
    - Grouping the filter under a trusted project clause enforces scope even for raw JQL; frontend filtering alone would be bypassable.
    - Returning a result without writing the cell lets the frontend check its revision before applying it.
    - Writing immediately during execution would bypass that frontend check for edits made while the query was running.

#### 2.2.3 Blank Grid worksheet

- Behaviour:
  - Use the shared editable grid with cell-level Jira Query and Metric.
  - Right-click, as in Excel/Sheets: Cut, Copy, Insert row above/below, Insert column left/right, Delete row(s) and Delete column(s) for the last selected range (e.g. "Insert 3 rows above", "Delete rows 3–5", "Delete columns B–D"), on Blank Grid and Import CSV sheets.
    - Insert adds as many blank lines as are selected; later cells move down or right with their formatting. Delete moves later cells up or left. The grid stays 200 × 26 either way.
    - Formula references follow their cells. A range grows when an insert falls inside it; references to deleted cells, or pushed past row 200 or column Z, become `#REF!`.
    - An insert would push the last lines off the grid, so it's disabled while any of them has a value, e.g. "Insert row above (clear row 200 first)". Formatting-only cells there are dropped.
    - The grid is read-only while an insert or delete runs. Neither can be undone, and both clear the undo history.
    - A failure shows e.g. "Couldn't insert the rows. The sheet was reloaded." next to Refresh, and reloads the sheet without retrying.
    - While a cell is unsaved or rejected, insert and delete show e.g. "Save or fix your changes before you insert rows." and change nothing.
    - Starting an insert or delete drops any Jira query or refresh still running on the sheet, so its answer can't land on a moved cell.
    - Another viewer's save that arrives while an insert or delete is moving cells, and lands where a moved cell belongs, is dropped; that viewer sees the moved cell after the live update.

- Frontend:
  - Status: ❌ Partly implemented.
    - Editing, Basic/raw queries with Count, Story Points or Time Spent, and inserting and deleting rows/columns work.
    - A formula bar under the toolbar shows the selected cell's name (e.g. `C4`), in a box as wide as the grid's row numbers and split from the rest by a line in line with their edge, and its text as written, so a formula shows as `=SUM(A1:A3)`, not its result. Editing it saves on Enter or click-away and cancels on Escape, with the same undo step and save as typing in the cell. Import CSV, From Jira and Sprint Capacity sheets have it too. On those two, custom columns and their names can be edited from it, as can Available (hrs) on Sprint Capacity; Jira values show but can't be edited.
    - Every sheet opens on A1. Each tab remembers its last selected cell while the page is open, and selects it again when you switch back.
  - How:
    - `WorkbookShell` renders the active Handsontable grid from a retained `workbookState` session.
    - `useSheet` connects that session to grid changes and status controls.
    - Query and refresh hooks use the session's retained controllers.
    - `SpreadsheetGrid`'s context menu calls `workbookState.changeLines`, which waits for pending saves (`prepareRemote`), calls `insertRows`/`insertColumns`/`deleteRows`/`deleteColumns`, and shows the returned sheet with `cells.remote`, including its formatting.
  - Justification:
    - Sessions outlive the mounted grid, so switching views preserves worksheet state and pending operations.
    - Keeping this state inside the grid component alone would tie its lifetime to whichever worksheet is currently visible.
    - Saving pending edits first and locking the grid stops an edit from landing on a cell that moved during the insert or delete.

- Backend:
  - Status: ❌ Partly implemented.
    - Loading, manual/formula/JQL saving and all three metric queries exist; JQL cells keep their metric through save, reload and refresh.
  - How:
    - [Sheet resolvers](src/resolvers/sheet.ts) expose create/load/save operations; [sheet services](src/services/sheet.ts) implement them.
    - Store manual values and JQL definitions through the shared cell model.
    - `runMetricQuery` in [query.ts](src/services/query.ts) returns project-scoped Count, Story Points and Time Spent results.
    - `deleteColumns` and `deleteRows` delete a column or row range, move later cells back with their formatting and rewrite formula references (`#REF!` for deleted ones).
    - `insertColumns` and `insertRows` insert blank lines, move cells from there on forward with their formatting and rewrite formula references. They refuse if a line pushed off the 200 × 26 grid has a value, formula or query.
  - Justification:
    - Persisted values and definitions give reload a saved source of truth; UI-only cell state would disappear on reload.
    - Enforcing query scope in the backend prevents bypassing restrictions applied only in the UI.

### 2.3 From Jira

#### 2.3.1 From Jira toolbar

- Behaviour:
  - Provide a **sheet-level** Basic/raw JQL filter without Metric; it controls the whole Jira issue table, not a selected cell.
  - Allow editing only in custom columns; Jira-owned fields remain read-only.
  - When the user deliberately changes the saved filter and custom values/formulas exist, warn that confirming the replacement clears **all custom row values/formulas**.
  - Cancel leaves the existing filter, Jira rows, custom values and column definitions unchanged.
  - Invalid JQL or Jira failure leaves the existing saved filter/data unchanged.
  - On confirmed valid replacement, rebuild the Jira issue set and clear custom row values while preserving custom column definitions.

- Frontend:
  - Status: ✅ Implemented locally; hosted verification pending.
  - How:
    - From Jira sheets use the normal toolbar. Its Filter (Basic/JQL, no Metric) sets the sheet filter. Undo/redo, copy/paste, Sum and every formatting control work on custom-column cells; formatting is saved per issue and column, so it stays with its issue when rows reorder. Jira columns and the name row aren't formatted: a selection with no custom cell shows "Jira columns can't be formatted.", and Sum only writes into a custom column.
    - Right-click, as in Excel/Sheets: Cut, Copy, Insert column left, Insert column right, Rename column and Delete column. Insert adds as many columns as are selected, named Column1, Column2…; Delete removes every selected column and its values. Jira columns can't be renamed, deleted or have columns inserted between them.
    - A custom column is renamed by editing its name cell in row 1 (double-click, type, or Rename column). Like an Excel table header, a name another column already has gets the next number (Notes → Notes2), and a blank name keeps the old one.
    - Basic Save and JQL Run both save the sheet filter through `setFromJiraFilter`. If the JQL changes and any custom value exists, a confirm dialog warns first; Cancel sends nothing.
    - Jira's error is shown and the rows stay as they were.
  - Justification:
    - Asking before the request keeps Cancel a no-op; the backend still refuses an unconfirmed replacement.

- Backend:
  - Status: ✅ Implemented in the backend; hosted verification pending.
  - How:
    - `setFromJiraFilter` validates and searches the project-scoped JQL before writing. Save Basic/raw mode with the filter.
    - Changing JQL when custom values exist requires `confirmed: true`; failure to confirm changes nothing.
    - Valid replacement clears all custom row values, including overlapping issues, and preserves column definitions. Saving the same JQL preserves values.
    - Jira failures leave saved data unchanged. SQL reconciliation is non-atomic and retryable.
  - Justification:
    - Validate the result before clearing user values; keep filter replacement separate from ordinary refresh.

#### 2.3.2 From Jira worksheet

- Behaviour:
  - Keep Jira-owned fields read-only and custom columns editable.
  - Match custom values to stable Jira issue identity, not visual row position, so sorting/refresh cannot move a note/value to another issue.
  - Normal Jira refresh preserves custom values for continuing issues; new issues start blank; issues that stop matching are removed with their row-specific custom values.
  - Deliberately replacing the saved filter follows the separate confirmation/reset behaviour in section 2.3.1.

- Frontend:
  - Status: ✅ Implemented locally; hosted verification pending.
  - How:
    - The From Jira card creates the sheet and opens it on every visible project issue.
    - Columns are lettered A, B, C… like a normal sheet. Row 1 is a locked row naming them: Key, Summary, Status, Assignee, Type and Priority (read-only), then the custom columns. Issues start on row 2.
    - Custom cells take text or formulas. A formula's references follow their cell, as in Excel/Sheets: when Jira reorders rows or a column is inserted, the letters and rows update; a reference to a deleted column or an issue that left the filter becomes `#REF!`.
    - Custom values save per issue row key. Refresh Jira data and live events from other viewers reload the rows; a reload never replaces a value being typed or not yet saved.
    - Custom-value saves use the same queue as Sprint Capacity: a busy sheet or dropped connection resends by itself after 1, 2, 4 and 8 seconds, and only then shows the error with Retry.
    - Undo history across reloads and the cell-level Jira Query aren't available on these sheets. Export includes the name row.
  - Justification:
    - Row keys, not positions, keep a value on its issue when rows are added, removed or reordered.

- Backend:
  - Status: ✅ Implemented in the backend; hosted verification pending.
  - How:
    - Creation fetches all visible project issues; `getSheet` reloads stored Jira rows and custom inputs without a Jira request.
    - Jira fields are read-only. Custom column operations and `saveRowInputs` use stable column IDs and `issue:<id>` row keys.
    - Refresh updates Jira values/display order, preserves continuing inputs, removes departed issues and their inputs, and adds new issues with blank inputs.
  - Justification:
    - Stable issue IDs prevent sorting or refresh from attaching custom values to another issue.

### 2.4 Sprint Capacity Planning

#### 2.4.1 Sprint Capacity Planning toolbar

- Behaviour:
  - Hide generic Jira Query and Metric controls.
  - Sprint Capacity uses the sprint chosen during creation, not a user-authored JQL action.
  - Respect Jira-owned fields and editable Available Hours/custom columns.
  - Available Hours and custom columns must not expose cell-level Jira Query in the MVP.

- Frontend:
  - Status: ✅ Implemented. Not yet checked on a hosted Forge environment.
    - Capacity sheets use the shared toolbar with no Jira Query or Metric control. Refresh Jira data re-reads the sheet's sprint.
    - Every formatting control works on Available (hrs) and custom-column cells, saved per assignee and column; Jira columns aren't formatted. Sum writes its formula into a custom column only, and the cell shows the total.
  - How: `WorkbookShell` passes no `queryControl` when the session has a capacity store; refresh goes through `createCapacityRefreshController` (`capacity/capacitySync.ts`). Toolbar formatting goes through `useCellFormatting` to the grid's `formatCells`, which saves through `saveRowInputs`.
  - Justification: The sprint fixes the sheet's Jira data, so there is no query for the user to write.

- Backend:
  - Status: ✅ Implemented.
  - How: Sprint listing, row refresh, Available Hours and custom-column resolvers back the toolbar.
  - Justification: The toolbar is not a backend-rendered surface.

#### 2.4.2 Sprint Capacity Planning worksheet

- Behaviour:
  - Select one sprint when creating the worksheet; the sprint is fixed afterward.
  - A project has at most one Sprint Capacity worksheet per sprint.
  - The worksheet shows which sprint it plans.
  - A new capacity tab is named after its sprint (falls back to "Sheet N" if that name is taken).
  - Show one row per assignee with at least one issue in that sprint **and current project**.
  - **Allocated Hours** comes from the sum of Jira **Original Estimate** hours, not Story Points or Time Spent.
  - Surface missing estimates instead of treating them as confirmed zero-hour work.
  - Keep **Available Hours** manual-only and initially blank; never populate it from JQL.
  - Custom columns may contain manual values and supported formulas, but no cell-level JQL in the MVP.
  - Remaining Capacity = Available Hours - Allocated Hours; Utilisation = Allocated Hours / Available Hours when Available Hours is valid and non-zero.
  - Preserve Available Hours/custom inputs for continuing assignees; new assignees start blank; remove row-specific inputs when an assignee no longer has matching work.
  - Hide generic Jira Query and Metric controls.

- Frontend:
  - Status: ✅ Implemented. Not yet checked on a hosted Forge environment.
    - The chooser's Sprint Capacity card opens a sprint picker grouped Active, Future, Closed, starting on the active sprint. Sprints that already have a sheet are disabled and marked "(already has a sheet)".
    - The sheet shows one row per assignee with Available (hrs), Allocated, Remaining (hrs), Utilisation and custom columns. A missing estimate shows ⚠; hovering it names the person and says how many of their issues have no Original Estimate and what the hours count, e.g. "2 of Cassie's 5 issues in this sprint have no Original Estimate, so 4 hrs only counts the other 3." Rows saved before the counts were stored say "Some of Cassie's issues…" until the next refresh. Custom columns are inserted and deleted from the grid's right-click menu, and renamed by editing their header cell.
    - Custom cells take text or formulas, worked out like the other grids. A formula's references follow their cell: when a refresh reorders people or a column is inserted, the letters and rows update; a reference to a deleted column or someone no longer in the sprint becomes `#REF!`. Allocated (hrs) with a missing estimate is text (`6 ⚠`), so a formula using it shows `#VALUE!`. Formulas saved before references were keyed stay as typed and work by position.
    - The header shows the sheet's sprint name in a purple lozenge after the sheet-type pill. Sheets made before the name was stored show `Sprint ID <id>`.
  - How: `features/capacity/` holds the grid, row state and save queue. Formulas are saved with references by row key and column key (`grid/savedFormulas.ts`, shared with From Jira) and shown with A1 references for where things sit now. The picker sends `sprintName` with `createSheet`; `sprintLabel` (`capacityCells.ts`) picks the lozenge text from the sheet's config, and `WorkbookHeader` shows it in its `label` slot.
  - Justification: The tab name can be changed by anyone, so the sprint is shown from the sheet's own config.

- Backend:
  - Status: ❌ Partly implemented.
    - Creation/config, paginated sprint selection and issue retrieval, allocation aggregation, row persistence/loading, manual inputs, refresh reconciliation and manual custom columns are implemented and covered by local tests.
    - Custom formulas are stored as text like any custom value; the frontend works them out (D5 settled the same way as From Jira). Unattended sync is covered in section 1.4. Hosted Jira/SQL verification is outstanding.
    - The sprint's name is stored with the sheet when the frontend sends it. A second sheet for the same sprint is refused, and `listSprints` returns the sprints that already have one. Sheets made before the name was stored have no name; a sprint renamed in Jira keeps its old name on the sheet.
  - How: `services/sprint.ts`, `services/capacity.ts`, `repositories/jiraRows.ts`, `resolvers/capacity.ts`; the existing createSheet/getSheet/refreshSheet calls dispatch to the template path. `createSheet` fetches the sprint from Jira before inserting the sheet, so a Jira error creates no sheet; if storing the rows fails afterwards, the empty sheet stays and Refresh fills it. Migration `v3_015_capacity_operations` provides retry/concurrency guards. Remaining and Utilisation are worked out in the frontend (`capacityCells.ts`).
  - Justification: Formula references are keyed by person and column, so a refresh that reorders people can't point a formula at someone else; incomplete estimates are flagged and never presented as confirmed zero-work capacity.

### 2.5 Import CSV

#### 2.5.1 Imported worksheet toolbar

- Behaviour:
  - Reuse the Blank Grid editing toolbar after import, including cell-level Jira Query (section 2.2.2.1) and Metric when implemented.
  - Imported/manual cells and later JQL-backed cells can coexist in the same worksheet.

- Frontend:
  - Status: ✅ Implemented (local tests; hosted Jira verification pending).
    - Imported sheets show the Blank Grid toolbar, formatting and cell-level Jira Query.
  - How: `import_csv` sheets load through the ordinary cell session in `workbookState.ts`; `WorkbookShell` only switches the toolbar for From Jira sheets.
  - Justification: Reuses the Blank Grid path, so no imported-sheet toolbar code is needed.

- Backend:
  - Status: ✅ Implemented (shared cell backend).
    - Imported sheets use existing saving and cell-level Jira-query operations; frontend toolbar integration remains separate.
  - How: Import persistence is now implemented through `importCsv`; frontend toolbar integration remains separate.
  - Justification: The imported sheet uses the ordinary cell model and the existing Blank Grid editing/query path.

#### 2.5.2 Imported worksheet

- Behaviour:
  - Choose Import CSV in the workbook chooser and accept **`.csv` only**; reject XLSX for the MVP.
  - Parse the CSV into a **new independent editable worksheet** populated with its tabular values.
  - Do not claim CSV imports Excel styling or reliably preserves spreadsheet formulas.
  - After import, use the shared Blank Grid editing experience with formulas/formatting as implemented and cell-level Jira Query + Metric when implemented.
  - Adding a JQL cell later does not make unrelated imported cells Jira-controlled.
  - Jira refresh/synchronisation updates only JQL-backed cells and preserves unrelated imported/manual values.
  - Do not report the import as successful until the required worksheet/cell persistence completes.

- Frontend:
  - Status: ✅ Implemented (local tests; hosted Jira verification pending).
    - The Import CSV card opens a `.csv` file picker. The file is parsed in the browser and sent to `importCsv`; on success the new sheet opens.
    - Values split on commas only. Plain decimals such as `123` are stored as numbers; `00123`, `1,000`, `1e5` and `=A1` stay text.
    - Files that aren't `.csv`, can't be parsed, exceed 200 rows or 26 columns, or exceed 400 KiB are rejected with a message and nothing is sent.
    - A backend import error is shown and no sheet is created. A lost response reloads the worksheet list instead of retrying.
  - How: `import-export/csvImport.ts` (papaparse) builds the request; `workbookState.importCsvFile` sends it through `api/sheets.ts` and the shared creation path; `WorksheetChooser` owns the hidden file input.
  - Justification: Checking every backend limit before sending keeps a thrown backend error meaning "outcome unknown", which the shared creation path already reconciles.

- Backend:
  - Status: ✅ Implemented (local tests; hosted Forge verification pending).
    - `importCsv` accepts frontend-parsed CSV cells, validates before writing, persists values/scalar types/formulas/supported formatting, and publishes a new independent `import_csv` sheet only after all batches complete.
    - Failed imports clean staged data; cleanup failures return an explicit error.
  - How: `services/importCsv.ts`, `resolvers/importCsv.ts`, `repositories/importCsv.ts`, and bulk insertion in `repositories/cells.ts`; API types in `shared/api.ts` and `openapi.yaml`.
  - Justification: Existing cell validation, name allocation and editing paths are reused. Numeric meaning is stored in the existing `value_type` column, while identifiers such as `00123` remain text. No JQL or Jira sync metadata is introduced during import.

## 3. Worksheet tabs

### 3.1 Selecting and scrolling tabs

- Behaviour:
  - Selecting a tab opens its content and toolbar.
  - Keep saved tab order; reordering and drag-and-drop are outside the MVP.

- Frontend:
  - Status: ✅ Implemented.
    - Every worksheet type (Blank Grid, Import CSV, From Jira and Sprint Capacity) opens from its tab.
  - How:
    - `WorkbookShell` commits the cell editor before calling `workbookState.select(id)`.
    - Load an unopened worksheet session or reuse its retained session.
    - Mount only the active grid and key it by worksheet ID.
    - `WorksheetTabs` uses fixed arrows to scroll without selecting; the count follows saved metadata.
    - Disable tab selection during creation. No reorder control exists.
  - Justification:
    - Committing before switching captures the current cell draft before its grid unmounts.
    - Sessions outlive the grid, so switching does not discard pending saves as grid-owned state would.
    - Independent scrolling lets users reach hidden tabs without changing the worksheet they are editing.

- Backend:
  - Status: ✅ Implemented.
    - Basic Blank Grid loading and appended tab order verified in the personal development Jira installation.
    - Reordering remains outside the MVP.
  - How:
    - `getSheet` in `src/resolvers/sheet.ts` validates the supplied ID and calls `loadSheet`.
    - Creation assigns the append position; `listSheets` returns saved ordering.
    - Scrolling sends no request. No reorder resolver exists.
  - Justification:
    - Stored positions keep tab order consistent when worksheets are reopened.
    - Scrolling changes only which tabs are visible, so it needs no database write.

### 3.2 Returning to an opened worksheet

- Behaviour:
  - Restore saved/pending content and per-sheet selection where practical.
  - Switching may reset Handsontable undo/redo history in the MVP.

- Frontend:
  - Status: ✅ Implemented.
    - Basic switching and independent worksheet values verified in the personal development Jira installation; controlled late-response scenarios have browser/mocked coverage only.
  - How:
    - `workbookState` caches sessions by ID, retaining values, pending edits, selection and operation state.
    - `cellState` updates the session's display array while the grid is detached.
    - `WorkbookShell` supplies that array and selection when the grid remounts.
    - Only the selected grid mounts; switching may reset its undo/redo history.
  - Justification:
    - Reloading only saved cells on every switch could overwrite pending edits. Retained sessions preserve the newer local state.
    - Keeping sessions outside the grid preserves worksheet state without mounting multiple hidden Handsontable instances.

- Backend:
  - Status: ✅ Implemented.
    - The API covers saved content; unsaved edits, selection and undo history remain client-only.
  - How:
    - `getSheet({ sheetId })` calls `loadSheet`, which verifies project ownership.
    - Call `listCells(sheet.id)` and convert stored rows into the shared response.
    - Return saved values and definitions, excluding unsaved edits, selection and undo history.
  - Justification:
    - Unacknowledged edits may never have reached the database. Loading saved rows cannot reconstruct them, so the frontend retains them in worksheet sessions.

### 3.3 Renaming worksheets

- Behaviour:
  - Save the new name and update its tab label.

- Frontend:
  - Status: ✅ Implemented.
    - Basic rename/conflict flow passed user-run Jira checks.
    - Hosted partial failures and cross-browser races remain unverified.
  - How:
    - Double-click or menu Rename opens inline editing; opening an inactive tab's menu does not select it.
    - Outside clicks or Escape dismiss the menu without an action.
    - `WorksheetTabs` calls `workbookState.rename` asynchronously; Enter/blur submits once.
    - Escape cancels before submission. Empty or unchanged input restores the saved name.
    - Update the tab label and session metadata only after acknowledgement.
    - Name conflicts open a modal; OK, close or Escape returns to the attempted name for correction.
    - Other errors retain the input for correction/retry.
    - Enter returns focus to the tab group; the next Tab reaches the name button. Escape focuses that button.
    - Lost responses trigger metadata reconciliation before another mutation, preserving cell sessions.
    - These safeguards do not coordinate other browsers.
  - Justification:
    - Updating the label before acknowledgement could display a failed rename as saved.
    - Enter can also trigger blur. Submitting once prevents duplicate requests for the same edit.
    - A lost response may follow a successful rename. Reconciliation checks saved metadata before another mutation without replacing pending cell edits.
    - Retaining the attempted name lets users correct it instead of retyping after an error.

- Backend:
  - Status: ✅ Implemented.
    - Basic persistence passed user-run Jira checks; child tables were not inspected directly.
  - How:
    - `renameSheet` validates project ownership and a trimmed name of 1–255 characters.
    - Check for case-insensitive duplicates before updating.
    - Update only worksheet metadata and return its saved summary.
    - Return typed failures, including database unique-name collisions.
    - The unique index's collation governs concurrent name uniqueness; the preliminary duplicate check is not a distributed lock.
  - Justification:
    - UI checks can be bypassed, so the backend validates ownership and names itself.
    - Concurrent renames can both pass a preliminary duplicate check. The database unique index resolves conflicting writes when they occur.

### 3.4 Deleting worksheets

#### 3.4.1 Confirming or cancelling deletion

- Behaviour:
  - Always confirm deletion, including empty worksheets; warn it is permanent.
  - Cancelling preserves data, tabs and selection.

- Frontend:
  - Status: ✅ Implemented.
    - Confirmation and cancellation passed user-run Jira checks.
  - How:
    - `WorkbookShell` retains the target ID and renders `WorksheetActionsDialog` with an Atlaskit confirmation.
    - Name the target worksheet and warn that deletion is permanent and cannot be undone.
    - Cancel, close or Escape before submission preserves data and selection.
    - Confirmation starts asynchronous deletion; while pending, disable repeated submission and dismissal.
    - On failure, keep the dialog open and show the error.
  - Justification:
    - The retained target identifies the worksheet chosen from the menu, even when it is not the active tab.
    - Blocking repeat submissions avoids overlapping deletion requests; keeping failures visible gives the user a recovery path.

- Backend:
  - Status: ✅ Not required.
    - The confirmation prompt needs no backend operation.
  - How:
    - Opening or cancelling sends no mutation; call `deleteSheet` only after confirmation.
  - Justification:
    - Opening a prompt does not authorise deletion. Waiting for confirmation lets cancellation leave saved data untouched.

#### 3.4.2 Deleting and selecting the next tab

- Behaviour:
  - Handle pending saves before deleting the worksheet/data; see section 3.4.3.
  - Preserve remaining tab order; deleting an inactive worksheet keeps the active one open.
  - Deleting the active worksheet opens its right neighbour, or its left neighbour if none exists.
  - Deleting the last worksheet shows four creation options with no tabs.

- Frontend:
  - Status: ✅ Implemented.
    - Basic deletion/reload passed user-run Jira checks; neighbour/final-tab selection has automated coverage.
  - How:
    - `workbookState.delete` waits for acknowledgement or reconciliation proving the worksheet absent.
    - Remove only the target tab/session; dispose its controllers and subscriptions.
    - Preserve other sessions and tab order. Inactive deletion keeps the current selection.
    - After active deletion, select right, then left, otherwise show the empty chooser.
  - Justification:
    - Removing the tab optimistically could hide a failed deletion. Waiting for acknowledgement or confirmed absence keeps the UI tied to saved state.
    - Keeping unrelated sessions avoids discarding their pending work while removing the target.

- Backend:
  - Status: ✅ Implemented.
    - Basic persistence passed user-run Jira checks; child tables were not inspected directly.
  - How:
    - Check ownership and scope every statement to the worksheet and project.
    - Delete `jira_row_inputs`, `jira_rows`, `sheet_user_state`, `cells`, then `sheets`.
    - Preserve project numbering and other tab positions.
  - Justification:
    - Forge SQL has no cascading deletes, so dependent rows require explicit cleanup.
    - Keeping the parent until last preserves ownership checks on retry. Deleting it first could leave child rows behind after a failure without that parent check.

#### 3.4.3 Deletion failures and pending saves

- Behaviour:
  - Resolve pending or failed saves before deletion; never silently discard edits.
  - Failed deletion preserves the tab and offers Retry.

- Frontend:
  - Status: ✅ Implemented.
    - Local workbook safeguards exist; cross-browser coordination remains outside the approved MVP.
  - How:
    - Commit the cell editor, suspend target edits and invalidate its query/refresh callbacks.
    - Wait for that worksheet's save queue. Failed saves block deletion and retain correction/retry controls.
    - Partial or uncertain deletion keeps the tab and cached data read-only, with Retry deletion.
    - Reconcile uncertain requests before retrying. Never resend cached data automatically after partial cleanup.
    - Ignore late loads/results for disposed sessions.
    - Disable creation, navigation and repeated mutations while a mutation is pending.
    - The recovery marker lasts only for the current workbook session.
  - Justification:
    - A pending save could recreate rows after cleanup. Suspending edits and draining the local queue prevents those local writes from racing deletion.
    - A lost response proves neither success nor rollback. Reconciliation checks the outcome before another attempt.
    - Cached cells may already have been deleted on the server. Keeping them read-only avoids automatically writing removed data back.

- Backend:
  - Status: ✅ Implemented.
    - The agreed MVP accepts non-atomic deletion; hosted verification pending.
  - How:
    - Run scoped cleanup statements sequentially; keep the parent until every child statement succeeds.
    - Stop on failure and return `DELETE_INCOMPLETE`.
    - Retrying cleanup safely handles child rows already removed.
    - Missing or cross-project targets return `NOT_FOUND` without deleting anything.
    - There is no transaction or distributed deletion lock.
    - Another browser can race writes with cleanup; deletion is not atomic or coordinated across browsers.
  - Justification:
    - Sequential execution keeps child cleanup ahead of parent deletion and stops at the first failure.
    - Retrying cleanup can finish partially completed work without restoring deleted rows. The retained parent still supports project ownership checks.
    - These safeguards support recovery within the non-atomic workflow; they do not provide rollback or prevent another browser from writing concurrently.

## 4. Spreadsheet behaviour

### 4.1 Opening and reloading the workbook

- Behaviour:
  - Open the first worksheet in saved order, also after reload.
  - Restore saved tabs/cells without creating worksheets.

- Frontend:
  - Status: ✅ Implemented.
    - Basic startup and saved-value restoration after reload verified in the personal development Jira installation; failure/retry scenarios have mocked coverage only.
  - How:
    - `workbookState.start` calls `listSheets` and selects the first returned worksheet.
    - `getSheet(sheetId)` loads that worksheet and creates its session.
    - Reload rebuilds tabs and sessions from saved data.
    - List and worksheet-load failures have separate Retry states; neither creates a worksheet.
    - Retry loads the same worksheet ID. Late load responses preserve any newer tab selection.
  - Justification:
    - A failed list request does not mean the project is empty. Separate error states offer Retry without showing the empty chooser.
    - A load may finish after the user selects another tab. Preserving the newer selection prevents that response from reopening the previous worksheet.

- Backend:
  - Status: ✅ Implemented.
    - Basic list/load persistence verified in the personal development Jira installation.
  - How:
    - `listSheets` in `src/repositories/sheets.ts` sorts by `sheet_order, created_at, id`.
    - `loadSheet` in `src/services/sheet.ts` calls `findProjectSheet` to check project ownership.
    - Load cells by worksheet ID and convert stored rows with `rowToCell`.
    - Missing and wrong-project worksheets both return "Sheet not found." Loading never creates a worksheet.
  - Justification:
    - Stored ordering and tie-breakers make the first worksheet predictable across reloads.
    - The explicit ID identifies the requested worksheet; the ownership check prevents that ID from exposing another project's data.

### 4.2 Editing and saving cells

- Behaviour:
  - Keep edits with their worksheet.
  - Acknowledge successful writes; keep failed saves visible and retryable.

- Frontend:
  - Status: ✅ Implemented.
    - Manual/JQL inputs work; formula saving remains unsupported.
  - How:
    - `workbookState` creates each save queue with a callback capturing its worksheet session ID.
    - `useSheet` forwards manual edits, paste, cut and autofill to `cellState`; queue subscriptions retain save status.
    - Skip unchanged values. Convert blanks to `kind: 'empty'` and other values to manual strings.
    - Editing a JQL cell replaces its query definition with manual text or clears it.
    - Send the first edit immediately, with one request at a time. Merge pending edits by cell, keeping the latest value.
    - After a whole-request failure, retain edits without rollback. Wait for another edit or Retry before resending.
    - Require correction for per-cell rejection; do not replay invalid values.
    - Keep failures associated with their worksheet; identify inactive failures by name.
    - Prevent older acknowledgements from marking newer edits saved.
    - `cellHistory` records complete cell actions in Handsontable history for managed edits and successful queries.
    - Keep new editing actions on the shared `cellState` → `saveQueue` path rather than changing only the displayed grid value or bypassing persistence.
    - Undo/redo restores and saves the definition and displayed value together. Refresh adds no history entry and preserves redo.
    - Check every worksheet session and the active cell draft for unload warnings; never save during unload.
    - Unload warnings cannot guarantee interception of Jira parent-page navigation.
  - Justification:
    - A captured worksheet ID keeps queued writes on their original worksheet, even when the active tab changes.
    - One request at a time avoids overlapping writes from that queue; merging pending values avoids replaying obsolete intermediate edits.
    - Retaining failed edits preserves input for correction. Rolling back would remove the user's unsaved changes from the grid.
    - Checking acknowledgements prevents an earlier save response from falsely reporting that a later edit is saved.
    - History includes definitions so undo restores query behaviour as well as values; restoring only a number would lose its query.

- Backend:
  - Status: ❌ Partly implemented.
    - Manual, formula and JQL saves work.
  - How:
    - `saveCells` in [sheet.ts](src/resolvers/sheet.ts) validates payload shape and rejects requests above 5,200 cells.
    - `saveSheetCells` in [sheet.ts](src/services/sheet.ts) checks project ownership and validates each input: inside the 200 × 26 grid, supported kind and at most 32,767 characters.
    - Repository writes are processed in batches of 500.
    - Use the explicit worksheet ID for writes. Keep the last valid input for each cell position.
    - Delete cleared cells; upsert manual values or JSON JQL definitions.
    - Update the worksheet timestamp before returning per-cell results.
    - Reject the request on database failure. The batch is not atomic.
  - Justification:
    - Backend ownership and input checks enforce rules even when requests bypass frontend validation.
    - The explicit ID ties writes to the requested worksheet, independently of later tab changes.
    - Per-cell results identify rejected inputs; one success flag would hide which cells still need correction.
    - A request failure does not imply rollback, because the batch is not an all-or-nothing transaction.

### 4.3 Switching tabs before autosave finishes

- Behaviour:
  - Preserve pending/in-flight saves for their original `sheetId` when switching worksheets.
  - Keep an inactive worksheet's errors and retry state on that worksheet. They show only when its own tab is open, never in another tab's header.

- Frontend:
  - Status: ✅ Implemented.
    - Controlled delayed-request tests cover switching and retry.
  - How:
    - The workbook owns each worksheet's queues and subscriptions until teardown.
    - Grid unmount detaches only the display adapter; pending/in-flight saves continue for their original worksheet.
    - `WorkbookShell` shows only the open worksheet's errors. Another tab's errors appear when that tab is opened.
    - `useSheet` retries the selected worksheet session's queue.
  - Justification:
    - Workbook-owned queues survive tab changes. A queue owned only by the mounted grid could lose pending work when that grid unmounts.
    - Per-worksheet errors stay with their worksheet when another worksheet saves successfully; a shared success state could hide the failed save.

- Backend:
  - Status: ✅ Implemented.
    - Basic sheet-specific saves and switching verified in the personal development Jira installation; controlled pending/failed-save scenarios still require hosted verification.
  - How:
    - `saveCells` passes `sheetId` and trusted context to `saveSheetCells` in [sheet.ts](src/services/sheet.ts).
    - Check ownership, use that ID for repository writes and acknowledge individual cells.
    - Frontend tab selection and retry state remain client responsibilities.
  - Justification:
    - Carrying the destination in the request keeps writes correctly scoped while the user switches tabs.
    - Using the currently visible tab as the destination would redirect work that belongs to an earlier selection.
