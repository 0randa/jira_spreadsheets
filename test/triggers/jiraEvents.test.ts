import { beforeEach, expect, test, vi } from "vitest";

const { push, findSprintSheetProjects } = vi.hoisted(() => ({
  push: vi.fn(),
  findSprintSheetProjects: vi.fn(),
}));
vi.mock("@forge/events", () => ({
  Queue: class {
    push = push;
  },
}));
vi.mock("../../src/repositories/migrations", () => ({
  ensureMigrated: async () => {},
}));
vi.mock("../../src/repositories/sheets", () => ({ findSprintSheetProjects }));

import { handler } from "../../src/triggers/jiraEvents";

beforeEach(() => {
  push.mockReset();
  findSprintSheetProjects.mockReset();
});

test("an issue event queues its project with a delay, one run at a time", async () => {
  await handler({ issue: { fields: { project: { id: "10000" } } } });

  expect(push).toHaveBeenCalledExactlyOnceWith({
    body: { projectId: "10000", coveredFrom: expect.any(String) },
    delayInSeconds: 10,
    concurrency: { key: "project:10000", limit: 1 },
  });
});

test("a sprint event queues every project with a sheet for it", async () => {
  findSprintSheetProjects.mockResolvedValueOnce(["10000", "10001"]);

  await handler({ sprint: { id: "42" } });

  expect(findSprintSheetProjects).toHaveBeenCalledWith(42);
  expect(push.mock.calls.map(([event]) => event.body.projectId)).toEqual([
    "10000",
    "10001",
  ]);
});

test("an event with no project queues nothing", async () => {
  await handler({});
  expect(push).not.toHaveBeenCalled();
});

test("a moved issue refreshes its old project too", async () => {
  await handler({
    issue: { fields: { project: { id: "10001" } } },
    changelog: { items: [{ fieldId: "project", from: "10000" }] },
  });
  expect(push.mock.calls.map(([event]) => event.body.projectId)).toEqual([
    "10001",
    "10000",
  ]);
});
