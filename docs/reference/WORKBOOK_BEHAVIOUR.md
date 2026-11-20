# Workbook behaviour

This is the **functional reference** for Jira Project Spreadsheets. It describes what users should see, what data is editable, what survives refreshes, and how the application handles errors. Read it before changing a worksheet workflow or testing one in Jira.

- **What and why:** This guide. It records product rules that should remain true if the implementation is refactored.
- **How:** [FRONTEND.md](FRONTEND.md) and [BACKEND.md](BACKEND.md) explain architecture and important implementation constraints.
- **How to verify:** [TESTING.md](../TESTING.md) contains test commands and manual Jira scenarios.
- **API contracts:** [`shared/api.ts`](../../shared/api.ts) and [`openapi.yaml`](../../openapi.yaml) define request and response shapes.

The behaviour below is based on the original team's workbook documentation, **not an independently verified final deployed build**. Conflicting legacy claims and unverified integrations are identified in [Release verification points](#8-release-verification-points).

## 1. Workbook and worksheet types

A **workbook** is the collection of worksheets within one Jira project. Worksheets and Jira queries are scoped to that project. Each worksheet has a saved tab, type and independent content.

| Worksheet | Jira data | User-editable data | Query model |
|---|---|---|---|
| **Blank Grid** | Results of JQL cells | General grid cells | Basic or raw JQL and a metric per cell |
| **From Jira** | Project issue rows and Jira-owned columns | Custom columns on those rows | One Basic or raw JQL filter for the entire sheet |
| **Sprint Capacity Planning** | Assignees and sprint work estimates | Available Hours and custom columns | Fixed sprint selected when the sheet is created |
| **Import CSV** | Only JQL cells added after import | Imported and subsequently edited grid cells | Same cell-level metrics as Blank Grid |

Blank Grid and Import CSV use a **200-row by 26-column** grid (A1:Z200). They share the same editing experience. Jira-backed worksheets use a different row model to preserve user data when Jira changes the order of issues or assignees.

## 2. Shared workbook behaviour

### 2.1 Opening and creating worksheets

- Opening the Spreadsheets page loads **saved worksheets**; simply opening the page must never create one.
- If worksheets exist, open the **first tab in saved order**. Reloading the browser reconstructs tabs and saved content and again opens the first tab.
- If none exist, show a creation chooser with **Blank Grid**, **From Jira**, **Sprint Capacity Planning** and **Import CSV**. Show the toolbar disabled, without tab navigation, Refresh or Export.
- Clicking **+** with existing tabs opens the same chooser, keeping the tabs visible. **Back** or selecting an existing tab returns without creating anything.
- A successful creation appends and opens the new tab. Failed creation keeps the chooser and existing content available, and shows an error.
- If creation succeeds but loading the new worksheet fails, retain the saved tab and retry loading **that worksheet**, not creating another one.
- A failed list/load request is **not** evidence that the project has no sheets. Show Retry instead of treating the failure as an empty workbook.

### 2.2 Tabs, switching and names

- Selecting a tab opens its worksheet and relevant toolbar. Tab-scroll arrows reveal off-screen tabs **without selecting** them.
- Tabs retain their saved order; **drag-and-drop reordering is not supported**.
- A currently edited cell is committed to local worksheet state before switching or opening the chooser.
- Each opened worksheet retains its own session, selection, unsaved edits and in-flight operations. Switching tabs does not redirect pending saves or Jira results to the newly active worksheet.
- Returning to a tab restores its session and selected cell where possible. Undo/redo history may reset when the grid remounts.
- Rename through a tab's name/menu action. Empty or unchanged names keep the existing name. A successful rename updates the tab only after the save is acknowledged.
- Names are trimmed, must be **1 to 255 characters**, and must be unique within the Jira project regardless of case. A conflict allows correction; a failed rename must not appear as saved.
- Opening the menu of an inactive tab does not select that tab.

### 2.3 Deleting worksheets

- Deletion requires confirmation **even for an empty worksheet**. Cancel, close or Escape leaves tabs, selection and data unchanged.
- Before deleting, commit the active editor and resolve pending saves. Unsaved or rejected inputs must not be silently discarded.
- While deletion is pending, prevent duplicate requests and further edits to the target.
- Deleting an **inactive** worksheet leaves the active sheet selected.
- Deleting the **active** worksheet opens its right neighbour; if none exists, open the left. Deleting the final worksheet returns to the four-card chooser.
- If deletion fails or its result is uncertain, keep the target visible in a protected/read-only recovery state and offer Retry or outcome reconciliation.
- **Limitation:** Deletion consists of multiple Forge SQL operations. A partial failure can leave cleanup unfinished; another browser's simultaneous writes are not prevented by a distributed lock. See [BACKEND.md](BACKEND.md).

