# Jira Project Spreadsheets

A Jira Forge app that adds a spreadsheet interface to a Jira project. The application uses Forge Custom UI with a React frontend and Forge resolvers on the backend.

## Table of Contents

1. [Repository Initial Structure](#1-repository-initial-structure)
   - [Important](#important)
   - [Backend layers](#backend-layers)
2. [Getting Started](#2-getting-started)
3. [Forge Workflow](#3-forge-workflow)
   - [Terminology](#terminology)
   - [One Person Only: Jason](#one-person-only-jason)
   - [Team Workflow](#team-workflow)
   - [Demo / Production Workflow](#demo--production-workflow)
   - [How Can the Tutor Mark It?](#how-can-the-tutor-mark-it)
4. [Git Workflow](#4-git-workflow)
5. [Project Checklist](#6-project-checklist)
   - [Setup](#setup)
   - [Sprint 1](#sprint-1)
   - [Sprint 2](#sprint-2)
   - [Sprint 3](#sprint-3)
6. [Contributors](#7-contributors)
7. [License](#8-license)

# 1. Repository Initial Structure

```bash
tree -L 4 -I 'node_modules|dist'
```

```text
repo/
├── frontend/                     # React + TypeScript + Vite frontend
│   ├── eslint.config.js
│   ├── index.html
│   ├── package-lock.json
│   ├── package.json              # React / Vite / Handsontable / Forge Bridge
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── App.css
│   │   ├── App.tsx
│   │   ├── index.css
│   │   ├── main.tsx
│   │   │
│   │   ├── components/           # TODO: reusable UI pieces
│   │   ├── features/             # TODO: feature-specific code
│   │   │   ├── spreadsheet/      # TODO
│   │   │   ├── jql/              # TODO
│   │   │   ├── export/           # TODO
│   │   │   └── refresh/          # TODO
│   │   ├── hooks/                # TODO
│   │   ├── services/             # TODO: calls Forge bridge / resolvers
│   │   └── types/                # TODO
│   │
│   ├── tsconfig.app.json
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   └── vite.config.ts
│
├── src/                          # Forge backend (TypeScript)
│   ├── index.ts                  # resolver entry point (manifest: index.handler)
│   ├── triggers.ts               # TODO: Forge trigger entry point (Sprint 2 / -45)
│   ├── resolvers/                # functions the frontend calls with invoke()
│   │   ├── host.ts               # ping, getContext, countProjectIssues
│   │   ├── sheet.ts              # TODO: getSheet, saveCells
│   │   ├── query.ts              # TODO: runQuery
│   │   └── sync.ts               # TODO: refreshSheet
│   ├── services/                 # TODO: business logic, no Forge imports
│   │   ├── sheet.ts              # TODO
│   │   ├── query.ts              # TODO
│   │   └── sync.ts               # TODO
│   ├── repositories/             # TODO: Forge SQL access
│   │   └── sheet.ts              # TODO
│   ├── clients/                  # calls to other APIs
│   │   ├── jira.ts               # Jira REST API, runs as the viewing user
│   │   └── jiraResponse.ts       # turns Jira's reply into a value or an error
│   ├── db/                       # TODO: Forge SQL migrations
│   └── utils/
│       └── context.ts            # current project + user from Forge context
│
├── shared/
│   └── api.ts                    # request/reply types for invoke(), used by frontend AND backend
│
├── test/                         # backend tests, mirrors src/
│   └── clients/
│       └── jiraResponse.test.ts
│
├── manifest.yml                  # Forge app configuration
├── tsconfig.json                 # backend TypeScript config (Forge also reads this)
├── package-lock.json
├── package.json                  # Forge backend dependencies + root scripts
├── .nvmrc
├── .gitignore
├── README_FROM_UNSW.md           # Original UNSW repository README
└── README.md
```

The repository has two main development areas:

```text
frontend/  -> frontend
src/       -> Forge backend
```

## Important

Do not rename the root `src/` directory.

- `src/` is the Forge backend.
- `frontend/` is the React frontend.
- Forge commands are run from the repository root, where `manifest.yml` is located.
- Frontend commands can be run from `frontend/` or through helper scripts in the root `package.json`.
- Folders marked `TODO` above are planned structure. Create them when the corresponding work starts rather than adding empty directories unnecessarily.

## Backend layers

The backend follows the layers in the proposal's architecture diagram:

```text
frontend → invoke("name")
  resolvers/      read the request + project context, call a service, return the result
  services/       the logic (e.g. scoping JQL to the project)
  repositories/   Forge SQL       ┐ the only files that import
  clients/        Jira REST API   ┘ @forge/sql or @forge/api
```

- Only `repositories/` and `clients/` import `@forge/sql` or `@forge/api`. Everything above them is plain TypeScript, so it can be tested locally with fake data.
- Request and reply types for every `invoke()` live in `shared/api.ts`. The frontend and backend both use `import type` from it, and nothing else goes in it.
- Always get the project and user from `getProjectContext(req)` in `utils/context.ts`, never from the payload.
- New resolver file: export its functions, then add it to `resolverModules` in `src/index.ts`. The export name is the name the frontend passes to `invoke()`.
- Forge triggers do not go through `index.ts`. They need their own function in `manifest.yml` pointing at `triggers.ts`.
- Relative imports have no extension (`"./resolvers/host"`); Forge's bundler resolves `.ts`.

For a plain-English guide to the backend, with diagrams, see [`src/docs/`](src/docs/README.md). The frontend has one too: [`frontend/docs/`](frontend/docs/README.md).


# 2. Getting Started

1. Clone the repository
   - `git clone <repository-url>`
   - `cd <repository-name>`

2. Use the project Node version
   - Install `nvm` if needed: https://github.com/nvm-sh/nvm
   - From the repository root:
     - `nvm install`
     - `nvm use`
   - The project currently uses Node.js 24 LTS.
   - Check:
     - `node --version`
     - `npm --version`

3. Install Forge CLI
   - Install the pinned project version:
     - `npm install -g @forge/cli@14.1.0`
   - Verify:
     - `forge --version`
   - Expected version:
     - `14.1.0`

4. Install dependencies
   - There are two Node projects:
     - `repo/package.json` → Forge backend
     - `frontend/package.json` → React frontend
   - Preferred setup from the repository root:
     - `npm run install:all`
   - Equivalent manual commands:
     - `npm ci`
     - `npm ci --prefix frontend`
   - Do not commit `node_modules/`; it is already ignored by `.gitignore`.
   - Root `package.json` scripts:
     - `install:all` → `npm ci && npm ci --prefix frontend`
     - `build:frontend` → `npm run build --prefix frontend`
     - `test:backend` → `tsx --test "test/**/*.test.ts"`
     - `typecheck:backend` → `tsc --noEmit -p tsconfig.json`

5. Build the frontend
   - From the repository root:
     - `npm run build:frontend`
   - Equivalent manual commands:
     - `cd frontend`
     - `npm run build`
     - `cd ..`
   - Generated output:
     - `frontend/dist/`
   - `dist/` is ignored by Git and should be regenerated locally.

# 3. Forge Workflow

## Terminology

- ONE Forge app. App ID: `251bacf6-7886-4062-9e1d-3dbf2c9ccc6b`
- JIRA SITE = where are we running/testing the app?
  - shared Jira Cloud test/demo site: `https://one-atlas-qjml.atlassian.net`
- FORGE ENVIRONMENT = which version of our app?
  - `development` = Jason's development version
  - `andy-dev` = Andy's development version
  - `<teammate>-dev` = each teammate's development version
  - `staging` = unused for this project
  - `production` = unified team/client/tutor version
- `forge tunnel`
  - local/private development from your laptop
  - temporarily redirects only your Jira requests to your local code
- `forge deploy`
  - uploads/updates code in a Forge environment
  - does NOT deploy directly to `one-atlas-qjml.atlassian.net`
  - deployed version can be reviewed remotely if that environment is installed on the Jira site
- `forge install`
  - connects a deployed Forge environment to a Jira site
  - normally only needed once per environment/site combination

- project page URL: `https://.../jira/{projectType}/projects/{projectKey}/apps/{appId}/{envId}`
  - `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/<envId>`
  - environment IDs:
    - Jason: `8cec74cd-973d-4559-b356-fc4d7ff73be3`
    - Andy: `2a40d38f-20f6-4888-aa5b-873641616e39`
    - Production: `e3ac5089-14cb-4930-8ce4-1ba3d343c7a7`

## One Person Only: Jason
- setup only
  - `forge create`
  - `forge site provision`
  - `forge deploy`
  - `forge install --demo-site`
    - this created/registered the shared Forge app and installed Jason's `development` environment onto `one-atlas-qjml`
  - added all teammates to `one-atlas-qjml.atlassian.net` through `admin.atlassian.com`
    - this is the shared Jira development/test site where Jira projects and Spreadsheets are opened
  - added all teammates as Forge contributors through `developer.atlassian.com`
    - Forge Developer Console contains contributors, deployments, environments and logs
    - contributors get their own Forge development environment
  - deployed and installed `production`, verified installations using `forge install list`


## Team Workflow
- teammates do NOT run
  - `forge create`
  - `forge site provision`
- first-time setup on main branch
  - `git clone <gitlab-repo>`
  - `cd <repo>`
  - install dependencies:
    - `npm run install:all`
    - or `npm install`, then `cd frontend` → `npm install`
  - optional initial build: `npm run build:frontend`
  - authenticate:
    - `forge login`
    - `forge whoami`
  - check environments:
    - `forge environments list`
    - `forge settings list`
  - each contributor has their own development environment; confirm it is your default
    - e.g. Andy = `andy-dev`
  - optional: `forge settings set default-environment <your-dev-environment>`
  - normal development then uses plain `forge deploy` / `forge tunnel`
- one-time dev environment install
  - example Andy:
    - `cd frontend` → `npm run build` → `cd ..`
    - `forge deploy`
    - if Andy is a site admin: `forge install --site one-atlas-qjml.atlassian.net --product Jira`
    - otherwise ask Jason installs Andy's environment: `forge install --site one-atlas-qjml.atlassian.net --product Jira -e andy-dev`
  - only install once; future deploys update the same environment
- development
  - same workflow for Jason + all teammates; only the Forge environment differs
    - Jason = `development`
    - Andy = `andy-dev`
    - others = `<teammate>-dev`
  - create/work on your own Git branch
  - option 1, deployed development:
    - `cd frontend` → `npm run build` → `cd ..`
    - `forge deploy`
  - option 2, local development:
    - terminal 1: `cd frontend` → `npm run dev`
    - terminal 2 from repo root: `forge tunnel`
    - edit → test through Jira on `one-atlas-qjml`
    - no build/deploy after every change; refresh Jira only if hot reload does not update
- workflow before merging
  - Jira testing
  - `cd frontend` → `npm run build`
  - `cd ..` → `forge lint`
  - commit + push
  - if teammates need to visually test before approval:
    - `forge deploy`
    - reviewer opens that developer's URL using their envId
  - `forge tunnel` = only developer sees current local changes
  - `forge deploy` = teammates can remotely review deployed snapshot
  - other teammates review code on GitLab and approve merge request if working

## Demo / Production Workflow
- Forge production = unified deployed version from `main`
- use production for:
  - client sprint demos
  - stable integrated team version
  - final tutor/hand-in version
- setup already done
  - `production` has been deployed
  - `forge install --site one-atlas-qjml.atlassian.net --product Jira -e production` has been completed
  - verified with `forge install list`
- production URL:
  - `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/e3ac5089-14cb-4930-8ce4-1ba3d343c7a7`
- future production releases (Jason/integration owner):
  - `git checkout main`
  - `git pull`
  - `cd frontend` → `npm run build`
  - `cd ..` → `forge lint`
  - `forge deploy -e production`
  - no new `forge install` needed for normal updates
- `staging` is intentionally unused

## How Can the Tutor Mark It?
- option 1: mark already-deployed production app
  - give tutor access to `one-atlas-qjml.atlassian.net` if required
  - ensure Forge sharing/access allows tutor to use production
  - GitLab repo proves the source code
  - production Jira page demonstrates the product
- option 2: full reproducibility
  - `git clone <repo>`
  - `cd <repo>`
  - `npm run install:all`
  - `npm run build:frontend`
  - `forge login`
  - `forge register`
  - `forge site provision`
  - `forge deploy`
  - `forge install --demo-site`
  - `forge register` creates a new app ID in the tutor's local clone; do not commit it back
- option 3: install production onto tutor's Jira
  - enable Forge sharing/distribution
  - tutor/site admin installs production onto their Jira site

# 4. Git Workflow

Do not work directly on `main`.

- `main` branch
  - `git switch main`
  -  **IMPORTANT** `git pull`
  - create a new branch: `git switch -c <type>/<short-description>`
    - examples:
        - `setup/initial-forge-app`
        - `feature/jql-builder`
        - `feature/autosum`
        - `feature/export-csv`
        - `fix/grid-editing`
  - keep each branch focused on one Jira ticket or one closely related piece of work

- `<new-branch>` you just created
  - make changes
    - frontend work under `frontend/`
    - backend work under `src/`
    - test changes inside Jira:
        - terminal 1: cd frontend → npm run dev
        - terminal 2 from repo root: forge tunnel
    - open the Spreadsheets page on one-atlas-qjml and test the changes
  - validate before committing:
    - frontend: `npm run lint`, `npm run test`, `npm run build`
    - Forge: `forge lint`
    - deploy to Jira (when needed): `forge deploy`
  - review changes:
    - `git status`
    - `git diff`
    - `git add .`
    - `git status`
    - `git commit -m "<type>: <short description>"`
        - suggested commit types:
            - `feat:` new functionality `feature/PROJ-12-jql-basic-builder`
            - `fix:` bug fix
            - `chore:` setup, dependencies, configuration
            - `docs:` documentation
            - `refactor:` code restructuring without behaviour change
            - `test:` tests
    - **IMPORTANT** before pushing, bring in the latest `main`:
        - `git pull --no-rebase origin main`
        - resolve conflicts if needed
  - push:
    - first push: `git push -u origin <new-branch>`
    - later pushes: `git push`

- GitLab
  - open Merge Request: `<new-branch>` → `main`
    - reference the relevant Jira ticket
  - paired teammate completes 2 reviews:
    - review 1, Jira:
      - developer deploys branch for teammate testing:
        - `npm run build:frontend`
        - `forge deploy`
      - reviewer opens the developer's environment URL and tests the feature in Jira
    - review 2, code:
      - reviewer checks the code in GitLab
      - resolve review comments if needed
  - merge only after both reviews pass
  - enable **Delete source branch**
  - update the Jira ticket after merge

- `main`
  - `git switch main`
  - `git pull`
  - `git fetch --prune`
  - delete the merged local branch: `git branch -d <old-branch>`
  - create the next branch when needed: `git switch -c <next-branch>`

Do not integrate another pair's unfinished local code by copying files manually. Integrate through committed branches and Merge Requests.

# 5. Project Checklist

## Setup

Branch: `setup/initial-forge-app`

- [x] Forge app created with `jira:projectPage`
- [x] Repository baseline structure
- [x] Node / npm setup
- [x] Forge CLI pinned to `14.1.0` in README
- [x] React + TypeScript + Vite frontend created
- [x] React 18 pinned
- [x] Handsontable dependency installed
- [x] Blank Handsontable grid mounted as a setup smoke test
- [x] Forge Bridge installed in frontend
- [x] Forge manifest points to the Vite `dist`
- [x] App deploys successfully
- [x] Frontend loads inside the Jira project page
- [x] Configure and verify Forge tunnel + Vite hot reload
- [x] Jira navigation title changed to `Spreadsheets`
- [x] Root `.gitignore`
- [x] Root and frontend lockfiles
- [x] Root `install:all` and `build:frontend` scripts
- [x] Final local lint and build
- [ ] Configure and verify `npm run test`
- [x] Final `forge lint`
- [x] Setup documentation
- [x] Commit setup
- [x] Push setup branch
- [ ] Open setup Merge Request
- [x] Add teammates to the Forge app / Developer Space
- [ ] Notify team before starting feature branches
- [ ] CI/CD
  - [ ] Decide GitLab CI pipeline
  - [ ] Install dependencies in CI
  - [ ] Run frontend lint
  - [ ] Run frontend build
  - [ ] Run `npm run test`
  - [ ] Add Forge validation / deployment step if appropriate
  - [ ] Document required CI secrets

## Sprint 1

- Frontend

  - [ ] Setup Atlassian Design System / Atlaskit for Jira-style controls
  - [ ] TODO: Handsontable capability spike
  - [ ] TODO: define Sprint 1 frontend implementation checklist

- Backend

  - [ ] TODO: define Sprint 1 backend implementation checklist

- Integration

  - [ ] TODO: define Sprint 1 frontend / backend integration checklist

## Sprint 2

- Frontend

  - [ ] TODO

- Backend

  - [ ] TODO

- Integration

  - [ ] TODO

## Sprint 3

- Frontend

  - [ ] TODO

- Backend

  - [ ] TODO

- Integration

  - [ ] TODO

# 6. Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Unaiza Hubab
- Guangsi Zeng
- Regan Benedetti

# 7. License

TODO.