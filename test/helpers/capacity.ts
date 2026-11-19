import type { RowInput } from "../../shared/api";
import type { JiraRow, CapacityLease, CapacityRepo } from "../../src/services/capacity";
import type { CapacityRow } from "../../src/services/sprint";
import type { SheetRepo, SheetRow } from "../../src/services/sheet";

/** Small stateful repository fake: inputs and Jira rows have independent lifetimes. */

export const capacityFixture = <R extends JiraRow = CapacityRow>() => {
  const sheet: SheetRow = {
    id: "s1",
    projectId: "10000",
    name: "Capacity",
    type: "sprint_capacity",
    order: 0,
    config: { sprintId: 42 },
    lastSyncedAt: null,
    jiraChangedAt: null,
  };
  const rows = new Map<string, R>();
  const orders = new Map<string, number>();
  const inputs = new Map<string, RowInput>();
  let token: string | null = null;
  let pending = false;
  let ticks = 0;
  const inputKey = (input: RowInput) => `${input.rowKey}/${input.columnKey}`;
  const check = (lease: CapacityLease) => {
    if (token !== lease.token) {
      throw new Error("Lease expired");
    }
  };
  const repo: CapacityRepo<R> & SheetRepo = {
    findSheet: async (id) => (id === sheet.id ? structuredClone(sheet) : null),
    listSheets: async () => [structuredClone(sheet)],
    readSheetNumber: async () => 1,
    claimSheetNumber: async () => true,
    insertSheet: async () => true,
    updateSheetName: async () => true,
    removeSheetData: async () => {},
    touchSheet: async () => {},
    listCells: async () => {
      throw new Error("Template must not load cells");
    },
    upsertCells: async () => {
      throw new Error("Template must not write cells");
    },
    clearCells: async () => {
      throw new Error("Template must not clear cells");
    },
    formatCells: async () => {
      throw new Error("Template must not format cells");
    },
    deleteLines: async () => {
      throw new Error("Template must not delete columns or rows");
    },
    insertLines: async () => {
      throw new Error("Template must not insert columns or rows");
    },
    saveResults: async () => {
      throw new Error("Template must not save results");
    },
    markJiraSync: async () => {
      throw new Error("Template must not mark a cell refresh");
    },
    readLastSeen: async () => null,
    markSeen: async () => {},
    saveColumnWidths: async () => {},
    acquireCapacityLease: async (lease) => {
      if (token) {
        return false;
      }
      token = lease.token;
      return true;
    },
    releaseCapacityLease: async (lease) => {
      if (token === lease.token) {
        token = null;
      }
    },
    assertCapacityLease: async (lease) => check(lease),
    listJiraRows: async () => structuredClone([...rows.values()]),
    listRowInputs: async () => structuredClone([...inputs.values()]),
    markCapacityPending: async (lease) => {
      check(lease);
      pending = true;
    },
    upsertJiraRows: async (lease, values) => {
      check(lease);
      for (const { order, row } of values) {
        rows.set(row.rowKey, structuredClone(row));
        orders.set(row.rowKey, order);
      }
      // keep the map in row_order, like the real listJiraRows
      const sorted = [...rows].sort(
        ([a], [b]) => (orders.get(a) ?? 0) - (orders.get(b) ?? 0),
      );
      rows.clear();
      for (const [key, row] of sorted) rows.set(key, row);
    },
    deleteStaleJiraRows: async (lease, keys) => {
      check(lease);
      for (const key of rows.keys()) {
        if (keys.includes(key)) {
          continue;
        }
        for (const [id, input] of inputs) {
          if (input.rowKey === key) {
            inputs.delete(id);
          }
        }
        rows.delete(key);
      }
    },
    completeCapacityRefresh: async (lease, startedAt) => {
      check(lease);
      ++ticks;
      sheet.lastSyncedAt = startedAt.toISOString();
      if (pending) {
        sheet.jiraChangedAt = String(ticks);
      }
      pending = false;
    },
    hasSyncedSince: async (_sheetId, since) =>
      sheet.lastSyncedAt != null && new Date(sheet.lastSyncedAt) > since,
    clearRowInputs: async (lease) => {
      check(lease);
      inputs.clear();
    },
    writeRowInputs: async (lease, values) => {
      check(lease);
      for (const input of values) {
        if (input.value === null) {
          inputs.delete(inputKey(input));
        } else {
          inputs.set(inputKey(input), structuredClone(input));
        }
      }
    },
    writeCustomColumns: async (lease, columns) => {
      check(lease);
      if (!sheet.config) {
        throw new Error("Missing config");
      }
      sheet.config.customColumns = structuredClone(columns);
    },
    deleteColumnInputs: async (lease, key) => {
      check(lease);
      for (const [id, input] of inputs) {
        if (input.columnKey === key) {
          inputs.delete(id);
        }
      }
    },
  };
  return {
    sheet,
    rows,
    inputs,
    repo,
  };
};
