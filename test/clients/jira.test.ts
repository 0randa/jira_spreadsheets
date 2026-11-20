import { beforeEach, expect, test, vi } from "vitest";

// separate mocks so each test can see who jira was asked as
const { userJira, appJira } = vi.hoisted(() => ({
  userJira: vi.fn(),
  appJira: vi.fn(),
}));
vi.mock("@forge/api", () => ({
  default: {
    asUser: () => ({ requestJira: userJira }),
    asApp: () => ({ requestJira: appJira }),
  },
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
  appMetricJira,
  metricJira,
  searchCapacityIssues,
  searchCapacityIssuesAsApp,
} from "../../src/clients/jira";

const reply = (body: unknown, status = 200) => ({
  status,
  json: async () => body,
});

const lastPage = { isLast: true, issues: [] };
const jql = "project = 10000 AND (status = Done)";

beforeEach(() => {
  userJira.mockReset();
  appJira.mockReset();
});

test("user calls ask jira as the user", async () => {
  userJira
    .mockResolvedValueOnce(reply({ count: 7 }))
    .mockResolvedValueOnce(reply(lastPage));

  expect(await metricJira.countIssues(jql)).toBe(7);
  expect(await searchCapacityIssues(jql)).toEqual([]);

  expect(userJira).toHaveBeenCalledTimes(2);
  expect(appJira).not.toHaveBeenCalled();
});

test("a count reply without a count is an error", async () => {
  userJira.mockResolvedValueOnce(reply({}));
  await expect(metricJira.countIssues(jql)).rejects.toThrow(
    "Jira sent back a count we couldn't read.",
  );
});

test("a failed count passes jira's message through", async () => {
  userJira.mockResolvedValueOnce(
    reply({ errorMessages: ["The JQL is unbounded."] }, 400),
  );
  await expect(metricJira.countIssues(jql)).rejects.toThrow(
    "The JQL is unbounded.",
  );
});

test("app calls ask jira as the app with the same requests", async () => {
  appJira
    .mockResolvedValueOnce(reply({ count: 7 }))
    .mockResolvedValueOnce(reply(lastPage))
    .mockResolvedValueOnce(reply([{ id: "customfield_1", name: "Story Points" }]))
    .mockResolvedValueOnce(reply(lastPage));

  expect(await appMetricJira.countIssues(jql)).toBe(7);
  await appMetricJira.searchPage(jql, "timespent", "next");
  expect(await appMetricJira.listFields()).toEqual([
    { id: "customfield_1", name: "Story Points" },
  ]);
  expect(await searchCapacityIssuesAsApp(jql)).toEqual([]);

  expect(appJira).toHaveBeenCalledTimes(4);
  expect(userJira).not.toHaveBeenCalled();

  const [countPath, countInit] = appJira.mock.calls[0];
  expect(countPath).toBe("/rest/api/3/search/approximate-count");
  expect(JSON.parse(countInit.body)).toEqual({ jql });

  const [searchPath, searchInit] = appJira.mock.calls[1];
  expect(searchPath).toBe("/rest/api/3/search/jql");
  expect(JSON.parse(searchInit.body)).toMatchObject({
    jql,
    fields: ["timespent"],
    nextPageToken: "next",
  });

  expect(appJira.mock.calls[2][0]).toBe("/rest/api/3/field");
  expect(JSON.parse(appJira.mock.calls[3][1].body)).toMatchObject({
    jql,
    fields: ["assignee", "timeoriginalestimate"],
  });
});
