# Docker

One `dev` container runs Node 24, npm, Forge CLI 14.2.0, Vite and the Forge tunnel, so you don't need any of them on your machine. Jira and Forge SQL are still hosted by Atlassian. To use the tunnel, you need your own Forge credentials and a personal environment that's already installed. The host-tools version of this guide is [development.md](development.md).

## How the container works

- **Image:** `Dockerfile` builds from `node:24-bookworm-slim` for your machine's architecture.
  - The container runs as a non-root user.
  - The image holds no app source and no credentials.
  - Forge analytics are turned off, so startup doesn't stop to ask about them.
- **Files:** `compose.yaml` mounts your working tree, so source edits show up straight away. The root and frontend `node_modules` live in their own named volumes, so the container never uses your host's packages.
- **`docker compose up`** runs `docker/start-dev.mjs`:
  - It checks your dependencies and settings.
  - It waits up to 30 seconds for Vite, then starts the tunnel to your personal environment.
  - Both processes log to that terminal. If either one exits, the whole thing stops with a failure. Ctrl+C stops both.
- **One-off commands** (`docker compose run …`) don't start Vite or the tunnel.
- **Ports,** each published only on your machine's loopback:
  - Vite is on `127.0.0.1:5173`.
  - The tunnel serves the app on port `8000`. Jira loads that port, because it adds the iframe bridge and proxies Vite. Vite on its own can't complete Jira's handshake, so keep port `8000` free.
- **When to stop it:** you can leave Docker running while you commit and push. Stop it before switching branches or pulling in big changes.

**Stuck on Jira's grey loading bar** (an iframe bridge handshake timeout)? Once the tunnel is up, run this on your machine:

```bash
curl --fail http://localhost:8000/
```

It should return the app's HTML, including `global-bridge.js`. That proves the iframe is served, not that the spreadsheet works. If you change port mappings in Compose, use `docker compose up -d dev` to recreate the service, because `docker compose restart` doesn't apply them.

## First-time setup

**Before you start:**
- Install Git, plus Docker Desktop (macOS and Windows) or Docker Engine with the Compose plugin (Linux). Start Docker.
- **Windows:** turn on Docker Desktop's WSL2 integration. Clone inside the WSL2 filesystem (e.g. `~/projects`, not `/mnt/c`), and use a WSL-connected editor so file watching works.
- **Linux and WSL2:** put the non-zero values of `id -u` and `id -g` into `DEV_UID` and `DEV_GID` in `.env` before the first build. Changing them later won't fix ownership in existing volumes. macOS can keep the defaults.
- Get Jira access, Forge contributor access and your personal environment from the maintainer.
- Installing dependencies needs registry access. Forge commands also need network access to Atlassian and Cloudflare.

**Steps,** from the repo root:

1. **Clone and get the latest `main`:**
   ```bash
   git clone <repository-url>
   cd <repository-name>
   git switch main
   git pull
   ```

2. **Create your `.env`:**
   ```bash
   cp .env.example .env
   ```
   Set `FORGE_EMAIL`, `FORGE_API_TOKEN` and `FORGE_ENVIRONMENT`. The environment is yours: `development` for Jason, `andy-dev` for Andy, `<name>-dev` for everyone else.

   About `.env`:
   - It's Git-ignored and left out of image builds. Never commit it, share it, or share a resolved Compose config, because both contain your token.
   - Don't use `forge login` or a copied keychain inside Docker. The credentials come from these variables.
   - `FORGE_ENVIRONMENT` only picks where the tunnel points. Deploy and install commands always need an explicit `-e`.

