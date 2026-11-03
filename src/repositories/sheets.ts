import { sql, type UpdateQueryResponse } from "@forge/sql";
import { readStoredLayout, type SheetRow } from "../services/sheet";
import { toSqlTime } from "./cells";

const SHEET_COLUMNS = `id, project_id AS projectId, name,
  sheet_type AS type, sheet_order AS \`order\`, config_json AS configJson,
  last_synced_at AS lastSyncedAt, jira_changed_at AS jiraChangedAt`;

type StoredSheetRow = Omit<SheetRow, "config" | "columnWidths"> & {
  configJson: string | null;
};

const rowToSheet = ({ configJson, ...sheet }: StoredSheetRow): SheetRow => ({
  ...sheet,
  ...(configJson == null
    ? {}
    : readStoredLayout(sheet.type, JSON.parse(configJson))),
});

/**
 * Retry only collisions with the project's name or append-position indexes.
 * The installed Forge SDK puts native SQL errors in context.debug; newer
 * documented responses may expose debug directly. Other failures must surface.
 *
 * @param err whatever the sql call threw
 * @returns true if another tab owns this name or append position
 */
const isSheetConflict = (err: unknown, index = "name|order"): boolean => {
  if (!(err instanceof Error)) return false;
  const context = "context" in err ? err.context : undefined;
  const debug = "debug" in err
    ? err.debug
    : context && typeof context === "object" && "debug" in context
      ? context.debug : undefined;
  const message = debug && typeof debug === "object" &&
    "sqlMessage" in debug && typeof debug.sqlMessage === "string"
    ? debug.sqlMessage : err.message;
  return (
    message.includes("Duplicate entry") &&
    new RegExp(`\\buq_sheets_project_(${index})\\b`).test(message)
  );
};

/**
 * Gets all the project's sheets in tab order.
 *
 * @param projectId the jira project id
 * @returns the sheets, first tab first
 */
export const listSheets = async (projectId: string): Promise<SheetRow[]> => {
  const { rows } = await sql
    // builds the query, each ? is a slot for a value
    .prepare<StoredSheetRow>(
      `SELECT ${SHEET_COLUMNS} FROM sheets
       WHERE project_id = ?
       ORDER BY sheet_order, created_at, id`,
    )
    // fills the ? slots in order, safely, so values can't change the sql
    .bindParams(projectId)
    // sends it to the database and waits for the rows
    .execute();
  return rows.map(rowToSheet);
};

/**
 * Gets one sheet by id.
 *
 * @param sheetId the sheet's uuid
 * @returns the sheet, or null if it doesn't exist
 */
export const findSheet = async (sheetId: string): Promise<SheetRow | null> => {
  const { rows } = await sql
    .prepare<StoredSheetRow>(`SELECT ${SHEET_COLUMNS} FROM sheets WHERE id = ?`)
    .bindParams(sheetId)
    .execute();
  return rows[0] ? rowToSheet(rows[0]) : null;
};

/**
 * Finds which projects have a Sprint Capacity sheet for a sprint.
 * jira's sprint events don't say the project, so the trigger asks here
 *
 * @param sprintId the sprint from the jira event
 * @returns each project id once, empty if no sheet uses the sprint
 */
export const findSprintSheetProjects = async (
  sprintId: number,
): Promise<string[]> => {
  const { rows } = await sql
    .prepare<{ projectId: string }>(
      `SELECT DISTINCT project_id AS projectId FROM sheets
       WHERE sheet_type = 'sprint_capacity'
         AND JSON_EXTRACT(config_json, '$.sprintId') = ?`,
    )
    .bindParams(sprintId)
    .execute();
  return rows.map((row) => row.projectId);
};

/**
 * Reads the number the project's next "Sheet N" should use.
 * makes the projects row first if this is the project's first sheet
 *
 * @param projectId the jira project id
 * @returns the next number, starts at 1
 */
export const readSheetNumber = async (projectId: string): Promise<number> => {
  await sql
    .prepare("INSERT IGNORE INTO projects (project_id) VALUES (?)")
    .bindParams(projectId)
    .execute();

  const { rows } = await sql
    .prepare<{ next: number }>(
      "SELECT next_sheet_number AS next FROM projects WHERE project_id = ?",
    )
    .bindParams(projectId)
    .execute();
  return Number(rows[0].next);
};

/**
 * Claims a sheet number so no other request can use it.
 * only moves the counter on if nobody else moved it first
 *
 * @param projectId the jira project id
 * @param number the number from readSheetNumber
 * @returns true if this request got the number
 */
export const claimSheetNumber = async (
  projectId: string,
  number: number,
): Promise<boolean> => {
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      `UPDATE projects SET next_sheet_number = ?
       WHERE project_id = ? AND next_sheet_number = ?`,
    )
    .bindParams(number + 1, projectId, number)
    .execute();
  return rows.affectedRows === 1;
};

/**
 * Adds a sheet to a project.
 *
 * @param sheet the new sheet, including where it goes in the tab order
 * @returns false if the project already has a tab with that name or position
 * @throws any other database error
 */
