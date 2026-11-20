# Release and CI

## Production release

`production` is the stable, integrated build of `main`. It's what the client demos and the final hand-in use. It's already installed on `one-atlas-qjml`, so a normal code-only release only needs a deploy. Merging to `main` doesn't deploy anything on its own.

The production page is `https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/<app-id>/<environment-id>`. [setup.md](setup.md#how-the-forge-pieces-fit) explains where the IDs come from.

Production deploys are maintainer-only, and only ever from an integrated, clean `main`.

**With host tools,** from the repo root:
```bash
git switch main
git pull
git status                  # must be clean
npm run validate:forge
forge deploy -e production
```

**With Docker:**
```bash
docker compose down
git switch main
git pull
git status                  # must be clean
docker compose run --rm dev npm run validate:forge
docker compose run --rm dev forge deploy -e production
```

Then open the production page and smoke-test the features that changed.

If the release changes Forge scopes, follow [When Forge scopes or permissions change](development.md#when-forge-scopes-or-permissions-change), with `-e production` on the deploy. A site admin then upgrades the production installation if it shows as outdated.

## CI

`.gitlab-ci.yml` checks the code on every merge request and on branch pushes, including `main`. When an MR is open, the duplicate branch-push pipeline is skipped. CI never deploys, so production deploys stay manual (above).

There are two jobs:
- **`validate`** (`node:24-alpine`) runs `npm run install:all`, then `npm run validate`.
- **`browser`** (`node:24-bookworm`, because Chromium needs glibc) installs the frontend packages and Playwright's Chromium, then runs `npm run test:browser --prefix frontend`. Traces from failed tests are kept as job artifacts for a week.

Neither job needs Forge credentials or Docker.

### The validate scripts

| Script | Runs | Needs |
|---|---|---|
| `npm run validate` | `npm run lint && npm run typecheck:backend && npm test && npm run build` | Nothing |
| `npm run validate:forge` | `validate`, then `forge lint` | A Forge login with app access |
| `npm run validate:browser` | `validate`, then the browser suite | Host only. Run `npx playwright install chromium` once; it takes about 45 seconds |

They all stop at the first failure. None of them installs dependencies, starts a server, deploys or touches Git. The frontend build also type-checks the frontend app, tooling and tests.

Before you push:
- **With host tools:** run `npm run validate:browser`. Add `npm run validate:forge` if Forge files changed.
- **With Docker:** run `docker compose exec dev npm run validate:forge`.

### Merge rules

A merge request needs all three:
- CI passes.
- The code review passes.
- The review in Jira passes.

CI doesn't replace testing in Jira.

`.gitlab-ci.yml` can't enforce these rules by itself. A GitLab Maintainer or Owner has to set:
- **Pipelines must succeed:** on, under Settings → Merge requests → Merge checks (on older versions, Settings → General).
- **Skipped pipelines are considered successful:** off.
- **`main` protected,** with direct pushes not allowed.

Then check that a real MR can't merge when its pipeline is missing, pending or failed. Neither the pipeline nor these settings have been confirmed on the GitLab server yet.

A later improvement would be a manual production-deploy job that runs after a green `main` pipeline, with protected, masked Forge credentials. Until that exists, release by hand as described above.
