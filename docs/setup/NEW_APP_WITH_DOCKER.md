# Docker: Installing your own independent Forge app

This guide is for **tutors or developers who need their own independent Forge app**. You will register a new app ID, use a Jira site you already control or provision a new one, and install your own version.

You will use Docker for Node.js, the Forge CLI, the React development server and Forge tunnelling. **Jira and Forge SQL remain hosted by Atlassian**, not inside Docker.

**Use this guide from start to finish.** It covers source checkout, basic testing, initial installation (if needed), opening the deployed app, previewing local source edits, and returning later. **The app can be used after installation even when your computer is turned off.**

**Wrong path?** If you only want to use the team's production Jira page, no installation is needed; see [README.md](../../README.md#getting-started). If you have been granted Forge contributor access to the team's app and want to use that app, follow [EXISTING_APP_WITH_DOCKER.md](EXISTING_APP_WITH_DOCKER.md) instead. Having a Jira website does **not** mean the Forge app is already registered or installed there.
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
FORGE_ENVIRONMENT=development
```

Replace the example email and token with your own values; keep `FORGE_ENVIRONMENT=development` for this independent app. `FORGE_ENVIRONMENT` controls **the Docker startup tunnel**, not the explicit `-e` used by the deploy/install commands. If you set `DEV_UID`/`DEV_GID` earlier, keep those values. `.env` is private: never commit it, include it in a submission ZIP, or share it in screenshots. The Docker container reads these variables; **do not use `forge login` inside Docker**.

Verify authentication:

```bash
docker compose run --rm dev forge whoami
```

**Expected result:** Your Atlassian account appears. If not, recheck the email, token, expiry and token scopes before continuing.

**Important for independent copies:** Do not confuse **existing Jira website** with **existing Forge app**. You may use a Jira site that already exists, but the project code must still be registered as *your own* Forge app, deployed, and installed on that site.

## 6. Register an independent Forge app and choose a Jira site

**Follow this section if you are reproducing the project as a new app rather than contributing to the team's app.** Your app ID, Forge environments and Forge SQL database will be separate from the team's. You can install it on **a Jira site you already own** or create a new development/demo site. Having a Jira site alone does not mean this app is installed there.

1. Verify your account:

   ```bash
   docker compose run --rm dev forge whoami
   ```

   **Expected result:** Your personal Atlassian account appears and it has permission to create a Forge app.
2. **Register the app only once**, from the project root:

   ```bash
   docker compose run --rm dev forge register
   ```

   This replaces `app.id` in your **local** `manifest.yml` with your independent app ID. Record that this step has been completed and **keep the modified manifest for subsequent sessions**. Do not re-run `forge register`, overwrite the modified manifest by extracting the ZIP again, or commit/push the new app ID to the team's GitLab repository. If you already registered this copy, **skip this step**.
3. **Choose a Jira site**. You need a Jira Software site where your account can install apps:
   - **If you already have an eligible Jira development site:** Use it. Record its exact hostname, such as `your-site.atlassian.net`. **Do not** run `forge site provision`.
   - **If you need a new site:** Try Forge's demo-site provisioning:

     ```bash
     docker compose run --rm dev forge site provision
     ```

     Follow the prompts; record the demo site's exact URL. A demo site is time-limited. If provisioning is unavailable in your Forge CLI, fails due to availability, or doesn't support the project, create a conventional [Atlassian development site](https://go.atlassian.com/cloud-dev), finish the Jira Software setup, and record its hostname. Treat that conventional site as an **existing/traditional site** in Step 5.
4. Validate, build and **deploy the first copy** to your new app's `development` environment:

   ```bash
   docker compose run --rm dev npm run validate:forge
   docker compose run --rm dev forge deploy -e development
   ```

   **Expected result:** `validate:forge` succeeds and `forge deploy` reports the `development` environment. `validate:forge` builds `frontend/dist`; **deploy does not build it automatically**. Stop here if either command fails.
5. **Install** your deployed app into the Jira site **once**. Use **only one** of these commands:
   - If the site was provisioned with `forge site provision` as your **Forge demo site**:

     ```bash
     docker compose run --rm dev forge install -e development --demo-site -p Jira
     ```

   - If this is an existing/traditional Jira development site (including a manually created fallback), replace `your-site.atlassian.net` with the actual hostname:

     ```bash
     docker compose run --rm dev forge install -e development -s your-site.atlassian.net -p Jira
     ```

   Approve the requested scopes. Verify:

   ```bash
   docker compose run --rm dev forge install list
   ```

   **Expected result:** Your new app's `development` environment appears as installed on the **correct site**. If not, resolve this before trying to open Spreadsheets.
6. Sign in to **that exact Jira site**. Open a Jira Software project or create one if none exists, then find **Spreadsheets** in project navigation. You do **not** need to run a tunnel to view the deployed version. The new app does **not** contain the team's prepared `MSD` issues or worksheets, so create test Jira issues to exercise JQL features. To test Sprint Capacity Planning, create or use a Scrum board with a sprint containing matching issues.

**At this point your initial deployment and installation are complete.** The next section shows how to confirm it works and, optionally, preview local edits. No local SQL database is needed; the app uses Atlassian Forge SQL, with migrations run by the backend on database-backed requests.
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
docker compose run --rm dev forge deploy -e development
```

