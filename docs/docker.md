# Docker Development Workflow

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

The one-off commands work with the long-running development service stopped. Refresh Jira after deployment. Use the same installed Forge environment to compare behaviour and saved data; separate installations have separate databases. Each environment still needs its database prerequisites from [BACKEND.md](../BACKEND.md). This change does not deploy or prepare teammates' databases. Direct Vite access without Jira's Forge Bridge is not a standalone app.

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
