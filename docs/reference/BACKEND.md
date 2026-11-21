# Backend architecture

Jira Project Spreadsheets uses an **Atlassian Forge TypeScript backend** in the repository's root `src/` directory. The backend is responsible for trusted Jira project context, request validation, Jira API access, Forge SQL persistence, and synchronising stored worksheet data with Jira.

This guide explains **where backend responsibilities live, why the boundaries matter, and which rules must survive a refactor**. It is not a resolver catalogue or a history of feature development.

- **Product rules:** [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md)
- **Frontend integration:** [FRONTEND.md](FRONTEND.md)
- **Testing:** [TESTING.md](../TESTING.md)
- **Deploying changes:** [DEPLOYMENT.md](../DEPLOYMENT.md)
- **Installation:** Choose a path from the [README](../../README.md).
- **Request/response contracts:** [`shared/api.ts`](../../shared/api.ts) and [`openapi.yaml`](../../openapi.yaml)

> **Verification boundary:** This document is condensed from the team's original backend guide. It describes the documented architecture but has not been independently checked against the final source tree or hosted Forge environment. Specific inconsistencies requiring a final check appear in [Section 8](#8-final-verification-points).

## 1. Request flow and code ownership

The React application cannot access Forge SQL directly. It calls Forge backend functions through `invoke(...)` and receives a response or error.

```text
React frontend
    │ Forge Bridge invoke(...)
    ▼
src/index.ts → resolvers/ (validate request and trusted context)
                         │
                         ▼
                    services/ (business rules)
                       ├── repositories/ → Forge SQL
                       └── clients/      → Jira APIs

Jira events → triggers/ → Forge queue → consumers/ → services/
```

| Area | Responsibility |
|---|---|
| `src/index.ts` | Registers resolver modules and their `invoke` names |
| `src/resolvers/` | Validates frontend payloads, obtains Forge project/user context, and calls services |
| `src/services/` | Implements operations such as worksheets, queries, imports, refresh and reconciliation |
| `src/repositories/` | Owns Forge SQL statements, stored data and migrations |
| `src/clients/` | Encapsulates Jira API calls, Jira error handling and queue integration |
| `src/triggers/` | Handles Jira events outside a signed-in frontend request |
| `src/consumers/` | Processes queued background refreshes |
| `src/utils/` | Shared context and payload-validation helpers |
| `shared/api.ts` | Types shared between frontend and backend; no runtime business logic |

The documented separation is intentional:

- Keep `@forge/sql` access in **repositories** and `@forge/api` Jira access in **clients**. Ordinary services should not depend directly on either platform API.
- Pass repository and Jira operations into services as dependencies. This lets tests substitute fakes without making real Jira/SQL calls.
- Keep helpers that must not become callable resolvers out of registered resolver modules. For example, `readSheetId` belongs in `utils/`.
- Jira triggers and queue consumers have their own Forge manifest functions. They are **not** frontend `invoke` handlers registered through `src/index.ts`.

## 2. API contracts and worksheet models

**`shared/api.ts` is the source of truth for TypeScript request and response types.** `openapi.yaml` documents the same contract. Update both when changing a resolver, instead of maintaining a second list of payload fields here.

A typical request follows these steps:

1. The frontend invokes a typed backend operation.
2. The resolver validates untrusted payload data and obtains trusted context.
3. The service checks worksheet ownership and applies the relevant business rules.
4. Repositories or Jira clients read or write authoritative data.
5. The resolver returns a typed response or propagates an error. A displayed frontend value is not proof that persistence succeeded.

The worksheet types share project ownership but **do not share one query or persistence model**.

| Worksheet | Backend model | Key distinction |
|---|---|---|
| **Blank Grid** | Sparse `cells` records | Manual, formula and cell-level JQL content |
| **Import CSV** | Same ordinary `cells` model after import | Imported values remain independent of Jira unless JQL is added later |
| **From Jira** | `jira_rows` and `jira_row_inputs` | A saved sheet-wide JQL filter controls issue rows; custom inputs are keyed by issue |
| **Sprint Capacity** | `jira_rows` and `jira_row_inputs` | A fixed sprint drives assignee rows and original-estimate totals; available hours are manual |

- `runQuery` calculates a **selected-cell** Jira metric and does not choose or persist the destination cell. The frontend checks that its original selection/revision is still valid before saving the cell.
- `setFromJiraFilter` changes a **whole sheet's** saved issue filter. It must not be routed through the selected-cell metric operation.
- Sprint Capacity uses the saved sprint ID and owning Jira project; it does not expose generic cell-level JQL.
- The frontend parses CSV; the backend validates the resulting cell inputs and creates a new worksheet. CSV/PDF **export runs in the browser** and has no backend export resolver.

