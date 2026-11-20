import { sql, type UpdateQueryResponse } from "@forge/sql";
import type {
  CellBorders,
  CustomColumn,
  FromJiraConfig,
  HAlign,
  RowInput,
  RowInputFormat,
} from "../../shared/api";
import type { JiraRow, CapacityLease } from "../services/capacity";
import type { CapacityRow } from "../services/sprint";
import { chunks, toSqlTime } from "./cells";

/** How long a lease lasts before another writer may take over. */
export const LEASE_LENGTH = "INTERVAL 5 MINUTE";

/**
 * SQL test that the sheet's lease token is ours and hasn't expired.
 * every write is fenced by a short-lived token. Expired invocations cannot write
 * over a newer refresh or recreate inputs after another operation removed a row
 */
const ACTIVE = `id = ? AND project_id = ? AND sheet_type IN ('sprint_capacity', 'from_jira')
  AND capacity_token = ? AND capacity_expires_at > CURRENT_TIMESTAMP(3)`;

/**
 * Lists the values that fill the ? slots in ACTIVE.
 *
 * @param lease the lease to fence the write by
 * @returns sheet id, project id and token, in ACTIVE's order
 */
const leaseParams = (lease: CapacityLease): [string, string, string] => [
  lease.sheetId,
  lease.projectId,
  lease.token,
];

/** SQL test that a sheet with our live lease exists, for fencing child writes. */
const EXISTS = `EXISTS (SELECT 1 FROM sheets WHERE ${ACTIVE})`;

/**
 * Claims the sheet's shared 5 minute template lease.
 * only works if nobody holds it or the last one expired
 *
 * @param lease the sheet, project and new token
 * @returns true if we got it
 */
export const acquireCapacityLease = async (
  lease: CapacityLease,
): Promise<boolean> => {
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      `UPDATE sheets SET capacity_token = ?,
    capacity_expires_at = DATE_ADD(CURRENT_TIMESTAMP(3), ${LEASE_LENGTH})
    WHERE id = ? AND project_id = ? AND sheet_type IN ('sprint_capacity', 'from_jira')
    AND (capacity_token IS NULL OR capacity_expires_at <= CURRENT_TIMESTAMP(3))`,
    )
    .bindParams(lease.token, lease.sheetId, lease.projectId)
    .execute();
  return rows.affectedRows === 1;
};

/**
 * Gives the lease back, if it's still ours.
 *
 * @param lease the lease to release
 */
export const releaseCapacityLease = async (
  lease: CapacityLease,
): Promise<void> => {
  await sql
    .prepare(
      `UPDATE sheets SET capacity_token = NULL, capacity_expires_at = NULL
    WHERE id = ? AND project_id = ? AND capacity_token = ?`,
    )
    .bindParams(...leaseParams(lease))
    .execute();
};

/**
 * Checks we still hold a live lease.
 *
 * @param lease the lease to check
 * @throws if it expired or the sheet was removed
 */
export const assertCapacityLease = async (
  lease: CapacityLease,
): Promise<void> => {
  const { rows } = await sql
    .prepare<{
      id: string;
    }>(`SELECT id FROM sheets WHERE ${ACTIVE}`)
    .bindParams(...leaseParams(lease))
    .execute();
  if (rows.length !== 1) {
    throw new Error(
      "Sheet operation expired or sheet was removed. Please retry.",
    );
  }
};

/**
 * Lists a sheet's stored Jira rows in display order.
 *
 * @param sheetId the capacity sheet
 * @returns the rows with their Jira values
 */
export const listJiraRows = async <R extends JiraRow = CapacityRow>(
  sheetId: string,
): Promise<R[]> => {
  const { rows } = await sql
    .prepare<{
      rowKey: string;
      valuesJson: string;
    }>(
      `SELECT row_key AS rowKey, jira_values_json AS valuesJson FROM jira_rows
     WHERE sheet_id = ? ORDER BY row_order, row_key`,
    )
    .bindParams(sheetId)
    .execute();
  return rows.map((row) => ({
    rowKey: row.rowKey,
    jiraValues: JSON.parse(row.valuesJson),
  }) as R);
};