3. **Build the image and install dependencies:**
   ```bash
   docker compose build
   docker compose run --rm dev npm run install:all
   ```
   The install records hashes of both lockfiles, which startup checks later (see [When something changes](#when-something-changes)). If you used Docker before that check existed, rebuild once, then run the install again.

4. **Check Forge:**
   ```bash
   docker compose run --rm dev forge whoami
   docker compose run --rm dev forge environments list
   ```

5. **If your environment has never been deployed:**
   ```bash
   docker compose run --rm dev npm run build
   docker compose run --rm dev forge lint
   docker compose run --rm dev forge deploy -e <your-env>
   ```
   If it isn't installed on `one-atlas-qjml` yet, a site admin installs it once.

**Without credentials** (e.g. for marking), leave out `.env`, or leave its Forge fields empty. Then run:

```bash
docker compose build
docker compose run --rm dev npm run install:all
docker compose run --rm dev npm run validate
```

All three Forge values are only needed for `docker compose up`, and the tunnel refuses `production` and `staging`. Startup never installs dependencies or deploys by itself.

## Day-to-day workflow

Use two terminals, both in the repo root:
- **Terminal 1** runs `docker compose up`. It replaces `npm run dev --prefix frontend` plus `forge tunnel -e <your-env>`. Leave it open so you can see the logs; if it stops, nothing is running.
- **Terminal 2** is for Git, checks, `docker compose exec …` and deploys.

The steps match [development.md](development.md), with Docker commands instead:

1. **Start a branch** (in Terminal 2). Never work on `main`.
   ```bash
   docker compose down
   git switch main
   git pull
   git status
   git switch -c <type>/<ticket>-<short-description>
   ```

2. **Develop.** Run `docker compose up` in Terminal 1, open your environment's Spreadsheets page in Jira, and edit as normal. Refresh Jira if hot reload misses something.

3. **Check and commit** (in Terminal 2):
   ```bash
   docker compose exec dev npm run validate:forge
   git status
   git diff
   git add .
   git commit -m "<type>: <short description>"
   ```

4. **Bring in the latest `main`.** Commit your work first, then:
   ```bash
   docker compose down
   git pull --no-rebase origin main
   ```
   Resolve any conflicts, then `git add <resolved-files>` and `git commit`. If dependency or Docker files changed, follow [When something changes](#when-something-changes). Otherwise, run `docker compose up` again.

5. **Deploy, and recheck what the reviewer will see.** With Docker running:
   ```bash
   docker compose exec dev npm run validate:forge
   docker compose exec dev forge deploy -e <your-env>
   docker compose down
   ```
   Stopping the tunnel matters: while it runs, your own Jira requests use your local code, but reviewers see the deployed version. Retest in Jira, and don't push if it's broken.

6. **Push and open a merge request.**
   - Push with `git push -u origin <branch>` the first time, and `git push` after that.
   - Open the MR into `main`, reference the Jira ticket, wait for CI, and get your pair's Jira and code reviews ([development.md](development.md#5-push-and-open-a-merge-request)).
   - **If they ask for changes:**
     1. Restart `docker compose up` before any `exec` command.
     2. Make the changes, check, and commit.
     3. If `main` moved, repeat step 4.
     4. Deploy, `docker compose down`, retest, then `git push`.
   - Merge after CI and both reviews pass. Tick **Delete source branch**, and update the ticket.

7. **After the merge:**
   ```bash
   docker compose down
   git switch main
   git pull
   git fetch --prune
   git branch -d <old-branch>
   ```

## Publishing to your environment

The app always uses the saved, backend-connected workbook; there's no preview mode. When Docker stops, so does the tunnel, and Jira goes back to the code last deployed to your environment. `forge deploy` uploads `frontend/dist` but doesn't build it.

**When deployment is authorised,** run:

```bash
docker compose down
docker compose run --rm --no-deps dev npm run build:frontend
docker compose run --rm --no-deps dev forge lint
docker compose run --rm --no-deps dev forge deploy -e development
```

Then refresh Jira. Each installation has its own database. Compare behaviour in the same environment, and check its database prerequisites in [BACKEND.md](../BACKEND.md). Vite on its own, without Jira's Forge Bridge, isn't a standalone app.

## When something changes

**Dependencies:**
- Installed packages live in volumes, so `git pull` doesn't update them.
- On every `docker compose up`, the startup script compares both `package.json` and both `package-lock.json` files with the hashes recorded by the last successful `install:all`. If they differ, or a record is missing, it stops before Vite and the tunnel start, and prints how to fix it. It doesn't reinstall for you.
- The check only runs at startup. It doesn't watch for changes while Docker is running.

**Two traps:**
- Plain `npm ci` doesn't write those records, so always use `npm run install:all`.
- `up --build` alone doesn't refresh packages.

Volumes survive `docker compose down` and image rebuilds. **Never add `-v` to `down`**, because that deletes the dependency volumes. If the image inputs changed too, build first, reinstall second, then start.

Each row below starts in Terminal 2. Unless the row says otherwise, finish with `docker compose up` in Terminal 1.

| You changed | Do this |
|---|---|
| Only app code (`frontend/src`, `src/`, `shared/`, CSS, tests) | Nothing. Keep `docker compose up` running and test in Jira |
| `package.json` or `package-lock.json`, in the root or `frontend/` (including by pulling) | `docker compose down`, then `docker compose run --rm dev npm run install:all`. Fix any lockfile mismatch rather than bypassing it |
| `manifest.yml`, but not scopes (modules, function mappings, resources, tunnel or runtime config) | With Docker running: `docker compose exec dev npm run build`, `docker compose exec dev forge lint`, `docker compose exec dev forge deploy -e <your-env>`, then `docker compose down` so the tunnel picks up the new manifest |
| Forge scopes or permissions in `manifest.yml` | Same as the row above. If Forge asks for `MAJOR_VERSION_RULE` and the change is intended, deploy with `--approve MAJOR_VERSION_RULE`. If `forge install list` shows your environment as outdated, ask the site admin to upgrade **your** environment only. Retest the feature that needed the permission |
| `.env` | `docker compose down`. A running container doesn't see new values. If your identity or environment changed, check with `docker compose exec dev forge whoami` and `docker compose exec dev forge environments list` |
| `Dockerfile`, `.dockerignore`, or a file the Dockerfile copies | `docker compose down`, then `docker compose build`. Also run `install:all` if the package files changed |
| `compose.yaml` (ports, volumes, env vars, command, build config) | `docker compose down`. Run `docker compose build` too if the build changed |
| `.nvmrc` or Docker's Node version | Line the Dockerfile up with `.nvmrc` first, because `.nvmrc` doesn't change the base image. Then `docker compose down`, `docker compose build`, and `docker compose run --rm dev npm run install:all`. Check with `docker compose exec dev node --version` |
| Docker's Forge CLI version | `docker compose down`, then `docker compose build`. Check with `docker compose exec dev forge --version` |
| Forge SQL migration or schema code (e.g. `src/repositories/migrations.ts`) | Don't wipe Forge SQL. Never edit a deployed migration step; add a new one. Run `docker compose exec dev npm run validate:forge`, then deploy to **your** environment only. In Jira, test the change, refresh, and check that existing data survived |

**Switching branches:**
1. Run `git status`. Commit unfinished work, or stash it with `git stash push -u -m "<message>"`.
2. Run `docker compose down`, then `git switch <other-branch>`.
3. Run `git pull --ff-only` if you want its newest remote commits.
4. If it changed any file in the table, follow that row. Then run `docker compose up`.

**Finishing for the day:** run `git status`, commit and push anything worth keeping, then `docker compose down`.

**Coming back:**
1. Run `git switch <your-branch>`, then `git status`.
2. Run `git pull --ff-only` if teammates pushed to the same branch.
3. Run `docker compose up`.

You don't need to merge `main` just because you resumed; that happens at the pre-push step. Follow the table if what you pulled changed something in it.

**If something looks stale or broken** (Jira doesn't show your changes, Vite isn't answering, the tunnel or container stopped):
1. Run `docker compose ps` and `docker compose logs dev` to see what happened.
2. Run `docker compose down`, then `docker compose up` again.
3. If modules are missing, run `docker compose run --rm dev npm run install:all` before restarting.
4. If the image is out of date, run `docker compose build` before restarting.

## Verification (20 October 2026)

This was checked on macOS with Docker Desktop and a native Linux/AMD64 container, at that revision only:

**Passed:**
- The Compose config and image build: Node 24.22.0, npm 11.19.1, Forge CLI 14.2.0, running as UID/GID 1000.
- Fresh dependency installs as the non-root user.
- Credential-free `npm run validate`.
- `docker compose up` with a real tunnel, and `docker compose exec dev npm run validate:forge`.
- Hot reload and backend rebundling from host file changes.
- Volumes surviving container recreation.
- Clean shutdown.
- Clear error messages for missing config or dependencies, with no credentials printed.
- 10 tests of the startup helper, using simulated processes.

**Not yet checked:** using the app in Jira through Docker, and a second teammate's machine.

**Already known:** the large-bundle warning (about 2.09 MB before gzip), and the npm audit findings, which come from the dependencies, not from Docker.

To rerun the startup helper's tests:

```bash
docker compose run --rm dev node --test docker/check-start-dev.mjs
```
