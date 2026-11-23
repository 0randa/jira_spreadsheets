# Frontend architecture

Jira Project Spreadsheets is a **React + TypeScript** application embedded in a Jira project through **Atlassian Forge Custom UI**. It uses **Handsontable** for spreadsheet interaction, **Atlaskit** for Jira-style controls, and **Vite** for development and bundling.

This guide explains **how the frontend is organised and why its important boundaries exist**. It is for developers who need to locate code, change a workflow or investigate a UI problem. It is not an installation guide or a record of feature-development progress.

- **Expected user behaviour:** [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md)
- **Backend contracts and persistence:** [BACKEND.md](BACKEND.md)
- **Testing and browser verification:** [TESTING.md](../TESTING.md)
- **Deploying changes:** [DEPLOYMENT.md](../DEPLOYMENT.md)
- **First-time setup:** Choose the relevant guide from the [README](../../README.md).

## 1. How the frontend fits into Jira

The application appears as a **Spreadsheets** page inside a Jira project. Jira hosts the page; the frontend renders the workbook UI and calls the Forge backend for Jira data and persistence. It does **not** connect directly to Forge SQL or use Jira APIs as an independent browser application.

```text
Jira project page
  └── Forge Custom UI iframe
        └── React application
              ├── Workbook, toolbar, tabs and worksheet grids
              ├── Retained worksheet state and save/refresh controllers
              └── Frontend API wrappers
                     │
                     ▼
                 Forge Bridge (invoke)
                     │
                     ▼
                 Forge resolvers
                     ├── Jira APIs
                     └── Forge SQL
```

- `frontend/src/main.tsx` initialises host integration and mounts the app.
- `frontend/src/app/` contains the application entry composition and render-error boundary.
- `frontend/src/features/workbook/` composes the workbook page and retains worksheet sessions.
- `frontend/src/api/` is the frontend boundary for Forge Bridge calls.
- `frontend/dist/` contains **generated build output**. The Forge manifest points at these assets for deployment; changing source code does not automatically update a deployed version.

**Important:** Opening Vite directly in a browser is not a replacement for opening the application in Jira. The real sheet APIs require the Forge environment and Jira context. The setup guides explain how a Forge tunnel previews local code inside Jira.

### 1.1 Main feature areas

| Area | Responsibility | Where to start |
|---|---|---|
| Workbook | Page layout, header, tabs, creation chooser, selected worksheet and session lifetime | `features/workbook/` |
| Grid | Handsontable adapter, edits, selections, history and ordinary cell state | `features/grid/` |
| Toolbar | Shared editing controls and a slot for worksheet-specific query actions | `features/toolbar/` |
| Jira query | Basic/raw JQL editor, filter options and selected-cell metric interaction | `features/jira-query/` |
| From Jira | Jira issue rows, custom columns, filter replacement and keyed row inputs | `features/jira-table/` |
| Sprint Capacity | Sprint selection, assignee rows, capacity calculations and inputs | `features/capacity/` |
| Import/export | CSV parsing and browser-side CSV/PDF export | `features/import-export/` |
| API | Typed wrappers around Forge `invoke(...)` and Realtime subscriptions | `api/` |
| Styling | Global app layout, component CSS Modules and grid-specific styles | `styles/`, co-located CSS and grid styles |

These are **code locations**, not a second inventory of every source file. Use the current repository tree to find individual components, hooks and tests.

## 2. Component composition and state ownership

`WorkbookShell` assembles the screen: header, editing toolbar, active worksheet, creation chooser and tabs. `useWorkbook` connects it to the long-lived `workbookState`.

```text
main.tsx
  └── App / ErrorBoundary
        └── WorkbookShell
              ├── WorkbookHeader (Refresh, Export, status)
              ├── SpreadsheetToolbar (controls depend on sheet type)
              ├── Active worksheet grid
              ├── WorksheetChooser
              └── WorksheetTabs
```

The essential design decision is **to keep a worksheet's working state independent of whichever grid is currently rendered**.

| Owner | Responsibility |
|---|---|
| `WorkbookShell` and `useWorkbook` | Workbook page composition, active sheet and UI navigation |
| `workbookState` | Saved tab metadata and retained per-worksheet sessions, including pending operations and project-level live subscriptions |
| Cell session / `cellState` | Ordinary cell content, local revisions, pending and acknowledged changes |
| Save queue | Ordered, batched and retried cell writes to the correct worksheet |
| Query and refresh controllers | Requests and results associated with their originating worksheet/cell |
| Jira-backed table/capacity state | Stable row identity, editable row inputs, refresh and save coordination |
| Grid component | Handsontable instance, selection/edit events and rendering |
| Query dialog and toolbar | Temporary display state and actions, not persisted worksheet ownership |

### 2.1 Why worksheet sessions are retained

Only the active worksheet grid needs to be visible. However, switching tabs must **not** cancel an in-progress save, transfer a query result to another sheet or discard a cell that has not yet been acknowledged by the backend.

