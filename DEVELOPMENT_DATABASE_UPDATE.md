# Temporary development database update

## Status and boundaries

**23 October 2026: Jason's `development` database update and cleanup passed.** The user ran the Console calls against the controlled tunnel and supplied the results: `v3_007` and `v3_008` applied, both unique-index checks passed, all six table counts became zero, and a second migration call returned `appliedMigrations: []`, `pendingMigrations: []`, `allApplicationTablesEmpty: true`. This is hosted evidence supplied by the user, not direct browser verification by Codex. Full column-definition review remains unverified. The user subsequently confirmed the connected Jira smoke test: empty chooser, creation of two Blank Grids in appended tab order, distinct A1 values, saved-state feedback, switching, and reload with the first worksheet selected and both values retained. These were manual checks through the local tunnel, not a deployed-build check. The database now contains verification worksheets; the zero-row result above records its state before testing. The user also confirmed that typing in an active B1 editor, switching tabs without Enter, returning and reloading preserves the committed value. The user confirmed the query-targeting check: the first sheet received the query result, the second sheet retained its manual value, and both survived reload. This does not establish that the query completed after switching; response timing was not measured. The user reported unfinished JQL UI and a bug, explicitly deferred to another branch. The user also confirmed refresh targeting: the second sheet retained its manual value, while the first retained its query result and unrelated manual values. Refresh completion timing relative to switching was not measured. Concurrent creation still needs hosted verification.

The temporary resolver, its registration and focused test have now been removed, and its tunnel has stopped. Local preview is disabled for connected-mode testing. **The maintenance Console commands below record the completed procedure; they are not available in the normal app.** Reintroduce and test the same guarded temporary helper only for a scheduled teammate window, then remove it again before deployment. Do not run another cleanup after creating verification worksheets unless that deletion is intended.

Teammate activity must be confirmed stopped before enabling any other target. Production and staging are excluded and were not modified.

Forge SQL is hosted by Atlassian, including when the backend runs through a tunnel. Each installation has its own database; cleanup covers all Jira projects within that installation. Docker shutdown does not delete this database. Uninstalling is not a cleanup procedure.

`src/repositories/migrations.ts` queues the existing schema steps. Sheet resolvers call `ensureMigrated()` when invoked; deployment/tunnel startup alone does not execute these steps. `__migrations` records completed steps. The temporary resolver calls the same runner directly so a second verification call is not skipped by the warm-process cache.

| Environment | Installation on one-atlas-qjml.atlassian.net | Status |
| --- | --- | --- |
| development | c69b5d12-0f13-421f-9d59-b8c9b3fe4d3c | Database checks passed; user-confirmed Jira creation/edit/switch/reload smoke test, unfinished-edit switching, query and refresh targeting passed; concurrent creation unverified |
| andy-dev | 36b62806-cae5-44e3-9d8b-dc21b868dae4 | Awaiting teammate pause |
| zack-dev | 0f60afe8-058c-4eff-b14f-17a11ae99fe6 | Awaiting teammate pause |
| unaiza-dev | 2b8fdcc5-ee55-4b79-b763-ef48aa9746c7 | Awaiting teammate pause |
| regan-dev | 3e0d7b19-4587-4001-8fdb-e0f376c5d0c5 | Awaiting teammate pause |
| arshia-dev | 50938130-3a5a-41ce-8b27-779b01d9d891 | Awaiting teammate pause |

`guangsi-dev` has no installation in the verified CLI inventory and is not a cleanup target. Recheck IDs if an installation changes. Do not bypass the allowlist to force a match.

## 1. Verify identity and start a controlled tunnel

From the repository root, with Docker running and the existing private credentials configured:

```sh
docker compose run --rm --no-deps dev forge whoami
docker compose run --rm --no-deps dev forge environments list
docker compose run --rm --no-deps dev forge install list
```

Confirm the exact app/environment/installation before proceeding. The operator account ID must come from `forge whoami`, not a client-supplied identity. No credentials should be pasted into chat or committed.

Keep `frontend/.env.development.local` set to `VITE_WORKSPACE_PREVIEW=true` while inspecting/cleaning. Close other app tabs and stop other activity/tunnels targeting this installation. The tool is not a distributed maintenance lock; other users' deployed requests are not intercepted by your tunnel.

Stop the ordinary development service, then start one temporary foreground container. Replace `YOUR_ACCOUNT_ID` below with the verified account ID (not an API token). For teammates, replace both the environment and installation together using the table above, only after their maintenance window is agreed.

```sh
docker compose stop dev
docker compose run --rm --service-ports \
  -e FORGE_ENVIRONMENT=development \
  -e FORGE_USER_VAR_DEV_SQL_MAINTENANCE=c69b5d12-0f13-421f-9d59-b8c9b3fe4d3c \
  -e FORGE_USER_VAR_DEV_SQL_OPERATOR_ACCOUNT_ID=YOUR_ACCOUNT_ID \
  dev
```

