# Backend Decisions


## Proposed Folder Organisation

```txt
src/
  index.ts                 # resolver entry → manifest: index.handler
  triggers.ts              # trigger entry → manifest: triggers.handler (Sprint 2 / -45)
  resolvers/               # FORGE RESOLVER: read the request, call a service, return
    host.ts                #   ping, getContext, countProjectIssues  (BE3)
    sheet.ts               #   getSheet, saveCells                   (BE1)
    query.ts               #   runQuery                              (BE2)
    sync.ts                #   refreshSheet                          (BE3)
  services/                # SERVICE LAYER: the logic, no Forge imports
    sheet.ts
    query.ts               #   adds the project restriction to JQL
    sync.ts                #   refreshCells
  repositories/            # DATA ACCESS: the only files that touch Forge SQL
    sheet.ts
  clients/                 # DATA ACCESS: the only files that call Jira
    jira.ts                #   ← moved from services/
    jiraResponse.ts        #   ← moved from utils/
  db/
    migrations.ts          #   CREATE TABLE statements (GZ, -44)
  types/
    cell.ts                #   Cell, Jira-backed cell shapes (the frozen contracts)
  utils/
    context.ts             #   getProjectContext
test/                      # mirrors src/
  services/sync.test.ts
  clients/jiraResponse.test.ts
```

## Read Order
1. [manifest.yml](manifest.yml): how Jira finds your app (the tab, the frontend, `handler: index.handler`, the permissions).
2. [src/index.ts](src/index.ts): the entry point, where every resolver gets registered.
3. [src/resolvers/host.ts](src/resolvers/host.ts): the three resolvers, `ping`, `getContext` and `countProjectIssues`.
4. [src/utils/context.ts](src/utils/context.ts): how the project and user are read from Forge's trusted context.
5. [src/clients/jira.ts](src/clients/jira.ts): calling Jira as the logged-in user.
6. [src/clients/jiraResponse.ts](src/clients/jiraResponse.ts): turning Jira's reply into a count or an error.
7. [test/clients/jiraResponse.test.ts](test/clients/jiraResponse.test.ts): the tests for step 6.
8. [frontend/src/services/host.ts](frontend/src/services/host.ts): how the frontend calls all of the above.

Optional: [tsconfig.json](tsconfig.json) is the TypeScript settings that Forge also uses when it deploys.
Next: open [manifest.yml](manifest.yml).