/**
 * Lists a sheet's manual row inputs.
 * numbers come back as numbers
 *
 * @param sheetId the capacity sheet
 * @returns every saved input
 */
export const listRowInputs = async (sheetId: string): Promise<RowInput[]> => {
  const { rows } = await sql
    .prepare<{
      rowKey: string;
      columnKey: string;
      value: string | null;
      valueType: string | null;
      isBold: number | boolean;
      isItalic: number | boolean;
      isStrikethrough: number | boolean;
      fontFamily: string | null;
      fontSize: number | null;
      fontColor: string | null;
      fillColor: string | null;
      hAlign: HAlign | null;
      borders: string | null;
    }>(
      `SELECT row_key AS rowKey, column_key AS columnKey, value, value_type AS valueType,
        is_bold AS isBold, is_italic AS isItalic, is_strikethrough AS isStrikethrough,
        font_family AS fontFamily, font_size AS fontSize, font_color AS fontColor,
        fill_color AS fillColor, h_align AS hAlign, borders
       FROM jira_row_inputs WHERE sheet_id = ?`,
    )
    .bindParams(sheetId)
    .execute();
  return rows.map((row) => {
    let value: RowInput["value"] = row.value;
    if (row.value !== null && row.valueType === "number") {
      value = Number(row.value);
    }
    // only non-default parts, in a fixed key order
    const format: RowInputFormat = {};
    if (row.isBold) format.isBold = true;
    if (row.isItalic) format.isItalic = true;
    if (row.isStrikethrough) format.isStrikethrough = true;
    if (row.fontFamily) format.fontFamily = row.fontFamily;
    if (row.fontSize) format.fontSize = Number(row.fontSize);
    if (row.fontColor) format.fontColor = row.fontColor;
    if (row.fillColor) format.fillColor = row.fillColor;
    if (row.hAlign) format.hAlign = row.hAlign;
    // borders are stored as json text
    if (row.borders) format.borders = JSON.parse(row.borders);
    return {
      rowKey: row.rowKey,
      columnKey: row.columnKey,
      value,
      ...(Object.keys(format).length > 0 ? { format } : {}),
    };
  });
};

/**
 * Flags that Jira rows are about to change.
 * if the refresh dies part way, the retry still reports the change
 *
 * @param lease the lease the write is fenced by
 * @throws if the lease expired
 */
export const markCapacityPending = async (
  lease: CapacityLease,
): Promise<void> => {
  await sql
    .prepare(`UPDATE sheets SET capacity_pending = TRUE WHERE ${ACTIVE}`)
    .bindParams(...leaseParams(lease))
    .execute();
  await assertCapacityLease(lease);
};

/**
 * Inserts or updates Jira rows at their positions.
 * only touches Jira values, user inputs live in their own table
 *
 * @param lease the lease the writes are fenced by
 * @param rows the rows to store, each with its position in the sheet
 */
export const upsertJiraRows = async (
  lease: CapacityLease,
  rows: { order: number; row: JiraRow }[],
): Promise<void> => {
  for (const { order, row } of rows) {
    await sql
      .prepare(
        `INSERT INTO jira_rows (sheet_id, row_key, row_order, jira_values_json)
      SELECT id, ?, ?, ? FROM sheets WHERE ${ACTIVE}
      ON DUPLICATE KEY UPDATE row_order = VALUES(row_order), jira_values_json = VALUES(jira_values_json)`,
      )
      .bindParams(
        row.rowKey,
        order,
        JSON.stringify(row.jiraValues),
        ...leaseParams(lease),
      )
      .execute();
  }
};

/**
 * Removes rows no longer matching the template query.
 * inputs go first so values never outlive their row
 *
 * @param lease the lease the deletes are fenced by
 * @param keepKeys the row keys still in the sprint
 */
