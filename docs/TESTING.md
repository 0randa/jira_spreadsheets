# Testing

This guide explains **how to run the tests**, **what they verify**, and **what still needs to be checked in Jira**. It is intended for tutors assessing software quality and for developers verifying changes.

**Start here:** If you have already completed one of the [setup guides](../README.md#getting-started), you can run automated code validation without a Forge account, a Jira site, or a running tunnel. To verify actual Jira integration and persistence, use an installed Forge app and follow [Manual testing](#6-manual-testing-in-jira).

## 1. Testing approach

We use several layers because passing unit tests does not prove that the application works when embedded in Jira.

| Layer | Tools | Location | What it checks | Requires Jira? |
|---|---|---|---|---|
| Backend unit and integration | Vitest, mocks and in-memory fakes | `test/` | Business logic, resolver validation, project scoping, SQL calls, retries, concurrency and failures | No |
| Frontend unit and component | Vitest, React test utilities and mocked Forge Bridge | `frontend/test/` | Worksheet state, save queues, formulas, CSV handling, component interactions and stale responses | No |
| Browser regression | Playwright + Chromium | `frontend/browser-tests/` | Real React and Handsontable interactions, editing, keyboard behaviour and dialogs | No |
| Manual system testing | Browser + installed Forge app in Jira | Jira Cloud | Real Jira APIs and permissions, Forge SQL, Realtime, deployed assets and themes | **Yes** |

The local automated suites deliberately replace external Atlassian services with controlled responses. Only the manual Jira checks exercise those services end to end.

## 2. Run automated checks

Run commands from the **repository root**, where `package.json`, `compose.yaml` and `manifest.yml` are located. First obtain the project and install dependencies using your chosen [setup guide](../README.md#getting-started).

### With Docker

Docker provides Node.js and the project dependencies. **Forge credentials are not required** for these commands:

```bash
# First time only (or after dependency changes):
docker compose build
docker compose run --rm dev npm run install:all

# Full credential-free validation:
docker compose run --rm dev npm run validate
```

**Expected:** Lint, TypeScript checks, backend/frontend unit tests and the frontend build all complete successfully. This **does not start Jira, deploy an app or launch the browser suite**.

If the project has already been installed in Docker, run only the last command. If the dependency or lockfiles change, reinstall dependencies as explained in the setup guide.

### Without Docker

After installing the project's required Node.js version and dependencies:

```bash
npm run install:all             # First time or after dependency changes
npm run validate
```

**Expected:** The same code checks and build complete successfully. No Forge login or tunnel is needed.

### Individual commands

| Command (repository root) | Purpose | Forge credentials? |
|---|---|---|
| `npm run test:backend` | Run backend Vitest tests | No |
| `npm run test:frontend` | Run frontend Vitest tests | No |
| `npm test` | Run both unit/integration layers | No |
| `npm run test:coverage` | Run unit tests with coverage reporting | No |
| `npm run validate` | Run lint, TypeScript checks, unit tests and build | No |
| `npm run validate:forge` | Run `validate`, then `forge lint` | **Yes, with Forge CLI access to the app** |
| `npm run validate:browser` | Run `validate`, then Playwright browser tests | No, but requires host Chromium |

To run a command in Docker without an active development container, replace `npm run ...` with `docker compose run --rm dev npm run ...`. **Exception:** Playwright browser tests are run on the host; see the next section.

If a command fails, treat validation as failed. Do not interpret a successful build as evidence that Jira integration is working.

## 3. Browser regression tests

The Playwright suite runs real React, Handsontable and formula-engine code in a local browser. It replaces the Forge Bridge with a test implementation that returns controlled responses. **It does not require a Jira account and does not test the deployed Forge application.**

The suite covers interactions that are difficult to test reliably with component/unit tests alone, including grid editing, clipboard actions, formulas, keyboard focus, dialogs, tab operations and delayed responses.

**Run on the host, not inside the project Docker image.** The development image does not include Chromium or its required operating-system libraries. Install **Node.js 24** on the host first. Docker's dependency volumes are separate from host `node_modules`; completing Docker setup does not install the host packages.

Run from the repository root:

```bash
# First-time host setup (or after dependency changes):
node --version
npm run install:all

# Install the Chromium version required by this project:
npx --prefix frontend playwright install chromium

# Run the browser suite:
npm run test:browser --prefix frontend
```

On Linux, install Chromium's required system libraries with `npx --prefix frontend playwright install --with-deps chromium` in place of the browser-install command above. This may require administrator privileges.

**Expected result:** Playwright starts the local test harness and reports the browser test results. For the combined code and browser checks, run `npm run validate:browser` after host setup. Forge credentials are not required.

- The suite starts its own local Vite test harness on `127.0.0.1:5174`; leave that port available. `PLAYWRIGHT_PORT` can select a different port if necessary.
- Browser results and failure traces are written under `frontend/.cache/playwright/` (or `frontend/.cache/playwright-<port>/` when using a custom port).
- To inspect a failure, run `npx playwright show-trace <path-to-trace.zip>` from `frontend/`, using the trace path produced by the failed test.
- The optional production-mode harness can be run with `PLAYWRIGHT_PRODUCTION=true npm run test:browser --prefix frontend` on macOS/Linux. It tests a built **browser harness with mocked Forge responses**, **not** the exact uploaded `frontend/dist` application. The final deployed-build check still requires Jira.

## 4. What is mocked, and what is real?

### Backend

- Mock `@forge/sql` and `@forge/api` to examine generated SQL, bound parameters, Jira requests and error handling without contacting Atlassian.
- Inject in-memory fake repositories and clients into services to test business rules independently of Forge.
- Exercise both success and failure cases: invalid payloads, missing data, Jira errors, incomplete results, retries and stale writes.

### Frontend

- Unit and component tests mock calls to Forge Bridge so responses can be delayed, rejected or returned out of order.
- API wrapper tests verify resolver names, payloads, responses and error propagation.
- Browser tests use actual UI components, Handsontable and the formula engine. The **Forge Bridge and its external responses** are the controlled boundary.

**Not covered by local mocks:** actual Jira permissions and API behaviour, Forge SQL persistence/migrations, Forge Realtime delivery, hosted consent flows, and the precise assets rendered after a real deployment. Test those in Jira.

## 5. Coverage and CI

Generate the unit-test coverage report from the repository root:

```bash
npm run test:coverage
```

For Docker, use `docker compose run --rm dev npm run test:coverage` after dependency installation.

- The script prints a coverage summary and writes an HTML report at `coverage/index.html`.
- Coverage includes backend, frontend and shared source. Files not imported by unit tests are included in the reported scope.
- Playwright and manual Jira tests **do not contribute** to these V8 unit-coverage percentages. Low coverage in browser-bound components therefore needs to be considered alongside the browser tests, not by itself.
- Use the **generated report** for coverage percentages of the revision being assessed.

[`.gitlab-ci.yml`](../.gitlab-ci.yml) defines two jobs in the `validate` stage for merge requests and branch pushes:

| Job | Environment | Checks |
|---|---|---|
| `validate` | `node:24-alpine` | Installs root/frontend dependencies and runs `npm run validate` |
| `browser` | `node:24-bookworm` | Installs frontend dependencies and Chromium with system libraries, then runs the Playwright suite |

The jobs share a stage and can run in parallel. Branch-push pipelines are suppressed when an open merge request already provides a pipeline. Failed browser-test artifacts are retained for one week. Check the pipeline for the submitted commit in GitLab for its actual result; merge approval rules are configured separately in GitLab. Deployment is manual and follows [DEPLOYMENT.md](DEPLOYMENT.md).

## 6. Manual testing in Jira

Manual tests are necessary to verify the hosted services and the actual deployed application. They are **not replaced** by successful Vitest or Playwright runs.

### Before testing

1. Follow the README's hosted-access path or one of the four setup guides to access an **installed Forge app** in Jira. For final marking, use the team's `production` app or your own deployed independent app.
2. **Stop any Forge tunnel** so Jira serves the version deployed to the environment. For Docker, stop the running development container; without Docker, stop the tunnel and Vite processes.
3. Use a Jira project with accessible issues in different statuses. For Story Points or Time Spent checks, prepare issues with known values. For Sprint Capacity, use a Scrum board with an actual sprint and issues with Original Estimates.
4. For collaboration tests, use two different browser sessions with **two accounts that can both access the same project and see the same test issues**. The MVP assumes equivalent issue visibility between collaborators. Testing different issue-level visibility between collaborators is outside that model; see [BACKEND.md](reference/BACKEND.md).
5. After each save, wait for the app's saved/finished indication. **Reload the browser page** to verify persistence. The **Refresh Jira data** action updates Jira-derived values; it does not test whether manual edits were saved.

### Core smoke tests

A tester assessing the delivered application should at least complete M1, M2, M3, M7, M13, M14 and M15 below, provided the required Jira issues and sprint exist. M16 also checks the app's appearance in both Jira themes. The remaining tests exercise failures, collaboration and additional edge cases.

### End-to-end checklist

| ID | Check | Steps | Expected result |
|---|---|---|---|
| M1 | Open workbook | Open **Spreadsheets** in a Jira project | Existing tabs load, or the creation chooser appears when no sheets exist |
| M2 | Save, formula and reload | Create a Blank Grid; type `7` in A1, `=A1*2` in B1, format A1 as bold; wait for save and reload the **page** | A1, the formatting and the formula persist; B1 evaluates to `14` |
| M3 | Jira issue count | Insert a **Count of work items** metric filtered to `status = Done` | Result is consistent with Jira search for the **current project**. The backend uses Jira's approximate-count API, so compare against a small known test set and note any discrepancy rather than assuming the API promises an exact count |
| M4 | Project isolation | In a second accessible Jira project, run a count query that would match issues in the first project if it were not scoped | The result includes only issues from the **currently open project** |
| M5 | Invalid JQL | In a Jira query editor, submit deliberately incomplete raw JQL, such as `status =` | An error is shown; previously saved worksheet data is not overwritten |
| M6 | Other Jira metrics | Run **Story points** and **Time taken** queries against test issues with known values | Results match Jira data; time spent is presented in hours |
| M7 | Manual Jira refresh | Change a matching issue's status in Jira, then choose **Refresh Jira data** in the worksheet | Jira-derived results update; unrelated manual values remain unchanged |
| M8 | Background synchronisation | Change a matching Jira issue and leave a connected worksheet open without manually refreshing | After asynchronous processing, supported Jira-derived results update; manual cells remain intact |
| M9 | Live editing | Open the same Blank Grid as users A and B; A edits and saves a cell | B receives the persisted change without manually reloading |
| M10 | Live tab changes | A creates, renames and deletes a worksheet tab | B's tab list reflects the saved changes |
| M11 | Same-cell conflict | A and B edit the same cell nearly simultaneously, then allow saves and reload both pages | The persisted value converges; the current model is last-write-wins, with no cell lock |
| M12 | Reconnection | B disconnects from the network; A saves a different cell; B reconnects | B catches up with the saved state rather than silently keeping an outdated view |
| M13 | From Jira | Create a From Jira sheet, add a custom column and value, then update a matching issue in Jira and refresh **without replacing the saved sheet filter** | Jira-owned fields are read-only; the issue updates, and custom values remain attached to their original issue even if rows reorder |
| M14 | Sprint Capacity | Create a sheet for a Scrum sprint; enter Available Hours; compare with issues' Original Estimates | Allocated Hours uses Original Estimates; Remaining and Utilisation calculate correctly; manual input survives refresh |
| M15 | CSV import/export | Import a `.csv`, edit the new sheet, export it as CSV and PDF | Imported values are editable; downloaded files contain the selected sheet's supported data |
| M16 | Jira themes | Inspect the grid, toolbar, dialogs and text in Jira light and dark themes | Controls and content remain readable and usable |
| M17 | Forge consent, if required | Use an account that has not yet granted relevant Jira access and run a query requiring permission | Forge displays its consent flow **if required**; document any failure instead of assuming every account receives a prompt |
| M18 | Switch tabs during a save | Edit a cell, immediately switch to another worksheet, then return after the first save finishes | The edit belongs to its original worksheet and is still present after reloading |

**Record results outside this living guide:** For each run, note the date, Forge environment, Jira project, test ID, Pass/Fail/Not run, and any related defect or screenshots in the Project Report or the team's test evidence. Do not treat this checklist as proof that a test has already passed.

## 7. Interpreting failures

- **Automated validation fails:** Inspect the failing command and test output. Do not proceed as if the build passed.
- **Browser suite fails:** Inspect the Playwright trace; check that Chromium is installed and port `5174` is free.
- **Local tests pass but Jira fails:** Check the correct Jira project, Forge environment, app installation, permissions, migration or backend logs, and whether a tunnel is still active.
- **Values disappear after reload:** Confirm saving completed and inspect Forge persistence errors. The Jira-data Refresh button is not a substitute for a reload.
- **Live updates fail:** Confirm both sessions are using the same deployed app and project, then investigate Realtime and backend refresh behaviour.

For expected user-facing behaviour, see [WORKBOOK_BEHAVIOUR.md](reference/WORKBOOK_BEHAVIOUR.md). For implementation details, see [FRONTEND.md](reference/FRONTEND.md) or [BACKEND.md](reference/BACKEND.md). For publishing changes, use [DEPLOYMENT.md](DEPLOYMENT.md).
