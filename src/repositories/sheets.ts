import { sql, type UpdateQueryResponse } from "@forge/sql";
import type { SheetRow } from "../services/sheet";

type SheetDbRow = { id: string; projectId: string; name: string };

/**
 * Gets the project's first sheet in tab order.
 * ties go to the oldest sheet so everyone lands on the same one
 *
 * @param projectId the jira project id
 * @returns the sheet, or null if the project has none yet
 */
export const findFirstSheet = async (
  projectId: string,
): Promise<SheetRow | null> => {
  const { rows } = await sql
    .prepare<SheetDbRow>(
      `SELECT id, project_id AS projectId, name FROM sheets
       WHERE project_id = ?
       ORDER BY sheet_order, created_at, id
       LIMIT 1`,
    )
    .bindParams(projectId)
    .execute();
  return rows[0] ?? null;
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
    .prepare<SheetDbRow>(
      `SELECT id, project_id AS projectId, name FROM sheets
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
    .prepare<SheetDbRow>(
      "SELECT id, project_id AS projectId, name FROM sheets WHERE id = ?",
    )
    .bindParams(sheetId)
    .execute();
  return rows[0] ?? null;
};

/**
 * Claims the right to create the project's first sheet.
 * moves next_sheet_number from 1 to 2, only one request can do that
 *
 * @param projectId the jira project id
 * @returns true if this request should create "Sheet 1"
 */
export const claimFirstSheet = async (projectId: string): Promise<boolean> => {
  await sql
    .prepare("INSERT IGNORE INTO projects (project_id) VALUES (?)")
    .bindParams(projectId)
    .execute();

  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      `UPDATE projects SET next_sheet_number = 2
       WHERE project_id = ? AND next_sheet_number = 1`,
    )
    .bindParams(projectId)
    .execute();
  return rows.affectedRows === 1;
};

/**
 * Adds a sheet to a project.
 *
 * @param sheet the new sheet's id, project and name
 * @param order where it goes in the tab order
 */
export const insertSheet = async (
  sheet: SheetRow,
  order: number,
): Promise<void> => {
  await sql
    .prepare(
      `INSERT INTO sheets (id, project_id, name, sheet_order)
       VALUES (?, ?, ?, ?)`,
    )
    .bindParams(sheet.id, sheet.projectId, sheet.name, order)
    .execute();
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