## 3. Forge SQL model and migrations

Forge SQL stores workbook state separately for each Forge environment. Jira's live issues are **not** the application's storage for manual worksheet values.

| Table | Purpose |
|---|---|
| `projects` | Per-project metadata and the counter used to allocate `Sheet N` names |
| `sheets` | Worksheet identity, type, name, order, saved configuration and sync metadata |
| `cells` | Sparse ordinary-grid cell values, formulas, JQL definitions/results and formatting |
| `jira_rows` | Persisted Jira-controlled issue or assignee rows |
| `jira_row_inputs` | User values and formatting attached to stable Jira row/column identities |
| `sheet_user_state` | Each viewer's last-seen baseline for Jira-derived changes |

### 3.1 Data invariants

- A Blank Grid or Import CSV sheet has a maximum of **200 rows × 26 columns**. Grid positions are zero-based internally: `A1` is row `0`, column `0`.
- Ordinary cells are **sparse**. Clearing a cell removes its stored row only when no value or formatting remains.
- Cell states include `manual`, `formula`, `jql` and `empty`. A JQL cell stores its query definition and last saved result together.
- Worksheet names and positions are unique within a project. The project-local name counter and SQL uniqueness constraints protect against competing creations; a failed create must not be presumed absent when its acknowledgement is lost.
- Jira-backed inputs must use stable row identity: `issue:<id>` for a From Jira row and `assignee:<accountId>` for a capacity row. Custom columns also have stable IDs. **Never attach manual values to display row numbers.**
- Preserve scalar types. For example, text `00123` must not silently become numeric `123`. `value_type` records the intended scalar meaning.
- Formatting and content are stored together at the cell or row-input boundary. Updating one must not unintentionally erase the other.
- Database-managed `created_at`/`updated_at` fields differ from Jira data-change and synchronisation timestamps.

### 3.2 Schema migrations

The documented system uses **lazy migrations** via `ensureMigrated()`. A database-backed resolver checks and applies pending migration steps before proceeding.

```text
forge deploy
  → updated backend code becomes available
  → first relevant database-backed request calls ensureMigrated()
  → pending migrations run in that Forge environment
  → normal request continues
```

- A deployment does **not** itself prove the database schema has been migrated.
- Each Forge environment has **separate SQL data and migration history**. Do not assume testing a migration in development has applied it to production.
- **Never edit, rename or reuse an already deployed migration step.** Add a new numbered step after the latest step actually present in `src/repositories/migrations.ts`.
- Some older installations may still have **legacy-data deletion** steps from the v1-to-v3 transition. Those steps can remove old-format data if they have not already run.
- The unique worksheet-order migration (`v3_008`) requires existing `(project_id, sheet_order)` pairs to be unique. Affected older installations need duplicate-position checks before that migration runs; do not reset the database to bypass the issue.
- If migration fails, the database-backed request must fail rather than continue against an unexpected schema. Check Forge logs and the migration history before attempting recovery.

The original guide names `v3_014` as the next migration in one paragraph while documenting later migrations through `v3_020` elsewhere. **Use the migration source file, not an old number in documentation, to choose the next step.**

## 4. Security and Jira permissions

The backend, not the React UI, enforces the trust boundary.

- **Trusted identity:** Derive Jira project and user identity from Forge-provided context (`getProjectContext(req)`), never from caller-supplied project/user IDs.
- **Worksheet ownership:** Resolve a worksheet ID against the trusted current project before reading or modifying it. Missing and cross-project IDs use the same not-found response to avoid exposing other projects.
- **Request validation:** Validate every resolver payload before database access or Jira execution.
- **SQL:** Bind parameters through the repository adapter. Never insert user-supplied strings directly into a SQL statement.
- **Viewer actions:** Jira reads initiated by a signed-in viewer use `api.asUser()` and follow that user's Jira permissions.
- **Background actions:** A Jira event has no signed-in viewer. Its scheduled refresh uses the documented `asApp` client path, with the permission assumptions below.

### 4.1 Project-scoped JQL

Every Basic or raw JQL execution path must limit results to the current Jira project. This applies to cell metrics, From Jira filters, refreshes and background work, not just to queries typed into the UI.

For example, a user's filter:

```jql
status = "To Do" OR assignee = currentUser()
```