export const deleteStaleJiraRows = async (
  lease: CapacityLease,
  keepKeys: string[],
): Promise<void> => {
  const keep = new Set(keepKeys);
  const staleKeys: string[] = [];
  for (const row of await listJiraRows(lease.sheetId)) {
    if (!keep.has(row.rowKey)) staleKeys.push(row.rowKey);
  }
  // a big filter change can drop thousands of rows, so a chunk per statement
  for (const chunk of chunks(staleKeys)) {
    const placeholders = chunk.map(() => "?").join(", ");
    for (const table of ["jira_row_inputs", "jira_rows"]) {
      await sql
        .prepare(
          `DELETE FROM ${table} WHERE sheet_id = ? AND row_key IN (${placeholders}) AND ${EXISTS}`,
        )
        .bindParams(lease.sheetId, ...chunk, ...leaseParams(lease))
        .execute();
    }
  }
};

/**
 * Records that the refresh finished.
 * jira_changed_at only moves if rows actually changed
 *
 * @param lease the lease the write is fenced by
 * @param startedAt when the Jira fetch began, so a later one can tell it's newer
 * @throws if the lease expired
 */
export const completeCapacityRefresh = async (
  lease: CapacityLease,
  startedAt: Date,
): Promise<void> => {
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      `UPDATE sheets SET
    last_synced_at = ?,
    jira_changed_at = CASE WHEN capacity_pending THEN CURRENT_TIMESTAMP(3) ELSE jira_changed_at END,
    capacity_pending = FALSE WHERE ${ACTIVE}`,
    )
    .bindParams(toSqlTime(startedAt), ...leaseParams(lease))
    .execute();
  // An unchanged millisecond can report zero affected rows; verify ownership separately.
  if (rows.affectedRows === 0) {
    await assertCapacityLease(lease);
  }
};

/**
 * Checks whether a refresh that started after this time already finished.
 *
 * @param sheetId the Jira-backed sheet
 * @param since when this refresh's Jira fetch began
 * @returns true if the stored rows are newer than this fetch
 */
export const hasSyncedSince = async (
  sheetId: string,
  since: Date,
): Promise<boolean> => {
  const { rows } = await sql
    .prepare<{ id: string }>(
      "SELECT id FROM sheets WHERE id = ? AND last_synced_at > ?",
    )
    .bindParams(sheetId, toSqlTime(since))
    .execute();
  return rows.length > 0;
};

/**
 * Clears every manual row input on the sheet in one statement.
 * used when a From Jira filter is replaced, the columns themselves stay
 *
 * @param lease the lease the delete is fenced by
 * @throws if the lease expired
 */
export const clearRowInputs = async (lease: CapacityLease): Promise<void> => {
  await sql
    .prepare(`DELETE FROM jira_row_inputs WHERE sheet_id = ? AND ${EXISTS}`)
    .bindParams(lease.sheetId, ...leaseParams(lease))
    .execute();
  await assertCapacityLease(lease);
};

/** Format fields and their columns, column names only ever come from here. */
const FORMAT_COLUMNS = [
  ["isBold", "is_bold"],
  ["isItalic", "is_italic"],
  ["isStrikethrough", "is_strikethrough"],
  ["fontFamily", "font_family"],
  ["fontSize", "font_size"],
  ["fontColor", "font_color"],
  ["fillColor", "fill_color"],
  ["hAlign", "h_align"],
  ["borders", "borders"],
] as const;

/**
 * Turns one sent format part into what its SQL column holds.
 * booleans become 0/1, borders become json text and an empty set clears them
 *
 * @param sent the format part from the input
 * @returns the value to bind
 */
const toColumnValue = (
  sent: boolean | string | number | CellBorders | null,
): string | number | null => {
  if (typeof sent === "boolean") return Number(sent);
  if (sent !== null && typeof sent === "object") {
    if (Object.keys(sent).length === 0) return null;
    return JSON.stringify(sent);
  }
  return sent;
};

/**
 * Saves manual row inputs and their formatting.
 * a left-out value or format part is kept as saved, null clears a value
 * a row left with no value and no formatting is removed
 * writes only land if the Jira row still exists
 *
 * @param lease the lease the writes are fenced by
 * @param inputs the inputs to save
 * @param accountId who made the edit, null if unknown
 */
