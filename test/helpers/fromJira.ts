import type { FromJiraConfig } from "../../shared/api";
import type { FromJiraRepo, IssueRow } from "../../src/services/fromJira";
import { capacityFixture } from "./capacity";

export const fromJiraFixture = () => {
  const fixture = capacityFixture<IssueRow>();
  fixture.sheet.type = "from_jira";
  fixture.sheet.config = { jql: "", editorMode: "basic" };
  const repo: FromJiraRepo & typeof fixture.repo = {
    ...fixture.repo,
    writeFromJiraFilter: async (lease, config: FromJiraConfig) => {
      await fixture.repo.assertCapacityLease(lease);
      fixture.sheet.config = structuredClone(config);
    },
  };
  return { ...fixture, repo };
};
