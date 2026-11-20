# Jira Project Spreadsheets

A Jira Forge app that adds a spreadsheet interface inside a Jira project.

- Frontend: React + TypeScript + Vite + Handsontable
- Backend: Forge + TypeScript
- Persistence: Forge SQL
- Jira integration: Forge resolvers + Jira APIs

> `npm run validate`, `npm run validate:forge`, and Docker development support are implemented. Use Section 4 for host tools or Section 5 for Docker. CI/CD deployment remains unimplemented. GitLab pipeline execution and merge enforcement still need verification on the server; Docker verification status is recorded in Section 5.

## Table of Contents

1. [Repository Structure](#1-repository-structure)
2. [First-Time Setup](#2-first-time-setup)
3. [Forge Workflow](#3-forge-workflow)
4. [Current Development Workflow](#4-current-development-workflow)
5. [Docker Development Workflow](#5-docker-development-workflow)
6. [Production / Client Demo Release](#6-production--client-demo-release)
7. [CI/CD](#7-cicd)
8. [Tutor / Marker](#8-tutor--marker)
9. [Contributors](#9-contributors)
10. [License](#10-license)

# 1. Repository Structure

```text
repo/
├── frontend/                     # React + TypeScript + Vite frontend
│   ├── src/
│   │   ├── app/                  # App composition
│   │   ├── api/                  # Typed Forge Bridge calls
│   │   ├── features/             # Spreadsheet features
│   │   ├── styles/               # Global styles
│   │   └── main.tsx              # React entry point
│   ├── test/                     # Frontend tests
│   └── package.json
│
├── src/                          # Forge backend
│   ├── index.ts                  # Resolver registration
│   ├── resolvers/                # Functions called by frontend invoke()
│   ├── services/                 # Business logic
│   ├── repositories/             # Forge SQL access
│   ├── clients/                  # Jira API access
│   └── utils/                    # Shared backend helpers
│
├── shared/
│   └── api.ts                    # Shared frontend/backend request + response types
│
├── test/                         # Backend tests
├── manifest.yml                  # Forge configuration
├── package.json                  # Root scripts + backend dependencies
├── package-lock.json
├── .nvmrc                        # Node 24
├── .gitlab-ci.yml                # GitLab CI
├── FRONTEND.md                   # Frontend architecture
├── BACKEND.md                    # Backend architecture
└── README.md
```

- Important
  - do not rename the root `src/` directory
  - `frontend/` = frontend
  - `src/` = Forge backend
  - `shared/api.ts` = shared frontend/backend API contract
  - run Forge commands from the repository root where `manifest.yml` is located
  - use [FRONTEND.md](FRONTEND.md) and [BACKEND.md](BACKEND.md) for detailed architecture

- Backend flow
  - React component → frontend API/service → `invoke("resolverName")`
  - `resolvers/` → receive request + project context
  - `services/` → business logic
  - `repositories/` → Forge SQL
  - `clients/` → Jira REST API

## Frontend Engineering Standards

See [FRONTEND.md](FRONTEND.md) for frontend engineering guidance, current implementation, provisional areas and planned behaviour.

Use public Atlassian Design System guidance for UI development:

- [Components and their usage guidance](https://atlassian.design/components/)
- [Design tokens in code](https://atlassian.design/foundations/tokens/use-tokens-in-code)
- [Typography](https://atlassian.design/foundations/typography/applying-typography/)
- [Accessibility](https://atlassian.design/foundations/accessibility)

# 2. First-Time Setup

Use this once when setting up the project without Docker.

1. Clone the repository
   - `git clone <repository-url>`
   - `cd <repository-name>`
   - `git switch main`
   - `git pull`

2. Use the project Node version
   - install `nvm` if needed: https://github.com/nvm-sh/nvm
   - `nvm install`
   - `nvm use`
   - check:
     - `node --version`
     - `npm --version`
   - expected Node major version: `24`

3. Install Forge CLI
   - `npm install -g @forge/cli@latest`
   - check:
     - `forge --version`

4. Install dependencies
   - from repository root:
     - `npm run install:all`
   - this installs:
     - root/backend dependencies
     - `frontend/` dependencies

5. Log in to Forge
   - `forge login`
   - `forge whoami`

6. Confirm your personal Forge development environment
   - `forge environments list`
   - `forge settings list`
   - each teammate uses a different development environment:
     - Jason → `development`
     - Andy → `andy-dev`
     - other teammates → `<name>-dev`
   - if `default-environment` is unset:
     - build first: `npm run build:frontend`
     - run `forge deploy`
     - when Forge asks for an environment name, use `<name>-dev`
     - verify with `forge settings list`
   - optional manual setting:
     - `forge settings set default-environment <your-dev-environment>`

7. One-time Jira installation for your development environment
   - build + deploy first:
     - `npm run build:frontend`
     - `forge lint`
     - `forge deploy`
   - if you are a site admin:
     - `forge install --site one-atlas-qjml.atlassian.net --product Jira`
   - if you are not a site admin:
     - ask Jason/site admin to run:
       - `forge install --site one-atlas-qjml.atlassian.net --product Jira -e <your-dev-environment>`
   - normal future deployments do not require another install

# 3. Forge Workflow

## Terminology

- ONE Forge app
  - App ID: `<your-app-id>` — read the UUID from `app.id` in `manifest.yml`.

- JIRA SITE = where the app runs
  - shared site: `https://one-atlas-qjml.atlassian.net`

- FORGE ENVIRONMENT = which deployed version of the app
  - `development` = Jason's development version
  - `<name>-dev` = each teammate's development version
  - `production` = integrated team/client/tutor version
  - `staging` = unused

- `forge tunnel`
  - runs local code through Jira
  - only the developer running the tunnel sees those local changes

- `forge deploy`
  - uploads current code to the developer's default Forge environment
  - use this when teammates need to remotely test the deployed development version

- `forge install`
  - connects a deployed Forge environment to a Jira site
  - normally only required once per environment/site

- installation ID
  - `<your-installation-id>` — find it with `forge install list` (Docker: `docker compose run --rm --no-deps dev forge install list`).
  - Match the intended environment and Jira site. Installation IDs are different from the app/environment IDs used in project-page URLs. Keep actual installation IDs out of this public guide.

- `forge install --upgrade`
  - upgrades an existing installation when scopes/permissions require it

- project page URL
  - `https://.../jira/{projectType}/projects/{projectKey}/apps/{appId}/{envId}`

- production environment
  - env ID: `<your-environment-id>` — find the production environment ID with `forge environments list`.
  - URL: `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/<your-app-id>/<your-environment-id>`

## Existing Project Setup

- Jason already completed:
  - `forge create`
  - `forge site provision`
  - initial `forge deploy`
  - initial `forge install --demo-site`
  - teammate Jira access through `admin.atlassian.com`
  - teammate Forge contributor access through `developer.atlassian.com`
  - production deployment + installation

- teammates do NOT run:
  - `forge create`
  - `forge register`
  - `forge site provision`

# 4. Current Development Workflow

Use this full workflow when developing with host tools. Section 5 provides the Docker equivalent.

- `main` branch
  - `git switch main`
  - **IMPORTANT:** `git pull`
  - create a new branch:
    - `git switch -c <type>/<ticket>-<short-description>`
  - examples:
    - `feature/PROJ-12-jql-builder`
    - `fix/PROJ-18-grid-editing`
    - `docs/team-workflow`
    - `chore/setup-docker`
  - keep each branch focused on one Jira ticket or one closely related task

- `<new-branch>`: start development
  - terminal 1 from repository root:
    - `npm run dev --prefix frontend`
  - terminal 2 from repository root:
    - `forge tunnel`
  - open your personal Forge environment's `Spreadsheets` page on `one-atlas-qjml`
  - make changes:
    - frontend → `frontend/`
    - backend → `src/`
  - test changes in Jira
  - frontend changes should hot reload
  - refresh Jira if hot reload does not update
  - no `npm run build` / `forge deploy` after every edit while tunnelling

- `<new-branch>`: validate before commit
  - from repository root:
    - `npm run lint`
    - `npm run typecheck:backend`
    - `npm test`
    - `npm run build`
    - `forge lint`
  - fix every failure before continuing

- `<new-branch>`: review + commit
  - `git status`
  - `git diff`
  - `git add .`
  - `git status`
  - `git commit -m "<type>: <short description>"`
  - commit types:
    - `feat:` new functionality
    - `fix:` bug fix
    - `chore:` setup/config/dependencies
    - `docs:` documentation
    - `refactor:` restructuring without behaviour change
    - `test:` tests

- `<new-branch>`: bring in latest `main` before push
  - stay on `<new-branch>`
  - `git pull --no-rebase origin main`
  - if there are conflicts:
    - `git status`
    - resolve each conflicted file
    - `git add <resolved-files>`
    - `git commit`
  - rerun validation:
    - `npm run lint`
    - `npm run typecheck:backend`
    - `npm test`
    - `npm run build`
    - `forge lint`
  - deploy the final branch version to your personal Forge environment:
    - `forge deploy`
  - stop your Forge tunnel before checking the deployed snapshot; otherwise your own Jira requests still use local code
  - open your personal Forge environment in Jira
  - retest the feature in Jira
  - fix any problem before pushing

- `<new-branch>`: push
  - first push:
    - `git push -u origin <new-branch>`
  - later pushes:
    - `git push`

- GitLab: open Merge Request
  - open MR: `<new-branch>` → `main`
  - reference the relevant Jira ticket
  - paired teammate completes 2 reviews:
    - review 1, Jira:
      - reviewer opens the developer's already-deployed environment URL
      - reviewer tests the feature in Jira
    - review 2, code:
      - reviewer checks code in GitLab
      - developer resolves review comments if needed
      - if code changes after review:
        - rerun validation
        - `forge deploy`
        - stop your Forge tunnel, then retest the deployed snapshot in Jira
        - push again
        - repeat review if needed
  - merge only after:
    - CI passes
    - Jira review passes
    - code review passes
  - enable **Delete source branch**
  - update Jira ticket after merge

- `main` after merge
  - `git switch main`
  - `git pull`
  - `git fetch --prune`
  - delete merged local branch:
    - `git branch -d <old-branch>`
  - if `-d` refuses but the GitLab MR is definitely merged and you intentionally want to remove the local branch:
    - `git branch -D <old-branch>`
  - create the next branch only when starting the next task:
    - `git switch -c <next-branch>`

- switching to another existing branch while work is in progress
  - first either:
    - commit current work, or
    - deliberately stash it
  - stop any running Vite / Forge tunnel terminals
  - `git switch <other-branch>`
  - if that branch has a remote tracking branch:
    - `git pull --ff-only`
  - if you need latest `main` inside that branch:
    - `git pull --no-rebase origin main`
  - reinstall dependencies if its lockfiles changed
  - restart:
    - `npm run dev --prefix frontend`
    - `forge tunnel`

- end of day
  - commit + push work that should be shared
  - stop `npm run dev`
  - stop `forge tunnel`

- resume work later on the same branch
  - `git switch <your-branch>`
  - `git pull --ff-only` if the remote branch changed
  - start:
    - `npm run dev --prefix frontend`
    - `forge tunnel`

- if Forge scopes/permissions changed
  - deploy may request major-version approval
  - review the requested scope change
  - if Forge explicitly requires `MAJOR_VERSION_RULE`:
    - `forge deploy --approve MAJOR_VERSION_RULE`
  - if the Jira installation becomes outdated:
    - site admin runs `forge install --upgrade`
  - normal code-only changes do not require installation upgrade

- rule
  - do not work directly on `main`
  - do not copy another pair's unfinished files manually
  - integrate through committed branches and Merge Requests

## Testing

We test in three layers. The fast unit tests run on every merge request; the browser suite and a manual check in Jira cover what unit tests can't.

| Layer | Tool | Where | What it covers | Command |
|---|---|---|---|---|
| Backend unit and integration | Vitest | `test/` (clients, consumers, repositories, resolvers, services, triggers) | Payload validation, project scoping, JQL building, SQL statements and bound parameters, Jira response parsing, retries, stale-write and concurrency rules, error handling | `npm run test:backend` |
| Frontend unit and component | Vitest + `react-test-renderer` | `frontend/test/` | Pure logic (cell state, save queues, formulas, CSV import/export, capacity maths), workbook state and late-response guards, and component behaviour such as dialogs, tabs, toolbar and header | `npm run test:frontend` |
| Browser regression | Playwright (Chromium) | `frontend/browser-tests/` | Real Handsontable editing, paste, undo/redo with formulas, focus and keyboard use, popups under StrictMode, rename/delete flows, late query results not overwriting newer edits | `npm run test:browser --prefix frontend` |
| Manual | Jira (`andy-dev` etc.) | — | Real Jira data and permissions, Forge SQL, Realtime, light/dark themes, the deployed bundle | See [Manual system tests](#manual-system-tests) |

`npm test` runs both unit layers, and `npm run validate` adds lint, typecheck and build. Before opening a merge request, run `npm run validate:browser` on the host: it runs `npm run validate` and then the browser suite, so the suite doesn't go stale. CI runs `npm run validate` and, in a separate `node:24-bookworm` job, the browser suite (Section 7).

### What's mocked, and why

- **Backend.** `@forge/sql` and `@forge/api` are replaced with `vi.mock`, so tests check the SQL and the Jira requests we send and feed back both good and bad responses (Jira errors, malformed or missing fields) without a Jira site. Services are plain TypeScript and get small in-memory fake repositories (e.g. `test/services/sheet.test.ts`, `test/helpers/`), so business rules are tested without SQL at all.
- **Frontend unit tests.** The thin Forge Bridge wrappers in `frontend/src/api/` are mocked, so state logic sees controlled, sometimes deliberately late or failing, responses. The wrappers themselves are tested against a mocked `invoke` (`frontend/test/api.test.ts`): right resolver and payload, good and malformed replies, and failures passed through. Some Atlaskit components are swapped for plain elements where `react-test-renderer` can't render them (e.g. portals).
- **Browser suite.** Only the outside world is fake: `@forge/bridge` is aliased to `frontend/browser-tests/forge.ts`, and `fixtures.ts` answers each resolver call in Playwright. All React, Handsontable and HyperFormula code is real and runs in StrictMode.
- **Not mocked anywhere locally:** real Jira, Forge SQL and Realtime. Those are checked manually in a development environment before merging.

### Coverage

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

### Running the browser suite

Install Chromium once with `cd frontend && npx playwright install chromium`, then run `npm run test:browser --prefix frontend` from the repository root. No Jira login is needed. The suite starts its own Vite harness on `127.0.0.1:5174`, so keep that port free, or set `PLAYWRIGHT_PORT` to use another (results then go to `frontend/.cache/playwright-<port>/`, so two suites can run side by side). Traces and results go to the ignored `frontend/.cache/playwright/` folder; open a failed test's trace with `npx playwright show-trace <path>`.

Run Chromium on the host. The Docker development image doesn't include browsers or their Linux system libraries, so the browser suite can't run inside it. Unit tests, lint, typecheck and build do run in Docker.

### Manual system tests

These cover what no local test can: real Jira data and permissions, Forge SQL, Realtime between two users, and the deployed bundle. Each Area links the expected behaviour in [WORKBOOK_BEHAVIOUR.md](WORKBOOK_BEHAVIOUR.md).

**Setup:**
- Use `andy-dev` or `production`, on `one-atlas-qjml.atlassian.net`, project `MSD`.
- Open two browsers signed in as two users, A and B. B can't see some of the project's issues.
- Stop the Forge tunnel, so the deployed bundle is what's tested ([FRONTEND.md § 5.1](FRONTEND.md#51-production-build-verification)).

After a run, update **Last run** with the environment, date and Pass, Fail or Not run. A failure gets a Jira ticket number.

| ID | Area | Steps | Expected | Last run |
|---|---|---|---|---|
| M1 | [Open the tab](WORKBOOK_BEHAVIOUR.md#41-opening-and-reloading-the-workbook) | Open the project's Spreadsheets tab | The creation chooser, or the saved sheets | Not run |
| M2 | [Save and reload](WORKBOOK_BEHAVIOUR.md#42-editing-and-saving-cells) | On a Blank Grid, type a value, bold it and add `=A1*2`, then reload the page | All three are back and the status says saved | Not run |
| M3 | [JQL count](WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | Insert Count of work items for `status = Done` | Matches Jira issue search for `project = MSD AND status = Done` | Not run |
| M4 | [Permissions](WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | B opens M3's sheet and presses Refresh | B's count leaves out the issues B can't see | Not run |
| M5 | [Bad JQL](WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) (sad) | Insert a count for `status = Nope` | Jira's error message shows and the cell keeps its old value | Not run |
| M6 | [Story points and time](WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) | Insert Story points, then Time taken, for one query | Each matches the Jira totals for that query | Not run |
| M7 | [Manual refresh](WORKBOOK_BEHAVIOUR.md#13-refresh) | Move an issue to Done in Jira, then press Refresh | M3's count goes up by one; typed cells don't change | Not run |
| M8 | [Background refresh](WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | Move an issue in Jira and wait, without pressing Refresh | The open sheet's count updates on its own | Not run |
| M9 | [Live edits](WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | A types in a cell | B sees it without reloading | `andy-dev`, Pass (date not recorded) |
| M10 | [Tab changes](WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | A creates, renames, then deletes a tab | B's tab bar follows each change | Not run |
| M11 | [Same-cell conflict](WORKBOOK_BEHAVIOUR.md#42-editing-and-saving-cells) (sad) | A and B edit the same cell at the same time | One edit wins; the other user sees the winning value | Not run |
| M12 | [Missed changes](WORKBOOK_BEHAVIOUR.md#14-synchronisation-and-change-notifications) | B turns off the network, A edits, B turns it back on | B catches up without reloading | Not run |
| M13 | [From Jira](WORKBOOK_BEHAVIOUR.md#232-from-jira-worksheet) | Set a Basic filter, add a custom column with a formula, then change an issue's rank in Jira and refresh | Rows follow Jira; the custom value and formula stay with their issue | Not run |
| M14 | [Sprint Capacity](WORKBOOK_BEHAVIOUR.md#242-sprint-capacity-planning-worksheet) | Pick a sprint, enter Available (hrs), add a custom column with `=B2*2` | Allocated matches the Original Estimates; Remaining, Utilisation and the formula are right | Not run |
| M15 | [Import](WORKBOOK_BEHAVIOUR.md#252-imported-worksheet) and [export](WORKBOOK_BEHAVIOUR.md#12-export) | Import a `.csv`, edit it, then export it as CSV and as PDF | The import is editable; both files open with the sheet's data | Not run |
| M16 | [Themes](WORKBOOK_BEHAVIOUR.md#11-shared-header) | Switch Jira between light and dark | Grid, toolbar and popups are readable in both | Not run |
| M17 | [First use](WORKBOOK_BEHAVIOUR.md#2221-jira-query-basic--raw-jql) (sad) | A user who hasn't allowed the app's access runs a query | Forge's access prompt shows, not an error | Not run |

# 5. Docker Development Workflow

> One `dev` container runs Node 24, npm, Forge CLI 14.2.0, Vite, and the Forge tunnel. Jira and Forge SQL remain hosted by Atlassian. Live Jira/tunnel verification requires your private credentials and an already-installed personal development environment.

`Dockerfile` uses `node:24-bookworm-slim` on your machine's native architecture. `compose.yaml` bind-mounts the current working tree and keeps Linux dependencies in separate named volumes for root and frontend `node_modules`. Host dependencies are not used inside the container. The container runs as a non-root user; its image contains no app source or credentials. Forge usage analytics are disabled in the container to avoid an interactive startup prompt.

The default command runs `docker/start-dev.mjs`, which checks dependencies/settings, waits up to 30 seconds for Vite, then starts the personal Forge tunnel. Both processes stream logs to Terminal 1. If either exits unexpectedly, development stops with a failure status. Ctrl+C or Compose shutdown stops both process groups. One-off commands override this default, so installing dependencies and running code checks do not start Vite or Forge.

Vite listens on `0.0.0.0` inside the container, with host access limited to `http://127.0.0.1:5173`. Forge CLI 14.2.0 serves the single `main` Custom UI resource on port `8000`, also published only on host loopback. Jira loads this Forge endpoint, which injects the iframe bridge and proxies Vite; publishing Vite alone leaves Jira unable to complete its iframe handshake. Keep port `8000` free for this service. The existing Vite configuration and application behaviour are unchanged. Ordinary source edits are visible through the bind mount. Docker can stay running during commits and pushes; stop it before switching branches or integrating substantial file changes.

If Jira stays on a grey loading bar with an iframe bridge handshake timeout, check `curl --fail http://localhost:8000/` from the host after the tunnel is ready. It should return the app HTML containing `global-bridge.js`. After changing Compose port mappings, use `docker compose up -d dev` to recreate the service; `docker compose restart` does not apply new mappings. This checks iframe delivery, not browser execution or spreadsheet functionality.

## One workbook in development and deployment

The app always uses the backend-connected workbook. There is no preview flag or separate in-memory workspace. Both the Docker tunnel and deployed app list saved worksheets, show the chooser when none exist, and persist creation, edits, rename and deletion for all four worksheet types (Blank Grid, Import CSV, From Jira and Sprint Capacity).

Stopping Docker stops the tunnel; Jira then uses the code last deployed to that Forge environment. `forge deploy` uploads `frontend/dist` as configured in `manifest.yml`; it does not run the Vite build. To publish the latest source to your personal `development` environment, run these commands from the repository root **when deployment is authorised**:

```bash
docker compose down
docker compose run --rm --no-deps dev npm run build:frontend
docker compose run --rm --no-deps dev forge lint
docker compose run --rm --no-deps dev forge deploy -e development
```

The one-off commands work with the long-running development service stopped. Refresh Jira after deployment. Use the same installed Forge environment to compare behaviour and saved data; separate installations have separate databases. Each environment still needs its database prerequisites from [BACKEND.md](BACKEND.md). This change does not deploy or prepare teammates' databases. Direct Vite access without Jira's Forge Bridge is not a standalone app.

## Docker First-Time Setup

Do this once, from `main`.

- prerequisites
  - install Git and Docker Desktop on macOS/Windows, or Docker Engine with the Compose plugin on Linux; start Docker before running container commands
  - no host Node, npm, or Forge CLI installation is required for this workflow
  - Windows: enable Docker Desktop's WSL2 integration, clone inside the WSL2 Linux filesystem (for example `~/projects`, not `/mnt/c`), and edit using a WSL-connected editor so file watching works
  - Linux/WSL2: run `id -u` and `id -g`, then set `DEV_UID` and `DEV_GID` in `.env` to those nonzero IDs before building; macOS Docker Desktop can keep the defaults
  - obtain Jira site access, Forge contributor/deployment access, and your personal development environment from the maintainer
  - dependencies require registry access; live Forge commands additionally need Atlassian/Cloudflare network access

- **Terminal 2 — host, repository root**
  - clone/update `main`:
    - `git clone <repository-url>`
    - `cd <repository-name>`
    - `git switch main`
    - `git pull`
  - create your private Docker/Forge environment file:
    - `cp .env.example .env`
    - set:
      - `FORGE_EMAIL=<your-atlassian-email>`
      - `FORGE_API_TOKEN=<your-private-token>`
      - `FORGE_ENVIRONMENT=<your-personal-dev-environment>`
    - examples:
      - Jason → `development`
      - Andy → `andy-dev`
      - others → `<name>-dev`
    - never commit `.env`
    - `FORGE_ENVIRONMENT` is the startup helper's tunnel target, not a Forge CLI default; use explicit `-e` targets for deployment and installation commands
    - use personal credentials through environment variables, not `forge login` or a copied host keychain inside Docker
    - `.env` is Git-ignored and excluded from image builds; never share its contents or a resolved Compose configuration containing tokens
  - build Docker:
    - `docker compose build`
  - install dependencies:
    - `docker compose run --rm dev npm run install:all`
    - after both installs succeed, this records the root and frontend dependency file hashes inside their dependency volumes; no Forge credentials are required
    - existing Docker users adopting the dependency check must rebuild the image once, then run this install command to initialise the records
  - verify Forge:
    - `docker compose run --rm dev forge whoami`
    - `docker compose run --rm dev forge environments list`
  - if your personal Forge environment has never been deployed:
    - `docker compose run --rm dev npm run build`
    - `docker compose run --rm dev forge lint`
    - `docker compose run --rm dev forge deploy -e <your-personal-dev-environment>`
  - if your personal environment is not installed on `one-atlas-qjml`:
    - site admin installs it once
  - when setup is complete:
    - remain on your setup revision; use updated `main` once these changes are merged
    - continue to the task workflow below

For credential-free setup and marking, omit `.env` entirely (or leave the Forge fields empty), then run `docker compose build`, `docker compose run --rm dev npm run install:all`, and `docker compose run --rm dev npm run validate`. Linux users with non-default IDs can set only `DEV_UID`/`DEV_GID`. All three Forge values are required only for default development startup; `production` and `staging` are rejected as tunnel targets. Startup never installs dependencies or deploys the app automatically.

## Docker End-to-End Task Workflow

Use two terminals so it is always obvious whether the development environment is running and so Vite / Forge tunnel logs stay visible while you work.

- **Terminal 1 — host, repository root**
  - purpose: keep the development environment running
  - run: `docker compose up`
  - `docker compose up` starts the Docker development service and, for this project, starts:
    - Vite frontend development server on port `5173`
    - Forge tunnel for your personal Forge development environment
  - this replaces manually running:
    - `npm run dev --prefix frontend`
    - `forge tunnel -e <your-personal-dev-environment>`
  - leave Terminal 1 open while developing so Vite / Forge tunnel logs stay visible
  - if Terminal 1 stops, the Docker development environment is no longer running
  - stop it when needed with `Ctrl+C`

- **Terminal 2 — host, repository root**
  - purpose: run commands while Terminal 1 keeps the app running
  - use it for:
    - Git commands
    - validation
    - `docker compose exec ...`
    - `forge deploy` through Docker
    - `docker compose down` when the workflow tells you to stop Docker

- **Editor**
  - edit project files normally

- **Browser**
  - open Jira and test the `Spreadsheets` page

Do not work directly on `main`.

- `main` branch
  - **Terminal 2**
    - `docker compose down`
    - `git switch main`
    - **IMPORTANT:** `git pull`
    - `git status`
    - create task branch:
      - `git switch -c <type>/<ticket>-<short-description>`

- `<new-branch>`: develop
  - **Terminal 1**
    - `docker compose up`
    - keep Terminal 1 open
  - **Editor**
    - make changes
  - **Browser**
    - open your personal Forge environment's `Spreadsheets` page
    - test changes in Jira
    - refresh only if hot reload does not update

- `<new-branch>`: validate + commit
  - **Terminal 2**
    - `docker compose exec dev npm run validate:forge`
    - fix every failure before continuing
    - `git status`
    - `git diff`
    - `git add .`
    - `git status`
    - `git commit -m "<type>: <short description>"`

- `<new-branch>`: bring in latest `main`
  - current work must already be committed
  - **Terminal 2**
    - `docker compose down`
    - stay on `<new-branch>`
    - `git pull --no-rebase origin main`
  - if conflicts occur:
    - **Editor**
      - resolve conflicted files
    - **Terminal 2**
      - `git add <resolved-files>`
      - `git commit`
  - if dependency/Docker files changed:
    - follow **Docker Special Cases** below
  - otherwise:
    - **Terminal 1**
      - `docker compose up`

- `<new-branch>`: forge deploy your environement for reviewer + final check before push on website
  - **Terminal 1: Docker running**
  - **Terminal 2**
    - Validate again
      - `docker compose exec dev npm run validate:forge`
    - Deploy your current branch
      - `docker compose exec dev forge deploy -e <your-personal-dev-environment>`
    - stop the tunnel before checking the deployed snapshot:
      - `docker compose down`
  - **Browser**
    - retest the deployed version in Jira
    - do not push if it is broken
    - while the tunnel runs, your own Jira requests use local code; reviewers without your tunnel see the deployed version

- `<new-branch>`: push
  - **Terminal 2**
    - first push:
      - `git push -u origin <new-branch>`
    - later pushes:
      - `git push`

- GitLab
  - open MR: `<new-branch>` → `main`
  - reference the Jira ticket
  - wait for CI
  - paired teammate completes 2 reviews:
    - Jira review:
      - reviewer opens your already-deployed personal environment
      - reviewer tests the feature
    - code review:
      - reviewer checks the MR diff
  - if changes are requested:
    - stay on `<new-branch>`
    - restart `docker compose up` in Terminal 1 before using `exec` commands
    - make changes
    - validate again
    - commit
    - if `main` changed, repeat the latest-`main` step
    - `docker compose exec dev forge deploy -e <your-personal-dev-environment>`
    - `docker compose down`
    - retest the deployed snapshot in Jira
    - `git push`
  - merge only after:
    - CI passes
    - Jira review passes
    - code review passes
  - enable **Delete source branch**
  - update the Jira ticket

- `main` branch after merge
  - **Terminal 2**
    - `docker compose down`
    - `git switch main`
    - `git pull`
    - `git fetch --prune`
    - delete old local branch:
      - `git branch -d <old-branch>`
    - create the next branch only when starting the next task

## Docker Special Cases

Use this section when something changes outside the normal edit → test → validate → commit workflow.

When a teammate changes either project's `package.json` or `package-lock.json` and you run `git pull`, your files update but Docker's installed packages remain in their persistent volumes. The next `docker compose up` compares all four files with the SHA-256 hashes recorded after the last successful `install:all`. If they differ, or either installation record is missing, startup stops before Vite and Forge and prints the recovery commands. Docker does not reinstall automatically. The same check applies after merges and branch switches; it does not monitor dependency changes while development is already running.

Dependency volumes and their records survive `docker compose down` and image rebuilds. Normal dependency changes require reinstalling, not rebuilding the image; `up --build` alone does not refresh packages. The root `install:all` helper still runs `npm ci` followed by `npm ci --prefix frontend`, then records both installations only if both succeed. Failed installs leave startup blocked. Direct `npm ci` commands do not create these records; use `install:all` for Docker recovery. Host development and CI use the same credential-free command.

The recovery steps below run from the repository root containing `compose.yaml`. The one-off `dev` container works in `/workspace` and shares both dependency volumes; `--rm` removes that container, not its dependencies. Do not add `-v` to `down`. If image inputs also changed, build first, reinstall second, then start. Set Linux UID/GID before the first build and volume creation; changing them later does not change ownership in existing volumes.

- you changed normal application code only
  - this means you changed files such as:
    - frontend React / TypeScript files under `frontend/src/`
    - frontend CSS
    - backend TypeScript files under `src/`
    - shared request/response types under `shared/`
    - tests
  - this means you did NOT change:
    - `package.json`
    - `package-lock.json`
    - `manifest.yml`
    - `.env`
    - `Dockerfile`
    - Docker Compose file
    - `.nvmrc`
  - no Docker rebuild or dependency reinstall is needed
  - **Terminal 1**
    - keep `docker compose up` running
  - **Browser**
    - test the change in Jira

- you changed `package.json` or `package-lock.json`
  - examples:
    - added or removed an npm package
    - changed a package version
    - changed an npm script
    - pulled/merged another branch that changed either file in the repository root or `frontend/`
  - Docker stops at startup if installed dependencies are outdated or unverified; no image rebuild is needed for these file changes
  - **Terminal 2 — host, repository root**
    - stop Docker:
      - `docker compose down`
    - reinstall root + frontend dependencies:
      - `docker compose run --rm dev npm run install:all`
    - continue only after installation succeeds; resolve any manifest/lockfile mismatch instead of bypassing the lockfile
  - **Terminal 1 — host, repository root**
    - restart development:
      - `docker compose up`

- you changed `manifest.yml`, but did NOT change Forge scopes/permissions
  - examples:
    - changed a Forge module
    - changed a resolver/function mapping
    - changed a resource path
    - changed tunnel configuration
    - changed runtime configuration
  - Forge needs the updated manifest before the installed app can use it
  - **Terminal 2**
    - while Docker is running:
      - `docker compose exec dev npm run build`
      - `docker compose exec dev forge lint`
      - `docker compose exec dev forge deploy -e <your-personal-dev-environment>`
    - restart the tunnel so it uses the deployed manifest:
      - `docker compose down`
  - **Terminal 1**
    - `docker compose up`
  - **Browser**
    - retest the affected Jira behaviour

- you changed Forge scopes or permissions in `manifest.yml`
  - examples:
    - added a scope under `permissions.scopes`
    - removed a scope
    - changed app permissions that require Jira/site approval
  - this can create a new Forge major version and make the Jira installation outdated
  - **Terminal 2**
    - `docker compose exec dev npm run build`
    - `docker compose exec dev forge lint`
    - try the deploy: `docker compose exec dev forge deploy -e <your-personal-dev-environment>`
    - if Forge explicitly requests `MAJOR_VERSION_RULE` approval:
      - read the requested scope changes first
      - if the change is intentional:
        - `docker compose exec dev forge deploy -e <your-personal-dev-environment> --approve MAJOR_VERSION_RULE`
    - if `forge install list` shows your personal environment as outdated:
      - ask the site admin to upgrade the installation for YOUR environment
      - do not upgrade another teammate's environment
    - restart the tunnel after the manifest deployment:
      - `docker compose down`
  - **Terminal 1**
    - `docker compose up`
  - **Browser**
    - retest the Jira feature that required the new permission

- you changed `.env`
  - examples:
    - changed `FORGE_EMAIL`
    - changed `FORGE_API_TOKEN`
    - changed `FORGE_ENVIRONMENT`
  - the running container does not automatically receive new environment-variable values
  - **Terminal 2**
    - `docker compose down`
  - **Terminal 1**
    - `docker compose up`
  - if Forge identity/environment changed:
    - **Terminal 2**
      - `docker compose exec dev forge whoami`
      - `docker compose exec dev forge environments list`

- you changed the Docker build configuration
  - this means you changed:
    - `Dockerfile`
    - `.dockerignore`
    - a file that the `Dockerfile` explicitly copies into the Docker image during `docker compose build`
  - these changes affect how the development container itself is built
  - **Terminal 2**
    - `docker compose down`
    - rebuild the development image:
      - `docker compose build`
    - if `package.json` / `package-lock.json` also changed:
      - `docker compose run --rm dev npm run install:all`
  - **Terminal 1**
    - `docker compose up`

- you changed the Docker Compose file
  - this project's Compose file is `compose.yaml`
  - examples:
    - changed ports
    - changed volumes
    - changed environment variables passed to the container
    - changed the startup command
    - changed the Docker build configuration
  - **Terminal 2**
    - `docker compose down`
    - if the Compose change also changes how the image is built:
      - `docker compose build`
  - **Terminal 1**
    - `docker compose up`

- you changed `.nvmrc` or the Node version used by Docker
  - the existing Docker image may still contain the old Node version
  - `.nvmrc` does not automatically change the Docker base image; intentionally align the Dockerfile's Node version before rebuilding
  - **Terminal 2**
    - `docker compose down`
    - `docker compose build`
    - `docker compose run --rm dev npm run install:all`
  - **Terminal 1**
    - `docker compose up`
  - **Terminal 2**
    - verify:
      - `docker compose exec dev node --version`

- you changed the Forge CLI version installed by Docker
  - this normally means the `Dockerfile` was changed to install another `@forge/cli` version
  - **Terminal 2**
    - `docker compose down`
    - `docker compose build`
  - **Terminal 1**
    - `docker compose up`
  - **Terminal 2**
    - verify:
      - `docker compose exec dev forge --version`

- you changed Forge SQL migration/schema code
  - examples:
    - added a migration step in `src/repositories/migrations.ts`
    - changed SQL table/column creation logic
    - changed migration code used by repositories/services
  - do NOT wipe Forge SQL just because the schema code changed
  - preserve already-deployed migration steps; add a new step rather than editing or renaming an existing one
  - each installed Forge environment has its own persisted Forge SQL data
  - **Terminal 2**
    - `docker compose exec dev npm run validate:forge`
    - deploy only to your personal development environment:
      - `docker compose exec dev forge deploy -e <your-personal-dev-environment>`
  - **Browser**
    - open your personal Jira environment
    - test the migration/schema change
    - refresh the browser and confirm expected data still persists
    - confirm existing data is preserved unless the migration intentionally changes/removes it

- you want to switch from your current Git branch to another branch
  - example:
    - currently on `feature/autosum`
    - want to switch to `feature/jql-builder`
  - **Terminal 2**
    - check for unfinished work:
      - `git status`
    - either:
      - commit it, or
      - deliberately stash it: `git stash push -u -m "<message>"`
    - stop Docker before changing branches:
      - `docker compose down`
    - switch:
      - `git switch <other-branch>`
    - if that branch already has a remote and you want its newest commits:
      - `git pull --ff-only`
    - after switching, check whether that branch changed any of:
      - `package.json` / `package-lock.json`
      - `manifest.yml`
      - `.env`
      - `Dockerfile`
      - Docker Compose file
      - `.nvmrc`
    - if yes:
      - follow the matching rule above before restarting
  - **Terminal 1**
    - if no special refresh is required:
      - `docker compose up`

- you are finished working for now
  - this means you are done developing for the current session and no longer need Vite / Forge tunnel running
  - **Terminal 2**
    - check your Git state:
      - `git status`
    - commit/push anything that should be saved/shared
    - stop the development container:
      - `docker compose down`
    - do NOT normally use:
      - `docker compose down -v`
      - `-v` deletes Docker volumes, including the dependency volumes used by this setup

- you return later and want to continue the same branch
  - **Terminal 2**
    - `git switch <your-branch>`
    - `git status`
    - if teammates pushed new commits to this same remote branch:
      - `git pull --ff-only`
    - you do NOT need to merge `main` immediately just because you resumed work
    - bring in latest `main` at the normal pre-push step
    - if the pulled files changed dependencies / manifest / Docker configuration:
      - follow the matching rule above
  - **Terminal 1**
    - `docker compose up`

- Docker, Vite, or Forge tunnel looks stale/broken
  - examples:
    - Jira does not show your latest local changes
    - Vite is not responding
    - Forge tunnel stopped
    - container exited unexpectedly
  - **Terminal 2**
    - check container state:
      - `docker compose ps`
    - inspect logs:
      - `docker compose logs dev`
    - stop the current environment:
      - `docker compose down`
  - **Terminal 1**
    - restart:
      - `docker compose up`
  - if the error says dependencies/modules are missing:
    - **Terminal 2**
      - `docker compose down`
      - `docker compose run --rm dev npm run install:all`
    - **Terminal 1**
      - `docker compose up`
  - if the error is caused by an outdated Docker image:
    - **Terminal 2**
      - `docker compose down`
      - `docker compose build`
    - **Terminal 1**
      - `docker compose up`

## Docker Verification and Teammate Acceptance

Local verification on 20 October 2026 used macOS with Docker Desktop and a native Linux/AMD64 container. These results cover this setup revision, not every supported host:

| Check | Result |
| --- | --- |
| Compose configuration and image build | Passed; Node 24.22.0, npm 11.19.1, Forge CLI 14.2.0; development runs as UID/GID 1000 |
| Fresh dependency volumes | Both installations completed through `npm run install:all` as the non-root user |
| Credential-free `npm run validate` inside Docker | Passed: frontend lint, backend TypeScript, 44 backend tests, 54 frontend tests, frontend TypeScript and build |
| `docker compose up` and `docker compose exec dev npm run validate:forge` | Passed with private credentials: Vite and the real Forge tunnel started; validation and Forge lint passed |
| File watching | Host timestamp changes triggered a Vite WebSocket hot-reload update and real Forge backend rebundling; source contents were unchanged |
| Dependency persistence and shutdown | Dependency volumes survived container removal/recreation; Compose shutdown stopped the tunnel and container |
| Missing startup configuration/dependencies | Failed with actionable messages as intended, without printing credentials |
| Startup-helper failure handling | 10 Node tests passed using simulated child processes, separately from the real tunnel checks |
| Credential privacy | `.env` is Git-ignored; image build inputs allow only the Dockerfile and startup helper; credentials are supplied at runtime |
| Jira browser interaction and second teammate | Pending; no browser session was available for end-to-end Jira checks |

The existing large-bundle warning remains (main JavaScript chunk approximately 2.09 MB before gzip). Dependency installation also reported existing peer/deprecation warnings and audit findings: root 6 vulnerabilities (1 moderate, 5 high), frontend 25 (14 moderate, 11 high). These are separate install reports, not a deduplicated total. Dependencies and lockfiles were not changed by this Docker work.

To rerun only the Docker helper's simulated-process tests from the repository root, use `docker compose run --rm dev node --test docker/check-start-dev.mjs`. They run separately from the unchanged application validation scripts.

# 6. Production / Client Demo Release

Production is separate from normal development.

- purpose
  - stable integrated version of `main`
  - client sprint demos
  - final tutor/hand-in version
  - staging is intentionally unused

- production installation
  - already installed on `one-atlas-qjml`
  - normal code-only production deploys do not require another install

- production URL
  - `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/<your-app-id>/<your-environment-id>`

- release from host tools
  - **Terminal 2 / repository root**
    - `git switch main`
    - `git pull`
    - `git status`
    - working tree must be clean
    - validate:
      - `npm run lint`
      - `npm run typecheck:backend`
      - `npm test`
      - `npm run build`
      - `forge lint`
    - deploy:
      - `forge deploy -e production`

- release with Docker
  - **Terminal 2 / repository root**
    - `docker compose down`
    - `git switch main`
    - `git pull`
    - `git status`
    - working tree must be clean
    - validate exact `main`:
      - `docker compose run --rm dev npm run validate:forge`
    - deploy:
      - `docker compose run --rm dev forge deploy -e production`

- if production scopes/permissions changed
  - Forge may require major-version approval
  - review requested scopes first
  - deploy with the required approval only when intentional
  - if production installation becomes outdated:
    - site admin runs the required production `forge install --upgrade`

- verify release
  - open production Jira page
  - smoke-test relevant features
  - merging to `main` alone does NOT deploy production

# 7. CI/CD

> Code validation is configured in `.gitlab-ci.yml`. CI/CD deployment is not implemented; production deployment remains manual. A real GitLab pipeline and the project's merge settings must still be verified before calling CI enforcement complete.

- implemented root validation scripts (run from repository root after installing dependencies)
  - `npm run validate` runs `npm run lint && npm run typecheck:backend && npm test && npm run build`
  - `npm run validate:forge` runs `npm run validate && forge lint`
  - `npm run validate:browser` runs `npm run validate && npm run test:browser --prefix frontend` (host only; needs `npx playwright install chromium` once, takes about 45 seconds; CI runs the browser part in its own job)
  - frontend build already checks frontend application, tooling, and test TypeScript
  - all scripts stop on failure; neither installs dependencies, starts servers, deploys, or performs Git operations
  - `validate` needs no Forge credentials; `validate:forge` additionally requires Forge CLI authentication and app access

- Merge Request pipeline
  - configured to start automatically for MR changes and branch pushes, including `main`
  - suppresses the duplicate branch-push pipeline when an MR is already open
  - one `validate` job uses `node:24-alpine`, installs both dependency sets with `npm run install:all`, then runs `npm run validate`
  - a parallel `browser` job uses `node:24-bookworm` (Chromium needs glibc), installs the frontend packages and Playwright's Chromium, then runs `npm run test:browser --prefix frontend`; failed-test traces are kept as job artifacts for a week
  - runs the same code validation as local development:
    - frontend lint
    - backend type-check
    - frontend + backend tests
    - frontend build/type-check
    - browser regression suite
  - requires neither Forge credentials nor Docker Compose; developers can use host tools or Docker locally
  - does not deploy development or production

- merge rule
  - CI must pass
  - code review must pass
  - Jira functional review must pass
  - CI does not replace browser/Jira testing
  - a GitLab Maintainer/Owner must configure and verify:
    - **Pipelines must succeed**: enabled under project Settings → Merge requests → Merge checks (older versions may place this under Settings → General)
    - **Skipped pipelines are considered successful**: disabled
    - `main` protected with direct pushes disallowed; retain the team's intended MR merge permissions
  - verify a real MR cannot merge with a missing, pending, or failed required pipeline
  - these settings are not enforced by `.gitlab-ci.yml` alone; project access and enforcement are currently unverified

- local validation before push
  - current host workflow:
    - `npm run validate:browser` (code checks plus the browser suite), and `npm run validate:forge` when Forge files changed (or `npm run validate` for code checks alone)
  - Docker workflow:
    - `docker compose exec dev npm run validate:forge`

- production deployment
  - maintainer-only
  - deploy only integrated `main`
  - preferred future CI setup:
    - successful `main` pipeline
    - manual production deployment job
    - protected/masked Forge credentials
  - until that exists, use Section 6: Production / Client Demo Release

# 8. Tutor / Marker

## Option 1: Team Hosted App

Simplest marking path.

- source code
  - tutor receives repository / submitted Git revision

- local validation without Docker
  - `npm run install:all`
  - `npm run lint`
  - `npm run typecheck:backend`
  - `npm test`
  - `npm run build`

- local validation with Docker (no Forge credentials or `.env` required)
  - `docker compose build`
  - `docker compose run --rm dev npm run install:all`
  - `docker compose run --rm dev npm run validate`

- functional Jira marking
  - give tutor Jira access if required
  - tutor opens production `Spreadsheets` page
  - Git repository = submitted source code
  - production Jira page = deployed working product

## Option 2: Independent Forge App

Use only if the tutor must reproduce their own Forge installation.

- clone/setup
  - `git clone <repository-url>`
  - `cd <repository-name>`
  - check out submitted revision

- without Docker
  - `nvm install`
  - `nvm use`
  - `npm run install:all`
  - `npm run build:frontend`
  - `forge login`
  - `forge register`
  - `forge site provision`
  - `forge deploy`
  - `forge install --demo-site`

- with Docker
  - create tutor's own ignored `.env`
  - `docker compose build`
  - `docker compose run --rm dev npm run install:all`
  - `docker compose run --rm dev forge whoami`
  - `docker compose run --rm dev forge register`
  - `docker compose run --rm dev npm run validate:forge`
  - `docker compose run --rm dev forge deploy -e development`
  - install on tutor's Jira site or eligible demo site

- important
  - `forge register` creates a new app ID in tutor's local clone
  - do not commit that changed app ID back to team repository
  - tutor's Forge storage is separate from team storage

# 9. Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Guangsi Zeng
- Unaiza Hubab
- Regan Benedetti

# 10. License

MIT License
