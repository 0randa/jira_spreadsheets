import { sql, type UpdateQueryResponse } from "@forge/sql";
import type { SheetRow } from "../services/sheet";

const SHEET_COLUMNS = `id, project_id AS projectId, name,
  sheet_type AS type, sheet_order AS \`order\``;

/**
 * Retry only collisions with the project's name or append-position indexes.
 * The installed Forge SDK puts native SQL errors in context.debug; newer
 * documented responses may expose debug directly. Other failures must surface.
 *
 * @param err whatever the sql call threw
 * @returns true if another tab owns this name or append position
 */
const isSheetConflict = (err: unknown): boolean => {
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
    /\buq_sheets_project_(name|order)\b/.test(message)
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
    .prepare<SheetRow>(
      `SELECT ${SHEET_COLUMNS} FROM sheets
       WHERE project_id = ?
       ORDER BY sheet_order, created_at, id`,
    )
    // fills the ? slots in order, safely, so values can't change the sql
    .bindParams(projectId)
    // sends it to the database and waits for the rows
    .execute();
  return rows;
};

/**
 * Gets one sheet by id.
 *
 * @param sheetId the sheet's uuid
 * @returns the sheet, or null if it doesn't exist
 */
export const findSheet = async (sheetId: string): Promise<SheetRow | null> => {
  const { rows } = await sql
    .prepare<SheetRow>(`SELECT ${SHEET_COLUMNS} FROM sheets WHERE id = ?`)
    .bindParams(sheetId)
    .execute();
  return rows[0] ?? null;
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
        `INSERT INTO sheets (id, project_id, name, sheet_type, sheet_order)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bindParams(
        sheet.id,
        sheet.projectId,
        sheet.name,
        sheet.type,
        sheet.order,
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
