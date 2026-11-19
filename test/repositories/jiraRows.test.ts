import { beforeEach, expect, test, vi } from "vitest";

const { execute, prepare, bindParams } = vi.hoisted(() => ({
  execute: vi.fn(),
  prepare: vi.fn(),
  bindParams: vi.fn(),
}));
vi.mock("@forge/sql", () => ({
  sql: {
    prepare: (query: string) => {
      prepare(query);
      return {
        bindParams: (...values: unknown[]) => {
          bindParams(...values);
          return { execute };
        },
      };
    },
  },
}));
import {
  acquireCapacityLease,
  assertCapacityLease,
  clearRowInputs,
  completeCapacityRefresh,
  deleteColumnInputs,
  hasSyncedSince,
  deleteStaleJiraRows,
  listJiraRows,
  listRowInputs,
  upsertJiraRows,
  writeCustomColumns,
  writeRowInputs,
} from "../../src/repositories/jiraRows";

const lease = {
  sheetId: "s1",
  projectId: "10000",
  token: "token",
};

beforeEach(() => {
  execute.mockReset();
  prepare.mockClear();
  bindParams.mockClear();
});

test("slice 4: row and input SQL round-trip numeric and text values", async () => {
  const jiraValues = {
    name: "Alice",
    allocatedHours: 12,
    hasMissingEstimates: false,
  };
  execute.mockResolvedValueOnce({
    rows: [
      {
        rowKey: "assignee:a",
        valuesJson: JSON.stringify(jiraValues),
      },
    ],
  });
  expect(await listJiraRows("s1")).toEqual([
    {
      rowKey: "assignee:a",
      jiraValues,
    },
  ]);
  execute.mockResolvedValueOnce({
    rows: [
      {
        rowKey: "assignee:a",
        columnKey: "available_hours",
        value: "0",
        valueType: "number",
      },
      {
        rowKey: "assignee:a",
        columnKey: "custom:notes",
        value: "00123",
        valueType: "string",
      },
    ],
  });
  expect((await listRowInputs("s1")).map((input) => input.value)).toEqual([
    0,
    "00123",
  ]);
});

test("row input colour, fill, align and borders are written and read back", async () => {
  const borders = { top: { color: "#000000", style: "thin" } };
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  await writeRowInputs(
    lease,
    [
      {
        rowKey: "issue:1",
        columnKey: "custom:notes",
        format: {
          fontColor: "#FF0000",
          fillColor: "#FFFF00",
          hAlign: "center",
          borders: { top: { color: "#000000", style: "thin" } },
        },
      },
    ],
    "user",
  );
  const [insert, cleanup] = prepare.mock.calls.map(([query]) => query);
  expect(insert).toContain("font_color, fill_color, h_align, borders");
  expect(bindParams.mock.calls[0]).toContain(JSON.stringify(borders));
  // a row with only these parts still counts as carrying something
  expect(cleanup).toContain("fill_color IS NULL");
  expect(cleanup).toContain("borders IS NULL");

  execute.mockResolvedValueOnce({
    rows: [
      {
        rowKey: "issue:1",
        columnKey: "custom:notes",
        value: null,
        valueType: null,
        isBold: 0,
        isItalic: 0,
        isStrikethrough: 0,
        fontFamily: null,
        fontSize: null,
        fontColor: "#FF0000",
        fillColor: "#FFFF00",
        hAlign: "center",
        borders: JSON.stringify(borders),
      },
    ],
  });
  expect((await listRowInputs("s1"))[0].format).toEqual({
    fontColor: "#FF0000",
    fillColor: "#FFFF00",
    hAlign: "center",
    borders,
  });
});

test("an empty border set is saved as no borders", async () => {
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  await writeRowInputs(
    lease,
    [{ rowKey: "issue:1", columnKey: "custom:notes", format: { borders: {} } }],
    "user",
  );
  expect(bindParams.mock.calls[0]).toEqual([
    "issue:1",
    "custom:notes",
    "user",
    null,
    "s1",
    "10000",
    "token",
    "s1",
    "issue:1",
  ]);
});

test("slices 5/6: row and input writes are fenced by project, sheet type and lease", async () => {
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  await upsertJiraRows(lease, [
    {
      order: 0,
      row: {
        rowKey: "assignee:a",
        jiraValues: {
          name: "Alice",
          allocatedHours: 3,
          hasMissingEstimates: true,
          issueCount: 2,
          missingEstimateCount: 1,
        },
      },
    },
  ]);
  await writeRowInputs(
    lease,
    [
      {
        rowKey: "assignee:a",
        columnKey: "available_hours",
        value: 0,
      },
    ],
    "user",
  );
  for (const [query] of prepare.mock.calls) {
    expect(query).toContain("project_id = ?");
    expect(query).toContain("capacity_token = ?");
    expect(query).toContain("capacity_expires_at >");
  }
  expect(bindParams.mock.calls[1]).toContain("number");
  expect(bindParams.mock.calls[1]).toContain("0");
});

