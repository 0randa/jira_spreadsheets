import { sql } from "@forge/sql";

/**
 * Cleans a failed import, including staged cells whose sheet was never published.
 *
 * @param projectId the trusted project
 * @param sheetId the sheet the import was building
 */
export const removeImportData = async (
  projectId: string,
  sheetId: string,
): Promise<void> => {
  // "NOT EXISTS a wrong sheet" reads as: delete when the sheet is missing
  // (never published) or is this project's import sheet
  await sql
    .prepare(
      `DELETE FROM cells WHERE sheet_id = ? AND NOT EXISTS
    (SELECT 1 FROM sheets WHERE id = ? AND (project_id <> ? OR sheet_type <> 'import_csv'))`,
    )
    .bindParams(sheetId, sheetId, projectId)
    .execute();

  // Keep the parent until cell cleanup has completed. Repeating either statement
  // is safe, including after a timeout with an uncertain publication result.
  await sql
    .prepare(
      "DELETE FROM sheets WHERE id = ? AND project_id = ? AND sheet_type = 'import_csv'",
    )
    .bindParams(sheetId, projectId)
    .execute();
};
