# Update your development Forge SQL database

- **Goal:** Use the latest application schema and clear old development data, then verify saved Blank Grids in Jira.
  - This clears this app's data across **all projects in your selected installation**, not Jira issues.
  - Production, staging and other people's installations are excluded.
- **Current readiness — read before starting:** Steps 1–3 can be followed now once the agreed code is available remotely. **Step 4 is not yet self-service: the temporary database inspection/cleanup resolver has been removed.** Complete that scheduled step before proceeding to deployment and Jira checks.
  - Do not reuse the old `developmentDatabaseMaintenance` Console commands: they are not registered in the current app.
  - Preview mode has also been removed. Opening the normal app immediately makes backend requests and can start migrations.
  - This document does not add a cleanup tool or authorise an unscheduled cleanup.

## 1. Stop development and pull the agreed code

- **Browser**
  - Close your environment's Spreadsheets pages. Ask anyone using that installation to pause until verification finishes.
- **Terminal — your repository root**
  - Stop your local tunnel/Vite service:
    ```sh
    docker compose down
    ```
  - Check for unfinished local work:
    ```sh
    git status --short
    git branch --show-current
    ```
  - If there are local changes, preserve them through the team's normal Git workflow before switching branches. Do not discard them to make this guide work.
  - Once the maintainer confirms the required changes are merged into `main`, update your checkout:
    ```sh
    git switch main
    git pull --ff-only origin main
    git rev-parse --short HEAD
    ```
  - If the changes are still on a review branch, get the exact branch/revision from the maintainer instead. Pulling `main` cannot retrieve unpublished or unmerged work.
  - If Git reports divergence or conflicts, stop and resolve them through the normal workflow. Do not force-reset your checkout.
  - Record the commit ID. All subsequent commands must use this agreed revision. Do not edit application code directly on `main`.

## 2. Select your own environment

- **Use your row below.** Installation IDs are placeholders. In Step 3, find the installation matching your environment and site using `forge install list`; use that value wherever `<your-installation-id>` appears. Do not commit the real IDs to this guide.

  | Teammate | Environment | Installation ID placeholder |
  | --- | --- | --- |
  | Andy | `andy-dev` | `<your-installation-id>` |
  | Zack | `zack-dev` | `<your-installation-id>` |
  | Unaiza | `unaiza-dev` | `<your-installation-id>` |
  | Regan | `regan-dev` | `<your-installation-id>` |
  | Arshia | `arshia-dev` | `<your-installation-id>` |

- **Editor — private root `.env`**
  - If this file does not exist, copy `.env.example` to `.env`. Do not overwrite an existing credentials file.
  - Set `FORGE_EMAIL` and `FORGE_API_TOKEN` to your own credentials.
  - Set `FORGE_ENVIRONMENT` to your row, for example `FORGE_ENVIRONMENT=andy-dev`.
  - Never commit or share this file. Do not copy Jason's credentials or use his `development` target.
- **Terminal — same terminal for the remaining commands**
  - Set this shell variable to **your** environment. Andy's example is:
    ```sh
    TEAM_DEV_ENV=andy-dev
    ```
  - Zack uses `TEAM_DEV_ENV=zack-dev`, and likewise for the other rows. If you open another terminal, set it again.
  - The explicit `-e "$TEAM_DEV_ENV"` in commands below selects the Forge target. Root `.env` controls the Docker tunnel; it does **not** set the Forge CLI's default deployment target.

## 3. Prepare Docker and verify access