Forge exposes `FORGE_USER_VAR_*` to the tunnel runtime without that prefix. Do not save these flags as hosted Forge variables or modify Compose startup. The helper requires the allowlisted app/environment/installation, matching enablement flag and authenticated operator for every action.

Wait for Vite and the tunnel to report readiness. Open the intended environment's project Spreadsheets page in Jira, signed in as the same operator.

## 2. Inspect, migrate and clear (separate actions)

In Chrome DevTools **Console**, select our Custom UI iframe's execution context, not Jira's top frame. The iframe loads this app from the local Vite server through Forge. Run:

```js
var maintenanceInvoke = await (await import('/src/api/bridge.ts')).loadInvoke();
var inspection = await maintenanceInvoke('developmentDatabaseMaintenance', { action: 'inspect' });
console.log(inspection);
```

This only reads SQL. Confirm `target.name`, `target.environment`, `target.installation`, tables, migration names, columns, indexes, counts and duplicate groups. Stop on unexpected schema or query errors; do not guess a successful result. An empty row count for one project is not proof the entire installation is empty.

For Jason's installation, run the existing migrations:

```js
console.log(await maintenanceInvoke('developmentDatabaseMaintenance', {
  action: 'migrate',
  confirmInstallation: 'c69b5d12-0f13-421f-9d59-b8c9b3fe4d3c'
}));
```

If duplicate names/positions block the unique-index steps, clear disposable rows with the action below, then retry migrations. Otherwise clear after migrations succeed. Historical v3 migrations retain their existing legacy table replacement; the helper adds no schema-reset operations.

```js
console.log(await maintenanceInvoke('developmentDatabaseMaintenance', {
  action: 'clear',
  confirmInstallation: 'c69b5d12-0f13-421f-9d59-b8c9b3fe4d3c'
}));
```

The action uses separate `DELETE FROM` statements for existing application tables only: legacy `jira_cell_state` if present, then `jira_row_inputs`, `jira_rows`, `sheet_user_state`, `cells`, `sheets`, `projects`. It never deletes `__migrations`, drops tables, changes indexes or executes SQL supplied by the caller. Deleting projects also resets numbering when projects are recreated.

Cleanup is not transactional. A failure reports which tables were already cleared and stops; inspect before retrying. A retry is safe only while app activity remains paused. A migration failure never automatically triggers cleanup. For rate-limit errors, wait for the rate-limit window before retrying; do not loop calls or delete migration checkpoints.

## 3. Verify before creating test data

- `pendingMigrations` and `missingTables` are empty; all 18 steps through `v3_008_sheets_unique_order` are present.
- `allApplicationTablesEmpty`, `uniqueNameIndex` and `uniqueOrderIndex` are true; all six current counts are zero.
- `legacyTablePresent` is false. Inspect returned column definitions against the existing v3 migration definitions; migration records alone do not prove there is no schema drift.
- Run `migrate` a second time: `appliedMigrations` must be `[]`.
- Save the inspection summary for this specific target; do not mark other environments verified by association.

## 4. Remove tooling, then verify connected Jira

Stop the temporary container with Ctrl+C. Remove the temporary import/registration in `src/index.ts`, `src/repositories/devDatabaseMaintenance.ts` and its focused test once maintenance use is complete. The flags disappear when the one-off container stops. **Never deploy while the temporary resolver remains in the source tree.**

Set `VITE_WORKSPACE_PREVIEW=false` locally, then run normal `docker compose up` with the private `.env` targeting `development`. Verify empty chooser/no tabs/no Back; create two Blank Grids; edit both; switch with an unfinished edit; reload; check independent saved values, appended tab order, query/refresh targeting and the 24px bottom gap. The database contains test worksheets after these tests, so record the clean result first.

No deployment or reinstall is part of the cleanup. A later separately approved normal deployment is needed for the latest backend/frontend to remain active without the tunnel. Code-only deployment normally needs no installation upgrade; do not upgrade permissions or reinstall automatically.

Repeat for the other five installations only after the personal procedure succeeds and each owner pauses activity. If another operator must run it, use their verified account ID and credentials. CLI inventory access does not prove deployment/tunnel/site permissions. Retain this procedure for handoff; temporary code can be reapplied for the scheduled window, never deployed.

## Discord handoff

- We're applying the latest worksheet database updates and clearing old development data. Production/staging are untouched.
- Jason's environment goes first. Wait until your environment is scheduled.
- Stop your tunnel/Docker development and close its Spreadsheets page during that window.
- Do not uninstall or try a database reset. We'll keep the schema and its update history.
- Resume only after your installation's empty-table/schema checks pass. Then create two sheets, edit, switch and reload to verify separate saved values.
- Deployment of the normal updated app is separate; the temporary cleanup code must never be deployed.
