# Backend guide

The backend (`src/`) runs on Atlassian's servers through **Forge**. It saves and loads spreadsheet cells, asks Jira how many issues match a search, and lists the choices for the filter builder (statuses, people, labels, …). The page in Jira (the **frontend**, `frontend/`) can't reach the database or Jira's data itself, so it calls the backend by name with `invoke("listSheets")`. Frontend guide: [FRONTEND.md](FRONTEND.md).

Setup, command references, validation, Docker, Git, and deployment workflows live in [README.md](README.md).

```mermaid
flowchart LR
    F["Frontend<br/>invoke('listSheets')"] --> I["src/index.ts"]
    I --> R["resolvers/<br/>front desk"]
    R --> S["services/<br/>logic"]
    S --> Rep["repositories/"] --> DB[("Forge SQL")]
    S --> C["clients/"] --> J["Jira"]
```

**Words:**
- **Resolver**: a backend function the frontend may call.
- **Payload**: what the frontend sends. Never trust it.
- **Context**: the project and user Forge attaches to every call. Trusted.
- **JQL**: Jira's search language.
- **Migration**: a numbered step that creates a table.

## Folders and the one rule

> **Only `repositories/` (database) and `clients/` (Jira) may import `@forge/sql` or `@forge/api`.**

Everything else is plain TypeScript. Resolvers pass the real database and Jira functions *into* services, so tests can pass fakes instead and run on your laptop.

| Folder | Files | Job |
|---|---|---|
| `index.ts` | | Registers every export in `resolverModules`. **Export name = `invoke` name.** |
| `resolvers/` | `host.ts`, `sheet.ts`, `query.ts`, `refresh.ts`, `filter.ts` | Check the payload, get the project and user from context, call a service |
| `services/` | `sheet.ts`, `query.ts`, `refresh.ts`, `filter.ts` | The logic |
| `repositories/` | `sheets.ts`, `cells.ts`, `migrations.ts` | Forge SQL |
| `clients/` | `jira.ts`, `jiraResponse.ts` | Jira's API, as the viewing user: counts, plus the raw lookups behind the filter (`filterLookups`) |
| `utils/` | `context.ts`, `payload.ts` | `getProjectContext(req)`, and `readSheetId(payload)` for the required `sheetId`. It lives here, not in `resolvers/`, because `index.ts` would register it as an `invoke` name. |
| [`shared/api.ts`](shared/api.ts) | | Request and reply types for every `invoke`, shared with the frontend. Types only. |

## API

Full shapes: [`shared/api.ts`](shared/api.ts) (the source of truth) or the Swagger file [`openapi.yaml`](openapi.yaml). Never send the project or user. If a call fails, the `invoke` promise rejects. Forge may wrap the message, so don't match on exact text.

| Call | Send | Get back | Fails when |
|---|---|---|---|
| `ping` | nothing | `{ ok: true }` | |
| `getContext` | nothing | `{ projectId, projectKey, accountId }` | not on a project page |
| `listSheets` | nothing | `{ sheets: [{ id, name, type, order }] }`, in tab order. `[]` if the project has none; it never makes one | database error |
| `createSheet` | `{ type: "blank" }` | `{ sheet: { id, name, type, order } }`, the new tab "Sheet N", added last | type isn't `blank` (`Only blank sheets can be made for now.`), contention after 5 tries (`Couldn't create the new sheet, please try again.`), database error |
| `getSheet` | `{ sheetId }` | `{ sheet: { id, name, type, order }, cells }`, filled cells only | database error, broken stored cell, `sheetId` missing or not text (`sheetId is required.`), sheet not this project's (`Sheet not found.`) |
| `saveCells` | `{ sheetId, cells: CellInput[] }`, changed cells only | `{ results }`, one per cell in order | wrong shape, > 5,200 cells, sheet not this project's (`Sheet not found.`) |
| `runQuery` | `{ metric: "count", jql }`, filter only | `{ metric, value, approximate: true }` | unbalanced brackets or quotes, Jira rejects the JQL |
| `countProjectIssues` | nothing | `{ count }` | Jira error |
| `getFilterOptions` | `{ field, query? }`, `field` is one of `parent`, `assignee`, `status`, `type`, `labels`, `priority`, `reporter`, `component`, `fixVersion` | `{ options: [{ value, label, category? }] }` | unknown field, Jira error |
| `refreshSheet` | `{ sheetId }` | `{ results: [{ cell: "A1", ok, count or error }] }`, one per saved JQL cell | Jira consent needed (the "Allow access" prompt), `sheetId` missing or not text, sheet not this project's. A bad search only fails its own cell. |

## Saving and loading (`resolvers/sheet.ts` → `services/sheet.ts`)

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as Backend
    participant DB as Forge SQL
    FE->>BE: listSheets
    BE->>DB: tables exist? (once per backend start)
    BE->>DB: find project's sheets
    BE-->>FE: { sheets }, [] for a new project
    FE->>BE: createSheet { type: "blank" }
    BE->>DB: insert "Sheet N" as the last tab
    BE-->>FE: { sheet }
    FE->>BE: getSheet { sheetId }
    BE->>DB: sheet belongs to this project?
    BE-->>FE: { sheet, cells }
    FE->>BE: saveCells { sheetId, changed cells }
    BE->>DB: sheet belongs to this project?
    BE->>DB: delete cleared cells, upsert the rest
    BE-->>FE: { results }
```

