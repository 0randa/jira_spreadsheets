import { expect, test, vi } from "vitest";
import { addFromJiraSheet, rebuildFromJiraRows, scopeFromJiraJql } from "../../src/services/fromJira";
import { addProjectCustomColumn, saveProjectRowInputs, renameProjectCustomColumn } from "../../src/services/capacity";
import { loadSheet } from "../../src/services/sheet";
import { refreshProjectSheet } from "../../src/services/refresh";
import { fromJiraFixture } from "../helpers/fromJira";

const issue = (issueId: string) => ({
  issueId, key: `TEST-${issueId}`, summary: `Issue ${issueId}`,
  status: "Open", assignee: null, issueType: "Task", priority: null,
});
const populate = (repo: ReturnType<typeof fromJiraFixture>["repo"]) =>
  rebuildFromJiraRows("10000", "s1", repo, async () => [issue("1"), issue("2")]);

const withNotes = async () => {
  const fixture = fromJiraFixture();
  await populate(fixture.repo);
  const { customColumns: [column] } = await addProjectCustomColumn("10000", "s1", "Notes", fixture.repo);
  await saveProjectRowInputs("10000", "viewer", "s1", [
    { rowKey: "issue:1", columnKey: column.id, value: "keep" },
    { rowKey: "issue:2", columnKey: column.id, value: 5 },
  ], fixture.repo);
  return { ...fixture, column };
};

test("creation fetches project issues and stored rows reopen without Jira", async () => {
  const { repo, sheet } = fromJiraFixture();
  repo.insertSheet = async row => { Object.assign(sheet, row); return true; };
  const search = vi.fn(async () => [issue("1")]);
  const created = await addFromJiraSheet("10000", repo, search);
  expect(search).toHaveBeenCalledWith("project = 10000");
  const loaded = await loadSheet("10000", repo, created.sheet.id, repo);
  expect(loaded.rows?.[0]).toEqual({ rowKey: "issue:1", jiraValues: issue("1"), inputs: {}, formats: {} });
  expect(loaded.cells).toEqual([]);
  expect(loaded.config).toEqual({ jql: "", editorMode: "basic" });
});

test("refresh and reordered rows keep values by issue ID and remove departed issue inputs", async () => {
  const { repo, inputs, column } = await withNotes();
  await renameProjectCustomColumn("10000", "s1", column.id, "Renamed", repo);
  const search = vi.fn(async () => [issue("2"), issue("1"), issue("3")]);
  const refreshed = await refreshProjectSheet("10000", "s1", repo, {
    countIssues: vi.fn(), searchPage: vi.fn(), listFields: vi.fn(),
  }, undefined, undefined, { repo, searchIssues: search });
  expect(refreshed.template).toEqual({ rowCount: 3, changed: true });
  let loaded = await loadSheet("10000", repo, "s1", repo);
  expect(loaded.rows?.map(row => row.inputs[column.id])).toEqual([5, "keep", undefined]);
  await rebuildFromJiraRows("10000", "s1", repo, async () => [issue("1"), issue("3")]);
  expect([...inputs.values()]).toEqual([{ rowKey: "issue:1", columnKey: column.id, value: "keep" }]);
  loaded = await loadSheet("10000", repo, "s1", repo);
  expect(loaded.config?.customColumns).toEqual([{ ...column, name: "Renamed" }]);
});

test("confirmed filter replacement clears all values and retains custom columns", async () => {
  const { repo, sheet, inputs, column } = await withNotes();
  const replacement = { jql: "status = Open ORDER BY key DESC", editorMode: "raw", confirmed: false };
  await expect(rebuildFromJiraRows("10000", "s1", repo, async () => [issue("1")], replacement))
    .rejects.toThrow("Confirm");
  expect(inputs.size).toBe(2);
  const search = vi.fn(async () => [issue("1")]);
  await rebuildFromJiraRows("10000", "s1", repo, search, { ...replacement, confirmed: true });
  expect(search).toHaveBeenCalledWith("project = 10000 AND (status = Open) ORDER BY key DESC");
  expect(inputs.size).toBe(0);
  expect(sheet.config).toEqual({ jql: replacement.jql, editorMode: "raw", customColumns: [column] });
});

test("failed Jira replacement and wrong project leave saved rows, filter and inputs unchanged", async () => {
  const { repo, sheet, inputs, rows } = await withNotes();
  const before = structuredClone({ sheet, inputs, rows });
  await expect(rebuildFromJiraRows("10000", "s1", repo, async () => { throw new Error("Invalid JQL"); },
    { jql: "invalid", editorMode: "raw", confirmed: true })).rejects.toThrow("Invalid JQL");
  await expect(rebuildFromJiraRows("other", "s1", repo, vi.fn())).rejects.toThrow("Sheet not found");
  expect({ sheet, inputs, rows }).toEqual(before);
});

test("project scoping handles ordering and quoted text without permitting a filter breakout", () => {
  expect(scopeFromJiraJql("10000", "ORDER BY key DESC")).toBe("project = 10000 ORDER BY key DESC");
  expect(scopeFromJiraJql("10000", 'summary ~ "order by text"')).toBe('project = 10000 AND (summary ~ "order by text")');
  expect(() => scopeFromJiraJql("10000", ") OR project = 20000")).toThrow();
});

test("saves don't wait behind a running Jira search", async () => {
  const { repo, column } = await withNotes();
  let finish: (issues: ReturnType<typeof issue>[]) => void = () => {};
  const refreshing = rebuildFromJiraRows("10000", "s1", repo, () =>
    new Promise((resolve) => { finish = resolve; }));

  // the lease isn't held during the search, so this goes straight through
  await expect(saveProjectRowInputs("10000", "viewer", "s1", [
    { rowKey: "issue:1", columnKey: column.id, value: "while searching" },
  ], repo)).resolves.toEqual({ saved: 1 });

  finish([issue("1"), issue("2")]);
  await refreshing;
});

test("a refresh that started before a filter change writes nothing", async () => {
  const { repo, rows } = fromJiraFixture();
  await populate(repo);
  let finish: (issues: ReturnType<typeof issue>[]) => void = () => {};
  const old = rebuildFromJiraRows("10000", "s1", repo, () =>
    new Promise((resolve) => { finish = resolve; }));

  await rebuildFromJiraRows("10000", "s1", repo, async () => [issue("3")], {
    jql: "status = Done", editorMode: "raw", confirmed: true,
  });
  finish([issue("1"), issue("2")]);

  expect(await old).toEqual({ rowCount: 1, changed: false });
  expect([...rows.keys()]).toEqual(["issue:3"]);
});
