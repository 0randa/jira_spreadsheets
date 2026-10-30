import type {
  CustomColumn,
  CustomColumnsResponse,
  RowInput,
  SaveRowInputsResponse,
  SprintCapacityConfig,
} from "../../shared/api";
import type { SheetRow } from "./sheet";
import {
  fetchSprintCapacityRows,
  type CapacityIssue,
  type CapacityRow,
} from "./sprint";
import { isObject } from "../utils/helper";
import { isCustomColumnKey, parseColumnName } from "./capacityConfig";

export type CapacityReadRepo = {
  listJiraRows: (sheetId: string) => Promise<CapacityRow[]>;
  listRowInputs: (sheetId: string) => Promise<RowInput[]>;
};

export type CapacityLease = {
  projectId: string;
  sheetId: string;
  token: string;
};

export type CapacityRepo = CapacityReadRepo & {
  findSheet: (sheetId: string) => Promise<SheetRow | null>;
  acquireCapacityLease: (lease: CapacityLease) => Promise<boolean>;
  releaseCapacityLease: (lease: CapacityLease) => Promise<void>;
  assertCapacityLease: (lease: CapacityLease) => Promise<void>;
  markCapacityPending: (lease: CapacityLease) => Promise<void>;
  upsertJiraRows: (lease: CapacityLease, rows: CapacityRow[]) => Promise<void>;
  deleteStaleJiraRows: (
    lease: CapacityLease,
    keepKeys: string[],
  ) => Promise<void>;
  completeCapacityRefresh: (lease: CapacityLease) => Promise<void>;
  writeRowInputs: (
    lease: CapacityLease,
    inputs: RowInput[],
    accountId: string | null,
  ) => Promise<void>;
  writeCustomColumns: (
    lease: CapacityLease,
    columns: CustomColumn[],
  ) => Promise<void>;
  deleteColumnInputs: (
    lease: CapacityLease,
    columnKey: string,
  ) => Promise<void>;
};

/** Serialize template writes across invocations, without relying on SQL transactions. */

const mutateCapacity = async <T>(
  projectId: string,
  sheetId: string,
  repo: CapacityRepo,
  work: (
    sheet: SheetRow,
    config: SprintCapacityConfig,
    lease: CapacityLease,
  ) => Promise<T>,
): Promise<T> => {
  const sheet = await repo.findSheet(sheetId);
  if (!sheet || sheet.projectId !== projectId) {
    throw new Error("Sheet not found.");
  }
  if (sheet.type !== "sprint_capacity") {
    throw new Error("This operation requires a Sprint Capacity sheet.");
  }
  const lease = {
    projectId,
    sheetId,
    token: crypto.randomUUID(),
  };
  if (!(await repo.acquireCapacityLease(lease))) {
    throw new Error("Sheet is busy. Please retry.");
  }
  try {
    // Reload after claiming the lease: an earlier writer may have changed the columns.
    const current = await repo.findSheet(sheetId);
    if (
      !current ||
      current.projectId !== projectId ||
      current.type !== "sprint_capacity"
    ) {
      throw new Error("Sheet not found.");
    }
    if (!current.config || !("sprintId" in current.config)) {
      throw new Error("Missing sprint configuration.");
    }
    const result = await work(current, current.config, lease);
    await repo.assertCapacityLease(lease);
    return result;
  } finally {
    // A failed release must not hide the original Jira/SQL error. The lease expires.
    await repo.releaseCapacityLease(lease).catch(() => {});
  }
};

/** Shared entry point for initial population, manual Refresh and a future trigger. */

export const rebuildJiraRows = async (
  projectId: string,
  sheetId: string,
  repo: CapacityRepo,
  searchIssues: (jql: string) => Promise<CapacityIssue[]>,
): Promise<{
  rowCount: number;
  changed: boolean;
}> => {
  return mutateCapacity(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      const rows = await fetchSprintCapacityRows(
        projectId,
        config.sprintId,
        searchIssues,
      );
      const previous = await repo.listJiraRows(sheetId);
      const before = new Map(
        previous.map((row) => [row.rowKey, row.jiraValues]),
      );
      const changed =
        previous.length !== rows.length ||
        rows.some((row) => {
          const old = before.get(row.rowKey);
          return (
            !old ||
            old.name !== row.jiraValues.name ||
            old.allocatedHours !== row.jiraValues.allocatedHours ||
            old.hasMissingEstimates !== row.jiraValues.hasMissingEstimates
          );
        });
      // All Jira pages have succeeded before the first write. A durable pending flag
      // preserves change notification if SQL fails after only some rows were updated.
      if (changed) {
        await repo.markCapacityPending(lease);
        await repo.upsertJiraRows(lease, rows);
        await repo.deleteStaleJiraRows(
          lease,
          rows.map((row) => row.rowKey),
        );
      }
      await repo.completeCapacityRefresh(lease);
      return {
        rowCount: rows.length,
        changed,
      };
    },
  );
};