export const insertSheet = async (sheet: SheetRow): Promise<boolean> => {
  try {
    await sql
      .prepare(
        `INSERT INTO sheets (id, project_id, name, sheet_type, sheet_order, config_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bindParams(
        sheet.id,
        sheet.projectId,
        sheet.name,
        sheet.type,
        sheet.order,
        sheet.config === undefined ? null : JSON.stringify(sheet.config),
      )
      .execute();
    return true;
  } catch (err) {
    if (isSheetConflict(err)) return false;
    throw err;
  }
};

/**
 * Marks the sheet as just changed.
 *
 * @param sheetId the sheet's uuid
 */
export const touchSheet = async (sheetId: string): Promise<void> => {
  await sql
    .prepare("UPDATE sheets SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bindParams(sheetId)
    .execute();
};

/**
 * Records a finished jql refresh on the sheet itself.
 * jira_changed_at moves only if a saved number changed, so the
 * "updated since your last visit" check sees cell changes too.
 * last_synced_at moves only if every cell refreshed, and never back
 * to an older run's start. updated_at stays put, it isn't an edit
 *
 * @param sheetId the sheet's uuid
 * @param startedAt when the refresh started, before asking jira
 * @param changed true if at least one saved result changed
 * @param complete true if every jql cell refreshed ok
 */
export const markJiraSync = async (
  sheetId: string,
  startedAt: Date,
  changed: boolean,
  complete: boolean,
): Promise<void> => {
  const started = toSqlTime(startedAt);
  await sql
    .prepare(
      `UPDATE sheets
       SET jira_changed_at = IF(? = 1, CURRENT_TIMESTAMP(3), jira_changed_at),
           last_synced_at = IF(
             ? = 1 AND (last_synced_at IS NULL OR last_synced_at < ?),
             ?, last_synced_at),
           updated_at = updated_at
       WHERE id = ?`,
    )
    .bindParams(changed ? 1 : 0, complete ? 1 : 0, started, started, sheetId)
    .execute();
};

/**
 * Reads when this user last saw the sheet.
 *
 * @param sheetId the sheet's uuid
 * @param accountId the viewer, from forge's context
 * @returns their last visit, or null if they've never been marked
 */
export const readLastSeen = async (
  sheetId: string,
  accountId: string,
): Promise<string | null> => {
  const { rows } = await sql
    .prepare<{ lastSeenAt: string | null }>(
      `SELECT last_seen_at AS lastSeenAt FROM sheet_user_state
       WHERE sheet_id = ? AND account_id = ?`,
    )
    .bindParams(sheetId, accountId)
    .execute();
  return rows[0]?.lastSeenAt ?? null;
};

/**
 * Records that this user saw the sheet just now.
 * one upsert, so it's fine to retry
 *
 * @param sheetId the sheet's uuid
 * @param accountId the viewer, from forge's context
 */
export const markSeen = async (
  sheetId: string,
  accountId: string,
): Promise<void> => {
  await sql
    .prepare(
      `INSERT INTO sheet_user_state (sheet_id, account_id, last_seen_at)
       VALUES (?, ?, CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE last_seen_at = CURRENT_TIMESTAMP(3)`,
    )
    .bindParams(sheetId, accountId)
    .execute();
};

/**
 * Merges some column widths into the sheet's config_json.
 * one statement, so it's atomic and fine to retry
 * other widths and settings are kept, a null width removes that column's
 *
 * @param sheetId the sheet's uuid
 * @param patch the changed widths, e.g. { "2": 240, "3": null }
 */
export const saveColumnWidths = async (
  sheetId: string,
  patch: Record<string, number | null>,
): Promise<void> => {
  await sql
    .prepare(
      `UPDATE sheets
       SET config_json = JSON_MERGE_PATCH(COALESCE(config_json, '{}'), ?),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
    .bindParams(JSON.stringify({ columnWidths: patch }), sheetId)
    .execute();
};

/** Rename only metadata. The unique index arbitrates competing writes. */
export const updateSheetName = async (
  projectId: string,
  sheetId: string,
  name: string,
): Promise<boolean> => {
  try {
    await sql
      .prepare("UPDATE sheets SET name = ? WHERE id = ? AND project_id = ?")
      .bindParams(name, sheetId, projectId)
      .execute();
    return true;
  } catch (error) {
    if (isSheetConflict(error, "name")) return false;
    throw error;
  }
};

/** No transaction/cascade: keep the parent until every child cleanup succeeds. */
export const removeSheetData = async (
  projectId: string,
  sheetId: string,
): Promise<void> => {
  // Fence an in-flight capacity writer before cleaning children. A retry can
  // repeat this marker even when an earlier cleanup stopped part-way through.
  await sql
    .prepare(
      `UPDATE sheets SET capacity_token = 'deleting',
       capacity_expires_at = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 5 MINUTE)
       WHERE id = ? AND project_id = ? AND sheet_type IN ('sprint_capacity', 'from_jira')`,
    )
    .bindParams(sheetId, projectId)
    .execute();
  for (const table of ["jira_row_inputs", "jira_rows", "sheet_user_state", "cells"]) {
    await sql
      .prepare(
        `DELETE FROM ${table} WHERE sheet_id = ? AND EXISTS
         (SELECT 1 FROM sheets WHERE id = ? AND project_id = ?)`,
      )
      .bindParams(sheetId, sheetId, projectId)
      .execute();
  }
  await sql
    .prepare("DELETE FROM sheets WHERE id = ? AND project_id = ?")
    .bindParams(sheetId, projectId)
    .execute();
};