- **Terminal — repository root, development service still stopped**
  - Build/update the tooling image, then synchronise root and frontend npm dependencies:
    ```sh
    docker compose build
    docker compose run --rm --no-deps dev npm run install:all
    ```
  - These commands do not update Forge SQL. Dependencies live in Docker volumes; host npm installations do not replace this step.
  - Check your account, environments and installations:
    ```sh
    docker compose run --rm --no-deps dev forge whoami
    docker compose run --rm --no-deps dev forge environments list
    docker compose run --rm --no-deps dev forge install list
    ```
  - Confirm all of the following:
    - `whoami` shows your account.
    - Your exact environment exists.
    - Its Jira installation is on `one-atlas-qjml.atlassian.net` and matches the intended installation ID.
    - `<your-app-id>` matches the UUID in `app.id` in the team’s `manifest.yml`; do not change the manifest to replace this documentation placeholder.
  - If access is denied or the installation is missing/different, stop and contact the maintainer. Do not create a replacement app, uninstall, or target another environment.
  - Validate the code locally:
    ```sh
    docker compose run --rm --no-deps dev npm run validate
    docker compose run --rm --no-deps dev npm run typecheck:frontend
    docker compose run --rm --no-deps dev forge lint
    ```
  - Resolve failures before proceeding. Passing these checks does not verify the hosted database.

## 4. Complete the database preflight and development-data cleanup

- **Current stop point for the five teammate installations**
  - Ask the maintainer to schedule your installation and provide the tested inspection/cleanup procedure for the current revision.
  - The old helper was `src/repositories/devDatabaseMaintenance.ts`, registered temporarily in `src/index.ts`. Neither the helper nor its resolver registration exists now.
  - There is no repository command that currently inspects all migration records/indexes and clears all application tables. Do not invent a `forge sql reset` command or paste SQL into a normal shell.
  - The replacement procedure must prevent ordinary workbook startup requests during inspection. The old preview flag cannot do that anymore.
  - This is a tooling prerequisite, not a requirement for Jason to execute the work personally. Once provided and verified, you can run it with your own credentials and explicitly authorised operator/installation.
- **What that procedure must do, in order**
  - Read and confirm the app, environment, installation and operator identity before any write.
  - Inspect existing tables, migration records, row counts, and duplicate worksheet names/positions.
  - Run the **existing** migration runner in `src/repositories/migrations.ts`.
    - `v3_007_sheets_unique_name` requires unique names within each project.
    - `v3_008_sheets_unique_order` requires unique tab positions within each project.
    - If old development rows block these indexes, explicitly clear the disposable application rows and retry the existing migrations. Do not rewrite migration history or introduce a table-reset design.
    - Installations still on v1 will run the existing `v3_000*` legacy-table replacement steps once; those steps discard v1 data by design.
  - Clear old application data while keeping the updated schema and `__migrations` history.
    - Current application tables: `jira_row_inputs`, `jira_rows`, `sheet_user_state`, `cells`, `sheets`, `projects`.
    - Any legacy table must be inspected and handled by the reviewed procedure, not guessed.
    - Cleanup can partially succeed. On failure, inspect what completed before retrying; do not claim a rollback occurred.
  - Verify and record the result **before creating test worksheets**:
    - No pending migrations and no missing current application tables.
    - All steps in the checked-out migration file recorded as complete: currently 18 through `v3_008_sheets_unique_order`.
    - Both `uq_sheets_project_name` and `uq_sheets_project_order` indexes present; table definitions match the migration code.
    - All six application-table counts are zero; legacy `jira_cell_state` is absent.
    - Rerunning the migration runner applies no additional steps.
  - Remove temporary tooling and its registration before any normal deployment. Keep the verification summary for your environment.
- **Continue only when your installation passes those checks.** An empty chooser in one project does not prove the whole installation is empty. Jason's successful checks do not verify your database.

## 5. Build and deploy the normal application to your environment

