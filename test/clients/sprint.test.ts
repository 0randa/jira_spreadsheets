import { beforeEach, expect, test, vi } from "vitest";

const { requestJira } = vi.hoisted(() => ({ requestJira: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asUser: () => ({ requestJira }) },
  NeedsAuthenticationError: class extends Error {},
  route: (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce(
      (text, part, i) =>
        text +
        part +
        (i < values.length ? encodeURIComponent(String(values[i])) : ""),
      "",
    ),
}));
import {
  listProjectBoards,
  listBoardSprints,
  searchCapacityIssues,
  searchFromJiraIssues,
} from "../../src/clients/jira";
import { parseCapacityIssue } from "../../src/clients/jiraResponse";

const reply = (body: unknown, status = 200) => ({
  status,
  json: async () => body,
});

const rawIssue = (id: string, estimate: number | null = 3600) => ({
  id,
  fields: {
    assignee: {
      accountId: "alice",
      displayName: "Alice",
    },
    timeoriginalestimate: estimate,
  },
});

beforeEach(() => requestJira.mockReset());

test("slice 1: board and sprint endpoints page to completion", async () => {
  requestJira
    .mockResolvedValueOnce(
      reply({
        startAt: 0,
        maxResults: 1,
        isLast: false,
        values: [
          {
            id: 10,
            name: "Board",
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      reply({
        startAt: 1,
        maxResults: 1,
        isLast: true,
        values: [
          {
            id: 20,
            name: "Other",
          },
        ],
      }),
    );
  expect(await listProjectBoards("10000")).toEqual([{ id: 10 }, { id: 20 }]);
  expect(requestJira.mock.calls[0][0]).toContain(
    "projectKeyOrId=10000&type=scrum",
  );
  expect(requestJira.mock.calls[1][0]).toContain("startAt=1");
  requestJira.mockResolvedValueOnce(
    reply({
      startAt: 0,
      maxResults: 50,
      isLast: true,
      values: [
        {
          id: 42,
          name: "Sprint",
          state: "active",
        },
      ],
    }),
  );
  expect(await listBoardSprints(10)).toEqual([
    {
      id: 42,
      name: "Sprint",
      state: "active",
    },
  ]);
});

test("slice 3: token pagination fetches only required fields and deduplicates issue IDs", async () => {
  requestJira
    .mockResolvedValueOnce(
      reply({
        isLast: false,
        nextPageToken: "next",
        issues: [rawIssue("1")],
      }),
    )
    .mockResolvedValueOnce(
      reply({
        isLast: true,
        issues: [rawIssue("1"), rawIssue("2", null)],
      }),
    );
  expect(
    await searchCapacityIssues("project = 10000 AND (sprint = 42)"),
  ).toHaveLength(2);
  const body = JSON.parse(requestJira.mock.calls[1][1].body);
  expect(body).toMatchObject({
    nextPageToken: "next",
    fields: ["assignee", "timeoriginalestimate"],
  });
  expect(body.jql).toBe("project = 10000 AND (sprint = 42)");
});

test("slice 3: a later page error and repeated pagination token reject instead of returning partial data", async () => {
  const page = {
    isLast: false,
    nextPageToken: "same",
    issues: [rawIssue("1")],
  };
  requestJira
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply({ errorMessages: ["Jira unavailable"] }, 503));
  await expect(searchCapacityIssues("jql")).rejects.toThrow("Jira unavailable");
  requestJira.mockResolvedValue(reply(page));
  await expect(searchCapacityIssues("jql")).rejects.toThrow("did not advance");
});

test("slice 3: parser distinguishes missing estimates, explicit zero, and unassigned work", () => {
  expect(parseCapacityIssue(rawIssue("1", 0)).originalEstimateSeconds).toBe(0);
  expect(
    parseCapacityIssue(rawIssue("2", null)).originalEstimateSeconds,
  ).toBeNull();
  expect(
    parseCapacityIssue({
      id: "3",
      fields: { assignee: null },
    }),
  ).toMatchObject({
    assignee: null,
    originalEstimateSeconds: null,
  });
  expect(() => parseCapacityIssue(rawIssue("4", -1))).toThrow(
    "Original Estimate",
  );
  expect(() =>
    parseCapacityIssue({
      id: "5",
      fields: {},
    }),
  ).toThrow("assignee");
});

test("Forge authentication errors reach the caller unchanged", async () => {
  const error = new Error("Consent needed");
  requestJira.mockRejectedValueOnce(error);
  await expect(listProjectBoards("10000")).rejects.toBe(error);
});

test("From Jira search reads every page, deduplicates IDs and maps display fields", async () => {
  const raw = (id: string) => ({ id, key: `TEST-${id}`, fields: {
    summary: "Task", status: { name: "Open" }, assignee: null,
    issuetype: { name: "Task" }, priority: { name: "Medium" },
  } });
  requestJira.mockResolvedValueOnce(reply({
    isLast: false, nextPageToken: "next", issues: [raw("1")],
  })).mockResolvedValueOnce(reply({ isLast: true, issues: [raw("1"), raw("2")] }));
  const issues = await searchFromJiraIssues("project = 10000");
  expect(issues).toHaveLength(2);
  expect(issues[0]).toEqual({ issueId: "1", key: "TEST-1", summary: "Task",
    status: "Open", assignee: null, issueType: "Task", priority: "Medium" });
  expect(JSON.parse(requestJira.mock.calls[1][1].body).nextPageToken).toBe("next");
});

test("a search past the issue cap rejects instead of paging forever", async () => {
  const raw = (id: string) => ({ id, key: `TEST-${id}`, fields: {
    summary: "Task", status: { name: "Open" }, assignee: null,
    issuetype: { name: "Task" }, priority: null,
  } });
  const issues = Array.from({ length: 100 }, (_, i) => raw(String(i)));
  let page = 0;
  requestJira.mockImplementation(async () => {
    const offset = 100 * page++;
    return reply({
      isLast: false,
      nextPageToken: `page-${page}`,
      issues: issues.map(issue => raw(String(Number(issue.id) + offset))),
    });
  });
  await expect(searchFromJiraIssues("project = 10000")).rejects.toThrow(
    "more than 5000 issues",
  );
  expect(requestJira).toHaveBeenCalledTimes(50);
});
