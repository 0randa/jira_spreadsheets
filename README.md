# Jira Project Spreadsheets

A Jira Forge app that adds a **Spreadsheets** tab to each Jira project. You can type values, put live Jira query results in cells, and use formulas.

- **Frontend:** React, TypeScript, Vite and Handsontable
- **Backend:** Forge functions in TypeScript, calling Jira's APIs
- **Storage:** Forge SQL

## Docs

| Read this | When you want to |
|---|---|
| [docs/setup.md](docs/setup.md) | Set up your machine, learn how Forge environments work, or run your own copy |
| [docs/development.md](docs/development.md) | Follow the day-to-day loop: branch, tunnel, check, deploy, merge request |
| [docs/docker.md](docs/docker.md) | Do all of the above inside Docker instead of with host tools |
| [docs/testing.md](docs/testing.md) | See what's tested and how, run the suites, or run the manual system tests |
| [docs/release.md](docs/release.md) | Release to `production`, or understand CI and the merge rules |
| [docs/FRONTEND.md](docs/FRONTEND.md) | Understand the frontend architecture |
| [docs/BACKEND.md](docs/BACKEND.md) | Understand the backend architecture, schema, security and Realtime |
| [docs/WORKBOOK_BEHAVIOUR.md](docs/WORKBOOK_BEHAVIOUR.md) | Check what the app does, and what's implemented |

## Quick start

You need Node 24 and the Forge CLI. [setup.md](docs/setup.md) walks through the first time.

```bash
nvm use
npm run install:all
npm run validate                 # lint, typecheck, tests and build
npm run dev --prefix frontend    # then, in a second terminal:
forge tunnel
```

Then open your environment's Spreadsheets page in Jira. With Docker, it's `docker compose up` instead (see [docker.md](docs/docker.md)).

## Repository structure

```text
repo/
├── frontend/                     # React + TypeScript + Vite frontend
│   ├── src/
│   │   ├── app/                  # App composition
│   │   ├── api/                  # Typed Forge Bridge calls
│   │   ├── features/             # Spreadsheet features
│   │   ├── styles/               # Global styles
│   │   └── main.tsx              # React entry point
│   ├── test/                     # Frontend unit tests
│   ├── browser-tests/            # Playwright browser suite
│   └── package.json
│
├── src/                          # Forge backend (don't rename this folder)
│   ├── index.ts                  # Resolver registration
│   ├── resolvers/                # Functions called by frontend invoke()
│   ├── services/                 # Business logic
│   ├── repositories/             # Forge SQL access
│   ├── clients/                  # Jira API access
│   └── utils/                    # Shared backend helpers
│
├── shared/api.ts                 # Request and response types shared by both sides
├── test/                         # Backend tests
├── docs/                         # Setup, workflow, Docker, testing, release
├── manifest.yml                  # Forge configuration (run forge commands next to it)
├── package.json                  # Root scripts + backend dependencies
├── .nvmrc                        # Node 24
└── .gitlab-ci.yml                # GitLab CI
```

## Backend layers

A request goes from a React component, through `frontend/src/api/`, to `invoke("resolverName")`, and then:

- `resolvers/` takes the request and the project context.
- `services/` runs the business logic.
- `repositories/` reads and writes Forge SQL.
- `clients/` calls the Jira REST API.

[docs/BACKEND.md](docs/BACKEND.md) has the detail.

## UI guidelines

UI work follows the Atlassian Design System:
- [Components](https://atlassian.design/components/)
- [Design tokens in code](https://atlassian.design/foundations/tokens/use-tokens-in-code)
- [Typography](https://atlassian.design/foundations/typography/applying-typography/)
- [Accessibility](https://atlassian.design/foundations/accessibility)

[docs/FRONTEND.md](docs/FRONTEND.md) covers how the frontend uses them.

## For markers

The simplest path is the team's hosted app:
- **The code:** the repository at the submitted revision.
- **The working product:** the `production` Spreadsheets page on `one-atlas-qjml`. Ask the team for Jira access if you need it.

To check the code locally, without Docker:
```bash
npm run install:all
npm run validate
```

Or with Docker, which needs no Forge credentials and no `.env`:
```bash
docker compose build
docker compose run --rm dev npm run install:all
docker compose run --rm dev npm run validate
```

To run your own Forge copy of the app, see [setup.md](docs/setup.md#running-your-own-copy-of-the-app-markers).

## Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Guangsi Zeng
- Unaiza Hubab
- Regan Benedetti

## License

MIT License
