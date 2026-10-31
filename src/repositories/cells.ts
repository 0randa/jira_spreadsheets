import { sql } from "@forge/sql";
import type { CellFormat } from "../../shared/api";
import type { CellPosition, CellRow, CellWrite } from "../services/sheet";
import type { ImportedCellWrite } from "../services/importCsv";

// keeps each statement's parameter list a sensible size
const CHUNK_SIZE = 500;

type CellDbRow = Omit<
  CellRow,
  "isBold" | "isItalic" | "isStrikethrough" | "borders" | "updatedAt"
> & {
  isBold: number | boolean;
  isItalic: number | boolean;
  isStrikethrough: number | boolean;
  borders: string | null;
  updatedAt: string | Date;
};

const chunks = <T>(items: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    out.push(items.slice(i, i + CHUNK_SIZE));
  }
  return out;
};

/**
 * Gets every saved cell in a sheet.
 *
 * @param sheetId the sheet's uuid
 * @returns the cell rows, booleans and dates already cleaned up
 */
export const listCells = async (sheetId: string): Promise<CellRow[]> => {
  const { rows } = await sql
    .prepare<CellDbRow>(
      `SELECT row_idx AS rowIdx, col_idx AS colIdx, kind, value, value_type AS valueType,
              is_bold AS isBold, is_italic AS isItalic,
              font_size AS fontSize, font_color AS fontColor,
              is_strikethrough AS isStrikethrough, fill_color AS fillColor,
              h_align AS hAlign, font_family AS fontFamily, borders,
              updated_by AS updatedBy, updated_at AS updatedAt
       FROM cells WHERE sheet_id = ?
       ORDER BY row_idx, col_idx`,
    )
    .bindParams(sheetId)
    .execute();

  // mysql booleans come back as 0/1
  return rows.map((row) => ({
    ...row,
    isBold: Boolean(row.isBold),
    isItalic: Boolean(row.isItalic),
    isStrikethrough: Boolean(row.isStrikethrough),
    borders: row.borders === null ? null : JSON.parse(row.borders),
    updatedAt:
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : String(row.updatedAt),
  }));
};

// format fields and their columns, column names only ever come from here
const FORMAT_COLUMNS: Record<keyof CellFormat, string> = {
  isBold: "is_bold",
  isItalic: "is_italic",
  fontSize: "font_size",
  fontColor: "font_color",
  isStrikethrough: "is_strikethrough",
  fillColor: "fill_color",
  hAlign: "h_align",
  fontFamily: "font_family",
  borders: "borders",
};

/**
 * Saves cells, adding new ones and overwriting existing ones.
 * formatting is left alone
 *
 * @param sheetId the sheet's uuid
 * @param cells the cells to save
 * @param accountId the user saving them
 */
export const upsertCells = async (
  sheetId: string,
  cells: CellWrite[],
  accountId: string | null,
): Promise<void> => {
  for (const chunk of chunks(cells)) {
    const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
    const params = chunk.flatMap((cell) => [
      sheetId,
      cell.rowIdx,
      cell.colIdx,
      cell.kind,
      cell.value,
      accountId,
    ]);

    // an edit drops any imported value type, so new text isn't kept as a number
    await sql
      .prepare(
        `INSERT INTO cells (sheet_id, row_idx, col_idx, kind, value, updated_by)
         VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE
           kind = VALUES(kind),
           value = VALUES(value),
           value_type = NULL,
           updated_by = VALUES(updated_by)`,
      )
      .bindParams(...params)
      .execute();
  }
};

/**
 * Clears cells but keeps their formatting.
 * a cleared cell with no formatting left loses its row,
 * so only filled or formatted cells have one
 *
 * @param sheetId the sheet's uuid
 * @param cells the positions to clear
 * @param accountId the user clearing them
 */
export const clearCells = async (
  sheetId: string,
  cells: CellPosition[],
  accountId: string | null,
): Promise<void> => {
  for (const chunk of chunks(cells)) {
    const conditions = chunk
      .map(() => "(row_idx = ? AND col_idx = ?)")
      .join(" OR ");
    const params = chunk.flatMap((cell) => [cell.rowIdx, cell.colIdx]);

    await sql
      .prepare(
        `UPDATE cells SET kind = 'empty', value = NULL, updated_by = ?, value_type = NULL
         WHERE sheet_id = ? AND (${conditions})`,
      )
      .bindParams(accountId, sheetId, ...params)
      .execute();

    await sql
      .prepare(
        `DELETE FROM cells
         WHERE sheet_id = ? AND kind = 'empty'
           AND is_bold = FALSE AND is_italic = FALSE
           AND font_size IS NULL AND font_color IS NULL
           AND is_strikethrough = FALSE AND fill_color IS NULL
           AND h_align IS NULL AND font_family IS NULL AND borders IS NULL
           AND (${conditions})`,
      )
      .bindParams(sheetId, ...params)
      .execute();
  }
};

