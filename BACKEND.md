# Backend guide

The backend (`src/`) runs on Atlassian Forge. It owns trusted project context, validation, Forge SQL access, Jira API access, persistence rules, concurrency safeguards and backend synchronisation.

The frontend calls backend resolvers through `invoke(...)`; it does not access Forge SQL or Jira data directly.

- This guide covers backend architecture, API boundaries, database schema, permissions/security, Jira integration, persistence/concurrency, collaborative editing, background synchronisation and verification.
- Detailed user-facing feature behaviour, implementation status, UI interaction rules and implementation justification belong in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).
- Frontend architecture is documented in [FRONTEND.md](FRONTEND.md).
- Setup, commands, Docker, Git and deployment workflows live in [README.md](README.md).

**General rule:**
- Update this guide when backend architecture, schema, migrations, API boundaries, security rules, persistence rules or shared backend infrastructure change.
- Do not use this file as a UI or feature-behaviour log.
- Put user-facing behaviour, current feature status and UI edge cases in `WORKBOOK_BEHAVIOUR.md`.
- Keep `shared/api.ts` and `openapi.yaml` aligned with resolver contracts.

## Table of contents

- [1. Backend architecture](#1-backend-architecture)
  - [1.1 Request flow](#11-request-flow)
  - [1.2 Folder responsibilities](#12-folder-responsibilities)
- [2. API boundary](#2-api-boundary)
  - [2.1 Worksheet-type backend contracts](#21-worksheet-type-backend-contracts)
- [3. Database schema](#3-database-schema)
  - [3.1 Current v3 tables](#31-current-v3-tables)
  - [3.2 Core data-model constraints](#32-core-data-model-constraints)
  - [3.3 Stable Jira-backed row identity](#33-stable-jira-backed-row-identity)
  - [3.4 Forge SQL data types](#34-forge-sql-data-types)
  - [3.5 Migrations](#35-migrations)
- [4. Security and permissions](#4-security-and-permissions)
  - [4.1 Trust boundary](#41-trust-boundary)
  - [4.2 MVP permission assumptions and out-of-scope access models](#42-mvp-permission-assumptions-and-out-of-scope-access-models)
  - [4.3 JQL project scoping](#43-jql-project-scoping)
- [5. Jira integration](#5-jira-integration)
  - [5.1 Jira API boundary](#51-jira-api-boundary)
  - [5.2 Filter lookups](#52-filter-lookups)
  - [5.3 Search pagination](#53-search-pagination)
  - [5.4 Jira eventual consistency](#54-jira-eventual-consistency)
- [6. Persistence and concurrency](#6-persistence-and-concurrency)
  - [6.1 Cell persistence invariants](#61-cell-persistence-invariants)
  - [6.2 Multi-step writes and reconciliation](#62-multi-step-writes-and-reconciliation)
  - [6.3 Stale asynchronous work](#63-stale-asynchronous-work)
  - [6.4 Collaborative editing](#64-collaborative-editing)
  - [6.5 From Jira reconciliation](#65-from-jira-reconciliation)
  - [6.6 Sprint Capacity persistence](#66-sprint-capacity-persistence)
  - [6.7 CSV import persistence and export boundary](#67-csv-import-persistence-and-export-boundary)
- [7. Background synchronisation and Realtime](#7-background-synchronisation-and-realtime)
- [8. Adding a backend function](#8-adding-a-backend-function)
- [9. Testing and verification](#9-testing-and-verification)

## 1. Backend architecture

### 1.1 Request flow

```mermaid
flowchart LR
    F["Frontend<br/>invoke(...)"] --> I["src/index.ts"]
    I --> R["resolvers/<br/>payload + context boundary"]
    R --> S["services/<br/>application logic"]
    S --> Rep["repositories/<br/>Forge SQL"]
    S --> C["clients/<br/>Jira API"]
    Rep --> DB[("Forge SQL")]
    C --> J["Jira"]
```

**Terms:**
- **Resolver:** backend function registered for frontend `invoke(...)`.
- **Payload:** data supplied by the frontend. Treat it as untrusted.
- **Context:** project/user information supplied by Forge. Treat it as the trusted identity/scope source.
- **Service:** application logic that receives repository/client functions as dependencies.
- **Repository:** Forge SQL access.
- **Client:** Jira API access.
- **Migration:** numbered schema change applied to one Forge environment.

### 1.2 Folder responsibilities

> **Only `repositories/` may import `@forge/sql`, and only `clients/` may import `@forge/api`.**

Everything else remains ordinary TypeScript. Resolvers pass real repository/client functions into services so tests can substitute fakes.

| Area | Files | Responsibility |
|---|---|---|
| `index.ts` | | Registers exports in `resolverModules`; export name becomes the `invoke` name |
| `resolvers/` | `host.ts`, `sheet.ts`, `query.ts`, `refresh.ts`, `filter.ts` | Validate payloads, read trusted context, call services |
| `services/` | `sheet.ts`, `query.ts`, `refresh.ts`, `filter.ts` | Application logic and orchestration |
| `repositories/` | `sheets.ts`, `cells.ts`, `migrations.ts` | Forge SQL access and migrations |
| `clients/` | `jira.ts`, `jiraResponse.ts`, `queue.ts` | Jira REST access, Jira-response handling, and the Forge async queue (`@forge/events`) |
| `triggers/` | `jiraEvents.ts` | Forge trigger for Jira events; queues project refreshes. Own manifest function, not `index.ts` |
| `consumers/` | `projectRefresh.ts` | Forge queue consumer; refreshes a project as the app. Own manifest function |
| `utils/` | `context.ts`, `payload.ts` | Shared trusted-context and payload helpers |
| `shared/api.ts` | | Shared request/reply types; types only |

`readSheetId(payload)` belongs in `utils/`, not `resolvers/`, because exports from resolver modules are registered as callable `invoke` names.

## 2. API boundary

`shared/api.ts` is the TypeScript source of truth for request/reply shapes. `openapi.yaml` documents the same backend contract.

Never accept project or user identity from request payloads. Resolvers derive those from Forge context.

| Call | Request | Backend role |
|---|---|---|
| `ping` | none | Health/helper call |
| `getContext` | none | Return trusted project/user context |
| `listSheets` | none | Return worksheet metadata for the current project |
| `createSheet` | `{ type, config? }` | Create worksheet metadata with validated settings |
| `getSheet` | `{ sheetId }` | Load one project-owned worksheet and its stored cells, with `lastSyncedAt`, `jiraChangedAt` and the viewer's previous `lastSeenAt` |
| `markSheetSeen` | `{ sheetId }` | Record that the context user has seen the worksheet; call after it is displayed |
| `saveCells` | `{ sheetId, cells: CellInput[] }` | Validate and persist supported cell inputs; a JQL input may carry its `result` |
| `renameSheet` | `{ sheetId, name }` | Rename project-owned worksheet metadata |
| `deleteSheet` | `{ sheetId }` | Remove a project-owned worksheet and dependent rows |
| `deleteColumns` | `{ sheetId, startCol, count }` | Delete Blank/Import CSV columns, move later cells left and rewrite formula references; returns the sheet like `getSheet` |
| `deleteRows` | `{ sheetId, startRow, count }` | Delete Blank/Import CSV rows, move later cells up and rewrite formula references; returns the sheet like `getSheet` |
| `insertColumns` | `{ sheetId, startCol, count }` | Insert blank Blank/Import CSV columns, move cells from there on right and rewrite formula references; refuses if a column pushed off the end isn't blank; returns the sheet like `getSheet` |
| `insertRows` | `{ sheetId, startRow, count }` | Insert blank Blank/Import CSV rows, move cells from there on down and rewrite formula references; refuses if a row pushed off the end isn't blank; returns the sheet like `getSheet` |
| `runQuery` | `{ metric, jql }` | Execute a project-scoped Jira query: count, story points or time spent (hours) |
| `countProjectIssues` | none | Return a project issue count |
| `getFilterOptions` | `{ field, query? }` | Return Jira choices used by the Basic query builder |
| `refreshSheet` | `{ sheetId }` | Re-evaluate saved JQL cells or rebuild Jira-backed template rows |
| `setFromJiraFilter` | `{ sheetId, jql, editorMode, confirmed? }` | Validate and save a From Jira filter, reconciling rows and clearing custom values on deliberate replacement |
| `saveRowInputs` | `{ sheetId, inputs }` | Save template custom values; Sprint Capacity also accepts Available Hours |
| `addCustomColumn`, `renameCustomColumn`, `deleteCustomColumn` | `{ sheetId, name?, columnKey?, position? }` | Manage stable custom column definitions and values on either Jira-backed template. `position` (add only) is the index among custom columns; omitted appends |

If an `invoke` fails, its promise rejects. Forge may wrap error messages, so callers should not depend on exact wrapper text.

User-facing success/failure behaviour and current implementation status are documented in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).

### 2.1 Worksheet-type backend contracts

Keep worksheet-type operations semantically separate. Shared UI does not imply one backend query contract.

**Current implemented contract:**
- `createSheet` accepts `blank`, `import_csv`, `sprint_capacity` and `from_jira`.
- Blank/CSV creation omits `config`. Sprint Capacity requires `config: { sprintId }` (a positive safe integer) and takes an optional `sprintName` (trimmed, 1–255 characters, display text only, never used in JQL or SQL). From Jira omits `config`; the backend saves `{ jql: "", editorMode: "basic" }`, where `""` means the whole project (Schema §Q.2).
- Settings are validated before sheet number allocation, serialized to `sheets.config_json`, and decoded on repository reads. `getSheet` returns optional top-level `config`; tab summaries stay unchanged. Invalid stored JSON/settings fail explicitly; SQL NULL remains readable for existing sheets.
- `config_json` also holds `columnWidths` on any sheet type. `saveSheetLayout` merges them in with one `JSON_MERGE_PATCH` statement, so settings and other columns are kept; `getSheet` always returns `columnWidths` (`{}` when none). `deleteColumns` shifts saved widths left with the cells, and `insertColumns` shifts them right.
- Jira-backed creation fetches its Jira result before allocating a worksheet, then fills stored rows. From Jira starts on all visible project issues; Sprint Capacity uses the selected sprint. A SQL failure after insertion leaves a sheet that Refresh can reconcile. CSV import processing remains separate.
- `runQuery({ metric, jql })` is a selected-cell aggregate operation used by Blank Grid. `metric` is `count`, `storyPoints` or `timeSpent`.

**Typed in `shared/api.ts` but not implemented yet** (see `docs/design/backend-spec.md`; `TODO(#n)` comments in `src/` mark where each lands):
- `JqlCellValue.editorMode` is optional. `saveCells` saves it (missing means `"basic"`) and `getSheet` returns older cells as `"basic"`; making it required is a later contract change (#9, spec §2).
- `RefreshResult.count` holds the cell's value for any metric. Renaming it to `value` needs a matching frontend change.

**Target contracts as worksheet types are implemented:**
- **Blank Grid / Import CSV:** selected-cell aggregate query contract. Backend returns the aggregate result; the caller associates it with the originating worksheet/cell and persists the JQL definition through the normal cell path.
- **From Jira:** separate sheet-level filter/reconciliation contract. A saved Basic/raw filter controls the entire Jira row set. Do not route this through the selected-cell `runQuery` workflow.
- **Sprint Capacity:** sprint-specific create/refresh contract based on one saved sprint ID and the owning project. There is no user-authored generic JQL contract in the MVP.
- **Import CSV creation:** frontend parses `.csv`; backend creates an `import_csv` worksheet and validates/persists ordinary cells through the shared cell model.
- **Export:** no dedicated backend export contract is required for the MVP. Frontend exports the currently loaded authorised worksheet to CSV/PDF.

When these operations are implemented, add their exact request/reply types to `shared/api.ts`, document the resolver names here, and keep `openapi.yaml` aligned.

## 3. Database schema

### 3.1 Current v3 tables

| Table | Current use | Responsibility |
|---|---|---|
| `projects` | ✅ Used | One row per Jira project; includes `next_sheet_number` |
| `sheets` | ✅ Used | Worksheet metadata, order, type/config and sync metadata |
| `cells` | ✅ Used | Sparse editable cells, JQL definitions/results and formatting fields |
| `jira_rows` | ✅ Used | Jira-controlled rows for From Jira and Sprint Capacity |
| `jira_row_inputs` | ✅ Used | User-entered values associated with stable Jira rows |
| `sheet_user_state` | ✅ Used | Per-user last-seen state for returning-user notifications |

**Import type decision:** new runtime code should use `sheet_type = 'import_csv'`. Older schema/design comments that say `import_excel` are stale design terminology and must not be used to imply XLSX support. `sheet_type` is stored as text rather than a SQL enum, so accepting `import_csv` is primarily a shared-contract/validation change; add a migration only if a deployed constraint or existing persisted value actually requires one.

### 3.2 Core data-model constraints

- Worksheets use a 200 × 26 grid, indexed from zero internally (`A1` = row `0`, column `0`).
- `cells` is sparse: only persisted cells are stored.
- Clearing an ordinary unformatted cell removes its stored row.
- Stored cell kinds include `manual`, `jql`, `formula` and `empty`.
- Blank Grid and `import_csv` worksheets use the ordinary `cells` model. Imported CSV values do not create a separate storage model.
- Worksheet names are unique within a project through `(project_id, name)`.
- Worksheet positions are unique within a project through the `v3_008` `(project_id, sheet_order)` index.
- `projects.next_sheet_number` is the project-local counter used when allocating default `Sheet N` names.
- Relationships between the six tables are logical. The schema does not rely on foreign keys or cascade deletion.
- Several fields are reserved for future functionality, including the `jira_rows` sync timestamps.
- A JQL cell's saved result lives in `cells.cached_result`, with `jql_last_synced_at` returned as `syncedAt`. Content writes replace or clear it (rules in §6.1), so a result never outlives the query that produced it.

Feature rules that depend on these constraints, including creation concurrency and deletion recovery, belong in `WORKBOOK_BEHAVIOUR.md`.

### 3.3 Stable Jira-backed row identity

Future Jira-backed sheets must use stable Jira identity rather than visible row position.

- `jira_rows.row_key` identifies the Jira entity represented by that row.
- From Jira should use immutable Jira issue identity, not the displayed row number.
- Sprint Capacity should use a stable assignee identity such as `assignee:<accountId>`.
- `jira_row_inputs` attaches editable custom data to `(sheet_id, row_key, column_key)`.
- Sorting/reordering changes display order, not identity.
- Continuing rows keep their custom input because the stable `row_key` remains the same.
- Removing a Jira entity must also remove its row-specific custom inputs after successful reconciliation.
- Custom column IDs must remain stable across display-name or order changes.

This prevents a user's score, note or available-hours entry from moving to a different Jira entity when rows reorder.

### 3.4 Forge SQL data types

Important Forge SQL / MySQL-compatible behaviours:

- `TIMESTAMP(3)` values should be treated consistently as timestamp strings at the adapter boundary and compared using one consistent time basis.
- `BOOLEAN` may be represented as `0` / `1`; convert to application booleans where required.
- `TEXT` is not unlimited. Large text/JSON payloads must fail safely rather than be silently truncated.
- JSON is stored in `TEXT` and parsed/validated in TypeScript.
- `value_type` exists to preserve scalar meaning such as numeric `123` versus text `"00123"`.
- `cells.cached_result` is stored as text. Numeric Jira aggregates must be converted back to numbers before formula evaluation.
- Display units such as hours belong in presentation, not inside the machine-readable cached numeric value.
- `font_color VARCHAR(9)` can store values such as `#RRGGBB` or `#RRGGBBAA`; validate supported values before writing. `fill_color` follows the same rule.
- `v3_009`–`v3_012` add `is_strikethrough`, `fill_color`, `h_align` (`left`/`center`/`right`, NULL = grid default) and `font_family` (up to 64 letters, digits, spaces and `-`) to `cells`. A cleared cell keeps its row while any of the nine format columns is set.
- `v3_013` adds `borders VARCHAR(256)` to `cells`: JSON text of the sides that have a border, `{ top?, right?, bottom?, left? }`, each `{ color: "#RRGGBB", style }`, saved in that side order. NULL means no borders. A save always replaces the whole set.
- `jira_row_inputs` holds the same nine format parts as `cells` (`v3_016`–`v3_017` add strikethrough and font family, `v3_018`–`v3_020` add `fill_color`, `h_align` and `borders`), validated by the same `parseCellFormat`. A row input with no value and no format part set is deleted.
- `created_at` / `updated_at` are database-managed row timestamps. They are not equivalent to Jira change timestamps.

### 3.5 Migrations

Database migrations use a **lazy migration** approach.

`ensureMigrated()` is called before database-backed resolver work. On the first such request after a deploy, it runs any migration steps that have not yet been applied in that Forge environment. Already-completed steps are skipped.

```text
deploy new code
→ user calls a database-backed resolver
→ await ensureMigrated()
→ pending migrations run
→ resolver continues
```

This means:

- `forge deploy` uploads the new code but does not immediately change the database.
- The database is updated the next time a database-backed resolver calls `ensureMigrated()`.
- If nobody uses the app in that environment, its database remains on the previous schema until a database-backed resolver is called.
- Each Forge environment has its own database and migration history.
- If a migration fails, the resolver does not continue with database work.

Existing migration prerequisites:

- **Legacy data deletion:** the v1 → v3 transition includes `v3_000a`–`v3_000e` steps that drop the legacy tables before creating the v3 schema. These delete legacy data only in installations where those steps have not completed; completed steps are skipped.
- **Unique tab positions:** `v3_008_sheets_unique_order` requires each `(project_id, sheet_order)` pair to be unique. For an existing installation still awaiting that migration, check for duplicate positions before a database-backed request triggers it:

  ```sql
  SELECT project_id, sheet_order, COUNT(*) AS duplicate_count
  FROM sheets
  GROUP BY project_id, sheet_order
  HAVING COUNT(*) > 1;
  ```

  - This is a read-only SQL diagnostic against the intended installation's existing `sheets` table, not a Forge CLI command.
  - No returned rows means no duplicate positions. If rows are returned, stop and review them before applying `v3_008`; the migration does not automatically reorder or delete worksheets.
  - Installations that have already applied `v3_008` do not need to repeat this check or reset their database. This is not a prerequisite for each worksheet creation.

For every schema change, add a **new migration step**. Never edit, rename or reuse a migration that has already been deployed.

Examples:

```sql
-- Add a column
ALTER TABLE sheets
ADD COLUMN description TEXT NULL;
```

```sql
-- Create a table
CREATE TABLE notes (...);
```

```sql
-- Remove a table
DROP TABLE IF EXISTS notes;
```

After `v3_013`, the next migration should use the `v3_014_...` sequence.

A trigger is **not required** for migrations in the current architecture. A future trigger could run migrations independently of user activity, but the current lazy approach is sufficient for this project.


## 4. Security and permissions

### 4.1 Trust boundary

1. Project and user identity come from `getProjectContext(req)`, never the payload.
2. Worksheet IDs are checked against the trusted project before worksheet data is read or changed.
3. Missing and cross-project worksheet IDs use the same not-found behaviour so callers cannot probe another project's sheet IDs.
4. Every resolver validates its payload before passing values into services.
5. SQL uses bound `?` parameters / `bindParams`, never interpolated user text.
6. Jira calls use `api.asUser()` where the backend is acting for the current viewer. The only exception is the background Jira-event path (#6), which has no viewer and asks Jira as the app (§5.1).
7. Backend security checks must not be moved solely into the frontend.
8. Realtime subscriptions, if introduced, must be authorised for the relevant project/worksheet.

### 4.2 MVP permission assumptions and out-of-scope access models

This COMP3900 app is a controlled prototype.

**MVP assumption:**
- Testers sharing a project are assumed to have equivalent Jira issue-viewing permissions within that project.

This **does not** mean everyone is a Jira administrator.

Still required:
- Jira's existing project access remains in force.
- Backend resolvers must reject unauthorised project or worksheet access.
- The backend must not bypass Jira permissions.

Explicitly out of scope for the MVP:
- different issue visibility between spreadsheet collaborators;
- Jira issue-level security differences between collaborators;
- separate spreadsheet View/Edit roles;
- per-user Jira-result caches;
- a production-grade permission-aware shared-cache model.

A production version with unequal issue visibility would need permission-aware reads/filtering and likely per-user or account-specific cached Jira results. That requires additional backend/schema work.

### 4.3 JQL project scoping

Project scoping is a mandatory backend invariant.

- Derive project scope from trusted backend context / owned worksheet state, not a frontend-supplied project ID.
- Scope **Basic and Raw JQL**.
- Apply project scoping on **every execution path**, not only when a query is first saved.
- Preserve Boolean precedence. For example:

```text
status = "To Do" OR assignee = currentUser()
```

must execute like:

```text
project = DEMO AND (status = "To Do" OR assignee = currentUser())
```

- A user-supplied `project = OTHER` clause must never broaden the effective result beyond the owning project.
- Raw JQL with `ORDER BY` must keep `ORDER BY` in the correct final position. Do not blindly append `AND project = ...`. `buildProjectScopedJql` (`src/services/query.ts`) is the one scoper for cells, From Jira, Sprint Capacity and filter lookups: it checks quotes and brackets (a `\` escapes the next character inside or outside quotes, as in Jira), splits off a top-level `ORDER BY` (not inside quotes, brackets or another word), and returns `project = <id> AND (<filter>) ORDER BY …`.
- A refresh runs a sheet's JQL cells five at a time, so a big sheet doesn't hit Jira's rate limit.
- Background refreshes/triggers must use the same project-scoping rules as interactive query execution.
- Sprint Capacity must eventually scope by both the owning project and saved sprint ID.
- Project access checks and project-scoped JQL are separate protections. Both are required.

## 5. Jira integration

### 5.1 Jira API boundary

Only `clients/` should import `@forge/api`.

Current Jira integration rules:
- Use `api.asUser()` for viewer-scoped Jira reads. That covers everything a user does: queries, Refresh, sheet creation and lookups.
- The background Jira-event path (#6) has no user, so it uses the `asApp` calls in `src/clients/jira.ts` (`appMetricJira`, `searchCapacityIssuesAsApp`). Its shared result relies on the equal-permissions assumption in §4.2. JQL using a signed-in-user function (`currentUser()`, `currentLogin()`, `lastLogin()`, `watchedIssues()`, `votedIssues()`, `issueHistory()`, `myApproval()`, `myPending()`) means nobody to the app, so `refreshProject` skips those From Jira sheets and leaves those cells' counts as they were; only a viewer's Refresh updates them.
- Project scoping is enforced in backend logic, not trusted to frontend JQL.
- Count queries use Jira's approximate-count API and return `approximate: true`.
- Jira validation errors may propagate to the caller.
- Consent-related Jira errors must remain visible to Forge so the platform can present its access prompt.
- `jiraResponse.ts` centralises Jira error-body extraction.
- Do not send Jira issue payloads through untrusted Realtime notifications.

### 5.2 Filter lookups

`getFilterOptions` supports the Basic query builder. `FILTER_FIELDS`, the runtime list of supported fields, belongs in `services/filter.ts`; `shared/api.ts` remains types-only.

| Field | Jira lookup | Query value |
|---|---|---|
| `status` | project statuses | status name |
| `type` | project statuses | work type name |
| `labels` | labels | label |
| `priority` | priorities | priority name |
| `component` | project components | component name |
| `fixVersion` | project versions | version name |
| `assignee`, `reporter` | assignable-user search | `accountId` |
| `parent` | project-scoped JQL search | issue key |

Rules:
- `assignee`, `reporter` and `parent` support text search through `query`.
- Other fields load their available list without that text-search parameter.
- App/bot accounts are skipped from user lookups.
- Parent lookup sanitises search text before building project-scoped JQL.
- Unexpected Jira response shapes return no options; Jira errors use the shared Jira-response handling.

### 5.3 Search pagination

When Jira-backed worksheet reconciliation is implemented:

- Retrieve **all Jira search pages** before deciding that an issue or assignee disappeared.
- Do not treat a first-page-only response as the complete result set.
- If any page fails, treat the refresh/reconciliation as failed.
- Do not infer deletions from an incomplete Jira result.
- Distinguish a genuinely successful empty result from a partial/failed result.

This prevents valid rows and user-entered custom values from being deleted because they happened to be on a later Jira search page.

### 5.4 Jira eventual consistency

Jira issue-change events and Jira search results are not assumed to become consistent at exactly the same moment.

- A Forge trigger is a signal to reconcile, not proof that a follow-up JQL search already reflects the event.
- Where necessary, retry/recheck rather than treating the first possibly stale search as authoritative.
- Manual Refresh remains a recovery path.
- A possibly stale search must not be used as proof that the full worksheet is current.

## 6. Persistence and concurrency

### 6.1 Cell persistence invariants

Backend cell updates are replacements of one stored cell state, not independent layers.

- Update `kind`, `value` and associated type-specific fields consistently.
- Replacing a JQL cell with manual/formula content must clear stale JQL cached result/timestamps.
- Replacing manual/formula content with JQL must replace the prior cell content with the saved JQL definition/result state.
- Formatting changes must preserve the existing cell value/kind/query definition unless the content itself is also being changed.
- Value changes must preserve formatting unless the operation intentionally changes it.
- Do not persist toolbar visual state separately. UI state should derive from persisted cell data.
- Stale Jira work for an old JQL definition must not repopulate a cell after its kind/query has changed.
- A JQL save with `result` stores it with both timestamps set to now; any other content write (manual, formula, JQL without `result`, clear) sets all three cache columns to NULL.
- Refresh saves each ok JQL result (`saveResults`) only where the cell still holds the same stored query text it ran, and only if its saved result came from a run that started earlier (or it has none). `jql_last_synced_at` is set to the run's start time, i.e. how old the Jira answer is, so an older run that finishes last can't overwrite a newer result. `jql_changed_at` moves only when the number differs, and `updated_at` stays put. A failed cell keeps its last saved result, and a failed save fails the refresh.
- After saving, a cell refresh records itself on the sheet (`markJiraSync`). `sheets.jira_changed_at` moves only if at least one changed result was actually written, so a run whose writes all lost to the guards records no change. `sheets.last_synced_at` moves to the run's start only if every JQL cell refreshed ok, and never back to an older start. A sheet with no JQL cells writes neither.
- Persist supported scalar type information consistently through `value_type`.

### 6.2 Multi-step writes and reconciliation

Forge SQL multi-step workflows must not be described as automatically atomic.

Shared strategy:
1. Fetch/validate required external data before destructive writes where possible.
2. Prefer bulk/single-statement operations where practical.
3. Keep operations idempotent so retrying the same reconciliation converges on the same final state.
4. Do not report success until all required writes complete.
5. Update success markers only after required persistence succeeds.
6. Publish Realtime success/invalidation only after persistence succeeds.
7. On partial failure, retain an actionable/retryable state rather than claiming rollback.
8. Never delete all old state first when a safer reconcile/upsert approach is available.

This applies to deletion, future Jira-row reconciliation, background sync and other multi-statement workflows.

Column and row deletes move cells by parking them at a negative `col_idx` or `row_idx` and then unparking them, so no two rows share a primary key mid-update. Each delete first unparks leftovers, which finishes an interrupted delete. Before unparking, any live cell sitting where a parked cell belongs is deleted: it can only be a save that landed mid-move at a position that has since shifted, and leaving it would fail the unpark with a duplicate key. `listCells` never returns parked (negative) positions, and a move whose parking statement fails unparks straight away, so hidden cells can't be typed over. A failed delete must not be retried as-is, because retrying deletes another column or row.

### 6.3 Stale asynchronous work

Asynchronous Jira/backend operations must confirm that their source state is still current before applying destructive or persistent results.

Examples:
- A background refresh can start with old saved JQL while a user saves a new filter.
- A slow Jira query can finish after a JQL cell was converted to manual/formula.
- A worksheet can be deleted while earlier work is still in flight.

Before writing an asynchronous result:
- verify the worksheet still exists and is accessible;
- verify the saved query/config used for the request is still current;
- verify the target still has the expected type/identity;
- discard or restart stale work rather than applying obsolete results.

Do not let an old refresh restore rows, cached results or values belonging to superseded state.

### 6.4 Collaborative editing

Collaborative editing is a backend feature because it involves persistence, cross-browser coordination, concurrency and Realtime.

#### Current MVP model

- Different cells are persisted independently.
- Same-cell conflicts use last-write-wins.
- There is no distributed cell edit lock.
- Current deletion safeguards coordinate the current workbook's pending work, but do not prevent another browser from writing concurrently.
- Database persistence remains the source of truth.

#### Realtime rule

When collaborative Realtime is introduced:

```text
user edit
→ validate
→ persist changed cell/input
→ publish lightweight invalidation
→ other viewers refetch authorised persisted state
```

- Persist first, publish second.
- Realtime messages contain identifiers/change types such as `sheetId` and change kind.
- Do not publish Jira issue data or full cached spreadsheet values through global channels.
- Another viewer refetches through an authenticated, project-checked resolver.
- A publish failure after a successful database write does not roll back the write; the database remains authoritative.
- Refetch/reconciliation must not discard another viewer's unsaved in-progress edit.

#### Future collaborative-editing milestone

The reviewed future milestone proposes:
- worksheet lifecycle state such as `ACTIVE` / `DELETING`;
- cross-browser write guards against worksheet lifecycle state;
- cell-level revision/version tracking;
- Forge Realtime notifications for cell changes and worksheet deletion;
- retryable physical deletion with simultaneous-save/delete tests.

These are architectural directions, not a statement that the milestone is already implemented.

### 6.5 From Jira reconciliation

From Jira uses one saved sheet-level Basic/raw JQL filter and a Jira-backed row model. It is not a collection of selected-cell aggregate queries.

Implemented backend rules:
- Persist the saved sheet-level filter/config separately from row data.
- Validate and execute a proposed project-scoped filter **before** destructive replacement writes.
- Jira-owned fields are stored in `jira_rows`; user-created editable columns are stored separately in `jira_row_inputs`.
- Use stable Jira issue identity for `row_key`; never bind user input to visual row number.
- Normal Jira refresh:
  - continuing issue IDs keep their custom inputs;
  - newly matching issues start with blank custom inputs;
  - issues that no longer match are removed with their row-specific custom inputs.
- A **deliberate user replacement of the saved filter is different from automatic refresh**:
  - if custom values/formulas exist, frontend confirmation is required before replacement;
  - Cancel makes no backend mutation;
  - invalid JQL/API failure keeps the old saved filter, rows and custom inputs;
  - on valid confirmed replacement, rebuild the Jira result set and clear **all existing custom row input values**, including overlapping issues;
  - preserve custom column definitions in `sheets.config_json`.
- `searchFromJiraIssues` fetches every enhanced-search page as the viewing user before any destructive write, sharing one pager with Sprint Capacity. A filter matching more than 5000 issues is rejected with a message asking the user to narrow it. `ORDER BY` remains outside the project-scoped filter parentheses.
- `getSheet` returns `rows` with read-only `jiraValues` (issue ID/key, summary, status, assignee, issue type and priority) and editable `inputs`; `cells` is empty. `saveCells` rejects template writes.
- Both template types reuse the existing `capacity_token`, expiry and pending fields; no new migration is required. The lease serializes refresh, filter replacement, custom column mutations and row-input saves, and fences expired writers. Jira is searched before the lease, so row-input saves never wait on a search. Inside the lease the sheet is reloaded; a refresh whose saved filter changed meanwhile, or that a later refresh beat (`last_synced_at` holds each refresh's fetch start), writes nothing. Filter replacement always applies, built on the latest config.
- Replacement marks the sheet pending, clears all custom inputs in one statement, reconciles rows through the shared `writeJiraRows`, then saves the new filter and completes sync metadata. These SQL steps are non-atomic: a SQL failure may leave partial changes; retry replacement or Refresh to reconcile. Jira validation/API failures happen before these writes.
- Normal refresh upserts only new, changed or moved Jira rows (one statement each) without touching continuing custom inputs, and deletes departed rows and their inputs in chunks of 500 keys. Custom definitions live in `config_json.customColumns` and survive refresh and filter replacement.

The confirmation wording and user-visible behaviour belong in `WORKBOOK_BEHAVIOUR.md`.

### 6.6 Sprint Capacity persistence

Sprint Capacity is a Jira-backed sheet with one fixed sprint configuration.

Target backend rules:
- User selects the sprint during worksheet creation.
- Persist `sprintId` in sheet configuration and treat it as immutable for that worksheet. `sprintName` is the name the picker showed at creation; it isn't updated if the sprint is renamed in Jira.
- One Sprint Capacity sheet per sprint in a project. `addCapacitySheet` refuses a second one before calling Jira. The check reads the project's sheets first, so two creates at the same moment can both pass and leave a duplicate tab; no data is lost. `listSprints` returns `usedSprintIds` so the picker can disable those sprints.
- Scope source issues to **both** the owning Jira project and saved sprint.
- Create one Jira-backed row for each assignee with at least one matching issue.
- Use stable identity such as `assignee:<accountId>` for `row_key`.
- **Allocated Hours** = sum of Jira **Original Estimate** values for that assignee's matching issues.
- Do not substitute Story Points or Time Spent for Allocated Hours.
- Track whether any matching issue lacks Original Estimate. Missing estimates must not be silently interpreted as confidently known zero hours.
- Each row also stores `issueCount` (the person's issues in the sprint) and `missingEstimateCount` (those with no or zero Original Estimate), so the frontend can say how many are missing. Rows stored before these existed lack them; the next refresh treats that as a change and rewrites the rows once.
- **Available Hours** is user-entered, manual-only data stored separately from Jira-derived values. It starts blank rather than defaulting to 40.
- Custom columns may persist supported manual/formula values, but generic cell-level JQL is outside the MVP.
- Remaining Capacity and Utilisation are derived values; do not make them authoritative stored Jira values.
- Continuing assignee rows preserve Available Hours/custom inputs.
- A newly appearing assignee starts with blank user inputs.
- When an assignee no longer has matching work, remove the Jira row and its row-specific inputs under the agreed MVP rule.
- Jira synchronisation must never overwrite Available Hours or continuing custom inputs.

User-facing column/editability rules belong in `WORKBOOK_BEHAVIOUR.md`.

### 6.7 CSV import persistence and export boundary

**Import scope:** `.csv` only. XLSX import/export is outside the MVP.

The backend import path is implemented as `invoke("importCsv", { fileName, cells })`.
A caller must parse the CSV first and send zero-based
ordinary cell inputs; `fileName` must end in `.csv` (case insensitive). The backend
does not read file bytes or validate a CSV dialect from the supplied name.

```ts
const response = await invoke("importCsv", {
  fileName: "report.csv",
  cells: [
    { rowIdx: 0, colIdx: 0, kind: "manual", value: "00123" },
    { rowIdx: 0, colIdx: 1, kind: "manual", value: "123", valueType: "number" },
  ],
});
```

Successful responses contain `{ sheet, importedCells }`. All parsed inputs are
validated with the existing cell/format validators before a sheet number is
allocated. Limits are 200 rows × 26 columns, 5,200 unique input positions, 32,767
characters per value, and 400 KiB for the UTF-8 JSON payload (`MAX_IMPORT_BYTES`
in `shared/api.ts`, shared with the frontend parser). Oversized or invalid
input rejects the call instead of truncating. Empty input can create an empty sheet;
unformatted empty cells are skipped and do not count in `importedCells`.

Manual strings default to `valueType: "text"`; explicit numeric text can use
`valueType: "number"`. The backend stores the marker in the existing `value_type`
column and returns it as optional `valueType` metadata through `getSheet`. Leading
zeros are never inferred away. A manual string beginning with `=` stays literal;
an explicitly marked `formula` cell stores the expression for frontend calculation.
Supported formatting can accompany any imported cell, but CSV itself does not
provide spreadsheet styles. Imported cells cannot contain JQL or Jira sync state.
Style-only edits preserve scalar metadata; content edits replace it consistently.

The repository writes validated cells in 500-cell statements before inserting the
sheet row. The existing app-generated name and append-position retry rules are
reused. This publication order prevents a failed cell batch from exposing a
half-populated sheet in `listSheets`. No transaction, dependency or migration is
required. Import cleanup handles both unpublished cells and an uncertain sheet
publication, scoped to the generated ID and trusted project. It retries transient
cleanup errors. Persistence failures return `error.code: "IMPORT_FAILED"`; exhausted
cleanup returns `"IMPORT_CLEANUP_INCOMPLETE"` with the generated ID for administrator
recovery. Neither is a successful import.

A process termination can leave unpublished orphan cells if cleanup cannot run;
they are not a visible worksheet and require administrative cleanup. A transport
failure can also lose a successful acknowledgement; callers should reconcile the
worksheet list before retrying, since this single-request API has no idempotency
key. Larger imports and resumable/background ingestion remain outside this slice.

Implementation: `src/services/importCsv.ts`, `src/resolvers/importCsv.ts`,
`src/repositories/importCsv.ts`, and the existing cell repository. Tests cover
import/reload/edit, preserved text and numeric types, formulas/styles, project
isolation, invalid inputs, payload limits, bulk chunks, later-batch failures,
publication conflicts, and cleanup retries. Hosted Forge SQL verification remains
required before release.

Changed files for this backend slice:
- Runtime: `src/services/importCsv.ts`, `src/resolvers/importCsv.ts`,
  `src/repositories/importCsv.ts`, `src/repositories/cells.ts`,
  `src/services/sheet.ts`, `src/index.ts`.
- Contracts/status: `shared/api.ts`, `openapi.yaml`, `BACKEND.md`,
  `WORKBOOK_BEHAVIOUR.md`.
- Tests: `test/helpers/importCsv.ts`, `test/services/importCsv.test.ts`,
  `test/repositories/importCsv.test.ts`, `test/resolvers/importCsv.test.ts`.

Ownership:
- Frontend selects and parses the CSV file.
- Frontend normalises parsed values into ordinary cell inputs.
- Backend creates a new worksheet with `sheet_type = 'import_csv'`.
- Backend validates and persists imported cells through the ordinary `cells` model.
- Imported values are independent worksheet data, not a live Jira source.
- Once a user adds a JQL-backed cell, that cell behaves like a Blank Grid JQL cell for persistence, refresh, Strategy A synchronisation and change notifications.
- Jira refresh must update only imported-sheet JQL cells and must not overwrite unrelated imported/manual cells.

Import persistence should use the normal validated cell path rather than a second incompatible cell model. If initial import requires multiple requests/batches:
- parse/validate before creating where practical;
- do not report import success until required writes complete;
- surface partial failure;
- clean up or retry safely rather than presenting an incomplete sheet as successfully imported.

**Export ownership:** CSV/PDF generation is frontend-only for the MVP, using the currently selected authorised worksheet state. Backend storage/export-history tables and a dedicated export resolver are not required.

## 7. Background synchronisation and Realtime

**Strategy A** is the agreed target architecture for Jira-driven synchronisation.

Its purpose is to keep Jira-derived worksheet data current even when nobody has the worksheet open, while using Forge Realtime only as a notification mechanism for viewers who are currently connected.

The durable source of truth is the database. Realtime is not storage and must not carry the full Jira-derived worksheet state.

### 7.1 End-to-end architecture

```text
Jira issue changes
→ Jira emits create/update/delete event
→ Forge Trigger invokes backend handler
→ determine affected Jira project
→ load affected Jira-connected worksheets / saved queries
→ rerun project-scoped Jira queries
→ retrieve complete fresh Jira result
→ compare against persisted Jira-derived state
→ persist changed state and sync timestamps
→ publish lightweight Forge Realtime invalidation
→ subscribed React client receives signal
→ client invokes authorised resolver
→ resolver returns latest persisted state
→ React updates Jira-derived cells/rows only
→ dependent formulas recalculate
```

If nobody has the worksheet open, the database update still happens. A Realtime publication may have zero subscribers and that is acceptable.

When the worksheet is opened later, the frontend loads the latest persisted state rather than depending on a missed Realtime message.

**Timing:** "Immediate" means processing starts when Forge delivers the Jira event and open clients are notified after persistence succeeds. It does not mean sub-second delivery from the moment Jira is edited. Trigger delivery itself may be delayed.

### 7.2 Exact backend sequence when Jira changes

1. **Jira changes.**
   - A user creates, updates, assigns or deletes a Jira issue.

2. **Forge receives the Jira event.**
   - Register the relevant Jira issue events in `manifest.yml`.
   - The trigger handler runs in the backend, not in a frontend invocation context.
   - Determine the affected project from trusted event data.
   - If an issue move can affect both old and new projects, consider both when the event payload provides enough information.

3. **Identify affected persisted worksheets.**
   - Load Jira-connected worksheets for the affected project.
   - Blank Grid: identify saved JQL-backed cells.
   - Import CSV: identify saved JQL-backed cells; leave imported/manual cells untouched.
   - From Jira: identify the saved sheet-level query.
   - Sprint Capacity: identify the saved sprint/query configuration.
   - Import CSV: the imported/manual values are not a Jira source, but any saved JQL-backed cells are refreshed exactly like Blank Grid JQL cells.

4. **Load the saved query/configuration that should be refreshed.**
   - Use persisted definitions, not unsaved frontend drafts.
   - Capture the query/config identity used for this refresh so stale work can be detected before writes are applied.

5. **Build the effective Jira query.**
   - Apply the owning project scope in the backend.
   - Preserve Boolean precedence.
   - Keep `ORDER BY` in a valid final position when raw JQL contains it.
   - Sprint Capacity must additionally respect the saved sprint ID.
   - Never trust a frontend-supplied project ID to define query scope.

6. **Query Jira using the required permission context.**
   - Treat the Jira event as a signal that something may have changed.
   - Do not assume the event payload itself is the complete new spreadsheet state.
   - Retrieve the current Jira data through the Jira API.
   - For Jira search results, retrieve every page before comparing membership or inferring deletions.
   - If any required page fails, fail the refresh rather than treating missing rows as deleted.

7. **Handle Jira eventual consistency.**
   - A trigger can arrive before Jira search reflects the latest issue change.
   - Do not treat the first possibly stale search as proof that the sheet is fully current.
   - Retry/reconcile when necessary and keep Manual Refresh as a recovery path.

8. **Compare fresh Jira data with persisted Jira-derived state.**
   - Compare meaningful values, stable issue/assignee identity and relevant Jira fields.
   - Do not treat timestamps or display-only row order as meaningful Jira data changes by themselves.
   - Determine separately:
     - whether the Jira check succeeded;
     - whether the Jira-derived data actually changed.

9. **Re-check for stale work before persistence.**
   - Verify the worksheet still exists.
   - Verify the query/config used to produce the result is still the saved query/config.
   - Verify the target cell/row is still of the expected type.
   - If the source definition changed while the Jira request was in flight, discard or restart the stale refresh.
   - Never let an old refresh restore deleted rows or an old JQL result after a newer query/config has been saved.

10. **Persist the reconciliation.**
    - Persist Jira-derived values/rows before announcing success.
    - Preserve unrelated manual cells and editable custom inputs that are supposed to survive reconciliation.
    - Use stable Jira row identity so sorting/reordering cannot attach user data to the wrong Jira issue or assignee.
    - Use idempotent upsert/delete logic so retrying the same fresh Jira result converges on the same final state.
    - Do not claim multi-statement atomicity.

11. **Update sync timestamps only after the required writes succeed.**
    - Successful check, unchanged data:
      - advance `last_synced_at`;
      - leave `jira_changed_at` unchanged.
    - Successful check, meaningful data changed:
      - persist the new Jira-derived state;
      - advance `last_synced_at`;
      - advance `jira_changed_at`.
    - Failed or partial refresh:
      - do not advance the full-sheet successful-sync marker as if the worksheet were current;
      - do not publish a success/change notification.

12. **Publish Realtime only after persistence succeeds.**
    - The backend trigger uses `publishGlobal()` rather than frontend-context `publish()`.
    - Publish a small invalidation envelope, for example:

```json
{
  "type": "jira_data_changed",
  "sheetId": "sheet-uuid"
}
```

    - A future monotonic revision may be added if the team needs explicit ordering.
    - Do not place Jira issue descriptions, private Jira data, full sheet contents or cached aggregate values in the global Realtime payload.

13. **Open clients refetch authoritative state.**
    - React receives the Realtime notification through `subscribeGlobal()`.
    - The message is only a signal.
    - React invokes an authenticated resolver for the affected worksheet.
    - The resolver checks project/worksheet access again and returns the latest persisted state.
    - The frontend then updates Jira-derived cells/rows and recalculates dependent formulas.

14. **Continue listening while the worksheet is mounted.**
    - Subscribe when the relevant worksheet/view is opened.
    - Unsubscribe during cleanup.
    - On reconnect/resubscribe, refetch current persisted state rather than assuming no notifications were missed.

### 7.3 Trigger and Realtime components

Target backend/frontend pieces:

| Layer | Target responsibility |
|---|---|
| `manifest.yml` trigger module | Register relevant Jira issue events |
| Jira event handler | Identify project, find affected worksheets, invoke reconciliation |
| Jira client | Retrieve current Jira state using the required permission context |
| Reconciliation service | Compare fresh Jira data with persisted state and calculate writes |
| Repositories | Persist Jira-derived state, timestamps and user-view state |
| Backend Realtime | Publish lightweight invalidation after persistence |
| Realtime authorisation resolver | Verify project/sheet access and issue restricted subscription credentials |
| Frontend subscription | Receive invalidation and request authoritative state |
| Manual Refresh resolver | Call the same reconciliation logic on demand |

What's built (the rules and options are in `docs/design/backend-spec.md` §7):

- **Trigger** (`jira-changes` in `manifest.yml`, `src/triggers/jiraEvents.ts`): issue created/updated/deleted, worklog created/updated/deleted, and sprint updated/closed/deleted. `projectsForEvent` (`src/services/refresh.ts`) reads the project from issue and worklog events, plus the old project of a moved issue (the changelog's `project` item); sprint events use `findSprintSheetProjects`. Assigning an issue also sends `updated:issue`, so `assigned:issue` isn't needed.
- **Queue** (`src/clients/queue.ts`): pushes `{ projectId, coveredFrom }` to `project-refresh` with a 10 s delay and `concurrency: { key: "project:<id>", limit: 1 }`, so runs for one project never overlap. `coveredFrom` is when the run is due; `refreshProject` skips a sheet whose `last_synced_at` is later, since a run that started after it already saw the change. A burst of events costs one real refresh per sheet.
- **Consumer** (`src/consumers/projectRefresh.ts`): calls `refreshProject` with the `asApp` Jira calls. It logs only the project id and the error message. A Jira 4xx other than 429 (e.g. a deleted sprint) is dropped after logging, since every retry gets the same answer; anything else is rethrown so the queue retries with backoff. Jira errors carry their HTTP `status` for this.
- Manual Refresh calls `refreshProjectSheet`, the same service, as the user.
- Realtime: after a refresh's saves and sheet times, a cell sheet whose saved results changed is announced as `jira_changed` (the trigger's run and Manual Refresh both do this). `saveCells` (when any cell saved), `deleteColumns`, `deleteRows`, `insertColumns` and `insertRows` announce `cell_changed`. `saveRowInputs` (when any input saved) and the custom-column calls announce `cell_changed`; a template refresh that changed rows and a `setFromJiraFilter` that changed anything announce `jira_changed`. Tab changes and column widths aren't announced.
- Not built yet: sheet-level timestamps for #7, and the time guard against a Refresh overlapping a queued run (waits for #3).

### 7.4 Realtime channel security

Global Realtime channels are not automatically protected by the Jira page context.

Rules:
- Scope channel names to the relevant worksheet/project context, for example `sheet:<sheetId>`.
- Verify project/worksheet access before issuing subscription credentials.
- Use signed Realtime tokens for protected global subscriptions/publication where required.
- Ordinary React clients should receive subscribe capability only; backend code owns publication.
- Realtime payloads contain identifiers and change types only.
- Built: one channel per project, `sheets:<projectId>`, with token claims `{ projectId }` (`src/clients/realtime.ts`). `getRealtimeToken` signs a subscribe-only token from the Forge context; `notifySheet` signs a publish-only token and sends `{ type, sheetId }`, logging and swallowing any failure.
- After notification, retrieve actual worksheet data through a normal authenticated resolver.
- Do not expose private Jira payloads through a global channel.
- A successful database write is not rolled back merely because Realtime publication fails.

The current MVP permission assumption remains that collaborators in the controlled shared project have equivalent Jira issue-viewing permissions. A production permission-aware cache model for users with different issue visibility remains out of scope.

### 7.5 Persistence and timestamp semantics

The timestamp fields represent different concepts and must not be updated interchangeably.

| State | Meaning | Update rule |
|---|---|---|
| `last_synced_at` | Last successful Jira check for the relevant persisted worksheet state | Advance after a successful refresh/check, even when values are unchanged |
| `jira_changed_at` | Last time meaningful Jira-derived worksheet data changed | Advance only when persisted Jira-derived data actually changes |
| `sheet_user_state.last_seen_at` | Per-user baseline of Jira-derived changes already seen | Advance only after the relevant persisted state has been displayed/acknowledged |

#### Unchanged refresh

```text
stored value = 52
fresh value  = 52

last_synced_at  = now
jira_changed_at = unchanged
```

No data-change notification should be generated merely because a check succeeded.

#### Changed refresh

```text
stored value = 52
fresh value  = 57

persist value    = 57
last_synced_at   = now
jira_changed_at  = now
```

After persistence succeeds, an open viewer may be notified through Realtime.

#### Returning-user comparison

```text
jira_changed_at = 14:00
last_seen_at    = 12:00

jira_changed_at > last_seen_at
→ Jira-derived data changed since this user's last acknowledged view
```

Important ordering:
1. read the old `last_seen_at`;
2. compare it with the persisted Jira change marker;
3. return/render the latest persisted state;
4. only then advance that user's viewing baseline.

Do not overwrite `last_seen_at` before making the comparison.

`getSheet` only reads `last_seen_at` (null when the user has no row), so steps 1–3 happen in one call. `markSheetSeen` does step 4 with one `INSERT ... ON DUPLICATE KEY UPDATE`, so a retry is safe. Both take the user from Forge context; with no `accountId` nothing is read or written. `removeSheetData` deletes the sheet's rows.

### 7.6 When nobody is viewing the worksheet

The backend workflow does not depend on an open browser.

1. Jira emits an event.
2. Forge Trigger runs the reconciliation.
3. Backend persists the latest Jira-derived state.
4. Realtime publication may have zero subscribers.
5. The persisted state remains available.
6. A user later opens the worksheet.
7. The frontend loads current persisted data.
8. The backend/frontend compares the relevant Jira change marker with that user's previous `last_seen_at`.
9. After the new state is displayed/acknowledged, advance the user's last-seen baseline.

Realtime is therefore an optimisation for live viewers, not the durability mechanism.

A user who opens the sheet before a delayed Jira event has been processed may initially see the previous persisted value. Manual Refresh or an explicit on-open reconciliation can close that gap.

### 7.7 Manual Refresh

Manual Refresh is a fallback and demo/recovery control, not a separate synchronisation architecture.

It should reuse the same backend reconciliation service as automatic trigger processing:

```text
manual Refresh
→ load saved query/config
→ run project-scoped Jira request
→ retrieve complete result
→ compare with persisted state
→ persist reconciliation
→ update timestamps
→ return current state
→ publish/notify where appropriate
```

Do not maintain one set of comparison/deletion rules for triggers and a different set for Manual Refresh.

### 7.8 Failure and recovery rules

#### Jira API or JQL failure
- Preserve the last successfully persisted Jira-derived data.
- Do not mark the failed check as successfully synchronised.
- Do not infer deletions from incomplete results.
- Surface/log the failure and allow safe retry.

#### Realtime publish failure
- The database write remains committed.
- Do not roll back saved data because publication failed.
- Record/log the notification failure and retry/back off where appropriate.
- Reconnect/on-open/manual refresh can recover an open viewer that missed the signal.

#### Realtime subscription loss
- Resubscribe where possible.
- Refetch authoritative persisted state after reconnect.
- Do not assume no changes occurred while disconnected.

#### Duplicate or out-of-order Jira events
- Re-query current Jira state instead of treating the event payload as the state.
- Keep reconciliation idempotent.
- Reject stale async results when their saved query/config no longer matches.

#### Concurrent manual edit
- Apply Jira-derived changes only to Jira-derived state.
- Preserve unrelated manual work.
- Do not replace an entire sheet snapshot when one Jira-derived value/row changed.

#### Project mismatch
- Validate event project identity and stored worksheet ownership.
- Never refresh or publish another project's worksheet.

#### Burst/rate-limit conditions
- Coalesce redundant refresh work where practical.
- Use bounded retry/backoff.
- Keep Realtime payloads small.

### 7.9 Implementation status boundary

Strategy A is the **agreed target architecture**, not evidence that the complete trigger/Realtime workflow is currently integrated.

Before calling it implemented, verify at minimum:
- Jira trigger registration and event coverage;
- backend trigger handler;
- shared reconciliation service used by trigger and Manual Refresh;
- full Jira search pagination;
- stale-query/config protection;
- persistence/timestamp updates;
- protected `publishGlobal()` / `subscribeGlobal()` channel flow;
- authorised resolver refetch after notification;
- subscription cleanup/reconnect;
- returning-user `last_seen_at` handling;
- behaviour when no browser is open;
- failure/retry paths;
- real trigger-to-UI latency in the Forge environment.

Current feature implementation status remains documented in `WORKBOOK_BEHAVIOUR.md`.


## 8. Adding a backend function

1. Add request/reply types to `shared/api.ts`.
2. Put application logic in `services/`.
3. Pass repository/Jira operations into the service as dependencies.
4. If needed, add Forge SQL access in `repositories/` or Jira access in `clients/`.
5. For a schema change, add a new immutable migration step.
6. Add the resolver in `resolvers/`:
   - validate the payload;
   - call `getProjectContext(req)`;
   - call `await ensureMigrated()` when it uses the database;
   - declare the response type.
7. If adding a resolver module, import it in `index.ts` and add it to `resolverModules`.
8. Test service logic with fakes in `test/services/`.
9. Update `openapi.yaml`.

Triggers started by Jira rather than the frontend do not go through `index.ts`; they need their own `manifest.yml` entry.

## 9. Testing and verification

Backend tests use Vitest with service fakes and Jira-response fixtures. See [README.md](README.md) for commands.

Shared backend verification should cover:

### Architecture and security
- resolver payload validation;
- trusted project scoping;
- cross-project worksheet rejection;
- bound SQL parameters;
- JQL project scoping with `AND`, `OR`, another project clause and `ORDER BY`;
- Jira consent/error propagation.

### Persistence and concurrency
- per-cell validation and persistence;
- stale async result rejection;
- same-cell last-write-wins behaviour where applicable;
- idempotent retry of multi-step reconciliation;
- partial-failure handling without false success;
- concurrent create/name/order constraints;
- deletion cleanup restricted to the correct worksheet.

### Jira integration
- all-page Jira search retrieval before reconciliation;
- From Jira filter replacement preserves old state on Cancel/invalid JQL and clears row-input values only after valid confirmed replacement;
- Sprint Capacity uses project+sprint scope, Original Estimate hours and stable assignee identity;
- Import CSV JQL cells synchronise without overwriting unrelated imported values;
- page failure does not infer deletions;
- delayed/stale Jira search after a trigger does not falsely mark state current;
- filter lookups remain project scoped where required.

### Schema and migrations
- `import_csv` is accepted by shared types/validation and stale `import_excel` terminology is not exposed as product scope;
- migration application against the intended Forge environment;
- expected unique indexes;
- data-type conversions;
- oversized text/JSON failure without silent truncation;
- valid table/column constraints;
- no assumptions that `CREATE TABLE IF NOT EXISTS` alters an existing old schema.

### Collaborative editing / Realtime when implemented
- different-cell concurrent edits persist independently;
- same-cell collision follows the documented conflict rule;
- persist-before-publish ordering;
- authorised Realtime subscriptions;
- Realtime refetch does not overwrite local unsaved work;
- simultaneous write/delete scenarios obey lifecycle guards.

Keep user-facing feature implementation status and hosted-verification gaps beside the relevant feature in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).
