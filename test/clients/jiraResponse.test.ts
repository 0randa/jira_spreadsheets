// import { test } from "node:test";
// import assert from "node:assert/strict";

import { expect, test, assert } from 'vitest'

import {
  bodyFromResponse,
  pageFromResponse,
} from "../../src/clients/jiraResponse";

test("hands back the body on success", () => {
  assert.deepEqual(bodyFromResponse(200, { count: 42 }), { count: 42 });
});

test("throws Jira's errorMessages on a bad query", () => {
  expect(() =>
    bodyFromResponse(400, {
      errorMessages: ["Error in the JQL Query: Expecting operator."],
      errors: {},
    }),
  ).toThrow("Error in the JQL Query: Expecting operator.");
});

test("falls back to the errors object when errorMessages is empty", () => {
  expect(() =>
    bodyFromResponse(400, {
      errorMessages: [],
      errors: { jql: "The JQL is unbounded." },
    }),
  ).toThrow("The JQL is unbounded.");
});

test("throws the status code when Jira sends no error body", () => {
  expect(() => bodyFromResponse(401, {})).toThrow("Jira returned 401");
});

test("reads one number per issue and the next page token", () => {
  assert.deepEqual(
    pageFromResponse(
      {
        issues: [{ fields: { timespent: 3600 } }, { fields: { timespent: 60 } }],
        nextPageToken: "abc",
        isLast: false,
      },
      "timespent",
    ),
    { values: [3600, 60], nextPageToken: "abc" },
  );
});

test("empty or non-number fields count as 0", () => {
  assert.deepEqual(
    pageFromResponse(
      {
        issues: [
          { fields: { timespent: null } },
          { fields: { timespent: "5" } },
          { fields: {} },
          {},
        ],
        isLast: true,
      },
      "timespent",
    ).values,
    [0, 0, 0, 0],
  );
});

test("the last page has no next token", () => {
  assert.equal(
    pageFromResponse({ issues: [], nextPageToken: "abc", isLast: true }, "x")
      .nextPageToken,
    null,
  );
  assert.equal(pageFromResponse({ issues: [] }, "x").nextPageToken, null);
});

test("a page with no issues list throws", () => {
  expect(() => pageFromResponse({}, "timespent")).toThrow(
    "Jira sent back a search page we couldn't read.",
  );
});
