import { expect, test, vi } from "vitest";
import {
  addCapacitySheet,
  addProjectCustomColumn,
  deleteProjectCustomColumn,
  rebuildJiraRows,
  renameProjectCustomColumn,
  saveProjectRowInputs,
} from "../../src/services/capacity";
import { loadSheet, saveSheetCells } from "../../src/services/sheet";
import { refreshProjectSheet } from "../../src/services/refresh";
import { capacityFixture } from "../helpers/capacity";
import type { CapacityIssue, CapacityRow } from "../../src/services/sprint";

const issue = (
  id: string,
  accountId: string,
  seconds: number | null,
): CapacityIssue => ({
  id,
  assignee: {
    accountId,
    name: accountId,
  },
  originalEstimateSeconds: seconds,
});

const input = (rowKey = "assignee:alice", value: number | null = 24) => ({
  rowKey,
  columnKey: "available_hours",
  value,
});

const populate = async (repo: ReturnType<typeof capacityFixture<CapacityRow>>["repo"]) =>
  rebuildJiraRows("10000", "s1", repo, async () => [
    issue("1", "alice", 3600),
    issue("2", "bob", 7200),
  ]);

test("slices 2/4: stored rows reopen without Jira/cells; blank availability and type/project guards", async () => {
  const { repo } = capacityFixture();
  await populate(repo);
  const loaded = await loadSheet("10000", repo, "s1", repo);
  expect(loaded.cells).toEqual([]);
  expect(loaded.config).toEqual({ sprintId: 42 });
  expect(loaded.rows).toHaveLength(2);
  expect(loaded.rows?.[0].inputs).toEqual({});
  await expect(saveSheetCells("10000", null, "s1", [], repo)).rejects.toThrow(
    "row inputs",
  );
  await expect(loadSheet("other", repo, "s1", repo)).rejects.toThrow(
    "Sheet not found",
  );
});

test("slice 5: save, reload, clear, zero and validation of changed inputs", async () => {
  const { repo, inputs, sheet } = capacityFixture();
  await populate(repo);
  expect(
    await saveProjectRowInputs("10000", "user", "s1", [input()], repo),
  ).toEqual({ saved: 1 });
  expect((await loadSheet("10000", repo, "s1", repo)).rows?.[0].inputs).toEqual(
    { available_hours: 24 },
  );
  const changedAt = sheet.jiraChangedAt;
  await saveProjectRowInputs(
    "10000",
    "user",
    "s1",
    [input("assignee:alice", 0)],
    repo,
  );
  expect([...inputs.values()][0].value).toBe(0);
  for (const invalid of [
    input("missing"),
    input("assignee:alice", -1),
    {
      ...input(),
      columnKey: "allocatedHours",
    },
  ]) {
    await expect(
      saveProjectRowInputs("10000", "user", "s1", [invalid], repo),
    ).rejects.toThrow();
  }
  await saveProjectRowInputs(
    "10000",
    "user",
    "s1",
    [input("assignee:alice", null)],
    repo,
  );
  expect(inputs.size).toBe(0);
  expect(sheet.jiraChangedAt).toBe(changedAt);
});

test("a row input keeps colour, fill, align and borders, and rejects a bad align", async () => {
  const { repo } = capacityFixture();
  await populate(repo);
  const format = {
    fontColor: "#FF0000",
    fillColor: "#FFFF00",
    hAlign: "center" as const,
    borders: { top: { color: "#000000", style: "thin" as const } },
  };
  await saveProjectRowInputs(
    "10000",
    "user",
    "s1",
    [{ rowKey: "assignee:alice", columnKey: "available_hours", format }],
    repo,
  );
  const loaded = await loadSheet("10000", repo, "s1", repo);
  expect(loaded.rows?.[0].formats).toEqual({ available_hours: format });

  const badAlign = {
    rowKey: "assignee:alice",
    columnKey: "available_hours",
    format: { hAlign: "middle" },
  };
  await expect(
    saveProjectRowInputs("10000", "user", "s1", [badAlign], repo),
  ).rejects.toThrow();
});