/**
 * Deletes some columns or rows and moves the cells after them back.
 * moved cells are parked at negative positions first, so no two rows
 * ever share a position whatever order the database updates them in.
 * not atomic, but the first unpark finishes a delete that failed half way
 *
 * @param sheetId the sheet's uuid
 * @param column "col_idx" to delete columns, "row_idx" to delete rows
 * @param start the first column or row to delete, 0-based
 * @param count how many to delete
 */
export const deleteLines = async (
  sheetId: string,
  column: "col_idx" | "row_idx",
  start: number,
  count: number,
): Promise<void> => {
  const end = start + count;
  // the column name only ever comes from the type above
  // unparks cells: -1 back to 0, -2 to 1, ...
  const unpark = `UPDATE cells SET ${column} = -${column} - 1
    WHERE sheet_id = ? AND ${column} < 0`;

  await sql.prepare(unpark).bindParams(sheetId).execute();
  await sql
    .prepare(
      `DELETE FROM cells
       WHERE sheet_id = ? AND ${column} >= ? AND ${column} < ?`,
    )
    .bindParams(sheetId, start, end)
    .execute();
  // park each cell at -(its new position) - 1
  await sql
    .prepare(
      `UPDATE cells SET ${column} = -(${column} - ?) - 1
       WHERE sheet_id = ? AND ${column} >= ?`,
    )
    .bindParams(count, sheetId, end)
    .execute();
  await sql.prepare(unpark).bindParams(sheetId).execute();
};

/**
 * Sets the same formatting on some cells, leaving their content alone.
 * a position with no row yet gets an empty one holding just the style
 *
 * @param sheetId the sheet's uuid
 * @param cells the positions to format
 * @param format the fields to set, ones left out keep their saved value
 * @param accountId the user formatting them
 */
export const formatCells = async (
  sheetId: string,
  cells: CellPosition[],
  format: CellFormat,
  accountId: string | null,
): Promise<void> => {
  const fields = (Object.keys(FORMAT_COLUMNS) as (keyof CellFormat)[]).filter(
    (field) => format[field] !== undefined,
  );
  if (fields.length === 0) return;

  const columns = fields.map((field) => FORMAT_COLUMNS[field]);
  // borders are stored as json text
  const values = fields.map((field) =>
    field === "borders" && format.borders
      ? JSON.stringify(format.borders)
      : format[field],
  );
  const updates = [...columns, "updated_by"]
    .map((column) => `${column} = VALUES(${column})`)
    .join(", ");

  for (const chunk of chunks(cells)) {
    const placeholders = chunk
      .map(() => `(?, ?, ?, 'empty', NULL, ?${", ?".repeat(fields.length)})`)
      .join(", ");
    const params = chunk.flatMap((cell) => [
      sheetId,
      cell.rowIdx,
      cell.colIdx,
      accountId,
      ...values,
    ]);

    await sql
      .prepare(
        `INSERT INTO cells
           (sheet_id, row_idx, col_idx, kind, value, updated_by,
            ${columns.join(", ")})
         VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE ${updates}`,
      )
      .bindParams(...params)
      .execute();
  }
};

/** Bulk insert fully validated imported cells using the same cells/format columns. */
export const insertImportedCells = async (
  sheetId: string,
  cells: ImportedCellWrite[],
  accountId: string | null,
): Promise<void> => {
  for (const chunk of chunks(cells)) {
    const placeholders = chunk
      .map(() => `(${Array(18).fill("?").join(", ")})`)
      .join(", ");
    const params = chunk.flatMap((cell) => [
      sheetId,
      cell.rowIdx,
      cell.colIdx,
      cell.kind,
      cell.value,
      cell.valueType,
      accountId,
      cell.isBold ?? false,
      cell.isItalic ?? false,
      cell.fontSize ?? null,
      cell.fontColor ?? null,
      cell.isStrikethrough ?? false,
      cell.fillColor ?? null,
      cell.hAlign ?? null,
      cell.fontFamily ?? null,
      cell.borders == null ? null : JSON.stringify(cell.borders),
      null,
      null,
    ]);

    // A new import has neither cached Jira data nor Jira sync metadata. Plain
    // INSERT also makes an unexpected duplicate fail instead of overwriting data.
    await sql
      .prepare(
        `INSERT INTO cells
         (sheet_id, row_idx, col_idx, kind, value, value_type, updated_by,
          is_bold, is_italic, font_size, font_color, is_strikethrough, fill_color,
          h_align, font_family, borders, jql_last_synced_at, jql_changed_at)
         VALUES ${placeholders}`,
      )
      .bindParams(...params)
      .execute();
  }
};
