# Deployment

This guide explains how to **publish an application version to Atlassian Forge** and verify that Jira is using the published version. It is for maintainers with permission to deploy. **Tutors do not need to deploy anything to use the team's existing production application.** See the [README](../README.md#getting-started) for hosted access and independent installation options.

For first-time setup, use the appropriate guide in the [setup guides](../README.md#getting-started). Those guides cover creating a new Forge app, installing it on Jira and starting a development tunnel. For tests and coverage, see [TESTING.md](TESTING.md).

## 1. Understand what a deployment changes

| Action | What happens | Does your computer need to stay on? |
|---|---|---|
| `forge tunnel` | Your Jira requests use your local development code temporarily. **Nothing is published.** | **Yes**, while previewing local code. |
| `forge deploy -e <environment>` | Publishes backend code and the **already-built** `frontend/dist` assets to the named Forge environment. | **No**, after deployment. |
| `forge install` | Connects an already-deployed Forge environment to a Jira site. Usually done **once per site and environment**. | **No**. |
| `forge install --upgrade` | Updates an existing Jira installation when a new app version or permission change requires approval. | **No**. |

**A deployment is not an installation.** An app must be deployed before its environment can be installed on Jira. A normal code-only update to an already-installed environment needs `forge deploy`, not another `forge install`.

**Stopping the tunnel does not deploy local code.** When it stops, Jira uses the last deployed version of that environment. To check the published result, stop Vite/the tunnel and reopen the Jira page.

Forge SQL data remains hosted by Atlassian and is separate for each Forge environment. This is not a standalone localhost application.

## 2. Choose the correct target

| Target | Purpose | Who should deploy? |
|---|---|---|
| Your assigned **development** environment, such as `andy-dev` | Publish changes for review or test the built application without a tunnel. | The contributor assigned that environment. |
| Team **production** environment | Stable integrated release used for client demonstrations and final marking. | An authorised maintainer, using reviewed, integrated `main`. |

The team Jira site is `one-atlas-qjml.atlassian.net`, and the marking project is `MSD`. The production Spreadsheets page is linked from the [README](../README.md#getting-started). **Staging is not part of the current release workflow.**

**Before any deploy:** Confirm that `manifest.yml` contains the intended **Forge app ID**. If you previously followed a `NEW_APP` guide, its `forge register` step changed your local `manifest.yml` to a *different* app. Do not deploy that copy to the team's production environment. Never run `forge register` to fix a deployment problem with the existing team app.

Deploying requires Forge app contributor/deployment access. Upgrading or installing on Jira can also require Jira app-installation permission. Merely having Jira User access is not sufficient for deployment.

## 3. Pre-deployment checks

Run commands from the **repository root**, which contains `manifest.yml` and `package.json`.

1. **Identify the target environment and source revision.** For team production, use the committed, integrated `main`, not an unfinished feature branch. If working from a submitted ZIP with no Git history, do not assume it is a safe source for a new production release: confirm the intended revision with the maintainer.
2. **Check the Forge app and account.** Confirm you are authenticated to the intended Forge app, rather than another app you registered independently.
3. **Make sure the development tunnel is stopped** before assessing the deployed snapshot. For Docker, run `docker compose down` before the deployment commands.
4. **Validate and build the frontend before deploying.** `forge deploy` uploads `frontend/dist` but does **not** run the Vite build for you. The repository's `npm run validate:forge` runs code validation, tests, the frontend build and Forge lint.
5. **Resolve all failures before continuing.** A successful local tunnel, or an unverified GitLab CI configuration, is not proof that the built and deployed app works.

Check identity and available environments using the commands appropriate to your chosen tools:

**Without Docker** (Node.js, dependencies and Forge CLI already installed):

```bash
forge whoami
forge environments list
forge install list
```

**Docker** (Docker image/dependencies already prepared; private `.env` credentials configured):

```bash
docker compose run --rm dev forge whoami
docker compose run --rm dev forge environments list
docker compose run --rm dev forge install list
```

**Expected result:** Your authorised Atlassian account and intended Forge app environments appear. For an existing installation, confirm the intended Jira site and environment in the installation list. If the app or environment is wrong or access is missing, **stop** rather than trying another environment or registering a new app.

## 4. Publish changes to your development environment

Use this when you want another person to test your changed code, or want to verify its **deployed** build instead of a local tunnel preview.

1. Stop any running tunnel. Ensure you are on the intended committed revision.
2. Run **one** of the following command sequences, replacing `YOUR_DEV_ENVIRONMENT` with your assigned environment name (for an independently registered app, this may be `development`).

**Without Docker:**

```bash
npm run validate:forge
forge deploy -e YOUR_DEV_ENVIRONMENT
```

**Docker:**

```bash
docker compose down
docker compose run --rm dev npm run validate:forge
docker compose run --rm dev forge deploy -e YOUR_DEV_ENVIRONMENT
```

3. Confirm Forge reports a successful deployment **to that exact environment**. If this is the first deployment, you must also install it on the intended Jira site using the applicable `EXISTING_APP` or `NEW_APP` setup guide. Do not install it again for normal code-only updates.
4. **With the tunnel stopped**, open the matching **development** Spreadsheets page in Jira. The team's production page is not the right place to check a personal development deployment.
5. Test the feature that changed and the relevant persistence flow. See [TESTING.md](TESTING.md#6-manual-testing-in-jira).

**Expected result:** The published version runs in Jira after Docker/Vite/the tunnel has stopped. Other authorised users of the installed environment can see the deployed code, without running your local development tools.

## 5. Publish a release to team production

**Production is maintainer-only.** This publishes the team's final integrated application for clients and tutors. Do not use these commands for an independently registered app, and do not deploy an unfinished branch.

### A. Confirm the source and access

1. Stop running development tunnels and verify that the checkout is the team's registered app, not a newly registered independent copy.
2. Use the intended final revision of `main`. When working in the team's Git repository:

   ```bash
   git switch main
   git pull --ff-only origin main
   git status
   ```

   **Expected result:** You are on `main`, up to date, and the working tree is clean. If Git reports uncommitted changes, a conflict, or an unexpected revision, **stop**. Confirm the submitted/release commit before proceeding.
3. Confirm the Forge account has permission to deploy to `production`. Verify that `forge install list` shows the team's **production** environment on `one-atlas-qjml.atlassian.net`.
4. Check the GitLab pipeline and approvals for the intended revision. The repository's CI configuration does **not** itself deploy production, and a configured merge rule does not prove it is enforced. Do not describe CI as passed until its real pipeline result is verified.

### B. Validate and deploy

Choose **one** method. All commands run from the repository root.

**Without Docker:**

```bash
npm run validate:forge
forge deploy -e production
```

**Docker:**

```bash
docker compose down
docker compose run --rm dev npm run validate:forge
docker compose run --rm dev forge deploy -e production
```

**Expected result:** Validation passes, and Forge confirms deployment **to `production`**. `validate:forge` builds the current frontend first. Do not run `forge deploy` after a failed build/test, or from a stale `frontend/dist`.

### C. Check installation and verify the release

1. Run `forge install list` using the same host/Docker method as in Section 3. The intended environment is `production` and the site is `one-atlas-qjml.atlassian.net`.
2. If the installation is **up to date**, no reinstall is needed. If Forge reports an **out-of-date installation** following a permission/major-version change, follow Section 6 and obtain the necessary administrator approval.
3. **Keep the Forge tunnel stopped.** Open the [production Spreadsheets page](../README.md#getting-started) in Jira project `MSD` using an account with ordinary Jira User access.
4. Verify the changed features. As a basic persistence check, edit a permitted cell, wait for the save status, then **reload the browser page** and confirm the value remains. Use the relevant manual cases in [TESTING.md](TESTING.md#6-manual-testing-in-jira).
5. Confirm the app is still accessible after the local tools/container stop. If access or behaviour fails, do **not** describe the release as verified; investigate logs and the deployed environment (Section 7).

**Merging to `main` does not deploy to Forge.** A successful `forge deploy -e production` also does not, on its own, prove that the installed Jira app works. The Jira smoke test completes release verification.

## 6. Forge scope changes and installation upgrades

Changing scopes or other major-version-sensitive settings in `manifest.yml` can require **both a deploy approval and a Jira installation upgrade**. These are different operations.

1. Review the intended scope change and its security implications. Do not bypass checks with `forge deploy --no-verify`.
2. Run the normal validation and deployment for the exact target environment. If Forge blocks the deploy and explicitly requests `MAJOR_VERSION_RULE` approval, a maintainer can approve that *specific* change, for example:

   ```bash
   forge deploy -e production --approve MAJOR_VERSION_RULE
   ```

   Docker equivalent:

   ```bash
   docker compose run --rm dev forge deploy -e production --approve MAJOR_VERSION_RULE
   ```

   **Do not run this approval command unless the CLI actually requests it and the change is authorised.** For a development environment, replace `production` with that exact development environment.
3. Check `forge install list` for the intended Jira site and environment. If the installation is out of date, a person authorised to upgrade the app on Jira runs:

   **Without Docker:**

   ```bash
   forge install --upgrade -e production -s one-atlas-qjml.atlassian.net -p Jira
   ```

   **Docker:**

   ```bash
   docker compose run --rm dev forge install --upgrade -e production -s one-atlas-qjml.atlassian.net -p Jira
   ```

   Replace `production` and the site hostname if upgrading a **development** installation. Review and approve the scopes in the CLI. If Jira permission is missing, ask an authorised site/app administrator; do not keep retrying with another environment.
4. Check installation status again and retest the deployed application with the tunnel stopped.

**Normal code-only deployments do not require repeated installation or scope approval.**

## 7. Failures, logs and recovery

| Symptom | What to check |
|---|---|
| Deployed Jira page still shows old UI | Was the frontend built before `forge deploy`? Is the tunnel stopped? Is this the correct app, site and environment? Rebuild, validate and redeploy only to the intended target. |
| Works through tunnel but not after deployment | The tunnel previews local code. Verify `frontend/dist`, Forge deploy result and the actual installed Jira page. Run the deployed-build/manual tests. |
| Spreadsheets page missing | Verify both deployment **and** installation on the correct Jira site/environment, then check project access. |
| Scope/consent or out-of-date error | Review Section 6; check whether an installation upgrade is needed. |
| Saved data missing or doesn't persist | Verify the environment first, since environments have different databases. Inspect Forge logs and SQL migration errors. **Do not delete/reset Forge SQL as a first fix.** |
| New code causes regressions | Stop further releases, capture the failed steps and logs, and plan a fix or a known-good redeployment after checking database/migration compatibility. Do not assume a code redeployment reverses SQL migrations. |

To inspect recent backend logs, run one of the following (choose the affected environment):

**Without Docker:**

```bash
forge logs -e production --since 30m
```

**Docker:**

```bash
docker compose run --rm dev forge logs -e production --since 30m
```

These show Forge application logs, **not** browser console messages. For frontend failures, inspect the browser developer console/network panel as well. Use the [Atlassian Forge developer console](https://developer.atlassian.com/console/myapps/) if the CLI logs are insufficient.

The backend uses **lazy Forge SQL migrations**: deploying code does not automatically migrate each environment's database. Pending migrations run when a database-backed resolver is first used. Failed or partially completed multi-step operations may need careful reconciliation. See [BACKEND.md](reference/BACKEND.md) for the current migration, persistence and retry constraints.

## 8. CI and release ownership

- The earlier release guide describes code-validation and Playwright browser CI jobs, but an older README documents only validation. **Verify the actual job list in the submitted `.gitlab-ci.yml` and the GitLab pipeline before claiming either is enforced.** The documented jobs do **not publish a Forge version**. See [TESTING.md](TESTING.md#5-coverage-and-ci) for test commands, coverage and limitations.
- Production deployment is **manual** in the documented workflow. The existence of CI configuration does not confirm that a given pipeline passed or that GitLab blocks merging on failures; verify those settings in GitLab.
- Only a designated maintainer should deploy the integrated `main` revision to production. Do not paste Forge API tokens into Git, docs, logs or screenshots.
- After a successful release, record which Git commit was deployed, which Forge environment received it and who verified the result. Use GitLab release/commit notes rather than maintaining a historical release log in this guide.

## Official Forge references

- [Deploy an app](https://developer.atlassian.com/platform/forge/cli-reference/deploy/)
- [Install or upgrade an app](https://developer.atlassian.com/platform/forge/cli-reference/install/)
- [Forge environments](https://developer.atlassian.com/platform/forge/environments-and-versions/)
- [Forge logs](https://developer.atlassian.com/platform/forge/cli-reference/logs/)