- `workbookState` keeps a session keyed by **worksheet ID**, even when its grid is unmounted or the creation chooser is shown.
- The session retains the selected cell, pending saves, relevant request controllers and any unsaved/error state.
- Navigation commits the open editor into that session before switching views.
- Returning to a worksheet reuses its session rather than creating a blank state.
- A backend response always updates the **captured originating worksheet**, not whichever tab is active when the response arrives.

### 2.2 Handsontable is an adapter, not the source of truth

Handsontable provides selection, editing and keyboard behaviour. Its data array can be mutated in place; rebuilding that array on every React render risks losing edits or disrupting selection.

- Build or replace grid data when loading or reconciling a worksheet, not on every ordinary React rerender.
- Keep direct Handsontable instance access inside the grid wrapper and its private adapter helpers. Other features use callbacks or the typed grid handle.
- `SpreadsheetGridHandle` provides operations such as `commitEdit()`, `getData()` and `writeCell(...)` without exposing the library across the application.
- The **formula bar** reads the selected cell's original text and sends edits through the normal cell-change path. It does not maintain an independent copy of the cell's value.
- Worksheet navigation and export commit an active editor first, so the next action uses the user's latest input.

Do not implement business rules by mutating visible grid cells alone. The underlying worksheet state and backend persistence must agree with what Handsontable displays.

## 3. Different worksheet types have different data models

The shared page and toolbar do **not** mean all four worksheets can use the same editing or Jira-query operation.

| Worksheet type | Frontend model | User edits | Jira operation |
|---|---|---|---|
| **Blank Grid** | Ordinary cell session and grid | General cells | Metric query for a selected cell |
| **Import CSV** | Same ordinary cell model after import | Imported and later cells | Same selected-cell query capability |
| **From Jira** | Jira issue table with custom row inputs | Custom columns; Jira-owned fields are locked | One filter for the whole issue table |
| **Sprint Capacity** | Sprint/assignee-backed row model | Available Hours and custom columns | Fixed selected sprint; no cell-level JQL |

Important implementation boundaries:

- The toolbar receives **worksheet-specific controls and callbacks**. Hiding a button is not enough: the submitted operation must also match the worksheet's data model.
- **Selected-cell metric queries** belong to the ordinary Blank Grid/Import CSV path (`useCellQuery` and its session controller).
- **From Jira filters** use a separate sheet-level operation. They reconcile Jira rows and may clear custom inputs after confirmation. Do not implement them through the selected-cell query handler.
- **Sprint Capacity** uses its saved sprint configuration and capacity-specific state. Its calculations are distinct from Jira metric cells.
- Jira-backed user inputs attach to **stable issue or assignee keys and stable custom-column keys**, rather than visible row numbers. This also matters for formulas when Jira changes row order.

For the exact user-facing rules and exceptions, use [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md), not this architecture guide.

## 4. Requests, saves and asynchronous updates

### 4.1 Forge Bridge API boundary

The frontend calls backend resolvers through `invoke(...)`. It must not assume that displaying local data means a backend write has succeeded.

```text
User action → worksheet/controller → frontend API wrapper
             → Forge Bridge invoke(...) → backend resolver
             → result/error → originating worksheet session
             → visible status or updated grid
```

- Keep direct Forge Bridge imports inside `frontend/src/api/`: `bridge.ts` loads invocation and host theming, while `realtime.ts` manages subscriptions. Feature components use these API wrappers.
- Use **`shared/api.ts`** as the TypeScript request/response contract and **`openapi.yaml`** as the backend API reference. Do not create an independent, manually maintained payload specification in this guide.
- Backend resolvers validate writes and derive trusted Jira project/user context. The frontend must not rely on UI restrictions as its only security checks.
- `invoke(...)` may fail, reject or return after the user navigates away. The initiating session owns the result and error handling.

### 4.2 Editing and autosave

```text
Cell edit → update worksheet session → enqueue save
          → backend acknowledgement/error
          → mark only the acknowledged revision as saved
```

- Ordinary cell edits and formatting follow the same per-worksheet save-ordering rules.
- Repeated edits can be batched, but an older acknowledgement must **never** mark a newer revision as saved.
- Preserve rejected or unsent edits for correction/retry; do not replace them with an old server snapshot.
- Track status **per worksheet**. An inactive tab's failed save must not become a success message for the active tab.
- Structural row/column operations must coordinate with pending saves and invalidate requests that refer to old cell positions.

The exact user messages, undo rules and recovery expectations are in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).

### 4.3 Jira queries and refresh

- Capture **worksheet ID, target cell (where applicable) and a revision** when starting a query.
- Before applying a late result, confirm the target still exists and has not been changed or superseded.
- Refresh waits for relevant saves before reading persisted Jira-query definitions.
- Results belong to the session that started the request, even if a different tab is now selected.
- The frontend only applies current results; backend refresh also protects stored definitions from stale writes. See [BACKEND.md](BACKEND.md).