### 2.4 Header, toolbar and formula bar

- The shared header shows **Spreadsheets**, the current worksheet type, save/operation feedback and, when a sheet is open, **Refresh** and **Export**.
- Import CSV shows the **Blank Grid** type label after import. Sprint Capacity additionally identifies the sprint independently of the tab's editable name.
- The editing toolbar stays separate from Refresh and Export. It is visible but inactive in the creation chooser.
- The formula bar shows the selected cell address and its **original input**, such as `=SUM(A1:A3)`, rather than only a calculated result.
- Formula-bar edits use the same save/undo path as editing a cell. Enter or clicking away commits; Escape cancels. Jira-owned fields remain read-only in the formula bar as well as in the grid.
- Toolbar groups adapt to available width; overflowing formatting controls move into a **More tools** menu. Controls should provide accessible labels/tooltips.

### 2.5 Editing, saving and undo

- Editable cells support direct typing and applicable copy, paste, cut and fill actions. A change must be saved with its **original worksheet identity**.
- Edits are auto-saved. The UI distinguishes saving, saved, rejected and failed operations; showing a new value locally **does not mean it has been persisted**.
- A save queue sends ordered writes for a worksheet and coalesces later changes to the same cell. An older acknowledgement must not mark a newer edit as saved.
- Whole-request failures retain the unsaved value and allow retry. A rejected invalid cell remains visible for correction; unrelated successful saves should not hide its error.
- Switching tabs while a save is pending must not lose that save. An inactive worksheet's error belongs to **that worksheet**, not the current tab's status.
- Undo/redo applies to supported local edits and formatting changes. A JQL cell's value and query definition should be restored together. Jira Refresh and remote changes are not ordinary local undo steps.
- Where supported, browser unload warnings protect in-progress edits, but they cannot guarantee interception of Jira parent-page navigation. Wait for saved status before reloading to confirm persistence.

### 2.6 Refresh and Jira-derived values

- **Refresh Jira data** re-evaluates the **selected worksheet's** Jira-derived content. It is not a substitute for reloading the page to check manual save persistence.
- Refresh waits for relevant pending saves so it uses the latest saved definitions. A late response must not overwrite a newer edit, a different worksheet, or a cell whose query has changed.
- Manual cells and unrelated imported values must remain unchanged by Jira refresh.
- A JQL cell stores its last successful result with its saved query definition. A failed refresh retains the prior stored result, while overwriting or clearing the cell removes the old query/result association.
- If some queries fail, successfully refreshed cells can still update; failing cells display feedback such as `#ERROR` and retain their last saved results for later recovery.
- The header can display a **Last updated** time after a completed Jira update. Do not interpret that time as confirmation of every manual edit or as proof of instantaneous Jira consistency.

### 2.7 Collaboration and background changes

- Other viewers' saved changes can appear in open worksheets through Forge Realtime notifications followed by a fresh, authorised read. Notifications are **signals**, not a replacement for persisted data.
- Blank Grid and Import CSV merge incoming changes without replacing a newer local edit or an active cell editor. Jira-backed sheets refresh their rows and preserve unsaved user input where applicable.
- Created, renamed and deleted tabs can appear in other open sessions. A newly created remote tab is not automatically selected; deletion of the active tab follows the neighbour rule.
- Jira events can queue background refresh of saved Jira-derived data **even when nobody has the sheet open**. Updates are asynchronous, not guaranteed to be immediate, and manual Refresh remains a recovery path.
- The documented conflict model has **no distributed cell edit lock**. Concurrent edits to the same cell use a last-write-wins approach at persistence level.
- The MVP assumes collaborators in one Jira project have **equivalent issue-viewing permissions**. Different issue-level visibility and permission-aware shared caches are not supported; see [BACKEND.md](BACKEND.md).

### 2.8 Export

- Export applies to the **currently selected worksheet only** and offers **CSV** or **PDF**, not XLSX.
- Commit the active cell editor before exporting so its visible content is included. Export uses the current displayed/calculated grid data.
- Exclude unused trailing rows and columns. Preserve appropriate CSV escaping and non-ASCII text; PDF includes worksheet heading and row/column labels.
- Empty sheets produce an empty CSV or a PDF explaining the worksheet is empty. Errors appear in the header rather than being reported as successful downloads.
- Export is generated in the browser; it does not create a new worksheet or require an export-history record in Forge SQL.

