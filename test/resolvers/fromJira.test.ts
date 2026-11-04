import type { Request } from "@forge/resolver";
import { expect, test, vi } from "vitest";

const { rebuild, ensureMigrated, search, notifySheet } = vi.hoisted(() => ({
  rebuild: vi.fn(), ensureMigrated: vi.fn(), search: vi.fn(),
  notifySheet: vi.fn(),
}));
vi.mock("../../src/clients/realtime", () => ({ notifySheet }));
vi.mock("../../src/services/fromJira", () => ({ rebuildFromJiraRows: rebuild }));
vi.mock("../../src/clients/jira", () => ({ searchFromJiraIssues: search }));
vi.mock("../../src/repositories/migrations", () => ({ ensureMigrated }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/repositories/jiraRows", () => ({ listJiraRows: vi.fn() }));
import { setFromJiraFilter } from "../../src/resolvers/fromJira";

test("filter resolver forwards the sheet filter and uses the trusted project", async () => {
  rebuild.mockResolvedValueOnce({ rowCount: 2, changed: true });
  const payload = { sheetId: "s1", jql: "status = Open", editorMode: "raw", confirmed: true, projectId: "other" };
  const request = { payload, context: {
    extension: { project: { id: "10000", key: "TEST" } },
  } } as unknown as Request;
  expect(await setFromJiraFilter(request)).toEqual({ rowCount: 2, changed: true });
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(rebuild).toHaveBeenCalledWith("10000", "s1", expect.any(Object), search, {
    jql: payload.jql, editorMode: "raw", confirmed: true,
  });
  expect(notifySheet).toHaveBeenCalledWith("10000", "s1", "jira_changed");
});

test("saving the same filter again tells no one", async () => {
  notifySheet.mockClear();
  rebuild.mockResolvedValueOnce({ rowCount: 2, changed: false });
  const request = { payload: { sheetId: "s1", jql: "", editorMode: "basic" },
    context: { extension: { project: { id: "10000", key: "TEST" } } },
  } as unknown as Request;
  await setFromJiraFilter(request);
  expect(notifySheet).not.toHaveBeenCalled();
});
