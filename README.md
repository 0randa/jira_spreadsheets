# Jira Project Spreadsheets

A Jira Forge app that adds a spreadsheet interface inside a Jira project.

- Frontend: React + TypeScript + Vite + Handsontable
- Backend: Forge + TypeScript
- Persistence: Forge SQL
- Jira integration: Forge resolvers + Jira APIs

> `npm run validate` and `npm run validate:forge` are implemented, and GitLab CI is configured to run code validation. Docker and CI/CD deployment are not implemented yet. Until Docker is implemented, use the Current Development Workflow. GitLab pipeline execution and merge enforcement still need verification on the server.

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
  - App ID: `251bacf6-7886-4062-9e1d-3dbf2c9ccc6b`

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

- `forge install --upgrade`
  - upgrades an existing installation when scopes/permissions require it

- project page URL
  - `https://.../jira/{projectType}/projects/{projectKey}/apps/{appId}/{envId}`

- production environment
  - env ID: `e3ac5089-14cb-4930-8ce4-1ba3d343c7a7`
  - URL: `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/e3ac5089-14cb-4930-8ce4-1ba3d343c7a7`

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

Use this full workflow until Docker is implemented.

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

# 5. Docker Development Workflow

> Docker is not implemented yet. Once implemented, this section should be enough for a teammate to develop without using Section 4.

## Docker First-Time Setup

Do this once. Stay on `main` until setup is complete.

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
    - `FORGE_ENVIRONMENT` is a proposed project startup setting for the tunnel, not a Forge CLI default; use explicit `-e` targets for deployment and installation commands
  - build Docker:
    - `docker compose build`
  - install dependencies:
    - `docker compose run --rm dev npm run install:all`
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
    - stay on `main`
    - `git pull`
    - continue to the task workflow below

## Docker End-to-End Task Workflow

Use two terminals so it is always obvious whether the development environment is running and so Vite / Forge tunnel logs stay visible while you work.

- **Terminal 1 — host, repository root**
  - purpose: keep the development environment running
  - run: `docker compose up`
  - `docker compose up` starts the Docker development service and, for this project, starts:
    - Vite frontend development server on port `5173`
    - Forge tunnel for your personal Forge development environment
  - this replaces manually running:
    - `npm run dev`
    - `forge tunnel`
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

- `<new-branch>`: final check before push
  - **Terminal 2**
    - `docker compose exec dev npm run validate:forge`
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
    - pulled/merged another branch that changed either dependency file
  - dependencies inside Docker may now be out of date
  - **Terminal 2**
    - stop Docker:
      - `docker compose down`
    - reinstall root + frontend dependencies:
      - `docker compose run --rm dev npm run install:all`
  - **Terminal 1**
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
  - this means you changed `compose.yml`, `compose.yaml`, `docker-compose.yml`, or `docker-compose.yaml`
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
  - `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/e3ac5089-14cb-4930-8ce4-1ba3d343c7a7`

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

- release with Docker after implementation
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
  - frontend build already checks frontend application, tooling, and test TypeScript
  - both scripts stop on failure; neither installs dependencies, starts servers, deploys, or performs Git operations
  - `validate` needs no Forge credentials; `validate:forge` additionally requires Forge CLI authentication and app access

- Merge Request pipeline
  - configured to start automatically for MR changes and branch pushes, including `main`
  - suppresses the duplicate branch-push pipeline when an MR is already open
  - one `validate` job uses `node:24-alpine`, installs both dependency sets with `npm run install:all`, then runs `npm run validate`
  - runs the same code validation as local development:
    - frontend lint
    - backend type-check
    - frontend + backend tests
    - frontend build/type-check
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
    - `npm run validate:forge` (or `npm run validate` for code checks without Forge)
  - Docker workflow after implementation:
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

- local validation with Docker after implementation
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

- with Docker after implementation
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
- Unaiza Hubab
- Guangsi Zeng
- Regan Benedetti

# 10. License

TODO.