test("slice 6: stale cleanup deletes inputs before rows, scoped to this sheet", async () => {
  execute
    .mockResolvedValueOnce({
      rows: [
        {
          rowKey: "assignee:removed",
          valuesJson: "{}",
        },
      ],
    })
    .mockResolvedValue({ rows: { affectedRows: 1 } });
  await deleteStaleJiraRows(lease, []);
  expect(prepare.mock.calls[1][0]).toContain("DELETE FROM jira_row_inputs");
  expect(prepare.mock.calls[2][0]).toContain("DELETE FROM jira_rows");
  expect(bindParams.mock.calls[1]).toEqual([
    "s1",
    "assignee:removed",
    "s1",
    "10000",
    "token",
  ]);
});

test("slices 7/8: column edits preserve other config keys; deletion targets this sheet only", async () => {
  execute.mockResolvedValue({ rows: { affectedRows: 1 } });
  await writeCustomColumns(lease, [
    {
      id: "custom:notes",
      name: "Notes",
    },
  ]);
  expect(prepare.mock.calls[0][0]).toContain(
    "JSON_SET(config_json, '$.customColumns'",
  );
  await deleteColumnInputs(lease, "custom:notes");
  expect(prepare.mock.calls[1][0]).toContain(
    "WHERE sheet_id = ? AND column_key = ?",
  );
  expect(bindParams.mock.calls[1]).toEqual([
    "s1",
    "custom:notes",
    "s1",
    "10000",
    "token",
  ]);
});

test("concurrent and expired writers cannot claim success", async () => {
  execute.mockResolvedValueOnce({ rows: { affectedRows: 0 } });
  expect(await acquireCapacityLease(lease)).toBe(false);
  execute.mockResolvedValueOnce({ rows: [] });
  await expect(assertCapacityLease(lease)).rejects.toThrow("expired");
});

test("clearing inputs is one fenced delete for the whole sheet", async () => {
  execute
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: "s1" }] });
  await clearRowInputs(lease);
  expect(prepare).toHaveBeenCalledTimes(2);
  const [query] = prepare.mock.calls[0];
  expect(query).toContain("DELETE FROM jira_row_inputs WHERE sheet_id = ?");
  expect(query).not.toContain("row_key");
  expect(query).toContain("capacity_token = ?");
  expect(bindParams.mock.calls[0]).toEqual(["s1", "s1", "10000", "token"]);
});

test("a refresh saves its fetch start, and a later one can tell it's newer", async () => {
  const startedAt = new Date("2026-11-19T10:00:00.123Z");
  execute.mockResolvedValueOnce({ rows: { affectedRows: 1 } });
  await completeCapacityRefresh(lease, startedAt);
  expect(prepare.mock.calls[0][0]).toContain("last_synced_at = ?");
  expect(bindParams.mock.calls[0]).toEqual([
    "2026-11-19 10:00:00.123", "s1", "10000", "token",
  ]);

  execute.mockResolvedValueOnce({ rows: [{ id: "s1" }] });
  expect(await hasSyncedSince("s1", startedAt)).toBe(true);
  expect(prepare.mock.calls[1][0]).toContain("last_synced_at > ?");
  expect(bindParams.mock.calls[1]).toEqual(["s1", "2026-11-19 10:00:00.123"]);
});

test("stale cleanup deletes many rows a chunk per statement", async () => {
  const stored = Array.from({ length: 501 }, (_, i) => ({
    rowKey: `issue:${i}`,
    valuesJson: "{}",
  }));
  execute
    .mockResolvedValueOnce({ rows: stored })
    .mockResolvedValue({ rows: { affectedRows: 1 } });

  await deleteStaleJiraRows(lease, ["issue:0"]);

  // 500 stale keys fit one chunk: inputs then rows, so two deletes
  const deletes = prepare.mock.calls.slice(1).map(([query]) => query);
  expect(deletes).toHaveLength(2);
  expect(deletes[0]).toContain("DELETE FROM jira_row_inputs");
  expect(deletes[0]).toContain("row_key IN (");
  expect(deletes[1]).toContain("DELETE FROM jira_rows");
  expect(bindParams.mock.calls[1]).toHaveLength(1 + 500 + 3);
  expect(bindParams.mock.calls[1]).not.toContain("issue:0");
});
