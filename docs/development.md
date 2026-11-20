# Development workflow

The day-to-day loop with host tools, from starting a branch to merging it. The Docker version of the same loop is in [docker.md](docker.md#docker-end-to-end-task-workflow). If you haven't set up yet, start with [setup.md](setup.md).

Ground rules:
- Never work directly on `main`.
- Don't copy another pair's unfinished files across by hand. Integrate through committed branches and merge requests.

## 1. Start a branch from an up-to-date `main`

```bash
git switch main
git pull
git switch -c <type>/<ticket>-<short-description>
```

For example, `feature/W18DCHERRY-12-jql-builder` or `fix/W18DCHERRY-18-grid-editing`. Keep each branch to one Jira ticket or one closely related task.

## 2. Develop against Jira

Run these from the repo root, in two terminals:

```bash
npm run dev --prefix frontend   # terminal 1: Vite
forge tunnel                    # terminal 2: serves your local code in Jira
```

Open your environment's **Spreadsheets** page on `one-atlas-qjml`, and edit `frontend/` or `src/`. Frontend changes hot-reload; refresh Jira if one doesn't. You don't need to build or deploy after each edit while the tunnel runs.

## 3. Check and commit

```bash
npm run validate:forge   # lint, typecheck, tests, build, then forge lint
```

Fix every failure. Before opening a merge request, also run `npm run validate:browser` (see [testing.md](testing.md)). Then review and commit:

```bash
git status
git diff
git add .
git commit -m "<type>: <short description>"
```

Commit types are `feat`, `fix`, `chore` (setup, config, dependencies), `docs`, `refactor` (no behaviour change) and `test`.

## 4. Bring in the latest `main`, then deploy and recheck

Stay on your branch:

```bash
git pull --no-rebase origin main
```

If there are conflicts:
1. Run `git status` to see the conflicted files, and resolve each one.
2. Run `git add <resolved-files>`, then `git commit`.

Then run `npm run validate:forge` again, and deploy the result to your own environment:

```bash
forge deploy
```

**Stop your tunnel first,** or your own Jira requests keep using your local code. Then retest the feature on your environment's page. Fix anything broken before you push.

## 5. Push and open a merge request

```bash
git push -u origin <branch>   # later pushes: git push
```

Open a merge request from your branch into `main`, and reference the Jira ticket. Your pair does two reviews:
- **In Jira:** they open your deployed environment and try the feature.
- **The code:** they review the diff in GitLab.

If the code changes after review, run the checks again, `forge deploy`, retest with the tunnel stopped, push, and ask for another review.

Merge only when CI, the Jira review and the code review have all passed. Tick **Delete source branch**, then update the Jira ticket.

## 6. After the merge

```bash
git switch main
git pull
git fetch --prune
git branch -d <old-branch>
```

If `-d` refuses but the MR is definitely merged, `git branch -D <old-branch>` removes it anyway. Only create your next branch when you start the next task.

## Switching branches mid-task

1. Commit your work, or deliberately stash it.
2. Stop Vite and the tunnel.
3. Switch, and catch up:
   ```bash
   git switch <other-branch>
   git pull --ff-only                 # if it has a remote branch
   git pull --no-rebase origin main   # only if you need the latest main in it
   ```
4. If its lockfiles changed, run `npm run install:all` again.
5. Restart `npm run dev --prefix frontend` and `forge tunnel`.

**Ending the day:** commit and push anything that should be shared, then stop `npm run dev` and `forge tunnel`.

**Picking it up again:** `git switch <your-branch>`, run `git pull --ff-only` if the remote moved, and start both again.

## When Forge scopes or permissions change

Normal code changes never need this.

1. Changing scopes in `manifest.yml` can make `forge deploy` ask for major-version approval.
2. Read the requested scope change first.
3. If it's intended and Forge asks for `MAJOR_VERSION_RULE`, run:
   ```bash
   forge deploy --approve MAJOR_VERSION_RULE
   ```
4. If the Jira installation then shows as outdated, a site admin runs `forge install --upgrade` for that environment.