**The sheet**
- A project has one or more sheets (tabs), each 200 rows × 26 columns, counted from 0 (A1 = row 0, column 0).
- **Only filled cells are stored.** Clearing a cell deletes its row.
- Cell kinds:
  - `manual`: text, always stored as text, so `42` is `"42"`;
  - `jql`: `{ jql, metric: "count" }`, stored as JSON text;
  - `formula`: can be loaded but **not saved** yet;
  - `empty`: means "clear this cell".

**Loading never makes a sheet.** A new project lists `[]`. Only `createSheet` makes one.

**Tabs**
- `listSheets` returns the tabs ordered by `sheet_order, created_at, id`.
- **Tab names are unique per project.** A unique index on `(project_id, name)` enforces it, so two requests at the same moment can't both win.
- **New tabs are named "Sheet N" and go last.** N comes from a per-project counter (`projects.next_sheet_number`) that only goes up, so a number is never reused after a delete. If a tab was already renamed to "Sheet N", the next N is used.
- **Concurrent append attempts cannot share a position.** `v3_008` adds a unique `(project_id, sheet_order)` index. Each creation attempt reads the current last position; if another insert wins that name or position, creation claims a fresh name and rereads the end, up to 5 attempts. Failed/retried attempts can leave gaps in the name sequence. Database failures other than these two unique-index conflicts are surfaced, not blindly retried.
- Only `blank` sheets can be made for now.
- Reordering isn't built. If it's added, renumber `sheet_order` to 0…N-1 and keep new tabs last.
- `getSheet`, `refreshSheet` and `saveCells` all need a `sheetId` and check it belongs to the project. Another project's id gives `Sheet not found.`

**Saving**
- Each cell is checked on its own: inside the grid, a known kind, ≤ 32,767 characters.
- A bad cell gets `ok: false` with a reason, and the rest still save.
- If the same cell is sent twice, the last one wins.
- Writes go in batches of 500. The same cell edited twice: the last save wins.

## Jira counts (`resolvers/query.ts` → `services/query.ts` → `clients/jira.ts`)

- **Locked to the project.** `status = Done` becomes `project = <id> AND (status = Done)`. The filter's brackets and quotes must balance, so it can't break out of the brackets.
- **Asked as the viewer** (`api.asUser()`), so the count only includes issues they can see. Two people can see different numbers.
- **No `try/catch` around Jira calls.** Forge needs the error to show its "Allow access" prompt.
- **Jira checks the JQL.** Its own error message is passed straight to the frontend.
- **`approximate: true`** because we use Jira's fast approximate-count API.

## Refresh (`resolvers/refresh.ts` → `services/refresh.ts`)

- `refreshProjectSheet` loads the **saved** sheet in `sheetId`, keeps the JQL cells and names them A1-style (`toRefreshCells`). It then counts each one the same way `runQuery` does: locked to the project, as the viewer.
- All searches run at the same time, and one bad search only fails its own cell.
- **Except Jira's "Allow access" error.** `refreshCells` rethrows anything `needsConsent` (in `clients/jira.ts`) flags, so Forge can still show the prompt. Anything that catches Jira errors must do the same.
- It only sees saved cells, so a JQL cell still waiting in the frontend's save queue isn't refreshed yet.
- **Counts aren't stored.** The frontend's Refresh button shows them in the grid (see [FRONTEND.md](FRONTEND.md)). v3 keeps one shared count per cell in `cells.cached_result`, which isn't written yet.

## Filter options (`resolvers/filter.ts` → `services/filter.ts` → `clients/jira.ts`)

Backs the frontend's filter builder (-25). It only **lists choices**. Turning the ticked choices into JQL happens in the frontend.

