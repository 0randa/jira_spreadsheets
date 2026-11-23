# Docker: Using the team's existing Forge app

This guide is for **contributors who already have access to the team's registered Forge app**. You will reuse its app ID, select your assigned development environment, and never register a new app.

You will use Docker for Node.js, the Forge CLI, the React development server and Forge tunnelling. **Jira and Forge SQL remain hosted by Atlassian**, not inside Docker.

**Use this guide from start to finish.** It covers source checkout, basic testing, initial installation (if needed), opening the deployed app, previewing local source edits, and returning later. **The app can be used after installation even when your computer is turned off.**

**Wrong path?** If you only want to use the team's production Jira page, no installation is needed; see [README.md](../../README.md#getting-started). If you lack Forge contributor access to the team's registered app, follow [NEW_APP_WITH_DOCKER.md](NEW_APP_WITH_DOCKER.md) instead of this existing-app guide. If you already have the team's contributor access, do **not** follow a new-app guide.
## 1. What the Forge terms mean

Use **Chrome or Firefox** for local Forge tunnelling, as required by the [Forge browser support guidance](https://developer.atlassian.com/platform/forge/tunneling/).

This is **not** a standalone website served at `localhost`. The **Spreadsheets** page is inside a **Jira project** on an Atlassian-hosted **Jira site** (for example, `one-atlas-qjml.atlassian.net`).

| Term | Meaning |
|---|---|
| **Forge app** | Your application's registered identity, specified by `app.id` in `manifest.yml`. An existing app and a newly registered app are not interchangeable. |
| **Forge environment** | A deployment target such as `development`, `andy-dev` or `production`. Each environment has separate deployed code and Forge SQL data. |
| **Deploy** (`forge deploy`) | Upload built frontend assets and backend code to a Forge environment. Deploying alone does **not** install the app on a Jira site. |
| **Install** (`forge install`) | Connect an environment's deployed app to a Jira site, so the Spreadsheets page becomes available there. |
| **Forge tunnel** (`forge tunnel`) | A temporary route for **your own Jira requests** to use code running on your computer instead of that environment's deployed code. It **does not publish** changes. |
| **Vite** | The local React frontend development server. It supplies the frontend while the Forge tunnel runs; it is not a usable Jira application by itself. |

### The three stages, in order

1. **Initial deployment and installation:** The app needs a deployed version and an installation on Jira **before** anyone can open it or start a tunnel. For an existing app, these steps may have been completed already.
2. **Use or develop:** To **use the deployed app**, open Jira in a browser, with **no local server running**. To **preview local edits**, start Vite and a Forge tunnel for an installed *development* environment.
3. **Publish later changes:** Validate and build the changes, then deploy them to the intended environment. Stop the tunnel to verify what Atlassian is serving. **Stopping a tunnel is not a deploy:** Jira reverts to the version last deployed to that environment.

**If you only want to use the team's existing production app to mark its features, you need neither Docker nor host development tools.** Accept the team's Jira invitation and use the production link in [README.md](../../README.md#getting-started). The guides here are for checking/running source code, developing, or creating your own installation.
## 2. Get the project files

**For the Software Quality submission:** Use the project ZIP supplied for marking, if one was submitted. Extract it, then open a terminal in the **project root**. A ZIP may not include Git history: **do not run `git switch` or `git pull` inside an extracted ZIP**.

**If the marking instructions specifically use GitLab, or you are joining as a developer:** Clone the relevant submitted revision. For the team's `main` branch:

```bash
git clone https://gitlab.cse.unsw.edu.au/coursework/comp3900/26t3/capstone-projects/3900-w18d-cherry/project.git
cd project
git switch main
git pull --ff-only
```

Cloning requires GitLab access. If the assessor identifies a specific submitted commit, use that revision rather than a later commit on `main`. All commands below run in the project root, not in `frontend/`.
## 3. Prepare Docker and install dependencies

1. Install and start [Docker Desktop](https://www.docker.com/products/docker-desktop/) on macOS/Windows, or Docker Engine with Compose on Linux. You do **not** need Node.js, npm or Forge CLI on the host. Install Git only if cloning rather than using a ZIP.
2. On Windows with WSL2, open a WSL2 terminal and keep the project under the WSL2 Linux filesystem (such as `~/projects`), not `/mnt/c`, for reliable file watching.
3. On Linux/WSL2, **before the first build**, copy `.env.example` to `.env` and set `DEV_UID` and `DEV_GID` to the nonzero numbers from `id -u` and `id -g`. On macOS Docker Desktop the defaults can be retained.
4. Confirm Docker and the required project files are available:

   ```bash
   docker --version
   docker compose version
   ls compose.yaml Dockerfile manifest.yml package.json .env.example
   ```

5. From the repository root, build the development image and install both backend and frontend dependencies:

   ```bash
   docker compose build
   docker compose run --rm dev npm run install:all
   ```

**Expected result:** Both commands finish successfully. The image includes Node.js 24 and Forge CLI, and dependencies live in Docker volumes. If a command fails, resolve that error before proceeding. **Do not delete Docker volumes by default** (`docker compose down -v` removes cached dependencies).
## 4. Run automated validation (no Forge credentials required)

```bash
docker compose run --rm dev npm run validate
```

**Expected result:** Linting, TypeScript checks, automated frontend/backend tests and the frontend build complete without errors. This checks the source code but **does not install or open the Jira application**. Stop here if you only need automated assessment. The Docker image does not contain Chromium for the browser test suite; see [TESTING.md](../TESTING.md).
## 5. Authenticate Forge inside Docker

You need an Atlassian account with the necessary Forge permissions. Create an [Atlassian API token with Forge scopes](https://id.atlassian.com/manage-profile/security/api-tokens) using **Create API token with scopes**, select **Forge**, and keep the token private.

From the repository root, create the local credentials file if it doesn't exist:

```bash
cp .env.example .env
```

Edit `.env` to provide the following values:

```dotenv
FORGE_EMAIL=your-atlassian-email@example.com
FORGE_API_TOKEN=your-private-forge-token
FORGE_ENVIRONMENT=YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT
```

Replace the example email and token with your own values; replace `YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT` with the exact environment name provided by the team maintainer. `FORGE_ENVIRONMENT` controls **the Docker startup tunnel**, not the explicit `-e` used by the deploy/install commands. If you set `DEV_UID`/`DEV_GID` earlier, keep those values. `.env` is private: never commit it, include it in a submission ZIP, or share it in screenshots. The Docker container reads these variables; **do not use `forge login` inside Docker**.

Verify authentication:

```bash
docker compose run --rm dev forge whoami
```

**Expected result:** Your Atlassian account appears. If not, recheck the email, token, expiry and token scopes before continuing.

**Important for the existing team app:** If you have only been invited to the Jira site as a Jira User, you can view the deployed production application but cannot deploy/tunnel the source without Forge contributor access.
## 6. Use the team's existing Forge app

**Only follow this section if the team has granted you contributor/deployment access to its already-registered Forge app.** Having access to a Jira website alone is **not** enough to develop against the team app. You need app contributor rights to deploy or tunnel. If you only want to open the production site without making source changes, use [the README hosted option](../../README.md#getting-started) instead.

**Do not run `forge register`, `forge create`, or `forge site provision`.** This repo's `manifest.yml` already contains the team's app ID; re-registration would point your checkout to a different app.

1. Obtain these **specific details from the maintainer** before doing anything destructive: (a) permission to access the Forge app, (b) access to `one-atlas-qjml.atlassian.net` and its `MSD` Jira project, (c) your **assigned development environment name**, and (d) the matching **development Spreadsheets page URL**. The production page URL is **not** a substitute for the development page. Stop and ask for access if any is missing.
2. Authenticate using the Atlassian account granted that access. Run the commands below to confirm your identity and inspect the team's environments/installations:

   ```bash
   docker compose run --rm dev forge whoami
   docker compose run --rm dev forge environments list
   docker compose run --rm dev forge install list
   ```

   **Expected result:** `forge whoami` displays the correct account and `forge environments list` shows the assigned environment. If not, correct access/authentication. Do **not** re-register the app.
3. **Check whether your environment is already deployed and installed** on the team's Jira site. If `forge install list` already shows it on `one-atlas-qjml.atlassian.net`, **do not repeat the initial deployment or installation**. Continue at Section 7.
4. **Only if the assigned environment has never been deployed**, validate/build and publish its first version:

   ```bash
   docker compose run --rm dev npm run validate:forge
   docker compose run --rm dev forge deploy -e YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT
   ```

   **Expected result:** Both commands succeed and Forge confirms the exact assigned environment. Do **not** deploy to `production`.
5. **Only if the assigned environment has no Jira installation**, have a person with both Forge app access and permission to install Jira apps run:

   ```bash
   docker compose run --rm dev forge install -e YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT -s one-atlas-qjml.atlassian.net -p Jira
   ```

   Verify the result using `docker compose run --rm dev forge install list`. The correct environment and Jira site must appear. If you lack installation permission, ask the maintainer/site administrator; don't keep retrying with unrelated credentials.
6. Open your provided **development** Spreadsheets URL in Jira project `MSD`. If it fails, verify site access, installation, account and whether you accidentally opened the production environment. Each Forge environment has its own Forge SQL data, so seeing different sheets from production is normal.

**At this point the app is already deployed and installed.** You can use it without starting a tunnel. The next section explains how to test that, and optionally how to preview source edits.
## 7. Open and verify the deployed application

**This step verifies the deployed application.** Continue to Section 8 to run the source locally through a Forge tunnel. The deployed frontend and backend run on Atlassian Cloud and keep working even if your computer is off. Saved data is kept in Forge SQL for the selected app and environment.

1. Open the **Spreadsheets** page inside the Jira project on the **site and environment installed above**. Do not use another environment's URL, as it may have different code and data.
2. Create a **Blank Grid** worksheet. Enter an identifiable value, such as `marking-check-123`, in `A1`.
3. Wait until the application indicates that saving has finished. **Reload the browser page** (not the "Refresh Jira data" toolbar action).
4. Reopen that worksheet if necessary. **Expected result:** The worksheet and value are still present. If either disappears, do not assume the installation is successful; check the save status, app installation, Forge logs and SQL migration errors.
5. For Jira-backed features, confirm the Jira project actually contains suitable issues and, for Sprint Capacity, a Scrum sprint. A new independent site has no team demo data.

**Why reload the page?** "Refresh Jira data" updates Jira-derived results; it is not the test for whether manually typed cells were persisted.
## 8. Preview or publish local changes

### Preview local changes with a Forge tunnel (optional)

Use this to run and inspect the local source in Jira. Ensure `.env` has your credentials and `FORGE_ENVIRONMENT` is the correct **installed development** environment; **never use `production`** as a tunnel target.

From the project root:

```bash
docker compose up
```

This starts Vite and the Forge tunnel together. Leave the terminal open until both report that they are ready. Open the **development** Spreadsheets page in Jira using the Atlassian account from `forge whoami`. Edit the source files, then check the changes in that browser session. Opening `localhost:5173` by itself **does not** run the full Jira app.

To finish, press `Ctrl+C` and run `docker compose down` if the container remains active. Jira now uses the **last deployed version**, not the local edits you were previewing. Other users normally continue to see the deployed version while you tunnel.
### Publish changes to your development environment (optional)

A tunnel does **not** publish changes. To make an updated version available without your computer, stop the tunnel, then run these commands from the repository root:

```bash
docker compose down
docker compose run --rm dev npm run validate:forge
docker compose run --rm dev forge deploy -e YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT
```

Replace `YOUR_ASSIGNED_DEVELOPMENT_ENVIRONMENT` with the same development environment configured above. `validate:forge` performs the frontend build and Forge lint before deployment; `forge deploy` does **not** rebuild `frontend/dist`. Reopen Jira **with the tunnel stopped** to verify the published version. A previously installed environment normally needs no new `forge install` for code-only changes. For scope changes, installation upgrades and production release, see [DEPLOYMENT.md](../DEPLOYMENT.md).
## 9. What to do next time

- **Simply use the deployed application:** Open Jira. **No Docker command, local source files, or tunnel needed.**
- **Continue local development:** Start Docker Desktop/Engine, check `.env`, then run `docker compose up` in the project root. Open the matching *development* Jira page.
- **Dependencies or lockfiles changed:** Run `docker compose down` and `docker compose run --rm dev npm run install:all` before restarting. Normal TypeScript/CSS edits do not need an image rebuild.
- **Dockerfile, Node version or image configuration changed:** Stop the container and run `docker compose build`; reinstall dependencies if necessary.
- **`.env` changed:** Restart Compose. New variable values do not automatically reach an existing container.
- **Forge scopes or manifest changed:** A deployment and potentially an app installation upgrade may be required. See the deployment guide. Do not register another app to fix a scope error.
- **Switching Git branches:** Stop the tunnel first; commit or stash your work. Reinstall dependencies if lockfiles changed on the new branch.
## 10. Troubleshooting: existing app

| Symptom | What to check |
|---|---|
| The tutor only wants to access the hosted production version | No local setup is necessary. Use the production Jira URL and invited account from the README. |
| Cannot see assigned Forge environment | Check that your account has Forge **contributor** access, and confirm the assigned environment name with the maintainer. Do not run `forge register`. |
| Can't install on `one-atlas-qjml.atlassian.net` | Jira installation permission is required in addition to Forge contributor access. Ask someone with both permissions to complete the install. |
| Cannot see Spreadsheets in project `MSD` | Confirm your exact development app installation/site, the supplied development URL and project permissions. Do not confuse the production and personal environment URLs. |
| Different worksheets from the production site | Expected when using a different Forge environment, because databases are separate. |
| Cannot see local edits in Jira | Check that the tunnel and Vite both started, the intended development environment is installed, and you opened its Jira page with the right account. |
| Deployed page still shows old code | **Stop the tunnel first.** Validate/build and deploy to the assigned development environment; reload Jira. |
| Manual values disappear after browser reload | Check the app's save status and Forge backend/migration logs. The Jira-data Refresh button does not test manual saves. |
| Forge API token fails | Verify the correct account, token expiry, and Forge scopes. Never paste it into code or commits. |
## Official Forge references

- [Forge CLI reference](https://developer.atlassian.com/platform/forge/cli-reference/)
- [Deploy and install](https://developer.atlassian.com/platform/forge/cli-reference/install/)
- [How tunnelling works](https://developer.atlassian.com/platform/forge/tunneling/)
- [Provision a Forge demo site](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/)
