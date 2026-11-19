import { test, assert, expect } from "vitest";

import {
  buildProjectScopedJql,
  findStoryPointsField,
  isMetric,
  runMetricQuery,
  sumIssueField,
  type MetricJira,
  type SearchPage,
} from "../../src/services/query";

test("groups OR conditions within the current project", () => {
  assert.equal(
    buildProjectScopedJql("10001", "project = 20002 OR status = Done"),
    "project = 10001 AND (project = 20002 OR status = Done)",
  );
});

test("an empty filter counts only the current project", () => {
  assert.equal(buildProjectScopedJql("10001", "  "), "project = 10001");
});

test("rejects a malformed project ID before sending JQL", () => {
  assert.throws(
    () => buildProjectScopedJql("10001 OR project = 20002", ""),
    "Invalid Jira project ID."
  )
});

test("rejects a filter that closes the project wrapper", () => {
  assert.throws(
    () =>
      buildProjectScopedJql(
        "10001",
        "status = Done) OR project = 20002 OR (status = Done",
      ),
    "JQL filter has unbalanced parentheses or quotes.",
  );
});

test("ignores parentheses inside quoted values", () => {
  assert.equal(
    buildProjectScopedJql("10001", 'summary ~ "example ) text"'),
    'project = 10001 AND (summary ~ "example ) text")',
  );
});

test("keeps ORDER BY outside the project brackets, for cells and From Jira alike", () => {
  assert.equal(
    buildProjectScopedJql("10001", "status = Done ORDER BY created DESC"),
    "project = 10001 AND (status = Done) ORDER BY created DESC",
  );
  assert.equal(
    buildProjectScopedJql("10001", "ORDER BY key DESC"),
    "project = 10001 ORDER BY key DESC",
  );
});

test("order by inside quotes, brackets or another word is just text", () => {
  assert.equal(
    buildProjectScopedJql("10001", 'summary ~ "order by text"'),
    'project = 10001 AND (summary ~ "order by text")',
  );
  assert.equal(
    buildProjectScopedJql("10001", "labels = reorder"),
    "project = 10001 AND (labels = reorder)",
  );
  assert.throws(() => buildProjectScopedJql("10001", ") OR project = 20002"));
});

test("a backslash outside quotes can't open a string to hide a closing bracket", () => {
  assert.throws(
    () => buildProjectScopedJql("10001", "summary ~ a\\' ) OR project = 10002 OR (summary ~ ' x \\' '"),
    "JQL filter has unbalanced parentheses or quotes.",
  );
  assert.equal(
    buildProjectScopedJql("10001", 'summary ~ "say \\"hi\\" (twice)"'),
    'project = 10001 AND (summary ~ "say \\"hi\\" (twice)")',
  );
});

test("runs the scoped query and returns the Count result", async () => {
  let receivedJql = "";
  const result = await runMetricQuery(
    "10001",
    "count",
    "status = Done",
    fakeJira({
      countIssues: async (jql) => {
        receivedJql = jql;
        return 7;
      },
    }),
  );

  assert.equal(receivedJql, "project = 10001 AND (status = Done)");
  assert.deepEqual(result, { metric: "count", value: 7, approximate: true });
});

test("preserves Jira's invalid-JQL error", async () => {
  await expect(
    runMetricQuery(
      "10001",
      "count",
      "status =",
      fakeJira({
        countIssues: async () => {
          throw new Error("Error in the JQL Query: Expecting a value.");
        },
      }),
    ),
  ).rejects.toThrow("Error in the JQL Query: Expecting a value.");
});

test("only the three metrics are accepted", () => {
  for (const metric of ["count", "storyPoints", "timeSpent"]) {
    assert.isTrue(isMetric(metric));
  }
  for (const metric of ["sum", "Count", undefined, null, 5]) {
    assert.isFalse(isMetric(metric));
  }
});

// a fake jira with three pages of the given values
const pagedJira = (pages: number[][], seenJql: string[] = []): SearchPage =>
  async (jql, _fieldId, token) => {
    seenJql.push(jql);
    const index = token ? Number(token) : 0;
    const next = index + 1 < pages.length ? String(index + 1) : null;
    return { values: pages[index], nextPageToken: next };
  };

const fakeJira = (overrides: Partial<MetricJira> = {}): MetricJira => ({
  countIssues: async () => 0,
  searchPage: pagedJira([[]]),
  listFields: async () => [{ id: "customfield_10016", name: "Story Points" }],
  ...overrides,
});

test("adds up a field over every page", async () => {
  const total = await sumIssueField(
    "project = 1",
    "x",
    pagedJira([[1, 2], [3, 0], [4]]),
  );
  assert.equal(total, 10);
});

test("a failed page fails the whole sum", async () => {
  const searchPage: SearchPage = async (_jql, _field, token) => {
    if (token) throw new Error("Jira returned 500");
    return { values: [5], nextPageToken: "1" };
  };
  await expect(sumIssueField("project = 1", "x", searchPage)).rejects.toThrow(
    "Jira returned 500",
  );
});

test("stops with an error after 5000 issues", async () => {
  const searchPage: SearchPage = async () => ({
    values: new Array(1000).fill(1),
    nextPageToken: "more",
  });
  await expect(sumIssueField("project = 1", "x", searchPage)).rejects.toThrow(
    "Too many issues to add up, narrow the filter.",
  );
});

test("exactly 5000 issues on the last page still adds up", async () => {
  const total = await sumIssueField(
    "project = 1",
    "x",
    pagedJira([new Array(2500).fill(1), new Array(2500).fill(1)]),
  );
  assert.equal(total, 5000);
});

test("time spent comes back in hours across pages", async () => {
  const seenJql: string[] = [];
  const result = await runMetricQuery(
    "10001",
    "timeSpent",
    "status = Done",
    fakeJira({ searchPage: pagedJira([[3600], [1800], [0]], seenJql) }),
  );

  assert.deepEqual(result, {
    metric: "timeSpent",
    value: 1.5,
    approximate: false,
  });
  // every page gets the project-scoped jql
  assert.deepEqual(seenJql, new Array(3).fill(
    "project = 10001 AND (status = Done)",
  ));
});

test("story points add up the site's story points field", async () => {
  let askedField = "";
  const result = await runMetricQuery(
    "10001",
    "storyPoints",
    "",
    fakeJira({
      searchPage: async (_jql, fieldId, token) => {
        askedField = fieldId;
        return token
          ? { values: [5], nextPageToken: null }
          : { values: [3, 0], nextPageToken: "1" };
      },
    }),
  );

  assert.equal(askedField, "customfield_10016");
  assert.deepEqual(result, {
    metric: "storyPoints",
    value: 8,
    approximate: false,
  });
});

test("count is still approximate", async () => {
  const result = await runMetricQuery(
    "10001",
    "count",
    "",
    fakeJira({ countIssues: async () => 4 }),
  );
  assert.deepEqual(result, { metric: "count", value: 4, approximate: true });
});

test("prefers Story Points, then Story point estimate", () => {
  assert.equal(
    findStoryPointsField([
      { id: "customfield_2", name: "Story point estimate" },
      { id: "customfield_1", name: "Story Points" },
    ]),
    "customfield_1",
  );
  assert.equal(
    findStoryPointsField([{ id: "customfield_2", name: "Story point estimate" }]),
    "customfield_2",
  );
});

test("a site with no story points field gives a clear error", async () => {
  await expect(
    runMetricQuery(
      "10001",
      "storyPoints",
      "",
      fakeJira({ listFields: async () => [{ id: "summary", name: "Summary" }] }),
    ),
  ).rejects.toThrow("This Jira site has no Story Points field.");
});