| Field | Jira lookup | `value` (goes in the JQL) | `label` (shown) |
|---|---|---|---|
| `status` | `/project/{id}/statuses` | status name, each listed once | name, plus `category` (`new` / `indeterminate` / `done`) |
| `type` | `/project/{id}/statuses` | work type name | name |
| `labels` | `/label` (up to 1,000) | label | label |
| `priority` | `/priority` | name | name |
| `component`, `fixVersion` | `/project/{id}/components`, `/versions` | name | name |
| `assignee`, `reporter` | `/user/assignable/search?project={key}&query=…` (up to 50) | `accountId` | display name. App and bot accounts are skipped. |
| `parent` | JQL search for `hierarchyLevel >= 1` in the project, newest first (up to 50) | issue key | `KEY summary` |

- **`query` is only used by** `assignee`, `reporter` and `parent`, which search as you type. The others load their whole list once.
- **The parent search can't break out of its quotes.** `buildParentJql` keeps only letters and numbers from the search text, and locks it to the project like `runQuery`.
- **An unexpected Jira reply gives no options,** not a crash. A Jira **error** is passed on as Jira's own message: `bodyFromResponse` in `jiraResponse.ts` now handles any JSON reply, not just counts.
- **Same rules as counts:** asked as the viewer, and no `try/catch`, so the consent prompt still works.
- `FILTER_FIELDS` (the runtime list of fields) lives in `services/filter.ts`, because `shared/api.ts` is types only.

## Worksheet rename and deletion

- `renameSheet({ sheetId, name })` returns `{ sheet }` or a typed mutation error. The resolver uses trusted project context and validates the ID. The service checks ownership, trims names, enforces 1–255 characters and checks case-insensitive duplicates. Only metadata changes. The existing unique-name index catches database collisions; its collation determines concurrent uniqueness semantics (the case-insensitive precheck alone is not a distributed lock).
- `deleteSheet({ sheetId })` returns `{ deletedSheetId }` or a typed mutation error. After ownership validation, the repository deletes `jira_row_inputs`, `jira_rows`, `sheet_user_state` and `cells` for that sheet, then its `sheets` row. Child statements also check the parent's project. No project rows, numbering counters or other tab orders change.
- Expected error codes are `INVALID_NAME`, `NAME_CONFLICT`, `NOT_FOUND` and `DELETE_INCOMPLETE`, defined in `shared/api.ts` and `openapi.yaml`. Missing and cross-project IDs receive the same not-found response. Unexpected rename/read failures reject normally. Any cleanup-statement failure reports incomplete deletion, since earlier statements may already have succeeded.
- Cleanup is explicitly non-atomic and retryable with the parent kept until the last step. The frontend drains its own saves and blocks edits during cleanup; another browser can still race the operation. No distributed lock, tombstone or schema change is included. Do not claim rollback, atomic deletion or cross-browser write exclusion. The basic hosted rename/delete flow passed the user-run Jira checks; partial-failure injection remains unverified on hosted SQL.

The user confirmed the personal development Jira checks through the tunnel: two disposable Blank Grids with separate saved values, double-click rename surviving reload, duplicate-name conflict feedback, cancelled deletion preserving data, and confirmed deletion surviving reload with original worksheets unchanged. This is user-reported manual verification, not direct browser verification or a deployed-build check. Hosted partial-failure and cross-browser race scenarios were not exercised.

## Database (`repositories/migrations.ts`)

Development cleanup record and team procedure: [development database update](DEVELOPMENT_DATABASE_UPDATE.md).
On 23 October 2026, Jason's `development` installation applied `v3_007` and `v3_008`, cleared all six application tables while preserving migration history, and reran migrations with no additional changes. The user supplied the hosted resolver results; both unique-index checks passed. The temporary resolver was then removed. The user then confirmed connected Jira creation of two Blank Grids, independent values, switching, save feedback and reload through the tunnel. Unfinished-edit switching and persistence after reload also passed the user-run Jira check. The user-run query-targeting/reload check passed, although completion timing relative to the tab switch was not measured. The user-run refresh-targeting check also passed, preserving the other sheet and unrelated manual values; completion timing was not measured. Teammate installations and simultaneous creation remain unverified on hosted Jira.

The schema is v3, from [`docs/design/v3_jira_spreadsheets_schema_v3_final_design_jql_mode_notes.sql`](docs/design/v3_jira_spreadsheets_schema_v3_final_design_jql_mode_notes.sql). That file explains every column and how each table should be used.