test("slice 5: validate the whole changed-input batch before writing any values", async () => {
  const { repo, inputs } = capacityFixture();
  await populate(repo);
  await expect(
    saveProjectRowInputs(
      "10000",
      null,
      "s1",
      [input(), input("missing")],
      repo,
    ),
  ).rejects.toThrow();
  expect(inputs.size).toBe(0);
});

test("slice 6: refresh preserves Alice, removes Bob and his inputs, adds Carol blank and is repeatable", async () => {
  const { repo, sheet } = capacityFixture();
  await populate(repo);
  await saveProjectRowInputs(
    "10000",
    null,
    "s1",
    [input(), input("assignee:bob", 20)],
    repo,
  );
  const searchIssues = async () => [
    issue("1", "alice", 7200),
    issue("3", "alice", null),
    issue("2", "carol", 3600),
  ];
  const jira = {
    countIssues: vi.fn(async () => 0),
    searchPage: vi.fn(async () => ({ values: [], nextPageToken: null })),
    listFields: vi.fn(async () => []),
  };
  const response = await refreshProjectSheet(
    "10000",
    "s1",
    repo,
    jira,
    undefined,
    {
      repo,
      searchIssues,
    },
  );
  expect(response.template).toEqual({
    rowCount: 2,
    changed: true,
  });
  expect(jira.countIssues).not.toHaveBeenCalled();
  expect(jira.searchPage).not.toHaveBeenCalled();
  expect(jira.listFields).not.toHaveBeenCalled();
  const loaded = await loadSheet("10000", repo, "s1", repo);
  expect(loaded.rows).toEqual([
    {
      rowKey: "assignee:alice",
      jiraValues: {
        name: "alice",
        allocatedHours: 2,
        hasMissingEstimates: true,
        issueCount: 2,
        missingEstimateCount: 1,
      },
      inputs: { available_hours: 24 },
      formats: {},
    },
    {
      rowKey: "assignee:carol",
      jiraValues: {
        name: "carol",
        allocatedHours: 1,
        hasMissingEstimates: false,
        issueCount: 1,
        missingEstimateCount: 0,
      },
      inputs: {},
      formats: {},
    },
  ]);
  const changedAt = sheet.jiraChangedAt;
  expect(await rebuildJiraRows("10000", "s1", repo, searchIssues)).toEqual({
    rowCount: 2,
    changed: false,
  });
  expect(sheet.jiraChangedAt).toBe(changedAt);
  expect(sheet.lastSyncedAt).not.toBe(changedAt);
  await populate(repo); // Bob returns, without his previous availability.
  expect((await loadSheet("10000", repo, "s1", repo)).rows?.[1].inputs).toEqual(
    {},
  );
});

test("a row saved before issue counts were stored gets them on the next refresh", async () => {
  const { repo, rows, sheet } = capacityFixture();
  await populate(repo);
  const search = async () => [issue("1", "alice", 3600), issue("2", "alice", null)];
  await rebuildJiraRows("10000", "s1", repo, search);
  // stand in for a row stored by the old code, with no counts
  const stored = rows.get("assignee:alice")!;
  const { issueCount, missingEstimateCount, ...oldValues } = stored.jiraValues as CapacityRow["jiraValues"];
  expect([issueCount, missingEstimateCount]).toEqual([2, 1]);
  stored.jiraValues = oldValues as CapacityRow["jiraValues"];
  const changedAt = sheet.jiraChangedAt;

  expect(await rebuildJiraRows("10000", "s1", repo, search)).toMatchObject({ changed: true });
  expect(rows.get("assignee:alice")!.jiraValues).toMatchObject({ issueCount: 2, missingEstimateCount: 1 });
  expect(sheet.jiraChangedAt).not.toBe(changedAt);
});