/** Save only requested inputs. Null clears a value; zero hours is an explicit value. */

export const saveProjectRowInputs = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: CapacityRepo,
): Promise<SaveRowInputsResponse> => {
  return mutateCapacity(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (!Array.isArray(input) || input.length > 1000) {
        throw new Error("Provide at most 1000 row inputs.");
      }
      const rows = new Set(
        (await repo.listJiraRows(sheetId)).map((row) => row.rowKey),
      );
      const columns = new Set([
        "available_hours",
        ...(config.customColumns ?? []).map((column) => column.id),
      ]);
      const changes = new Map<string, RowInput>();
      for (const item of input) {
        if (
          !isObject(item) ||
          typeof item.rowKey !== "string" ||
          !rows.has(item.rowKey) ||
          typeof item.columnKey !== "string" ||
          !columns.has(item.columnKey)
        ) {
          throw new Error("Unknown row or editable column.");
        }
        const { rowKey, columnKey, value } = item;
        if (
          value !== null &&
          typeof value !== "number" &&
          typeof value !== "string"
        ) {
          throw new Error("Input must be text, a number, or null.");
        }
        if (
          (typeof value === "number" && !Number.isFinite(value)) ||
          (typeof value === "string" && value.length > 32767)
        ) {
          throw new Error("Invalid input value.");
        }
        if (
          columnKey === "available_hours" &&
          value !== null &&
          (typeof value !== "number" || value < 0)
        ) {
          throw new Error(
            "Available Hours must be a non-negative number or null.",
          );
        }
        changes.set(`${rowKey}\u0000${columnKey}`, {
          rowKey,
          columnKey,
          value,
        });
      }
      await repo.writeRowInputs(lease, [...changes.values()], accountId);
      return { saved: changes.size };
    },
  );
};

/** Add a column with a server-generated stable ID. Values are manual until D5 is settled. */

export const addProjectCustomColumn = async (
  projectId: string,
  sheetId: string,
  name: unknown,
  repo: CapacityRepo,
): Promise<CustomColumnsResponse> => {
  return mutateCapacity(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      const customColumns = [
        ...(config.customColumns ?? []),
        {
          id: `custom:${crypto.randomUUID()}`,
          name: parseColumnName(name),
        },
      ];
      if (customColumns.length > 100) {
        throw new Error("At most 100 custom columns are supported.");
      }
      await repo.writeCustomColumns(lease, customColumns);
      return { customColumns };
    },
  );
};

export const renameProjectCustomColumn = async (
  projectId: string,
  sheetId: string,
  key: unknown,
  name: unknown,
  repo: CapacityRepo,
): Promise<CustomColumnsResponse> => {
  return mutateCapacity(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (!(config.customColumns ?? []).some((column) => column.id === key)) {
        throw new Error("Custom column not found.");
      }
      const label = parseColumnName(name);
      const customColumns = (config.customColumns ?? []).map((column) =>
        column.id === key
          ? {
              ...column,
              name: label,
            }
          : column,
      );
      await repo.writeCustomColumns(lease, customColumns);
      return { customColumns };
    },
  );
};

/** Remove the definition first, then inputs. Retrying also cleans an absent definition. */

export const deleteProjectCustomColumn = async (
  projectId: string,
  sheetId: string,
  key: unknown,
  repo: CapacityRepo,
): Promise<CustomColumnsResponse> => {
  return mutateCapacity(
    projectId,
    sheetId,
    repo,
    async (_sheet, config, lease) => {
      if (typeof key !== "string" || !isCustomColumnKey(key)) {
        throw new Error("Invalid custom column ID.");
      }
      const customColumns = (config.customColumns ?? []).filter(
        (column) => column.id !== key,
      );
      await repo.writeCustomColumns(lease, customColumns);
      await repo.deleteColumnInputs(lease, key);
      return { customColumns };
    },
  );
};