## 3. Blank Grid

### 3.1 Cells, formulas and formatting

- Provides an ordinary editable grid for values, supported formulas and selected-cell Jira metrics.
- Cells can be formatted using font family/size, bold, italic, strikethrough, text and fill colours, borders and horizontal alignment. A selected range may receive formatting in one operation.
- An explicit **No fill** removes the background override. Border commands act on the selected edges/range; **No Border** clears borders for that selection.
- Formatting is saved with the cell and should survive reload and applicable undo/redo. The toolbar shows formatting based on the active cell rather than maintaining separate authoritative styles.
- The calculation menu is documented as offering **Sum, Average, Count, Max and Min**, placing a result/formula adjacent to the selected numeric cells. Its final deployed behaviour requires confirmation; see [Release verification points](#8-release-verification-points).

### 3.2 Inserting and deleting rows or columns

- Right-click actions support inserting rows above/below or columns left/right, and deleting selected row/column ranges. Insertion moves later cells and formatting; deletion closes the gap.
- The worksheet remains **200 × 26**. Refuse insertion if it would push valued cells past row 200 or column Z; formatting-only cells beyond the boundary may be discarded.
- Formula references move with their referenced cells. Deleted/out-of-range references become `#REF!`; a range expands when insertion occurs inside it.
- Disable editing during the structural operation. It cannot be undone and clears affected undo history.
- Block structural changes while the worksheet has unsaved or rejected edits. In-flight query/refresh results targeting old cell positions must not be applied after rows or columns move.
- On failure, show an error and reload the saved worksheet rather than blindly replaying the same insertion/deletion.

### 3.3 Cell-level Jira metrics

- **Insert Metric** targets a selected cell, not the whole worksheet. It supports **Count of work items**, **Story points** and **Time taken/spent in hours**.
- Choose filters with the **Basic** builder or enter **raw JQL**. Both are scoped to the current Jira project by the backend, even if raw JQL names another project.
- An empty Basic filter means the current project's issues. Raw JQL requires a non-empty expression.
- Basic and raw modes keep separate drafts and do **not** automatically translate between each other. Unsaved raw text is discarded when leaving that mode; the dialog does not necessarily restore a selected cell's saved query into its editor.
- The query result and its definition belong to the **original cell and worksheet**, even if the user selects another cell or tab before the request finishes.
- Newer input invalidates an older pending result. Running a query changes the cell into a JQL-backed cell; manual typing over it replaces the query and its saved result.
- **Saved filters** are not available in the documented MVP. Count responses can be approximate; the existing UI does not consistently flag that approximation.

## 4. From Jira

A From Jira sheet displays issue rows maintained from Jira, with **Jira-controlled columns locked** and custom columns available for user input.

### 4.1 Rows and custom columns

- Newly created sheets begin with issues from the current Jira project. The visible table includes issue **Key, Summary, Status, Assignee, Type and Priority**, followed by user-defined custom columns.
- The first row names the columns and is not an ordinary issue row. Jira-owned values cannot be edited, renamed, deleted or formatted as user data.
- Custom columns can be added, renamed and deleted. Their headers can be edited; duplicate names are resolved to a unique name.
- Custom cells can contain editable text, supported formulas and formatting. Values attach to the **stable Jira issue identity**, not its current visible row number.
- On normal Jira refresh, continuing issues retain their custom values; newly matching issues begin blank; issues leaving the result are removed with their row-specific custom inputs.
- Formula references in custom cells should track issue/column identity across sorting, reordering and custom column changes; references to removed entities become `#REF!`.

### 4.2 Sheet-wide filter

- The **Filter** control accepts Basic or raw JQL for the **whole issue table**. It does not ask for a metric or write a selected-cell aggregate.
- A normal **Refresh Jira data** keeps custom values for continuing issues.
- **Changing the saved filter is different:** if custom values or formulas exist, warn that confirming the new filter will clear **all custom row values/formulas**, including values on issues that still match. Custom column definitions remain.
- Cancel leaves the saved filter, Jira rows, custom values and column definitions unchanged. Invalid JQL or a Jira error likewise leaves the previous saved filter/data intact.
- A new valid filter is applied only after the required confirmation. A failed or partial backend reconciliation must be reported, not silently treated as success.

## 5. Sprint Capacity Planning

A capacity sheet plans **one fixed sprint** within the current Jira project. It requires a Jira sprint, normally available from a Scrum board.

- Pick the sprint when creating the worksheet. The selection cannot later be changed; the sheet identifies its sprint separately from its editable tab name.
- The UI prevents choosing a sprint that already has a capacity sheet for the same project. The backend also rejects a second sheet in ordinary cases, although simultaneous creates are not documented as fully race-free.
- Show one row per assignee with at least one issue matching **both** the chosen sprint and the current project.
- **Allocated Hours** = sum of the assignee's Jira **Original Estimates**, converted to hours. Do not substitute Story Points or Time Spent.
- **Available Hours** starts blank and is entered manually. Jira refresh does not populate or overwrite it.
- **Remaining Capacity** = Available Hours − Allocated Hours. **Utilisation** = Allocated Hours ÷ Available Hours when Available Hours is a valid non-zero number.
- Missing or zero Original Estimates are flagged rather than silently counted as fully known zero-hour work. A warning identifies the number of issues whose estimate is missing.
- Custom columns allow manual values, supported formulas and formatting. Jira-provided and derived fields remain read-only; the cell-level Jira Metric control is unavailable.
- Refresh updates Jira allocation/assignee rows. Continuing assignees retain Available Hours and custom inputs; new assignees start blank; departed assignees lose their row-specific inputs.
- Formulas referring to assignee rows use stable assignee identity where supported, so a reordered row does not silently change their meaning. A missing target becomes `#REF!`.

## 6. Import CSV

- Accept **`.csv` files only**. XLSX import is not supported.
- Import creates a **new independent editable worksheet**; it never overwrites an existing sheet.
- The file must fit **200 rows × 26 columns** and the documented **400 KiB** request limit. Reject unsupported, unparseable or oversized inputs before claiming a successful import.
- Ordinary decimal values such as `123` can be stored numerically. Values such as `00123`, `1,000`, `1e5` and `=A1` remain text rather than being silently reinterpreted as numbers or formulas.
- CSV does not preserve spreadsheet styles or reliably recreate Excel formula semantics.
- Once imported, the sheet supports the Blank Grid editing/formatting experience and can contain later cell-level JQL metrics alongside imported values.
- Refresh and background Jira changes affect **only subsequently added JQL-backed cells**. Imported/manual values are not Jira-owned.
- Show success only after required data is persisted. On a failed or uncertain response, reconcile the tab list before allowing a user to repeat the import, to avoid duplicate worksheets.

## 7. Important error and recovery rules

These rules apply across worksheet types where the relevant operation exists.

- **Never confuse loading failure with an empty project.** Offer Retry without creating data.
- **Never redirect late work.** Save, query, refresh and collaborative updates stay attached to the worksheet/cell that initiated them.
- **Do not overwrite newer manual input.** Ignore stale query, refresh or remote results when the local cell has changed.
- **Do not claim a write succeeded prematurely.** A visible edit or a sent request is not proof of persistence.
- **Treat an unknown response as unknown.** Re-read saved state before repeating a create/import/rename/delete action that may already have completed.
- **Preserve unsaved edits on failure.** Give users correction or retry controls rather than silently discarding their work.
- **Be explicit about partial writes.** Forge SQL multi-step operations are not assumed atomic; show an actionable error and use safe reconciliation, not an unverified rollback claim.
- **Keep unrelated sessions intact.** Failure or deletion of one worksheet must not erase another worksheet's unsaved work.

## 8. Release verification points

The original workbook document mixes desired behaviour, implemented features and historical verification status. Its final deployed behaviour should be checked against [TESTING.md](../TESTING.md), particularly for these **source inconsistencies**, before removing this section:

- **Formula saving:** One late status line calls formula saving unsupported, while the backend and other worksheet sections describe formula persistence and reload. Check a formula after saving, switching tabs and a full browser reload on each editable worksheet type.
- **Calculation menu:** The toolbar section describes Sum/Average/Count/Max/Min working, then separately says the Sum control opens placeholder content. Verify the actual menu and formulas in the deployed build.
- **Realtime and unattended sync:** The source describes implemented message handling and background refresh but also explicitly marks parts as only partially verified. Confirm cross-browser edits, tab changes and Jira-event refresh in a hosted Forge environment; do not present mocked tests as live integration evidence.

Other documented MVP limits include **no XLSX import/export, no drag-to-reorder tabs, no saved query filters, no persisted column widths, no distributed edit lock, and no support for different issue-level visibility between collaborators**. These are limitations, not missing setup steps.