- **Terminal — repository root**
  - Check that temporary maintenance code has been removed and that remaining changes are understood:
    ```sh
    git status --short
    git diff -- src/index.ts
    ```
  - Keep the tunnel stopped so the following Jira verification uses deployed code.
  - Build the frontend, validate Forge configuration, and deploy to your own explicit target:
    ```sh
    docker compose run --rm --no-deps dev npm run build:frontend
    docker compose run --rm --no-deps dev forge lint
    docker compose run --rm --no-deps dev forge deploy -e "$TEAM_DEV_ENV"
    ```
  - Confirm the deployment output names your environment before allowing it to continue.
  - `manifest.yml` points at `frontend/dist`: build before deployment so Jira receives the latest UI.
  - `forge deploy` uploads code/configuration; our deployment does not itself call the migration runner. See the [Forge deploy reference](https://developer.atlassian.com/platform/forge/cli-reference/deploy/).
  - If Forge requires an installation upgrade, stop and coordinate with the site administrator. Do not automatically reinstall or approve permission changes. Code-only changes normally do not require reinstalling.

## 6. Open Jira and let the application check its migrations

- **Browser — your installed environment on `one-atlas-qjml.atlassian.net`**
  - Open the intended project's Spreadsheets page for your environment. If several installations have similar labels, confirm the correct entry with the maintainer.
  - The frontend calls `listSheets`; that resolver calls `ensureMigrated()` before reading worksheets.
  - The migration runner checks its history and executes any missing steps. After Step 4, the same revision should have nothing left to apply.
  - Expect the four creation cards, no worksheet tabs, and no Back button on the initial chooser.
  - A loading error is **not** an empty workspace or successful migration. Do not repeatedly click Create to work around it.
- **Terminal — if the deployed app fails**
  - Read recent logs for your environment:
    ```sh
    docker compose run --rm --no-deps dev forge logs -e "$TEAM_DEV_ENV" --since 10m
    ```
  - Send the relevant error, environment and commit ID to the maintainer; exclude credentials/private Jira data. See the [Forge logs reference](https://developer.atlassian.com/platform/forge/cli-reference/logs/).
  - Stop if there are migration/index errors. Rebuilding Docker, reinstalling the app or deleting migration records is not the fix.

## 7. Verify saved worksheets, then resume development

- **Browser — test with disposable Blank Grids**
  - Create a Blank Grid and enter `First sheet` in A1. Wait for **All changes saved**.
  - Use `+` to create another Blank Grid. Confirm its tab is appended; enter `Second sheet` in A1 and wait for Saved.
  - Switch between them. Each must retain its own value, with only the active grid displayed.
  - Type into a cell, then switch tabs without pressing Enter. Return and check that the edit was committed and saved.
  - Reload Jira. Confirm both tabs and their saved values return; the first worksheet opens.
  - Rename a tab, reload, and confirm the name persists. Try the other tab's name and check the conflict dialog.
  - Cancel a Delete and confirm nothing changes. Confirm deletion of a disposable sheet and reload to check it stays removed without changing the remaining sheet.
  - Delete the last disposable sheet if you want an empty chooser for that project. This does not prove every installation table is empty again; the clean-database evidence is the Step 4 record.
  - The other three creation workflows remain “Not yet available”. Toolbar/JQL refinements remain separate work.
- **Record completion for your own environment**
  - Environment and verified installation ID.
  - Git commit and deployment success.
  - Database verification: no pending migrations, expected indexes, zero counts **before testing**.
  - Jira checks passed, or the exact failing step. Test worksheets mean the database is no longer empty afterward.
- **Resume normal local development**
  - Use your normal task branch; do not start editing on `main`.
  - Check your private `.env` still targets your own environment, then run in Terminal 1:
    ```sh
    docker compose up
    ```
  - Local and deployed code use the same backend-connected workbook and that installation's hosted database. Stopping Docker does not clear Forge SQL; it returns your browser to the last deployed code.

## What changes the database, and what does not?

- **`git pull`:** Downloads code, including migration definitions. It does not contact Forge SQL.
- **Docker build/npm installation/frontend build:** Prepares tools and UI assets. It does not update or clear Forge SQL.
- **`forge deploy`:** Uploads the backend and built UI to the chosen environment. In this app, deployment alone does not apply migrations.
- **Opening the updated app:** `listSheets` invokes the migration runner through the hosted backend, or through the tunnel if running. The SQL still executes against Atlassian-hosted storage.
- **Migrations:** Apply missing schema steps and record them. They are not a general “clear all data” action; the historical v1-to-v3 replacement is explicitly destructive.
- **Scheduled cleanup:** Deletes application rows using separately prepared tooling and retains schema/migration history. Never assume uninstalling or stopping Docker performs it.
