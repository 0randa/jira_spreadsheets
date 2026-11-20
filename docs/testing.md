# Testing

We test in three layers. The fast unit tests run on every merge request; the browser suite and a manual check in Jira cover what unit tests can't.

| Layer | Tool | Where | What it covers | Command |
|---|---|---|---|---|
| Backend unit and integration | Vitest | `test/` (clients, consumers, repositories, resolvers, services, triggers) | Payload validation, project scoping, JQL building, SQL statements and bound parameters, Jira response parsing, retries, stale-write and concurrency rules, error handling | `npm run test:backend` |
| Frontend unit and component | Vitest + `react-test-renderer` | `frontend/test/` | Pure logic (cell state, save queues, formulas, CSV import/export, capacity maths), workbook state and late-response guards, and component behaviour such as dialogs, tabs, toolbar and header | `npm run test:frontend` |
| Browser regression | Playwright (Chromium) | `frontend/browser-tests/` | Real Handsontable editing, paste, undo/redo with formulas, focus and keyboard use, popups under StrictMode, rename/delete flows, late query results not overwriting newer edits | `npm run test:browser --prefix frontend` |
| Manual | Jira (`andy-dev` etc.) | — | Real Jira data and permissions, Forge SQL, Realtime, light/dark themes, the deployed bundle | See [Manual system tests](#manual-system-tests) |

`npm test` runs both unit layers, and `npm run validate` adds lint, typecheck and build. Before opening a merge request, run `npm run validate:browser` on the host: it runs `npm run validate` and then the browser suite, so the suite doesn't go stale. CI runs `npm run validate` and, in a separate `node:24-bookworm` job, the browser suite (see [CI](release.md#ci)).

## What's mocked, and why

- **Backend.** `@forge/sql` and `@forge/api` are replaced with `vi.mock`, so tests check the SQL and the Jira requests we send and feed back both good and bad responses (Jira errors, malformed or missing fields) without a Jira site. Services are plain TypeScript and get small in-memory fake repositories (e.g. `test/services/sheet.test.ts`, `test/helpers/`), so business rules are tested without SQL at all.
- **Frontend unit tests.** The thin Forge Bridge wrappers in `frontend/src/api/` are mocked, so state logic sees controlled, sometimes deliberately late or failing, responses. The wrappers themselves are tested against a mocked `invoke` (`frontend/test/api.test.ts`): right resolver and payload, good and malformed replies, and failures passed through. Some Atlaskit components are swapped for plain elements where `react-test-renderer` can't render them (e.g. portals).
- **Browser suite.** Only the outside world is fake: `@forge/bridge` is aliased to `frontend/browser-tests/forge.ts`, and `fixtures.ts` answers each resolver call in Playwright. All React, Handsontable and HyperFormula code is real and runs in StrictMode.
- **Not mocked anywhere locally:** real Jira, Forge SQL and Realtime. Those are checked manually in a development environment before merging.

## Coverage

`npm run test:coverage` runs both unit layers with V8 coverage of `src/`, `frontend/src/` and `shared/`. It prints a summary and writes an HTML report to `coverage/index.html` (ignored by Git). Files no test imports still count, so the numbers aren't inflated.

At the time of writing, unit tests cover about **79% of lines** (76% of statements, 71% of branches):

| Area | Lines |
|---|---|
| `src/services` (business logic) | 96% |
| `src/repositories` | 94% |
| `src/clients` | 87% |
| `src/resolvers` | 81% |
| `frontend/src/features/workbook` | 90% |
| `frontend/src/features/jira-table`, `jira-query`, `toolbar`, `import-export` | 63–68% |
| `frontend/src/features/grid`, `capacity` | 56% |
| `frontend/src/api` (Bridge wrappers) | 100% |

The low numbers are where code drives Handsontable directly: the three grid components and the toolbar's popups. Unit tests can't render Handsontable, so the logic in those files is pulled out into pure functions with their own tests (e.g. `capacityCells.ts`, `cellState.ts`, `autoSum.ts`). The browser suite covers the rest by driving the real grids, but Playwright runs don't count towards the coverage numbers.

## Running the browser suite

Install Chromium once with `cd frontend && npx playwright install chromium`, then run `npm run test:browser --prefix frontend` from the repository root. No Jira login is needed. The suite starts its own Vite harness on `127.0.0.1:5174`, so keep that port free, or set `PLAYWRIGHT_PORT` to use another (results then go to `frontend/.cache/playwright-<port>/`, so two suites can run side by side). Traces and results go to the ignored `frontend/.cache/playwright/` folder; open a failed test's trace with `npx playwright show-trace <path>`.

Run Chromium on the host. The Docker development image doesn't include browsers or their Linux system libraries, so the browser suite can't run inside it. Unit tests, lint, typecheck and build do run in Docker.

## Manual system tests

These cover what no local test can: real Jira data and permissions, Forge SQL, Realtime between two users, and the deployed bundle. Each Area links the expected behaviour in [WORKBOOK_BEHAVIOUR.md](../WORKBOOK_BEHAVIOUR.md).

**Setup:**
- Use `andy-dev` or `production`, on `one-atlas-qjml.atlassian.net`, project `MSD`.
- Open two browsers signed in as two users, A and B. B can't see some of the project's issues.
- Stop the Forge tunnel, so the deployed bundle is what's tested ([FRONTEND.md § 5.1](../FRONTEND.md#51-production-build-verification)).

After a run, update **Last run** with the environment, date and Pass, Fail or Not run. A failure gets a Jira ticket number.

| ID | Area | Steps | Expected | Last run |
|---|---|---|---|---|
| M1 | [Open the tab](../WORKBOOK_BEHAVIOUR.md#41-opening-and-reloading-the-workbook) | Open the project's Spreadsheets tab | The creation chooser, or the saved sheets | Not run |
| M2 | [Save and reload](../WORKBOOK_BEHAVIOUR.md#42-editing-and-saving-cells) | On a Blank Grid, type a value, bold it and add `=A1*2`, then reload the page | All three are back and the status says saved | Not run |
| M3 | [JQL count](../WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | Insert Count of work items for `status = Done` | Matches Jira issue search for `project = MSD AND status = Done` | Not run |
| M4 | [Permissions](../WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | B opens M3's sheet and presses Refresh | B's count leaves out the issues B can't see | Not run |
| M5 | [Bad JQL](../WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) (sad) | Insert a count for `status = Nope` | Jira's error message shows and the cell keeps its old value | Not run |
| M6 | [Story points and time](../WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | Insert Story points, then Time taken, for one query | Each matches the Jira totals for that query | Not run |
| M7 | [Manual refresh](../WORKBOOK_BEHAVIOUR.md#13-refresh) | Move an issue to Done in Jira, then press Refresh | M3's count goes up by one; typed cells don't change | Not run |
| M8 | [Background refresh](../WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | Move an issue in Jira and wait, without pressing Refresh | The open sheet's count updates on its own | Not run |
| M9 | [Live edits](../WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | A types in a cell | B sees it without reloading | `andy-dev`, Pass (date not recorded) |
| M10 | [Tab changes](../WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | A creates, renames, then deletes a tab | B's tab bar follows each change | Not run |
| M11 | [Same-cell conflict](../WORKBOOK_BEHAVIOUR.md#42-editing-and-saving-cells) (sad) | A and B edit the same cell at the same time | One edit wins; the other user sees the winning value | Not run |
| M12 | [Missed changes](../WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | B turns off the network, A edits, B turns it back on | B catches up without reloading | Not run |
| M13 | [From Jira](../WORKBOOK_BEHAVIOUR.md#232-from-jira-worksheet) | Set a Basic filter, add a custom column with a formula, then change an issue's rank in Jira and refresh | Rows follow Jira; the custom value and formula stay with their issue | Not run |
| M14 | [Sprint Capacity](../WORKBOOK_BEHAVIOUR.md#242-sprint-capacity-planning-worksheet) | Pick a sprint, enter Available (hrs), add a custom column with `=B2*2` | Allocated matches the Original Estimates; Remaining, Utilisation and the formula are right | Not run |
| M15 | [Import](../WORKBOOK_BEHAVIOUR.md#252-imported-worksheet) and [export](../WORKBOOK_BEHAVIOUR.md#12-export) | Import a `.csv`, edit it, then export it as CSV and as PDF | The import is editable; both files open with the sheet's data | Not run |
| M16 | [Themes](../WORKBOOK_BEHAVIOUR.md#11-shared-header) | Switch Jira between light and dark | Grid, toolbar and popups are readable in both | Not run |
| M17 | [First use](../WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) (sad) | A user who hasn't allowed the app's access runs a query | Forge's access prompt shows, not an error | Not run |
