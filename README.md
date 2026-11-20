# Jira Project Spreadsheets

Jira Project Spreadsheets is an Atlassian Forge application that adds a **Spreadsheets** page to a Jira project. Project members can combine Jira issue data, manually entered values and spreadsheet calculations without exporting Jira data to another tool.

## Getting started

**Choose your path before installing anything.** You do not need to understand Forge or Docker to use the team's finished application.

```text
Do you only want to use the finished application?
│
├── YES → Open the team's hosted Jira app. No installation required.
│
└── NO → Are you only checking the source code or running automated tests?
    │
    ├── YES → Choose Docker or without Docker in the setup table below.
    │         Complete the setup and validation sections, then stop.
    │         No Forge account or app registration is required.
    │
    └── NO → You want to install an app or preview local code in Jira.
        │
        └── Do you have Forge contributor access to THIS TEAM'S registered app?
            │
            ├── YES → Choose an EXISTING_APP guide.
            └── NO  → Choose a NEW_APP guide.
```

### 1. Use the finished application (recommended for marking)

**No Git clone, Docker, Node.js or Forge CLI is needed.** You need a browser, an Atlassian account and Jira user access to the team's site and project `MSD`. The team must grant that access first; ordinary Jira user access is sufficient, and administrator permissions are not required.

1. Accept the team's invitation using the Atlassian account that was invited.
2. Sign in to [the team's Jira site](https://one-atlas-qjml.atlassian.net).
3. Open project **MSD** and select **Spreadsheets**, or use the [direct production Spreadsheets page](https://one-atlas-qjml.atlassian.net/jira/software/projects/MSD/apps/251bacf6-7886-4062-9e1d-3dbf2c9ccc6b/e3ac5089-14cb-4930-8ce4-1ba3d343c7a7).
4. Open or create a worksheet. Edit a cell, wait for it to save, and reload the page to confirm persistence.

The deployed app remains available even when the team's computers and development containers are off. If access fails or the Spreadsheets page is missing, ask the team to check the Jira invitation, project access and production installation.

### 2. Use the project source code

**Only want to run code checks?** You do not need a Forge account, an installed Jira app or app registration. Choose either Docker guide or either without-Docker guide below, follow **Get the project files**, **Prepare/install tools and dependencies**, and **Run automated validation**, then stop. The later Forge sections are only for using the application in Jira.

To install or develop the application in Jira, choose **one** guide based on two questions:

- **Do you have Forge contributor access to the team's registered app?** If yes, follow an **EXISTING_APP** guide. If not, follow a **NEW_APP** guide to create your own independent copy.
- **Do you want to use Docker?** If yes, choose a Docker guide. Otherwise, choose a without-Docker guide.

| Your situation | With Docker | Without Docker |
|---|---|---|
| **Team app access** | [EXISTING_APP_WITH_DOCKER.md](docs/setup/EXISTING_APP_WITH_DOCKER.md) | [EXISTING_APP_WITHOUT_DOCKER.md](docs/setup/EXISTING_APP_WITHOUT_DOCKER.md) |
| **Independent app** | [NEW_APP_WITH_DOCKER.md](docs/setup/NEW_APP_WITH_DOCKER.md) | [NEW_APP_WITHOUT_DOCKER.md](docs/setup/NEW_APP_WITHOUT_DOCKER.md) |

**Having a Jira website is not the same as having access to the team's Forge app.** If you have your own Jira site but do not have Forge contributor access to *our* app, use a **NEW_APP** guide; it explains how to install your new app on a Jira site you already have. Do not register a new app when following an **EXISTING_APP** guide.

Each guide is self-contained. It covers obtaining the files (submitted ZIP or GitLab checkout), first-time setup, automated validation, opening the deployed application, previewing local changes and returning to the project later. **Automated validation alone does not require Forge credentials.**

## Features

The application supports four worksheet types:

- **Blank Grid:** An editable spreadsheet with formulas, formatting and cell-level Jira queries.
- **From Jira:** A table of project issues with read-only Jira-managed fields and editable custom columns.
- **Sprint Capacity Planning:** A sprint-based view of allocated hours from Jira Original Estimates, manually entered available hours and remaining capacity.
- **Import CSV:** A new editable worksheet created from CSV data, using the Blank Grid editing tools.

Users can manage worksheet tabs, save changes, refresh Jira-derived data and export worksheets to CSV or PDF. Cell-level Jira metrics include work-item count, story points and time spent. See [Workbook Behaviour](docs/reference/WORKBOOK_BEHAVIOUR.md) for the detailed rules and limitations.

## How it works

The frontend is a React, TypeScript, Vite and Handsontable application embedded in Jira through **Atlassian Forge Custom UI**. The TypeScript backend uses Forge resolvers to communicate with Jira APIs and Forge SQL.

```text
Jira project → Spreadsheets page (React + Handsontable)
                         │
                         │ Forge Bridge
                         ▼
                Forge backend (TypeScript)
                         │
                    ┌────┴────┐
                    ▼         ▼
               Jira APIs   Forge SQL
```

Jira and Forge SQL are hosted by Atlassian. **This is not a standalone localhost website.** A Forge app must first be deployed and installed on a Jira site. After that:

- **Open the deployed app:** Visit its Jira page. No local code or running container is needed.
- **Preview local code changes:** Run Vite and a **Forge tunnel**. Your Jira session uses local code temporarily; this does not publish the changes.
- **Publish changed code:** Build and deploy it to the intended Forge environment, then test with the tunnel stopped. See [DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | Purpose |
|---|---|
| [Docker, existing app](docs/setup/EXISTING_APP_WITH_DOCKER.md) | Setup and development using Docker and the team's Forge app |
| [Docker, new app](docs/setup/NEW_APP_WITH_DOCKER.md) | Independently provision and run the app using Docker |
| [Without Docker, existing app](docs/setup/EXISTING_APP_WITHOUT_DOCKER.md) | Setup and development using host tools and the team's Forge app |
| [Without Docker, new app](docs/setup/NEW_APP_WITHOUT_DOCKER.md) | Independently provision and run the app using host tools |
| [TESTING.md](docs/TESTING.md) | Testing strategy, test commands, coverage and limitations |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deployment to Forge environments and release verification |
| [WORKBOOK_BEHAVIOUR.md](docs/reference/WORKBOOK_BEHAVIOUR.md) | Expected worksheet behaviour and edge cases |
| [FRONTEND.md](docs/reference/FRONTEND.md) | Frontend architecture and UI conventions |
| [BACKEND.md](docs/reference/BACKEND.md) | Backend architecture, SQL, Jira integration and security |

## Repository structure

```text
frontend/       React application, styles and frontend tests
src/            Forge backend: resolvers, services, repositories and clients
shared/api.ts   Shared frontend/backend request and response types
test/           Backend tests
docs/           Setup, testing, deployment and architecture guides
manifest.yml    Forge application configuration
Dockerfile      Docker development image
compose.yaml    Docker development configuration
package.json    Root scripts and backend dependencies
```

Run Forge commands from the repository root, where `manifest.yml` is located. The backend lives in the root `src/` directory, not in `frontend/src/`.

## Contributors

- Jason Widjaja
- Andy Ruan
- Arshia John
- Guangsi Zeng
- Unaiza Hubab
- Regan Benedetti

## License

MIT License.
