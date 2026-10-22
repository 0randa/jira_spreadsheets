# Update your development Forge SQL database

- **Team goal:** Give each development installation the latest schema and clear old application data.
  - **Schema updates:** Our existing migration runner applies missing updates when the app opens. Normally, no temporary helper or Chrome Console commands are needed.
  - **Data cleanup:** Emptying an already-current database is separate. It still needs a verified cleanup operation; migrations do not generally clear data.
  - **Current limitation:** No built-in SQL cleanup command or arbitrary SQL-write action was found in the verified Forge CLI and official documentation. `forge console` opens the Developer Console; `forge storage` manages custom-entity indexes. See the [CLI storage reference](https://developer.atlassian.com/platform/forge/cli-reference/storage/) and [SQL console documentation](https://developer.atlassian.com/platform/forge/monitor-sql-metrics/).
- **Targets:** Only your team's selected development installation on `one-atlas-qjml.atlassian.net`.
  - Do not touch production, staging, unrelated apps or another teammate's installation.
  - Cleanup removes this app's data across all projects in that installation, not Jira issues. Do not assume uninstalling the app resets Forge SQL.

## 1. Stop development and pull the agreed code

- Stop your Forge tunnel and close your installation's Spreadsheets pages. Everyone using that installation must pause before cleanup.
  - If using Docker, run `docker compose down`.
- From the repository root, check for local work before pulling:
  ```sh
  git status --short
  git branch --show-current
  ```
  - Preserve unfinished work through the team's normal Git workflow; do not discard it.
  - Once the maintainer confirms the required changes are merged into `main`, run:
    ```sh
    git switch main
    git pull --ff-only origin main
    git rev-parse --short HEAD
    ```
  - If the work is still on a review branch, use the maintainer's agreed revision instead. Record the commit ID.
- Use the existing [local setup](README.md#2-first-time-setup) or [Docker setup](README.md#docker-first-time-setup); synchronise dependencies with `npm run install:all` when required.
  - Commands below use the locally installed CLI. For Docker, prefix each `forge` or `npm` command with `docker compose run --rm --no-deps dev`; for example, `docker compose run --rm --no-deps dev forge whoami`. Keep the development service stopped.

## 2. Confirm your environment and installation

- Use your own environment:

  | Teammate | Environment |
  | --- | --- |
  | Jason | `development` |
  | Andy | `andy-dev` |
  | Zack | `zack-dev` |
  | Unaiza | `unaiza-dev` |
  | Regan | `regan-dev` |
  | Arshia | `arshia-dev` |

- Set your target in the terminal; replace Andy's example with your own environment:
  ```sh
  TEAM_DEV_ENV=andy-dev
  forge whoami
  forge environments list
  forge install list
  ```
  - Confirm your account and the installation matching your environment and `one-atlas-qjml.atlassian.net`, under the app identified by `manifest.yml`.
  - Record that installation privately as `<your-installation-id>`; do not commit real installation IDs or credentials to this guide.
  - If access or the installation is missing, contact the maintainer. Do not create a replacement app or reinstall.
  - Use the same terminal for subsequent commands. Explicit `-e "$TEAM_DEV_ENV"` selects the target; the Docker `.env` is not the CLI's default deployment setting.

## 3. Check an unverified database before opening the updated app

- **Existing installations need the preflight documented in [BACKEND.md](BACKEND.md#database-repositoriesmigrationsts).** Opening the app can immediately start migrations.
  - `v3_007` requires unique worksheet names within each project.
  - `v3_008` requires unique worksheet positions within each project. Its read-only preflight is:
    ```sql
    SELECT project_id, sheet_order, COUNT(*) AS tab_count
    FROM sheets
    GROUP BY project_id, sheet_order
    HAVING COUNT(*) > 1;
    ```
  - This is SQL for an authorised database operation, not a shell command. The repository currently has no self-service preflight command. For an unverified installation, ask the maintainer to arrange the check before continuing.
  - If duplicates exist, stop and agree how to handle them. Old development data may be discarded through the reviewed cleanup procedure; do not silently reset tables or change migration history.
  - Jason's completed checks do not verify a teammate's installation.

## 4. Deploy and apply the existing migrations

- After the preflight passes, keep the tunnel stopped and run from the repository root:
  ```sh
  npm run validate
  npm run typecheck:frontend
  forge lint
  forge deploy -e "$TEAM_DEV_ENV"
  ```
  - Stop on validation failures. `npm run validate` includes the frontend build required by `manifest.yml`'s `frontend/dist` resource.
  - Deployment uploads code and configuration; it does not call our migration runner. Code-only updates normally need no reinstall. If Forge requires an installation upgrade, coordinate with the site administrator.
- Open your environment's Spreadsheets page in Jira.
  - Startup calls `listSheets`, which calls `ensureMigrated()` in `src/repositories/migrations.ts`. It applies missing steps and retains completed migration records.
  - Existing worksheets may remain: schema updates alone do not mean the database is empty. The historical v1-to-v3 replacement migrations explicitly discard legacy data when first applied.
  - If loading fails, inspect logs and report the error rather than repeatedly creating sheets:
    ```sh
    forge logs -e "$TEAM_DEV_ENV" --since 10m
    ```

## 5. Clear old development data separately

- **Awaiting a verified cleanup procedure:** The current repository has no command to clear all application tables. The team goal is not complete until this step is performed and verified.
  - Do not reuse removed helper commands. No new maintenance tool is introduced by this guide.
  - Pause activity again and confirm the exact development installation before cleanup.
  - The procedure must clear `jira_row_inputs`, `jira_rows`, `sheet_user_state`, `cells`, `sheets` and `projects`, retaining the current schema and `__migrations` history.
  - If duplicates block Step 4, the reviewed cleanup must happen first, followed by the existing migrations. No new table-reset design is needed.
  - On failure, inspect what completed before retrying; do not assume deletion rolled back.

## 6. Verify the database and saved worksheets

- **Developer Console:** Open [developer.atlassian.com/console](https://developer.atlassian.com/console/myapps/), select the team app, then **Storage → SQL → Manage → Schema details** for your environment and site.
  - Inspect successful migrations and the current table definitions. The current migration file has 18 steps through `v3_008_sheets_unique_order`.
  - The console also provides table-data inspection on supported development sites, with some field types hidden. It is not a documented general SQL-write console. See [Monitor SQL](https://developer.atlassian.com/platform/forge/monitor-sql-metrics/).
  - The verified cleanup procedure must additionally confirm no pending migrations, both unique indexes (`uq_sheets_project_name` and `uq_sheets_project_order`), all six application tables empty, the legacy `jira_cell_state` table absent, and no additional steps on a migration rerun. An empty chooser in one project is insufficient proof.
- **Jira, after clean-database verification:** Test your deployed environment with the tunnel stopped.
  - Confirm the empty four-card chooser, with no tabs or Back button.
  - Create two Blank Grids, enter different values, wait for **All changes saved**, switch tabs and reload. Confirm appended tab order and independent saved values.
  - Switch while editing a cell; return and confirm the edit was saved.
  - Rename and reload; check the duplicate-name conflict. Cancel deletion, then confirm deletion of a disposable sheet and reload. Remaining values must stay unchanged.
  - The other three creation workflows remain unavailable. Test worksheets mean the database is no longer empty after these checks.
- **Record and resume:** Share your environment, commit ID, migration/cleanup result and Jira check results with the team.
  - Resume development on your task branch, with your own environment selected. Stopping Docker does not clear SQL; Jira returns to the last deployed code.