must be executed within a trusted project restriction, preserving precedence:

```jql
project = DEMO AND (status = "To Do" OR assignee = currentUser())
```

- `buildProjectScopedJql` in `src/services/query.ts` is the documented central helper.
- Preserve quoted strings, parentheses and a top-level `ORDER BY`; simply appending `AND project = ...` can change the query's meaning or make it invalid.
- A user adding `project = OTHER` must never broaden the effective scope outside the trusted project.
- Scope Sprint Capacity to **both** the selected sprint and the owning project.
- Backend project access checks and project-scoped JQL are **separate** protections. Both are necessary.

### 4.2 MVP permission boundary

The documented prototype assumes users collaborating within a Jira project have **equivalent issue-viewing permissions**. This does not require them to be Jira administrators.

**Not supported:** Different issue-level visibility between worksheet collaborators, separate spreadsheet view/edit roles, and a permission-aware shared Jira-result cache. Background `asApp` refresh and shared cached data depend on this assumption. Do not describe the model as safe for projects with unequal issue visibility without additional authorisation and cache design.

Some JQL expressions depend on the viewing user, such as `currentUser()`. A background `asApp` refresh has no equivalent viewer, so the documented refresh logic skips affected From Jira queries and relies on a viewer-initiated refresh instead.

## 5. Persistence, concurrency and recovery

Forge SQL operations that take multiple statements must **not** be treated as one automatically atomic transaction. The backend is designed to make partial failures visible and, where possible, recover by reconciliation.

### 5.1 Ordinary cells and query results

- A cell update replaces the coherent stored state, including its kind, value, query fields and formatting. A formatting-only edit must preserve its content.
- Replacing or clearing a JQL cell removes the association with its old query result and timestamps.
- A refresh stores a result only if the cell still holds the query that was evaluated. An older refresh must not overwrite a newer result that finished first.
- Failed queries preserve their last successfully stored result. Never mark an incomplete refresh as fully successful.
- Multiple browsers may edit the same cell. The documented conflict model is **last write wins**, without a distributed edit lock. Different cells are saved independently.

### 5.2 Multi-step operations

For create, delete, import, row movement and Jira reconciliation:

1. Validate the request and obtain necessary Jira data **before** destructive writes when possible.
2. Prefer idempotent or bounded operations; enforce uniqueness and expected state in SQL.
3. Save the required state before reporting success, advancing sync markers or publishing Realtime notifications.
4. On partial failure, report a recoverable/unknown state. **Do not claim that a rollback happened unless one actually did.**
5. Re-read persisted state before retrying a create/import whose acknowledgement might have been lost.

Non-obvious recovery details worth preserving:

- **Ordinary grid row/column moves:** The original implementation parks moving cells at negative row/column indices to avoid key collisions, then restores them in their new positions. A failed delete must **not be blindly replayed** because it could delete an additional row or column.
- **From Jira filter replacement:** Validate the proposed filter and fetch all required Jira pages first. A deliberate, confirmed filter change clears existing custom row values while retaining custom column definitions. A routine refresh instead preserves inputs attached to continuing issue IDs. Multi-step replacement can partially fail and must be reconciled.
- **Jira-backed row updates:** Normal refresh upserts continuing/new rows and removes rows that no longer match, including their row-specific inputs. Never infer a deletion from an incomplete Jira search result.
- **Sprint Capacity:** Save user-entered Available Hours separately from Jira-derived allocated hours. Continuing assignees keep manual inputs; refresh must not overwrite them. Derived Remaining/Utilisation values are not authoritative Jira fields.
- **CSV import:** Validate and stage parsed cells before publishing the worksheet. The documented implementation uses batches and cleanup for failed publication. A process crash can leave unpublished orphan data; an uncertain acknowledgement requires list reconciliation rather than a blind second import.

Jira-backed templates use a documented expiring lease/token to serialise refresh, filter and custom-column mutations with row-input saves. The lease is a concurrency guard, **not** a claim that all SQL statements are transactional.

## 6. Jira integration and synchronisation

### 6.1 Jira requests and failure rules

- Jira API access goes through backend client functions rather than direct calls from services or the browser.
- **Fetch every page** of a Jira search before reconciling rows. A partial search failure is not an empty result and must never delete valid user inputs.
- Jira data may be **eventually consistent** immediately after an issue change. An event is a prompt to check current Jira data, not guaranteed proof that Jira search already reflects the change.
- Count metrics use Jira's documented approximate count API. Do not present them as mathematically exact if the underlying API reports approximation.
- Preserve consent and permission errors so Forge can request authorisation where needed. Handle Jira response errors through the shared client boundary.
- Keep manually entered/imported cells separate from Jira-derived values during all refreshes.