### 4.4 Collaboration and Realtime

The frontend subscribes to a project-level Forge Realtime channel using a **subscribe-only token** obtained through an authorised backend resolver.

```text
Another user / Jira background update
  → backend persists change
  → Realtime notification contains sheet ID / change type
  → frontend refetches sheet through authorised API
  → session merges current server state without overwriting newer local edits
```

- Realtime messages are **invalidation signals**, not full worksheet snapshots.
- Subscribing or reconnecting does not prove every earlier event arrived. Refetch persisted state after resubscription.
- Remote changes are not saved back as local edits or added as normal undo actions.
- Avoid replacing an actively edited cell with a late remote response.
- Jira-backed rows may require a table/capacity-specific reconciliation rather than the ordinary cell merge.

The backend is the authority for access control, change persistence and cross-browser conflict behaviour.

### 4.5 Import and export

- **CSV import:** The browser selects/parses the `.csv` file and sends validated cell inputs to the backend, which creates and persists the new worksheet. The imported sheet then uses the ordinary cell model.
- **CSV/PDF export:** The browser commits the current edit, reads the selected worksheet's displayed data and generates a file locally. It does **not** call a backend export resolver.
- PDF generation lazy-loads `jspdf`/`jspdf-autotable`. When changing export code, verify that this extra build chunk loads in the deployed application.

## 5. Jira UI and styling conventions

The app is shown **inside Jira**, so native Jira interaction conventions should take priority over standalone spreadsheet styling.

- **Atlassian Design System (ADS):** Prefer existing Atlaskit components, design tokens, typography, spacing, focus states and accessible interaction patterns before building custom equivalents.
- **Component styles:** Keep CSS Modules beside their components. Use global styles only for shared base layout/theme responsibilities; keep Handsontable-specific overrides scoped to the grid.
- **Host theme:** `main.tsx` initialises Jira/Forge host theming and the Atlaskit CSS reset. Check **light and dark themes** in Jira; a locally rendered component may not match the host theme.
- **Layout:** The Forge project page uses a blank host layout, so React owns the heading and workspace. The grid should use the available flex-column space and its own scrolling rather than creating competing page scroll areas.
- **Portals and icons:** The app includes compatibility handling for Atlaskit portals and icon exports. Check the relevant startup/adapter code before changing dependency versions or replacing those controls.
- **Accessibility:** Verify keyboard focus, dialog dismissal, tooltips/labels, editable versus locked cells and visible error feedback in the actual Jira page.

Useful references: [Atlassian Design System components](https://atlassian.design/components/), [design tokens](https://atlassian.design/foundations/tokens/use-tokens-in-code), [typography](https://atlassian.design/foundations/typography/applying-typography/) and [accessibility](https://atlassian.design/foundations/accessibility/).

## 6. Verifying frontend changes

**Passing a local build is not proof that the app behaves correctly after Forge deployment.** Development Vite, mocked browser tests and deployed Forge assets exercise different environments.

1. Check the affected rule in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md) before changing behaviour.
2. Run relevant frontend tests and code validation from [TESTING.md](../TESTING.md). The browser harness uses real React components/Handsontable but **mocked Forge responses**.
3. Check the UI inside Jira using a Forge tunnel, including navigation, pending saves, error handling, focus and light/dark styling.
4. If the change affects bundling, CSS, lazy imports or host integration, run the production-mode browser harness described in `TESTING.md`.
5. **Build and deploy to an authorised development environment**, stop the tunnel, then test the **deployed** version in Jira. Refer to [DEPLOYMENT.md](../DEPLOYMENT.md) for the procedure.

The production-mode browser harness does not serve the exact uploaded `frontend/dist` application. A successful harness test does not replace the final deployed-Jira check.

## 7. Where to start when making a change

| Change or problem | Inspect first | Check afterwards |
|---|---|---|
| Worksheet tabs, chooser, status | `features/workbook/` | Navigation, pending saves, reload |
| Grid editing, formula bar, undo, formatting | `features/grid/`, `features/toolbar/` | Cell persistence, selection, browser interaction |
| Basic/raw JQL query UI | `features/jira-query/` | Async targeting, metric results, project scope |
| From Jira table/filter | `features/jira-table/` | Stable issue identity, custom inputs, filter confirmation |
| Sprint Capacity | `features/capacity/` | Estimates, manual hours, row identity |
| CSV/PDF import/export | `features/import-export/` | Limits, correct file contents, built PDF chunk |
| Bridge request/response | `api/`, `shared/api.ts` | Matching backend resolver and error handling |
| Jira styling/theme or build-specific issue | `main.tsx`, component CSS, Vite config | Actual deployed Jira page and both themes |

Update this guide when **shared architecture or technical constraints** change. Update the workbook reference when **expected behaviour** changes. Do not add routine feature progress, speculative future folder trees or one-off test results to either document.