export const writeRowInputs = async (
  lease: CapacityLease,
  inputs: RowInput[],
  accountId: string | null,
): Promise<void> => {
  for (const input of inputs) {
    const columns: string[] = [];
    const values: (string | number | null)[] = [];

    if (input.value !== undefined) {
      columns.push("value", "value_type");
      values.push(
        input.value === null ? null : String(input.value),
        input.value === null ? null : typeof input.value,
      );
    }
    for (const [field, column] of FORMAT_COLUMNS) {
      const sent = input.format?.[field];
      if (sent === undefined) continue;
      columns.push(column);
      values.push(toColumnValue(sent));
    }
    if (columns.length === 0) continue;

    await sql
      .prepare(
        `INSERT INTO jira_row_inputs
        (sheet_id, row_key, column_key, kind, updated_by, ${columns.join(", ")})
        SELECT id, ?, ?, 'manual', ?, ${columns.map(() => "?").join(", ")}
        FROM sheets WHERE ${ACTIVE}
        AND EXISTS (SELECT 1 FROM jira_rows WHERE sheet_id = ? AND row_key = ?)
        ON DUPLICATE KEY UPDATE kind = 'manual', updated_by = VALUES(updated_by),
        ${columns.map((column) => `${column} = VALUES(${column})`).join(", ")}`,
      )
      .bindParams(
        input.rowKey,
        input.columnKey,
        accountId,
        ...values,
        ...leaseParams(lease),
        lease.sheetId,
        input.rowKey,
      )
      .execute();

    // a row with no value and no formatting carries nothing
    await sql
      .prepare(
        `DELETE FROM jira_row_inputs WHERE sheet_id = ? AND row_key = ? AND column_key = ?
        AND value IS NULL AND is_bold = FALSE AND is_italic = FALSE
        AND is_strikethrough = FALSE AND font_family IS NULL
        AND font_size IS NULL AND font_color IS NULL AND fill_color IS NULL
        AND h_align IS NULL AND borders IS NULL AND ${EXISTS}`,
      )
      .bindParams(lease.sheetId, input.rowKey, input.columnKey, ...leaseParams(lease))
      .execute();
  }
};

/**
 * Replaces the custom column list in the sheet config.
 * JSON_SET keeps the sprintId or JQL and anything else in the config
 *
 * @param lease the lease the write is fenced by
 * @param columns the full list of custom columns
 */
export const writeCustomColumns = async (
  lease: CapacityLease,
  columns: CustomColumn[],
): Promise<void> => {
  await sql
    .prepare(
      `UPDATE sheets SET config_json = JSON_SET(config_json, '$.customColumns',
    JSON_EXTRACT(?, '$')) WHERE ${ACTIVE}`,
    )
    .bindParams(JSON.stringify(columns), ...leaseParams(lease))
    .execute();
};

/**
 * Deletes every value saved in one custom column.
 *
 * @param lease the lease the delete is fenced by
 * @param columnKey the column's id
 */
export const deleteColumnInputs = async (
  lease: CapacityLease,
  columnKey: string,
): Promise<void> => {
  await sql
    .prepare(
      `DELETE FROM jira_row_inputs WHERE sheet_id = ? AND column_key = ? AND ${EXISTS}`,
    )
    .bindParams(lease.sheetId, columnKey, ...leaseParams(lease))
    .execute();
};

/**
 * Saves a validated From Jira filter.
 * the whole config is written, so pass the custom columns through too
 *
 * @param lease the lease the write is fenced by
 * @param config the parsed filter and columns
 * @throws if the lease expired
 */
export const writeFromJiraFilter = async (
  lease: CapacityLease,
  config: FromJiraConfig,
): Promise<void> => {
  await sql
    .prepare(
      `UPDATE sheets SET config_json = ?
       WHERE ${ACTIVE} AND sheet_type = 'from_jira'`,
    )
    .bindParams(JSON.stringify(config), ...leaseParams(lease))
    .execute();
  await assertCapacityLease(lease);
};
