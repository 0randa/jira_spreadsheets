# Jira Project Spreadsheets

A Jira Forge app that adds a spreadsheet interface to a Jira project. The application uses Forge Custom UI with a React frontend and Forge resolvers on the backend.

## Table of Contents

1. [Repository Initial Structure](#1-repository-initial-structure)
   - [1.1 Important](#11-important)
2. [Getting Started](#2-getting-started)
   - [2.1 Clone the Repository](#21-clone-the-repository)
   - [2.2 Use the Project Node Version](#22-use-the-project-node-version)
   - [2.3 Install Dependencies](#23-install-dependencies)
   - [2.4 Build the Frontend](#24-build-the-frontend)
3. [Forge Setup](#3-forge-setup)
   - [3.1 Forge CLI](#31-forge-cli)
   - [3.2 Log In](#32-log-in)
   - [3.3 Forge Access](#33-forge-access)
   - [3.4 Already Completed Once for This Project](#34-already-completed-once-for-this-project)
4. [Running and Deploying](#4-running-and-deploying)
   - [4.1 Validate the Frontend](#41-validate-the-frontend)
   - [4.2 Validate Forge](#42-validate-forge)
   - [4.3 Deploy](#43-deploy)
5. [Teammate Onboarding Checklist](#5-teammate-onboarding-checklist)
6. [Git Workflow](#6-git-workflow)
   - [6.1 Start From the Latest Main Branch](#61-start-from-the-latest-main-branch)
   - [6.2 Create a Branch](#62-create-a-branch)
   - [6.3 Make Changes](#63-make-changes)
   - [6.4 Review Changes Before Committing](#64-review-changes-before-committing)
   - [6.5 Commit](#65-commit)
   - [6.6 Push](#66-push)
   - [6.7 Open a Merge Request](#67-open-a-merge-request)
7. [Frontend and Backend Boundary](#7-frontend-and-backend-boundary)
8. [Project Checklist](#8-project-checklist)
   - [8.1 Setup](#81-setup)
   - [8.2 Sprint 1](#82-sprint-1)
   - [8.3 Sprint 2](#83-sprint-2)
   - [8.4 Sprint 3](#84-sprint-3)
9. [Tutor / Marker Installation Instructions](#9-tutor--marker-installation-instructions)
10. [Contributors](#10-contributors)
11. [License](#11-license)

# 1. Repository Initial Structure

```bash
tree -L 4 -I 'node_modules|dist'
```

```text
repo/
├── frontend/                     # React + TypeScript + Vite frontend
│   ├── eslint.config.js
│   ├── index.html
│   ├── package-lock.json
│   ├── package.json              # React / Vite / Handsontable / Forge Bridge
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── App.css
│   │   ├── App.tsx
│   │   ├── index.css
│   │   ├── main.tsx
│   │   │
│   │   ├── components/           # TODO: reusable UI pieces
│   │   ├── features/             # TODO: feature-specific code
│   │   │   ├── spreadsheet/      # TODO
│   │   │   ├── jql/              # TODO
│   │   │   ├── export/           # TODO
│   │   │   └── refresh/          # TODO
│   │   ├── hooks/                # TODO
│   │   ├── services/             # TODO: calls Forge bridge / resolvers
│   │   └── types/                # TODO
│   │
│   ├── tsconfig.app.json
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   └── vite.config.ts
│
├── src/                          # Forge backend
│   ├── index.js                  # Forge backend / resolver entry point
│   ├── resolvers/                # TODO: functions called from frontend
│   │   ├── jql.js                # TODO
│   │   ├── spreadsheet.js        # TODO
│   │   └── export.js             # TODO
│   ├── services/                 # TODO: Jira REST, storage, business logic
│   │   ├── jira.js               # TODO
│   │   └── storage.js            # TODO
│   └── utils/                    # TODO: shared backend helpers
│
├── manifest.yml                  # Forge app configuration
├── package-lock.json
├── package.json                  # Forge backend dependencies + root scripts
├── .nvmrc
├── .gitignore
├── README_FROM_UNSW.md           # Original UNSW repository README
└── README.md
```

## 1.1 Important

Do not rename the root `src/` directory.

- `src/` is the Forge backend.
- `frontend/` is the React frontend.
- Forge commands are run from the repository root, where `manifest.yml` is located.
- Frontend commands can be run from `frontend/` or through helper scripts in the root `package.json`.
- Folders marked `TODO` above are planned structure. Create them when the corresponding work starts rather than adding empty directories unnecessarily.



# 2. Getting Started

## 2.1 Clone the Repository

```bash
git clone <repository-url>
cd <repository-name>
```



## 2.2 Use the Project Node Version

Install `nvm` if you do not already have it: https://github.com/nvm-sh/nvm

Then from the repository root:

```bash
nvm install
nvm use
```

The project currently uses Node.js 24 LTS.

Check:

```bash
node --version
npm --version
```


## 2.3 Install Dependencies

There are two Node projects:

```text
repo/package.json      -> Forge backend
frontend/package.json  -> React frontend
```

Preferred setup from the repository root:

```bash
npm run install:all
```

Equivalent manual commands:

```bash
npm ci
npm ci --prefix frontend
```

Do not commit `node_modules/`, this is already in .gitignore

### 2.3.1 Root Package Scripts

The root `package.json` should include:

```json
{
  "scripts": {
    "install:all": "npm ci && npm ci --prefix frontend",
    "build:frontend": "npm run build --prefix frontend",
    "test:frontend": "npm run test --prefix frontend"
  }
}
```


## 2.4 Build the Frontend

From the repository root:

```bash
npm run build:frontend
```

Or equivalent manual command:

```bash
cd frontend
npm run build
cd ..
```

The production frontend is generated in:

```text
frontend/dist/
```

`dist/` is ignored by Git and should be regenerated locally.



# 3. Forge Setup

## 3.1 Forge CLI

Install the Forge CLI if you do not already have it:

```bash
npm install -g @forge/cli@latest
```

Useful documentation:

- https://developer.atlassian.com/platform/forge/getting-started/
- https://developer.atlassian.com/platform/forge/
- https://developer.atlassian.com/platform/forge/set-up-forge/
- https://developer.atlassian.com/platform/forge/get-help/

## 3.2 Log In

Each developer should authenticate using their own Atlassian account and API token:

```bash
forge login
forge whoami
```

Do not store your personal Atlassian API token in this repository or in a committed `.env` file.


## 3.3 Forge Access

Before deploying, make sure you have been added to:

- the shared Developer Space
- the `Jira Project Spreadsheets` Forge app

Contact the project administrator if the app is not visible in your Atlassian Developer Console.

## 3.4 Already Completed Once for This Project

The following project bootstrap steps have already been completed and should not be repeated by teammates:

```text
forge site provision
forge create
forge install --demo-site
```

They are documented here only so the initial project setup is traceable.

# 4. Running and Deploying

## 4.1 Validate the Frontend

From the repository root:

```bash
cd frontend
npm run lint
npm run test
npm run build
cd ..
```

---

## 4.2 Validate Forge

From the repository root:

```bash
forge lint
```

---

## 4.3 Deploy

Forge commands must be run from the repository root.

```bash
forge deploy
```

- The app is already installed on the development Jira site, so normal code changes only require a new deployment.
- You generally do not need to reinstall after every deploy.
- Use installation when installing the app onto a new site:

```bash
forge install --demo-site
```

If scopes or permissions in `manifest.yml` change, deployment and an app upgrade / reinstall may also be required.


# 5. Teammate Onboarding Checklist

- [ ] Clone the repository
- [ ] Install / use Node version from `.nvmrc`
- [ ] Run `npm run install:all`
- [ ] Install Forge CLI if needed
- [ ] Run `forge login`
- [ ] Run `forge whoami`
- [ ] Confirm Forge Developer Space access
- [ ] Confirm Forge app access
- [ ] Run `npm run test --prefix frontend`
- [ ] Run `npm run build:frontend`
- [ ] Run `forge lint`
- [ ] Confirm GitLab access
- [ ] Read the Git workflow below



---

# 6. Git Workflow

Do not work directly on `main`.

## 6.1 Start From the Latest Main Branch

```bash
git switch main
git pull
```

---

## 6.2 Create a Branch

```bash
git switch -c <type>/<short-description>

# Examples:
# setup/initial-forge-app
# feature/jql-builder
# feature/autosum
# feature/export-csv
# fix/grid-editing

# Keep each branch focused on one Jira ticket or one closely related piece of work.
```


---

## 6.3 Make Changes

### 6.3.1 Frontend Work

```bash
cd frontend

# make frontend changes

npm run lint
npm run test
npm run build

cd ..
```

### 6.3.2 Backend Work

```bash
# Make backend changes under: src/
# Then from the repository root:

forge lint

```

### 6.3.3 Test Inside Jira


```bash
# When the change needs to be tested in Jira:

npm run test --prefix frontend
npm run build:frontend

forge lint
forge deploy

```

---

## 6.4 Review Changes Before Committing

```bash
git status
git diff

# Do not commit generated or local-only files such as:
# node_modules/
# dist/
# .forge/
# .env
# .DS_Store

```

## 6.5 Commit

```bash
git add .
git status
git commit -m "<type>: <short description>"

# Example:
# git commit -m "feat: add basic JQL query builder"
```


Suggested commit types:

```text
feat:      new functionality
fix:       bug fix
chore:     setup, dependencies, configuration
docs:      documentation
refactor:  code restructuring without behaviour change
test:      tests
```

---

## 6.6 Push

For a new branch:

```bash
git push -u origin <branch-name>
```

For later pushes:

```bash
git push
```

---

## 6.7 Open a Merge Request

In GitLab:

1. Open a Merge Request into `main`.
2. Reference the relevant Jira ticket.
3. Ask your paired teammate to review it.
4. Resolve review comments.
5. Merge only after the required checks and review are complete.
6. Update the Jira ticket after the work is merged.

Do not integrate another pair's unfinished local code by copying files manually. Integrate through committed branches and merge requests.

---

# 7. Frontend and Backend Boundary

The repository has two main development areas:

```text
frontend/  -> frontend
src/       -> Forge backend
```

---



# 8. Project Checklist

## 8.1 Setup

Branch: `setup/initial-forge-app`

- [x] Forge app created with `jira:projectPage`
- [x] Repository baseline structure
- [x] Node / npm setup
- [x] React + TypeScript + Vite frontend created
- [x] React 18 pinned
- [x] Handsontable dependency installed
- [x] Blank Handsontable grid mounted as a setup smoke test
- [x] Forge Bridge installed in frontend
- [x] Forge manifest points to the Vite `dist`
- [x] App deploys successfully
- [x] Frontend loads inside the Jira project page
- [x] Jira navigation title changed to `Spreadsheets`
- [x] Root `.gitignore`
- [x] Root and frontend lockfiles
- [x] Root `install:all` and `build:frontend` scripts
- [x] Final local lint and build
- [ ] Configure and verify `npm run test`
- [x] Final `forge lint`
- [x] Setup documentation
- [x] Commit setup
- [x] Push setup branch
- [ ] Open setup Merge Request
- [ ] Add teammates to the Forge app / Developer Space
- [ ] Notify team before starting feature branches
- [ ] CI/CD
  - [ ] Decide GitLab CI pipeline
  - [ ] Install dependencies in CI
  - [ ] Run frontend lint
  - [ ] Run frontend build
  - [ ] Run `npm run test`
  - [ ] Add Forge validation / deployment step if appropriate
  - [ ] Document required CI secrets
- [ ] Docker setup
  - [ ] Add Dockerfile
  - [ ] Add any required Docker Compose configuration
  - [ ] Document build command
  - [ ] Document run command
  - [ ] Verify tutor can run the project from documented instructions

---

## 8.2 Sprint 1

### 8.2.1 Frontend

- [ ] Setup Atlassian Design System / Atlaskit for Jira-style controls
- [ ] TODO: Handsontable capability spike
- [ ] TODO: define Sprint 1 frontend implementation checklist

### 8.2.2 Backend

- [ ] TODO: define Sprint 1 backend implementation checklist

### 8.2.3 Integration

- [ ] TODO: define Sprint 1 frontend / backend integration checklist

---

## 8.3 Sprint 2

### 8.3.1 Frontend

- [ ] TODO

### 8.3.2 Backend

- [ ] TODO

### 8.3.3 Integration

- [ ] TODO

---

## 8.4 Sprint 3

### 8.4.1 Frontend

- [ ] TODO

### 8.4.2 Backend

- [ ] TODO

### 8.4.3 Integration

- [ ] TODO

---

# 9. Tutor / Marker Installation Instructions
This section is intended for final project assessment and will be completed and verified before Week 10.

```bash
# Local Setup

git clone <repository-url>
cd <repository-name>

nvm install
nvm use

npm run install:all
npm run test --prefix frontend
npm run build:frontend
```

TODO Before Week 10
- [ ] Final Docker instructions
- [ ] Final Docker command(s)
- [ ] Final environment / configuration instructions
- [ ] Final app start instructions
- [ ] Final Jira / Forge access instructions if required
- [ ] Verify instructions from a clean machine / environment
- [ ] Add expected output / verification steps
- [ ] Add troubleshooting notes

---

# 10. Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Unaiza Hubab
- Guangsi Zeng
- Regan Benedetti

# 11. License

TODO.
