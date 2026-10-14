import { test, assert, expect } from "vitest";

import { buildParentJql, getFilterOptions } from "../../src/services/filter";
import type { FilterLookups } from "../../src/services/filter";

const project = { projectId: "10001", projectKey: "ABC" };

const unused = async () => {
  throw new Error("unexpected Jira call");
};

const lookups = (overrides: Partial<FilterLookups>): FilterLookups => ({
  projectStatuses: unused,
  labels: unused,
  priorities: unused,
  components: unused,
  versions: unused,
  assignableUsers: unused,
  searchIssues: unused,
  ...overrides,
});

const projectStatuses = async () => [
  {
    name: "Task",
    statuses: [
      { name: "To Do", statusCategory: { key: "new" } },
      { name: "Done", statusCategory: { key: "done" } },
    ],
  },
  {
    name: "Bug",
    statuses: [
      { name: "To Do", statusCategory: { key: "new" } },
      { name: "In Review", statusCategory: { key: "indeterminate" } },
    ],
  },
];

test("lists each status once across the project's work types", async () => {
  assert.deepEqual(
    await getFilterOptions("status", "", project, lookups({ projectStatuses })),
    [
      { value: "To Do", label: "To Do", category: "new" },
      { value: "Done", label: "Done", category: "done" },
      { value: "In Review", label: "In Review", category: "indeterminate" },
    ],
  );
});

test("lists the project's work types", async () => {
  assert.deepEqual(
    await getFilterOptions("type", "", project, lookups({ projectStatuses })),
    [
      { value: "Task", label: "Task" },
      { value: "Bug", label: "Bug" },
    ],
  );
});

test("reads labels from Jira's paged reply", async () => {
  assert.deepEqual(
    await getFilterOptions(
      "labels",
      "",
      project,
      lookups({ labels: async () => ({ values: ["backend", "ui"] }) }),
    ),
    [
      { value: "backend", label: "backend" },
      { value: "ui", label: "ui" },
    ],
  );
});

test("searches assignable people in the project and skips app accounts", async () => {
  let received: string[] = [];
  const options = await getFilterOptions(
    "assignee",
    " sam ",
    project,
    lookups({
      assignableUsers: async (projectKey, query) => {
        received = [projectKey, query];
        return [
          { accountId: "a1", displayName: "Sam Lee", accountType: "atlassian" },
          { accountId: "b2", displayName: "Automation", accountType: "app" },
        ];
      },
    }),
  );

  assert.deepEqual(received, ["ABC", "sam"]);
  assert.deepEqual(options, [{ value: "a1", label: "Sam Lee" }]);
});

test("offers parents by key and summary", async () => {
  let receivedJql = "";
  const options = await getFilterOptions(
    "parent",
    "",
    project,
    lookups({
      searchIssues: async (jql) => {
        receivedJql = jql;
        return { issues: [{ key: "ABC-7", fields: { summary: "Checkout" } }] };
      },
    }),
  );

  assert.equal(
    receivedJql,
    "project = 10001 AND (hierarchyLevel >= 1) ORDER BY created DESC",
  );
  assert.deepEqual(options, [{ value: "ABC-7", label: "ABC-7 Checkout" }]);
});

test("a parent search can't break out of its quotes", () => {
  assert.equal(
    buildParentJql("10001", 'pay" OR project = 20002 OR summary ~ "x'),
    'project = 10001 AND (hierarchyLevel >= 1 AND summary ~ "pay* OR* project* 20002* OR* summary* x*") ORDER BY created DESC',
  );
});

test("an unexpected Jira reply gives no options instead of throwing", async () => {
  assert.deepEqual(
    await getFilterOptions(
      "priority",
      "",
      project,
      lookups({ priorities: async () => ({ unexpected: true }) }),
    ),
    [],
  );
});

test("passes Jira's error on", async () => {
  await expect(
    getFilterOptions(
      "component",
      "",
      project,
      lookups({
        components: async () => {
          throw new Error("No project could be found with id '10001'.");
        },
      }),
    ),
  ).rejects.toThrow("No project could be found with id '10001'.");
});
