import { beforeEach, expect, test, vi } from "vitest";
import type { AsyncEvent } from "@forge/events";

const { refreshProject, notifySheet } = vi.hoisted(() => ({
  refreshProject: vi.fn(),
  notifySheet: vi.fn(),
}));
vi.mock("../../src/clients/realtime", () => ({ notifySheet }));
vi.mock("../../src/services/refresh", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/services/refresh")>()),
  refreshProject,
}));
vi.mock("../../src/repositories/migrations", () => ({
  ensureMigrated: async () => {},
}));
vi.mock("../../src/repositories/cells", () => ({}));
vi.mock("../../src/repositories/jiraRows", () => ({ listJiraRows: vi.fn() }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/clients/jira", () => ({
  appMetricJira: { as: "app" },
  searchCapacityIssuesAsApp: "capacity-as-app",
  searchFromJiraIssuesAsApp: "from-jira-as-app",
}));

import { handler } from "../../src/consumers/projectRefresh";

const event = (body: Record<string, unknown>) => ({ body }) as AsyncEvent;

beforeEach(() => refreshProject.mockReset());

test("refreshes the queued project with the app's jira calls", async () => {
  await handler(event({ projectId: "10000" }));

  expect(refreshProject).toHaveBeenCalledOnce();
  const [projectId, , jira, capacity, fromJira] =
    refreshProject.mock.calls[0];
  expect(projectId).toBe("10000");
  expect(jira).toEqual({ as: "app" });
  expect(capacity.searchIssues).toBe("capacity-as-app");
  expect(fromJira.searchIssues).toBe("from-jira-as-app");
});

test("changed sheets are announced on the queued project's channel", async () => {
  await handler(event({ projectId: "10000" }));

  const notify = refreshProject.mock.calls[0][5];
  await notify("s1");
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "jira_changed");
});

test("a failed refresh throws so the queue retries", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  refreshProject.mockRejectedValueOnce(new Error("Sheet is busy. Please retry."));

  await expect(handler(event({ projectId: "10000" }))).rejects.toThrow(
    "Sheet is busy",
  );
  expect(console.error).toHaveBeenCalledWith(
    "Refresh of project 10000 failed: Sheet is busy. Please retry.",
  );
});

test("an event without a project id is dropped", async () => {
  await handler(event({}));
  expect(refreshProject).not.toHaveBeenCalled();
});

test("a refresh Jira turned down for good is logged, not retried", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const deletedSprint = Object.assign(new Error("The sprint doesn't exist."), {
    status: 400,
  });
  refreshProject.mockRejectedValueOnce(deletedSprint);

  await expect(handler(event({ projectId: "10000" }))).resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalled();
});

test("the queued coveredFrom time is passed on", async () => {
  await handler(event({ projectId: "10000", coveredFrom: "2026-11-19T10:00:10.000Z" }));
  expect(refreshProject.mock.calls[0][6]).toEqual(
    new Date("2026-11-19T10:00:10.000Z"),
  );
});
