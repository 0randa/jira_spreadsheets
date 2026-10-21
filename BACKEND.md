# Backend guide

The backend (`src/`) runs on Atlassian's servers through **Forge**. It saves and loads spreadsheet cells, asks Jira how many issues match a search, and lists the choices for the filter builder (statuses, people, labels, …). The page in Jira (the **frontend**, `frontend/`) can't reach the database or Jira's data itself, so it calls the backend by name with `invoke("getSheet")`. Frontend guide: [FRONTEND.md](FRONTEND.md).

Setup, command references, validation, Docker, Git, and deployment workflows live in [README.md](README.md).

```mermaid
flowchart LR
    F["Frontend<br/>invoke('getSheet')"] --> I["src/index.ts"]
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
| `utils/` | `context.ts`, `payload.ts` | `getProjectContext(req)`, and `readSheetId(payload)` for the optional `sheetId`. It lives here, not in `resolvers/`, because `index.ts` would register it as an `invoke` name. |
| [`shared/api.ts`](shared/api.ts) | | Request and reply types for every `invoke`, shared with the frontend. Types only. |

## API

Full shapes: [`shared/api.ts`](shared/api.ts) (the source of truth) or the Swagger file [`openapi.yaml`](openapi.yaml). Never send the project or user. If a call fails, the `invoke` promise rejects. Forge may wrap the message, so don't match on exact text.

| Call | Send | Get back | Fails when |
|---|---|---|---|
| `ping` | nothing | `{ ok: true }` | |
| `getContext` | nothing | `{ projectId, projectKey, accountId }` | not on a project page |
| `listSheets` | nothing | `{ sheets: [{ id, name }] }`, in tab order. Makes "Sheet 1" if the project has none | database error |
| `createSheet` | nothing | `{ sheet: { id, name } }`, the new tab, added last | database error |
| `getSheet` | `{ sheetId? }`, no id opens the first tab | `{ sheet: { id, name }, cells }`, filled cells only | database error, broken stored cell, `sheetId` not text (`sheetId must be text.`), sheet not this project's (`Sheet not found.`) |
| `saveCells` | `{ sheetId, cells: CellInput[] }`, changed cells only | `{ results }`, one per cell in order | wrong shape, > 5,200 cells, sheet not this project's (`Sheet not found.`) |
| `runQuery` | `{ metric: "count", jql }`, filter only | `{ metric, value, approximate: true }` | unbalanced brackets or quotes, Jira rejects the JQL |
| `countProjectIssues` | nothing | `{ count }` | Jira error |
| `getFilterOptions` | `{ field, query? }`, `field` is one of `parent`, `assignee`, `status`, `type`, `labels`, `priority`, `reporter`, `component`, `fixVersion` | `{ options: [{ value, label, category? }] }` | unknown field, Jira error |
| `refreshSheet` | `{ sheetId? }`, no id refreshes the first tab | `{ results: [{ cell: "A1", ok, count or error }] }`, one per saved JQL cell | Jira consent needed (the "Allow access" prompt), `sheetId` not text, sheet not this project's. A bad search only fails its own cell. |

## Saving and loading (`resolvers/sheet.ts` → `services/sheet.ts`)

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as Backend
    participant DB as Forge SQL
    FE->>BE: listSheets
    BE->>DB: tables exist? (once per backend start)
    BE->>DB: find project's sheets, or create "Sheet 1"
    BE-->>FE: { sheets }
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

**When a project is opened for the first time**
- Only one request may create "Sheet 1". `claimFirstSheet` flips a counter in `projects` from 1 to 2, and only one request can do that.
- The others wait 150 ms and check again, up to 3 times, then create it themselves.
- Whoever created a sheet re-reads the first one, so everyone ends up on the same sheet.

**Tabs**
- `listSheets` returns the tabs ordered by `sheet_order, created_at, id`.
- `createSheet` adds a tab at the end. The name is "Sheet N" with N = number of tabs + 1, and `sheet_order` = number of tabs. `projects.next_sheet_number` isn't used.
- Counting tabs only gives a duplicate name once tabs can be **deleted**. Delete isn't built. Use the counter when someone builds it.
- Reordering isn't built. If it's added, renumber `sheet_order` to 0…N-1 and keep new tabs last.
- `getSheet` and `refreshSheet` with a `sheetId` go through `findProjectSheet`, the same project check `saveCells` uses. Another project's id gives `Sheet not found.`
- There are no transactions, so two clicks on **+** at the same moment can both make "Sheet 3". Each sheet has its own UUID, so nothing breaks.
- Whoever calls `refreshSheet` or `saveCells` must send the **open tab's** id. No id means the first tab, so Refresh on Sheet 2 would rerun Sheet 1's cells.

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

- `refreshProjectSheet` loads the **saved** sheet (the one in `sheetId`, or the first tab), keeps the JQL cells and names them A1-style (`toRefreshCells`). It then counts each one the same way `runQuery` does: locked to the project, as the viewer.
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

## Database (`repositories/migrations.ts`)

The schema is v3, from [`docs/design/v3_jira_spreadsheets_schema_v3_final_design_jql_mode_notes.sql`](docs/design/v3_jira_spreadsheets_schema_v3_final_design_jql_mode_notes.sql). That file explains every column and how each table should be used.

| Table | Used? | Holds |
|---|---|---|
| `projects` | only for the first-sheet claim | one row per project, `next_sheet_number` |
| `sheets` | ✅ | one row per sheet (tab), with `sheet_order`. `sheet_type` (always `blank` for now), `config_json` and the sync times aren't used yet |
| `cells` | ✅ | one row per **filled** cell: kind, value, formatting (not written yet), `updated_by`. `value_type`, `cached_result` and the JQL sync times aren't used yet |
| `jira_rows` | ❌ not built yet | Jira-controlled rows for From Jira and Sprint Capacity sheets |
| `jira_row_inputs` | ❌ not built yet | what users type into those rows' custom columns |
| `sheet_user_state` | ❌ not built yet | when each user last looked at a sheet |

- `ensureMigrated()` runs any steps not yet run, once per backend start. Each Forge environment has its own database.
- **Never edit or rename a migration step once it's deployed.** Add a new one (`v3_007_…`).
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

- **First-sheet claim not tested live:** `claimFirstSheet` relies on `affectedRows`. If Forge SQL doesn't return it, every first open waits about 450 ms, though the result is still correct.
- **Length limit in characters, not bytes:** the 32,767 limit counts characters. Emoji or non-English text can pass it, then fail the whole save in SQL.
- **Saves aren't all-or-nothing:** if one fails halfway, some cells may already be written. Resending is safe.
- **Formulas can't be saved.**
- **Planned but not built:** `jira_rows`, `jira_row_inputs` and `sheet_user_state` aren't used yet. Sheet types, delete and reorder aren't built either, and "Sheet 1" is still auto-created.
- **v3 not run on real Forge SQL yet:** the drop and create steps pass lint and typecheck, but haven't been deployed.
- **Tabs not tested on real Forge SQL yet:** `listSheets` and `createSheet` pass their service tests with fakes, but haven't been deployed and checked.
- **Clearing a cell deletes its whole row,** so once formatting exists, clearing will lose it too.
- **`src/mocks/refresh.ts` is dead code.** -29 deleted it, but a merge brought it back. Nothing imports it; delete it.