### 6.2 Background refresh

The original guide describes a Forge event-driven flow:

```text
Jira issue / worklog / sprint event
  → Forge trigger identifies the affected project
  → delayed, per-project queued work
  → queue consumer runs Jira queries as the app
  → service reconciles saved Jira-derived worksheet state
  → persist changed values and synchronisation metadata
  → publish a small Realtime notification
  → open browsers refetch through an authorised resolver
```

- The documented queue applies a roughly **10-second delay** and serialises refresh work for each project to reduce overlapping writes. This is not a guarantee of 10-second user-visible updates.
- Stored queries/configuration, not unsaved browser drafts, define what the background worker refreshes.
- Manual Refresh uses the same underlying reconciliation rules as event-driven refresh but executes in the viewer's Jira permission context.
- Background work continues without an open worksheet. **Forge SQL is the durable source of truth; Realtime is only a notification mechanism.**
- On Jira API failure, retain previously saved data and retry where appropriate. Do not mark a failed or incomplete refresh as current.

### 6.3 Realtime and returning viewers

A saved change is announced with an identifier such as `{ type, sheetId }`. The notification does **not** contain Jira issue payloads or an entire worksheet snapshot. Other clients fetch authoritative data through a project-checked resolver.

- The documented channel is project-scoped (`sheets:<projectId>`). The backend issues **subscribe-only** tokens to authorised viewers and holds publish capability separately.
- **Persist first, notify second.** A failed Realtime publication does not undo a successful database write.
- A reconnecting browser must refetch; events may have been missed while disconnected.
- A remote refetch must not overwrite a newer unsaved local edit. The frontend manages its own revision and editor guards, described in [FRONTEND.md](FRONTEND.md).

Three timestamps represent different things:

| Field | Meaning |
|---|---|
| `last_synced_at` | Last successful Jira-data check recorded for the worksheet |
| `jira_changed_at` | Last recorded change to Jira-derived worksheet data |
| `sheet_user_state.last_seen_at` | The viewer's last acknowledged visit to that sheet |

On opening a sheet, `getSheet` reads the previous `last_seen_at` so the UI can compare it with `jira_changed_at`. After the sheet is displayed, `markSheetSeen` updates the viewer's baseline. **Do not advance that baseline before the comparison**, or the notification of changes since the last visit is lost.

## 7. Making a backend change

For a new resolver or changed backend operation:

1. Find the corresponding types in `shared/api.ts` and the contract in `openapi.yaml`.
2. Put business logic in `src/services/`; pass SQL and Jira operations in as dependencies.
3. Put SQL changes in `src/repositories/` and Jira calls in `src/clients/`.
4. If the schema changes, add a **new immutable migration** after the current highest step.
5. Add or update a resolver that validates payloads, derives trusted Forge context, and invokes `ensureMigrated()` for database-backed work.
6. Register a new frontend-callable resolver in `src/index.ts`; add a separate `manifest.yml` function for a Jira trigger or queue consumer.
7. Update both API contract files and add relevant tests, including invalid input, permission checks and failure paths.
8. Run the commands in [TESTING.md](../TESTING.md), then check the affected workflow inside Jira. Follow [DEPLOYMENT.md](../DEPLOYMENT.md) to test the deployed build without a tunnel.

## 8. Final verification points

The original backend guide mixes working implementation details with older target statements. Before treating every claim as release-verified, check the final source and deployed application for:

- **Realtime and background refresh:** Later sections describe triggers, queues, tokens and notifications as implemented, while an older section still calls the end-to-end workflow a target. Verify event-driven changes and cross-browser behaviour in a real Forge installation.
- **Tab notifications:** One backend status paragraph says tab changes are not announced, while the workbook behaviour documentation describes live tab creation, rename and deletion. Check whether the final backend publishes `tabs_changed` events.
- **Migration sequence:** The older guide's “next migration” number conflicts with its list of later applied migration steps. Confirm the latest step directly in `src/repositories/migrations.ts`.
- **Hosted persistence and failure recovery:** Mock-based unit tests do not prove Forge SQL migrations, partial-write recovery or Jira event delivery on an independently installed app.

User-visible functionality and the remaining formula/calculation-menu conflicts are tracked in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md). Use [TESTING.md](../TESTING.md) for repeatable verification rather than adding dated test logs here.
