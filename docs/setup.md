# Setup

How to get the project running on your own machine with host tools (Node and the Forge CLI). For a Docker setup instead, see [docker.md](docker.md).

## How the Forge pieces fit

- **One Forge app.** Its ID is `app.id` in `manifest.yml`.
- **One Jira site** where the app runs: `https://one-atlas-qjml.atlassian.net`, project `MSD`.
- **Several Forge environments,** each a separately deployed copy of the app with its own Forge SQL database:
  - `development` is Jason's.
  - `<name>-dev` is each teammate's own (Andy's is `andy-dev`).
  - `production` is the integrated version for the client, tutors and demos.
  - `staging` isn't used.
- **`forge tunnel`** serves your local code through Jira. Only you see it, and only while it runs.
- **`forge deploy`** uploads your code to an environment, so teammates see it too. It uploads the built `frontend/dist`, so build the frontend first.
- **`forge install`** connects an environment to a Jira site. You only need it once per environment. Use `forge install --upgrade` when a scope change makes the installation outdated.
- **Installation ID:** `forge install list` (with Docker, `docker compose run --rm --no-deps dev forge install list`) shows one per environment and site. It differs from the IDs in the project page URL. Keep real installation IDs out of the repo.
- **Project page URL:** `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/<app-id>/<environment-id>`. Get the environment ID from `forge environments list`.

Jason has already done the one-off project setup:
- `forge create`, `forge site provision`, the first deploy and `forge install --demo-site`
- the production deploy and install
- Jira access for the team (through `admin.atlassian.com`) and Forge contributor access (through `developer.atlassian.com`)

So teammates **never** run `forge create`, `forge register` or `forge site provision`.

## First-time setup

1. **Clone the repo and get the latest `main`:**
   ```bash
   git clone <repository-url>
   cd <repository-name>
   git switch main
   git pull
   ```

2. **Use Node 24.** Install [nvm](https://github.com/nvm-sh/nvm) if you don't have it, then:
   ```bash
   nvm install
   nvm use
   node --version   # should start with v24
   ```

3. **Install the Forge CLI** and check that it works:
   ```bash
   npm install -g @forge/cli@latest
   forge --version
   ```

4. **Install dependencies** for both the backend (root) and `frontend/`:
   ```bash
   npm run install:all
   ```

5. **Log in to Forge:**
   ```bash
   forge login
   forge whoami
   ```

6. **Check your personal environment.** Run `forge environments list` and `forge settings list`.
   - If `default-environment` isn't set, run `npm run build:frontend`, then `forge deploy`. When Forge asks for an environment name, give `<name>-dev`.
   - You can also set it yourself with `forge settings set default-environment <name>-dev`.

7. **Install your environment on the Jira site** (once only):
   ```bash
   npm run build:frontend
   forge lint
   forge deploy
   forge install --site one-atlas-qjml.atlassian.net --product Jira
   ```
   If you aren't a site admin, ask Jason to run the install for you:
   ```bash
   forge install --site one-atlas-qjml.atlassian.net --product Jira -e <name>-dev
   ```
   Later deploys don't need another install.

Then carry on with [development.md](development.md).

## Running your own copy of the app (markers)

Only do this if you need your own Forge installation rather than the team's hosted one. For the simpler path, see [For markers](../README.md#for-markers) in the README.

1. Clone the repo and check out the submitted revision.
2. **Without Docker:**
   ```bash
   nvm install
   nvm use
   npm run install:all
   npm run build:frontend
   forge login
   forge register
   forge site provision
   forge deploy
   forge install --demo-site
   ```
3. **With Docker:** create your own `.env` (see [docker.md](docker.md#docker-first-time-setup)), then:
   ```bash
   docker compose build
   docker compose run --rm dev npm run install:all
   docker compose run --rm dev forge whoami
   docker compose run --rm dev forge register
   docker compose run --rm dev npm run validate:forge
   docker compose run --rm dev forge deploy -e development
   ```
   Then install it on your own Jira site or an eligible demo site.

Things to know about your own copy:
- `forge register` gives your clone a new app ID. Don't commit that change back to the team repo.
- Your Forge storage is separate from the team's, so you start with no saved sheets.