test("slice 6: failed search writes nothing; interrupted SQL retains pending change for retry", async () => {
  const { repo, sheet, rows } = capacityFixture();
  await populate(repo);
  const previous = structuredClone([...rows]);
  const lastSyncedAt = sheet.lastSyncedAt;
  await expect(
    rebuildJiraRows("10000", "s1", repo, async () => {
      throw new Error("page failed");
    }),
  ).rejects.toThrow("page failed");
  expect([...rows]).toEqual(previous);
  expect(sheet.lastSyncedAt).toBe(lastSyncedAt);
  const cleanup = vi
    .spyOn(repo, "deleteStaleJiraRows")
    .mockRejectedValueOnce(new Error("SQL failed"));
  const search = async () => [
    issue("1", "alice", 10800),
    issue("2", "bob", 7200),
  ];
  await expect(rebuildJiraRows("10000", "s1", repo, search)).rejects.toThrow(
    "SQL failed",
  );
  expect(sheet.lastSyncedAt).toBe(lastSyncedAt);
  cleanup.mockRestore();
  await rebuildJiraRows("10000", "s1", repo, search);
  expect(sheet.jiraChangedAt).not.toBe(lastSyncedAt);
});

test("slice 6: an empty complete search removes all assignees and inputs", async () => {
  const { repo, rows, inputs } = capacityFixture();
  await populate(repo);
  await saveProjectRowInputs("10000", null, "s1", [input()], repo);
  expect(await rebuildJiraRows("10000", "s1", repo, async () => [])).toEqual({
    rowCount: 0,
    changed: true,
  });
  expect(rows.size).toBe(0);
  expect(inputs.size).toBe(0);
});

test("slices 7/8: stable custom IDs preserve values on rename; delete cleans values and retries", async () => {
  const { repo, sheet, inputs } = capacityFixture();
  await populate(repo);
  const { customColumns } = await addProjectCustomColumn(
    "10000",
    "s1",
    "Notes",
    repo,
  );
  const columnKey = customColumns[0].id;
  await saveProjectRowInputs(
    "10000",
    null,
    "s1",
    [
      {
        rowKey: "assignee:alice",
        columnKey,
        value: "Away Friday",
      },
      input(),
    ],
    repo,
  );
  expect(
    (
      await renameProjectCustomColumn(
        "10000",
        "s1",
        columnKey,
        "Planning notes",
        repo,
      )
    ).customColumns,
  ).toEqual([
    {
      id: columnKey,
      name: "Planning notes",
    },
  ]);
  expect(
    (await loadSheet("10000", repo, "s1", repo)).rows?.[0].inputs[columnKey],
  ).toBe("Away Friday");
  expect(sheet.config).toMatchObject({ sprintId: 42 });
  vi.spyOn(repo, "deleteColumnInputs").mockRejectedValueOnce(
    new Error("SQL failed"),
  );
  await expect(
    deleteProjectCustomColumn("10000", "s1", columnKey, repo),
  ).rejects.toThrow("SQL failed");
  expect((await loadSheet("10000", repo, "s1", repo)).rows?.[0].inputs).toEqual(
    { available_hours: 24 },
  );
  await deleteProjectCustomColumn("10000", "s1", columnKey, repo);
  expect([...inputs.values()]).toEqual([input()]);
  await deleteProjectCustomColumn("10000", "s1", columnKey, repo);
  await expect(
    saveProjectRowInputs(
      "10000",
      null,
      "s1",
      [
        {
          rowKey: "assignee:alice",
          columnKey,
          value: "stale",
        },
      ],
      repo,
    ),
  ).rejects.toThrow();
});

