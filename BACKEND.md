Read them in the order a request travels, from the manifest to Jira and back. It takes about 15 minutes, and each file is under 40 lines.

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
