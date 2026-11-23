# Jira Project Spreadsheets

Jira Project Spreadsheets is an Atlassian Forge application that adds a **Spreadsheets** page to a Jira project. Project members can combine Jira issue data, manually entered values and spreadsheet calculations without exporting Jira data to another tool.

## Getting started

**Tutors and markers** use:
- **1. Run the application from source** to run local code
- **2. Run automated tests** for the test commands. You can run the tests independently of application setup.

Local development runs through a **Forge tunnel inside Jira**; Jira and Forge SQL remain hosted by Atlassian. This is **not a standalone localhost website**. Automated tests run locally without a Forge account, Jira site or credentials.

### 1. Run the application from source

**Docker is the recommended setup:** it provides Node.js, npm and the Forge CLI. Install and start Docker Desktop (macOS/Windows), or Docker Engine with Compose (Linux). Use **Chrome or Firefox** to open the app while running a Forge tunnel.

Choose the guide matching your **Forge contributor access**, then follow it in order through **Preview local changes with a Forge tunnel**:

| Your access | Start here (Docker) | Without Docker alternative |
|---|---|---|
| **No contributor access to the team's Forge app** | [Set up an independent app](docs/setup/NEW_APP_WITH_DOCKER.md) | [Independent app using host tools](docs/setup/NEW_APP_WITHOUT_DOCKER.md) |
| **The team has granted you Forge contributor access** | [Set up the team's existing app](docs/setup/EXISTING_APP_WITH_DOCKER.md) | [Team app using host tools](docs/setup/EXISTING_APP_WITHOUT_DOCKER.md) |

Jira user access or having your own Jira site does **not** grant Forge contributor access. Unless the team has granted that access, choose the independent-app guide. It covers registering your copy and installing it on a Jira site you can administer.

The guides cover obtaining the submitted source, installing dependencies, configuring credentials, and deploying/installing a development app. **Complete those steps before starting the local application.** After Docker setup, run from the project root:

```bash
docker compose up
```

**Expected result:** Vite and the Forge tunnel report that they are ready. Keep the terminal running and open the **development Spreadsheets page inside Jira**, using the Atlassian account configured for the tunnel. Opening `localhost:5173` alone does not run the full application. Press `Ctrl+C` to stop the local session.

### 2. Run automated tests

**No Forge credentials or running application are required.** Extract the submitted ZIP (or clone the required revision), start Docker, and open a terminal in the **project root** containing `compose.yaml` and `package.json`.

**Linux/WSL2:** Before building, follow the [Docker preparation steps](docs/setup/NEW_APP_WITH_DOCKER.md#3-prepare-docker-and-install-dependencies), including setting `DEV_UID` and `DEV_GID` in `.env`. Forge credential fields can remain empty. On macOS Docker Desktop, the defaults can be retained.

```bash
# First-time setup (skip if already completed above):
docker compose build
docker compose run --rm dev npm run install:all

# Run backend and frontend unit/integration tests:
docker compose run --rm dev npm test
```

**Expected result:** Both test suites finish successfully and the command exits without failures. After dependency changes, rerun `install:all` before testing.

For linting, TypeScript checks, the same tests and a frontend production build, run:

```bash
docker compose run --rm dev npm run validate
```

These commands do **not** run Playwright browser tests or verify live Jira integration. See [browser tests](docs/TESTING.md#3-browser-regression-tests) (requires host Node.js, dependencies and Chromium), [manual Jira checks](docs/TESTING.md#6-manual-testing-in-jira), and [coverage](docs/TESTING.md#5-coverage-and-ci). To test without Docker, follow the [host test instructions](docs/TESTING.md#without-docker).

### 3. Use the hosted application

**No Git clone, Docker, Node.js or Forge CLI is needed.** You need a browser, an Atlassian account and Jira user access to the team's site and project `MSD`. The team must grant that access first; ordinary Jira user access is sufficient, and administrator permissions are not required.

1. Accept the team's invitation using the Atlassian account that was invited.
2. Sign in to [the team's Jira site](https://one-atlas-qjml.atlassian.net).
3. Open project **MSD** and select **Spreadsheets**, or use the [direct production Spreadsheets page](https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/e3ac5089-14cb-4930-8ce4-1ba3d343c7a7).
4. Open or create a worksheet. Edit a cell, wait for it to save, and reload the page to confirm persistence.

The deployed app remains available even when the team's computers and development containers are off. If access fails or the Spreadsheets page is missing, ask the team to check the Jira invitation, project access and production installation.

## Features

The application supports four worksheet types:

- **Blank Grid:** An editable spreadsheet with formulas, formatting and cell-level Jira queries.
- **From Jira:** A table of project issues with read-only Jira-managed fields and editable custom columns.
- **Sprint Capacity Planning:** A sprint-based view of allocated hours from Jira Original Estimates, manually entered available hours and remaining capacity.
- **Import CSV:** A new editable worksheet created from CSV data, using the Blank Grid editing tools.

Users can manage worksheet tabs, save changes, refresh Jira-derived data and export worksheets to CSV or PDF. Cell-level Jira metrics include work-item count, story points and time spent. See [Workbook Behaviour](docs/reference/WORKBOOK_BEHAVIOUR.md) for the detailed rules and limitations.

## How it works

The frontend is a React, TypeScript, Vite and Handsontable application embedded in Jira through **Atlassian Forge Custom UI**. The TypeScript backend uses Forge resolvers to communicate with Jira APIs and Forge SQL.

```text
Jira project → Spreadsheets page (React + Handsontable)
                         │
                         │ Forge Bridge
                         ▼
                Forge backend (TypeScript)
                         │
                    ┌────┴────┐
                    ▼         ▼
               Jira APIs   Forge SQL
```

Jira and Forge SQL are hosted by Atlassian. **This is not a standalone localhost website.** A Forge app must first be deployed and installed on a Jira site. After that:

- **Open the deployed app:** Visit its Jira page. No local code or running container is needed.
- **Preview local code changes:** Run Vite and a **Forge tunnel**. Your Jira session uses local code temporarily; this does not publish the changes.
- **Publish changed code:** Build and deploy it to the intended Forge environment, then test with the tunnel stopped. See [DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | Purpose |
|---|---|
| [Docker, existing app](docs/setup/EXISTING_APP_WITH_DOCKER.md) | Setup and development using Docker and the team's Forge app |
| [Docker, new app](docs/setup/NEW_APP_WITH_DOCKER.md) | Independently provision and run the app using Docker |
| [Without Docker, existing app](docs/setup/EXISTING_APP_WITHOUT_DOCKER.md) | Setup and development using host tools and the team's Forge app |
| [Without Docker, new app](docs/setup/NEW_APP_WITHOUT_DOCKER.md) | Independently provision and run the app using host tools |
| [TESTING.md](docs/TESTING.md) | Test commands, testing strategy, coverage and limitations |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deployment to Forge environments and release verification |
| [WORKBOOK_BEHAVIOUR.md](docs/reference/WORKBOOK_BEHAVIOUR.md) | Expected worksheet behaviour and edge cases |
| [FRONTEND.md](docs/reference/FRONTEND.md) | Frontend architecture and UI conventions |
| [BACKEND.md](docs/reference/BACKEND.md) | Backend architecture, SQL, Jira integration and security |

## Repository structure

```text
.
├── frontend/                      React application (Forge Custom UI)
│   ├── src/
│   │   ├── api/                   Forge Bridge calls and API wrappers
│   │   ├── app/                   Application shell and error boundary
│   │   ├── assets/                Images used by the application
│   │   ├── features/
│   │   │   ├── capacity/          Sprint Capacity worksheet
│   │   │   ├── grid/              Spreadsheet grid, cell state and save queue
│   │   │   ├── import-export/     CSV import and worksheet export
│   │   │   ├── jira-query/        Query builder and selected-cell Jira queries
│   │   │   ├── jira-table/        From Jira worksheet and sheet-level filter
│   │   │   ├── toolbar/           Spreadsheet toolbar and formula bar
│   │   │   └── workbook/          Worksheet tabs, dialogs and workbook state
│   │   ├── styles/                Global document styles
│   │   ├── main.tsx               React entry point
│   │   └── utils.ts               Shared frontend utilities
│   ├── public/                    Static icons and logo
│   ├── test/                      Frontend unit and component tests
│   ├── browser-tests/             Playwright tests and local browser harness
│   ├── index.html                 Frontend HTML entry point
│   ├── package.json               Frontend scripts and dependencies
│   ├── package-lock.json          Frontend dependency lockfile
│   ├── vite.config.ts             Frontend build and development configuration
│   ├── playwright.config.ts       Browser test configuration
│   ├── eslint.config.js           JavaScript and TypeScript lint rules
│   └── stylelint.config.js        CSS lint rules
├── src/                           Forge backend
│   ├── clients/                   Jira, queue and Realtime integrations
│   ├── consumers/                 Queued project refresh processing
│   ├── repositories/              SQL persistence and migrations
│   ├── resolvers/                 Frontend request handlers
│   ├── services/                  Worksheet, query and refresh business logic
│   ├── triggers/                  Jira event handlers
│   ├── utils/                     Context, payload and shared backend helpers
│   └── index.ts                   Resolver entry point
├── shared/
│   └── api.ts                     Shared frontend/backend request and response types
├── test/                          Backend tests
│   ├── clients/                   Jira and Realtime client tests
│   ├── consumers/                 Queued refresh tests
│   ├── helpers/                   Shared test fixtures and helpers
│   ├── repositories/              Persistence tests
│   ├── resolvers/                 Request handler tests
│   ├── services/                  Business logic tests
│   ├── triggers/                  Jira event tests
│   └── index.test.ts              Resolver registration tests
├── docs/
│   ├── setup/                     Docker and host setup guides for new/existing apps
│   ├── reference/                 Frontend, backend and workbook behaviour references
│   ├── DEPLOYMENT.md              Forge deployment and release verification
│   └── TESTING.md                 Testing strategy, commands and coverage
├── docker/
│   ├── dependencies.mjs           Dependency installation and freshness checks
│   ├── start-dev.mjs              Development container startup
│   └── check-start-dev.mjs        Docker startup verification
├── manifest.yml                   Forge modules, permissions and app configuration
├── openapi.yaml                   API documentation
├── Dockerfile                     Docker development image
├── compose.yaml                   Docker development services and volumes
├── .env.example                   Example Docker/Forge environment configuration
├── .gitlab-ci.yml                 GitLab CI pipeline
├── package.json                   Root scripts and backend dependencies
├── package-lock.json              Root dependency lockfile
├── tsconfig.json                  Backend TypeScript configuration
└── vitest.config.ts               Unit and component test configuration
```

Run Forge commands from the repository root, where `manifest.yml` is located. The backend lives in the root `src/` directory, not in `frontend/src/`.

## Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Guangsi Zeng
- Unaiza Hubab
- Regan Benedetti

## License

MIT License.