test("all mutations reject another project or sheet type; a held lease retries then reports busy", async () => {
  const { repo, sheet } = capacityFixture();
  await expect(
    addProjectCustomColumn("other", "s1", "Notes", repo),
  ).rejects.toThrow("Sheet not found");
  let finish!: (issues: CapacityIssue[]) => void;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const refresh = rebuildJiraRows("10000", "s1", repo, () => {
    started();
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await ready;
  // refresh only takes the lease after Jira answers, so edits don't wait on Jira
  await addProjectCustomColumn("10000", "s1", "Notes", repo);
  finish([]);
  await refresh;
  // another writer holds the lease: retry with backoff, then give up
  const otherWriter = { projectId: "10000", sheetId: "s1", token: "other" };
  await repo.acquireCapacityLease(otherWriter);
  vi.useFakeTimers();
  try {
    const blocked = expect(
      addProjectCustomColumn("10000", "s1", "Notes", repo),
    ).rejects.toThrow("busy");
    await vi.runAllTimersAsync();
    await blocked;
  } finally {
    vi.useRealTimers();
  }
  await repo.releaseCapacityLease(otherWriter);
  sheet.type = "blank";
  await expect(
    addProjectCustomColumn("10000", "s1", "Notes", repo),
  ).rejects.toThrow("Jira-backed");
});

const creatable = () => {
  const fixture = capacityFixture();
  const insertSheet = vi.fn(async (row: typeof fixture.sheet) => {
    Object.assign(fixture.sheet, row);
    return true;
  });
  fixture.repo.insertSheet = insertSheet;
  // the project has no sheets until this create
  fixture.repo.listSheets = async () => [];
  return { ...fixture, insertSheet };
};

test("creating a capacity sheet fills its rows from Jira", async () => {
  const { repo, rows, sheet, insertSheet } = creatable();
  const created = await addCapacitySheet(
    "10000",
    { sprintId: 42 },
    repo,
    async () => [issue("1", "alice", 3600), issue("2", "bob", 7200)],
  );
  expect(insertSheet).toHaveBeenCalledOnce();
  expect(created.sheet.id).toBe(sheet.id);
  expect([...rows.keys()]).toEqual(["assignee:alice", "assignee:bob"]);
  expect(sheet.lastSyncedAt).not.toBeNull();
});

test("a new capacity sheet is named after its sprint", async () => {
  const { repo, insertSheet } = creatable();
  await addCapacitySheet(
    "10000",
    { sprintId: 42, sprintName: "MSD Sprint 3" },
    repo,
    async () => [],
  );
  expect(insertSheet.mock.calls[0][0].name).toBe("MSD Sprint 3");
});

test("the sprint name is skipped when another tab has it, any case", async () => {
  const { repo, insertSheet } = creatable();
  repo.listSheets = async () => [
    { id: "x", projectId: "10000", name: "msd sprint 3", type: "blank", order: 0, config: {} },
  ] as never;
  await addCapacitySheet(
    "10000",
    { sprintId: 42, sprintName: "MSD Sprint 3" },
    repo,
    async () => [],
  );
  expect(insertSheet.mock.calls[0][0].name).toMatch(/^Sheet \d+$/);
});

test("a capacity sheet without a sprint name is called Sheet N", async () => {
  const { repo, insertSheet } = creatable();
  await addCapacitySheet("10000", { sprintId: 42 }, repo, async () => []);
  expect(insertSheet.mock.calls[0][0].name).toMatch(/^Sheet \d+$/);
});

test("a failed Jira search or bad config creates no capacity sheet", async () => {
  const { repo, insertSheet } = creatable();
  await expect(
    addCapacitySheet("10000", { sprintId: 42 }, repo, async () => {
      throw new Error("Jira is down");
    }),
  ).rejects.toThrow("Jira is down");
  const search = vi.fn(async () => []);
  await expect(
    addCapacitySheet("10000", { sprintId: -1 }, repo, search),
  ).rejects.toThrow("Sprint ID");
  expect(search).not.toHaveBeenCalled();
  expect(insertSheet).not.toHaveBeenCalled();
});

test("creating keeps the sprint name the picker sent", async () => {
  const { repo, sheet } = creatable();
  await addCapacitySheet(
    "10000",
    { sprintId: 42, sprintName: "  MSD Sprint 2 " },
    repo,
    async () => [],
  );
  expect(sheet.config).toEqual({ sprintId: 42, sprintName: "MSD Sprint 2" });
});

test("a sprint that already has a capacity sheet gets no second one", async () => {
  const { repo, sheet, insertSheet } = creatable();
  repo.listSheets = async () => [
    { ...sheet, id: "other", name: "Sheet 9", config: { sprintId: 42 } },
  ];
  const search = vi.fn(async () => []);
  await expect(
    addCapacitySheet("10000", { sprintId: 42 }, repo, search),
  ).rejects.toThrow("already has a Sprint Capacity sheet");
  expect(search).not.toHaveBeenCalled();
  expect(insertSheet).not.toHaveBeenCalled();

  // another sprint is still fine
  await addCapacitySheet("10000", { sprintId: 43 }, repo, search);
  expect(insertSheet).toHaveBeenCalledOnce();
});

test("SQL failing after create keeps the sheet and Refresh fills it", async () => {
  const { repo, rows, sheet } = creatable();
  const upsert = repo.upsertJiraRows;
  repo.upsertJiraRows = async () => {
    throw new Error("SQL down");
  };
  const search = async () => [issue("1", "alice", 3600)];
  await expect(
    addCapacitySheet("10000", { sprintId: 42 }, repo, search),
  ).rejects.toThrow("SQL down");
  expect(rows.size).toBe(0);
  repo.upsertJiraRows = upsert;
  await rebuildJiraRows("10000", sheet.id, repo, search);
  expect([...rows.keys()]).toEqual(["assignee:alice"]);
});

test("a custom column goes in at its position, or last without one", async () => {
  const { repo } = capacityFixture();
  await populate(repo);
  const add = (name: string, position?: unknown) =>
    addProjectCustomColumn("10000", "s1", name, repo, position);
  await add("B");
  await add("D");
  await add("A", 0);
  const { customColumns } = await add("C", 2);
  expect(customColumns.map((column) => column.name)).toEqual([
    "A",
    "B",
    "C",
    "D",
  ]);
});

test("a bad custom column position changes nothing", async () => {
  const { repo, sheet } = capacityFixture();
  await populate(repo);
  await addProjectCustomColumn("10000", "s1", "Notes", repo);
  for (const position of [-1, 1.5, 2, "0"]) {
    await expect(
      addProjectCustomColumn("10000", "s1", "Bad", repo, position),
    ).rejects.toThrow("Invalid custom column position.");
  }
  expect(sheet.config?.customColumns).toHaveLength(1);
});

test("an older capacity fetch can't overwrite a newer refresh", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const { repo, rows } = capacityFixture();
    vi.setSystemTime(1000);
    let finishOld: (issues: CapacityIssue[]) => void = () => {};
    const old = rebuildJiraRows("10000", "s1", repo, () =>
      new Promise((resolve) => { finishOld = resolve; }));

    // a later refresh lands first with the new estimate
    vi.setSystemTime(2000);
    await rebuildJiraRows("10000", "s1", repo, async () => [
      issue("1", "alice", 16 * 3600),
    ]);
    finishOld([issue("1", "alice", 10 * 3600)]);

    expect(await old).toEqual({ rowCount: 1, changed: false });
    expect(rows.get("assignee:alice")?.jiraValues.allocatedHours).toBe(16);
  } finally {
    vi.useRealTimers();
  }
});

test("a refresh writes only the rows that changed", async () => {
  const { repo } = capacityFixture();
  await populate(repo);
  const upsert = vi.spyOn(repo, "upsertJiraRows");

  // only bob's estimate changed
  await rebuildJiraRows("10000", "s1", repo, async () => [
    issue("1", "alice", 3600),
    issue("2", "bob", 3 * 3600),
  ]);

  expect(upsert).toHaveBeenCalledOnce();
  expect(upsert.mock.calls[0][1].map(({ row }) => row.rowKey)).toEqual([
    "assignee:bob",
  ]);
});
