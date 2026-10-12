import { test, assert, expect } from "vitest";

import { buildProjectScopedJql, runCountQuery } from "../../src/services/query";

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

test("runs the scoped query and returns the Count result", async () => {
  let receivedJql = "";
  const result = await runCountQuery("10001", "status = Done", async (jql) => {
    receivedJql = jql;
    return 7;
  });

  assert.equal(receivedJql, "project = 10001 AND (status = Done)");
  assert.deepEqual(result, { metric: "count", value: 7, approximate: true });
});

test("preserves Jira's invalid-JQL error", async () => {
  // await assert.rejects(
  //   runCountQuery("10001", "status =", async () => {
  //     throw new Error("Error in the JQL Query: Expecting a value.");
  //   }),
  //   { message: "Error in the JQL Query: Expecting a value." },
  // );
  await expect(
    runCountQuery("10001", "status =", async () => {
      throw new Error("Error in the JQL Query: Expecting a value.");
    })
  ).rejects.toThrow("Error in the JQL Query: Expecting a value.")
});