| Table | Used? | Holds |
|---|---|---|
| `projects` | ✅ | one row per project, `next_sheet_number` for the next "Sheet N" |
| `sheets` | ✅ | one row per sheet (tab), with `sheet_order`. Names are unique per project. `sheet_type` (always `blank` for now), `config_json` and the sync times aren't used yet |
| `cells` | ✅ | one row per **filled** cell: kind, value, formatting (not written yet), `updated_by`. `value_type`, `cached_result` and the JQL sync times aren't used yet |
| `jira_rows` | ❌ not built yet | Jira-controlled rows for From Jira and Sprint Capacity sheets |
| `jira_row_inputs` | ❌ not built yet | what users type into those rows' custom columns |
| `sheet_user_state` | ❌ not built yet | when each user last looked at a sheet |

- `ensureMigrated()` runs any steps not yet run, once per backend start. Each Forge environment has its own database.
- **Never edit or rename a migration step once it's deployed.** Add a new one (the next is `v3_009_…`).
- **`v3_007` adds the unique tab name index.** It fails if a project already has two tabs with the same name; rename or delete one first.
- **`v3_008` adds the unique tab position index.** It does not renumber or delete worksheets. Before running the updated backend on an existing environment, check for duplicate positions with `SELECT project_id, sheet_order, COUNT(*) AS tab_count FROM sheets GROUP BY project_id, sheet_order HAVING COUNT(*) > 1`. If any exist, stop and agree a data-preserving repair that retains the current `sheet_order, created_at, id` display sequence; do not reset the database. Migration failure blocks resolver requests until resolved. Frontend reordering remains out of scope.
- **The move to v3 wipes each environment's data once.** `v001`–`v005` made the old v1 tables. The `v3_000a`–`v3_000e` steps drop them, then `v3_001`–`v3_006` make the v3 tables. `CREATE TABLE IF NOT EXISTS` alone would skip the old tables and keep their v1 columns. The v3 design says v1 data is disposable and isn't migrated.
- **No foreign keys or cascading deletes** in Forge SQL. Anything that deletes a sheet must delete its child rows itself.

## Keeping data safe

1. **Project and user only come from `getProjectContext(req)`, never the payload.** Store and search by `projectId`; `projectKey` is only for showing to people.
2. **`saveCells` checks the sheet belongs to the project.** Both "doesn't exist" and "someone else's" give the same `Sheet not found.`, so sheet IDs can't be probed.
3. **Every payload is checked** before it's used.
4. **Jira is asked as the user**, not the app.
5. **SQL uses `?` placeholders** (`bindParams`), so user text is never pasted into the query.
6. **User text that goes into JQL is cleaned or checked:** `runQuery` filters must balance their brackets and quotes, and the parent search keeps only letters and numbers.

## Adding a backend function

1. Add the request and reply types to `shared/api.ts`.
2. Put the logic in `services/`. Take any database or Jira function as a parameter.
3. If needed, add the database or Jira access in `repositories/` or `clients/`. New table? Add a new migration step.
4. Add the resolver in `resolvers/`:
   - check the payload;
   - call `getProjectContext(req)`;
   - call `await ensureMigrated()` if it uses the database;
   - declare its reply type, e.g. `Promise<GetSheetResponse>`.
5. New file? Import it in `index.ts` and add it to `resolverModules`.
6. Test the service with fakes in `test/services/`.
7. Add the function to `openapi.yaml`.

Triggers (things Jira starts, not the frontend) don't go through `index.ts`. They need their own entry in `manifest.yml`.

## Tests and operational reference

Backend tests use Vitest, with service fakes and Jira-response fixtures. See the README for commands and test commands.

## Known gaps

- **Concurrent tab creation is covered with controlled repository fakes; hosted SQL is still unverified.** Repository tests cover native and Forge-wrapped name/order conflicts and propagation of other errors. Verify the unique-position migration and simultaneous creates on real Forge SQL before relying on the guarantee in a deployed environment.
- **Length limit in characters, not bytes:** the 32,767 limit counts characters. Emoji or non-English text can pass it, then fail the whole save in SQL.
- **Saves aren't all-or-nothing:** if one fails halfway, some cells may already be written. Resending is safe.
- **Formulas can't be saved.**
- **Planned but not built:** `jira_rows`, `jira_row_inputs` and `sheet_user_state` aren't used yet. Sheet types other than `blank` and worksheet reordering aren't built. Rename and delete are implemented; the three unused child tables are included in deletion cleanup.
- **v3 and tabs not checked in Jira yet:** deployed to `andy-dev` on 2026-10-22, but not tried in the app.
- **Clearing a cell deletes its whole row,** so once formatting exists, clearing will lose it too.
- **`src/mocks/refresh.ts` is dead code.** -29 deleted it, but a merge brought it back. Nothing imports it; delete it.