Keep `development` as the environment for this independent app. `validate:forge` performs the frontend build and Forge lint before deployment; `forge deploy` does **not** rebuild `frontend/dist`. Reopen Jira **with the tunnel stopped** to verify the published version. A previously installed environment normally needs no new `forge install` for code-only changes. For scope changes, installation upgrades and production release, see [DEPLOYMENT.md](../DEPLOYMENT.md).
## 9. What to do next time

- **Simply use the deployed application:** Open Jira. **No Docker command, local source files, or tunnel needed.**
- **Continue local development:** Start Docker Desktop/Engine, check `.env`, then run `docker compose up` in the project root. Open the matching *development* Jira page.
- **Dependencies or lockfiles changed:** Run `docker compose down` and `docker compose run --rm dev npm run install:all` before restarting. Normal TypeScript/CSS edits do not need an image rebuild.
- **Dockerfile, Node version or image configuration changed:** Stop the container and run `docker compose build`; reinstall dependencies if necessary.
- **`.env` changed:** Restart Compose. New variable values do not automatically reach an existing container.
- **Forge scopes or manifest changed:** A deployment and potentially an app installation upgrade may be required. See the deployment guide. Do not register another app to fix a scope error.
- **Switching Git branches:** Stop the tunnel first; commit or stash your work. Reinstall dependencies if lockfiles changed on the new branch.
## 10. Troubleshooting: independent app

| Symptom | What to check |
|---|---|
| `forge register` did not work | Verify the correct account is authenticated and `manifest.yml` is present in the project root. Do not repeatedly register if the first run may already have succeeded. |
| You extracted the ZIP again and lost the new app ID | Restore your **independently registered** `manifest.yml` if you retained it; do not register a second app just to recover the previous environment. |
| Demo-site provisioning unavailable | Use an existing Jira development site or create one at [Atlassian cloud-dev](https://go.atlassian.com/cloud-dev); install using `-s`, **not** `--demo-site`. |
| Spreadsheets page missing after install | Confirm `forge deploy` and `forge install` both succeeded for your independent app, `development` and the **same Jira site**. Ensure you can open the Jira project. |
| Jira queries return no issues | Create matching Jira issues in the **same project**; a new site has no prepared `MSD` data. Verify the current account can see those issues. |
| Sprint Capacity has no available sprints | Use a Scrum board with a sprint and matching project issues. A Kanban-only setup will not supply a sprint. |
| Deployed page differs from the tunnel preview | Stop the tunnel; rebuild, validate and deploy to `development`. Reload Jira. |
| A saved value disappears after browser reload | Inspect save errors, Forge backend logs and SQL migrations. Do not delete the database as the first fix. |
| Forge API token fails | Confirm the email, token expiry and Forge scopes. Never commit credentials. |
## Official Forge references

- [Forge CLI reference](https://developer.atlassian.com/platform/forge/cli-reference/)
- [Deploy and install](https://developer.atlassian.com/platform/forge/cli-reference/install/)
- [How tunnelling works](https://developer.atlassian.com/platform/forge/tunneling/)
- [Provision a Forge demo site](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/)
