import { beforeEach, expect, test, vi } from "vitest";

const { rebuildFromJiraRows, rebuildJiraRows } = vi.hoisted(() => ({
  rebuildFromJiraRows: vi.fn(),
  rebuildJiraRows: vi.fn(),
}));
vi.mock("../../src/services/fromJira", () => ({ rebuildFromJiraRows }));
vi.mock("../../src/services/capacity", () => ({ rebuildJiraRows }));
import { refreshProjectSheet } from "../../src/services/refresh";
import type { SheetRepo } from "../../src/services/sheet";
import type { MetricJira } from "../../src/services/query";

const refresh = (type: string, notify: (id: string) => Promise<void>) => {
  const repo = {
    findSheet: async () => ({ id: "s1", projectId: "10000", type }),
  } as unknown as SheetRepo;
  const deps = { repo: {}, searchIssues: vi.fn() } as never;
  return refreshProjectSheet(
    "10000",
    "s1",
    repo,
    {} as MetricJira,
    { capacity: deps, fromJira: deps, notify },
  );
};

beforeEach(() => vi.resetAllMocks());

test("a template refresh that changed rows tells open viewers", async () => {
  const notify = vi.fn(async () => {});
  rebuildFromJiraRows.mockResolvedValue({ rowCount: 2, changed: true });
  rebuildJiraRows.mockResolvedValue({ rowCount: 1, changed: true });
  await refresh("from_jira", notify);
  await refresh("sprint_capacity", notify);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledWith("s1");
});

test("a template refresh with no changes tells no one", async () => {
  const notify = vi.fn(async () => {});
  rebuildFromJiraRows.mockResolvedValue({ rowCount: 2, changed: false });
  expect(await refresh("from_jira", notify)).toEqual({
    results: [],
    template: { rowCount: 2, changed: false },
  });
  expect(notify).not.toHaveBeenCalled();
});
