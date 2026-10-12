// import { test } from "node:test";
// import assert from "node:assert/strict";

import { expect, test, assert } from 'vitest'

import { countFromResponse } from "../../src/clients/jiraResponse";

test("returns the count on success", () => {
  assert.equal(countFromResponse(200, { count: 42 }), 42);
});

test("a count of 0 is still a success", () => {
  assert.equal(countFromResponse(200, { count: 0 }), 0);
});

test("throws Jira's errorMessages on a bad query", () => {
  expect(
    () => countFromResponse(400, {
      errorMessages: [
        "Error in the JQL Query: Expecting operator but got 'Done'.",
      ],
      errors: {},
    }),
    "Error in the JQL Query: Expecting operator but got 'Done'."
  )
});

test("falls back to the errors object when errorMessages is empty", () => {
  assert(
    () =>
      countFromResponse(400, {
        errorMessages: [],
        errors: { jql: "The JQL is unbounded." },
      }),
    "The JQL is unbounded."
  )
});

test("throws the status code when Jira sends no error body", () => {
  assert(
    () => countFromResponse(401, {}),
    "Jira returned 401"
  )
});
