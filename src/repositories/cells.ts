import { sql, type UpdateQueryResponse } from "@forge/sql";
import type { CellFormat } from "../../shared/api";
import type {
  CellPosition,
  CellRow,
  CellWrite,
  ResultSave,
} from "../services/sheet";
import type { ImportedCellWrite } from "../services/importCsv";

/** Max rows per statement, keeps each statement's parameter list a sensible size. */
const CHUNK_SIZE = 500;

/** A cell row as forge sql returns it, with flags as 0/1 and dates as strings or Dates. */
type CellDbRow = Omit<
  CellRow,
  | "isBold"
  | "isItalic"
  | "isStrikethrough"
  | "borders"
  | "syncedAt"
  | "updatedAt"
> & {
  isBold: number | boolean;
  isItalic: number | boolean;
  isStrikethrough: number | boolean;
  borders: string | null;
  syncedAt: string | Date | null;
  updatedAt: string | Date;
};

/**
 * Turns a date from forge sql into an ISO string.
 * forge sql can hand back dates as strings or Date objects
 *
 * @param value the date as forge sql gave it
 * @returns the date as a string
 */
const toTimestamp = (value: string | Date) =>
  value instanceof Date ? value.toISOString() : String(value);

/**
 * Turns a Date into the text mysql takes, in utc.
 * "2026-11-02T10:00:09.123Z" -> "2026-11-02 10:00:09.123"
 *
 * @param date the time to convert
 * @returns the time as a sql datetime string
 */
export const toSqlTime = (date: Date) =>
  date.toISOString().slice(0, 23).replace("T", " ");

/** SET clause that drops a saved jql result, which is stale once a cell is cleared. */
const CLEAR_RESULT =
  "cached_result = NULL, jql_last_synced_at = NULL, jql_changed_at = NULL";

/** Splits items into groups small enough for one SQL statement. */
export const chunks = <T>(items: T[]): T[][] => {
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
              cached_result AS cachedResult,
              jql_last_synced_at AS syncedAt,
              updated_by AS updatedBy, updated_at AS updatedAt
       FROM cells WHERE sheet_id = ? AND row_idx >= 0 AND col_idx >= 0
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
    syncedAt: row.syncedAt === null ? null : toTimestamp(row.syncedAt),
    updatedAt: toTimestamp(row.updatedAt),
  }));
};

/** Format fields and their columns, column names only ever come from here. */
const FORMAT_COLUMNS: Record<keyof CellFormat, string> = {
  isBold: "is_bold",
  isItalic: "is_italic",
  isStrikethrough: "is_strikethrough",
  fontSize: "font_size",
  fontColor: "font_color",
  fillColor: "fill_color",
  hAlign: "h_align",
  fontFamily: "font_family",
  borders: "borders",
};

/** SQL for a sync time, now when the cell comes with a jql result, null otherwise. */
const STAMP = "IF(? = 1, CURRENT_TIMESTAMP(3), NULL)";

/**
 * Saves cells, adding new ones and overwriting existing ones.
 * formatting is left alone. a jql cell sent with its result saves it,
 * any other write clears the old one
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
    const placeholders = chunk
      .map(() => `(?, ?, ?, ?, ?, ?, ?, ${STAMP}, ${STAMP})`)
      .join(", ");
    const params = chunk.flatMap((cell) => {
      const stamped = cell.result === undefined ? 0 : 1;
      return [
        sheetId,
        cell.rowIdx,
        cell.colIdx,
        cell.kind,
        cell.value,
        accountId,
        cell.result === undefined ? null : String(cell.result),
        stamped,
        stamped,
      ];
    });

    // an edit drops any imported value type, so new text isn't kept as a number
    await sql
      .prepare(
        `INSERT INTO cells
           (sheet_id, row_idx, col_idx, kind, value, updated_by,
            cached_result, jql_last_synced_at, jql_changed_at)
         VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE
           kind = VALUES(kind),
           value = VALUES(value),
           value_type = NULL,
           cached_result = VALUES(cached_result),
           jql_last_synced_at = VALUES(jql_last_synced_at),
           jql_changed_at = VALUES(jql_changed_at),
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
        `UPDATE cells SET kind = 'empty', value = NULL, ${CLEAR_RESULT},
           updated_by = ?, value_type = NULL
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
 * Moves parked cells back to their real positions.
 * a save that landed mid-move can sit where a parked cell belongs, which
 * would fail the whole move with a duplicate key and leave the sheet stuck.
 * that save already hit a cell that has since shifted, so it's dropped
 *
 * @param sheetId the sheet's uuid
 * @param column "col_idx" or "row_idx", whichever axis was moved
 */
const unparkLines = async (
  sheetId: string,
  column: "col_idx" | "row_idx",
): Promise<void> => {
  const { rows: parked } = await sql
    .prepare<{ rowIdx: number; colIdx: number }>(
      `SELECT row_idx AS rowIdx, col_idx AS colIdx FROM cells
       WHERE sheet_id = ? AND ${column} < 0`,
    )
    .bindParams(sheetId)
    .execute();
  if (parked.length === 0) return;

  // -1 goes back to 0, -2 to 1, ...
  const targets = parked.map((cell) => {
    if (column === "col_idx") {
      return { rowIdx: cell.rowIdx, colIdx: -cell.colIdx - 1 };
    }
    return { rowIdx: -cell.rowIdx - 1, colIdx: cell.colIdx };
  });
  for (const chunk of chunks(targets)) {
    const conditions = chunk
      .map(() => "(row_idx = ? AND col_idx = ?)")
      .join(" OR ");
    const params = chunk.flatMap((cell) => [cell.rowIdx, cell.colIdx]);
    await sql
      .prepare(`DELETE FROM cells WHERE sheet_id = ? AND (${conditions})`)
      .bindParams(sheetId, ...params)
      .execute();
  }

  await sql
    .prepare(
      `UPDATE cells SET ${column} = -${column} - 1
       WHERE sheet_id = ? AND ${column} < 0`,
    )
    .bindParams(sheetId)
    .execute();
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
  // finish a move that failed half way
  await unparkLines(sheetId, column);
  // the column name only ever comes from the type above, never from a user
  await sql
    .prepare(
      `DELETE FROM cells
       WHERE sheet_id = ? AND ${column} >= ? AND ${column} < ?`,
    )
    .bindParams(sheetId, start, end)
    .execute();
  // park each cell at -(its new position) - 1. a failure still puts them
  // back now: hidden parked cells would let a user type over their spots
  try {
    await sql
      .prepare(
        `UPDATE cells SET ${column} = -(${column} - ?) - 1
         WHERE sheet_id = ? AND ${column} >= ?`,
      )
      .bindParams(count, sheetId, end)
      .execute();
  } finally {
    await unparkLines(sheetId, column);
  }
};

/**
 * Inserts some blank columns or rows and moves the cells from there on forward.
 * the grid doesn't grow, so the last count lines fall off the end.
 * the service checks those are blank first, this drops whatever's left there.
 * parks and unparks like deleteLines
 *
 * @param sheetId the sheet's uuid
 * @param column "col_idx" to insert columns, "row_idx" to insert rows
 * @param start where the new lines go, 0-based
 * @param count how many to insert
 * @param size how many columns or rows the grid has
 */
export const insertLines = async (
  sheetId: string,
  column: "col_idx" | "row_idx",
  start: number,
  count: number,
  size: number,
): Promise<void> => {
  // finish a move that failed half way
  await unparkLines(sheetId, column);
  // the column name only ever comes from the type above, never from a user
  await sql
    .prepare(`DELETE FROM cells WHERE sheet_id = ? AND ${column} >= ?`)
    .bindParams(sheetId, size - count)
    .execute();
  // park each cell at -(its new position) - 1, putting them back even on failure
  try {
    await sql
      .prepare(
        `UPDATE cells SET ${column} = -(${column} + ?) - 1
         WHERE sheet_id = ? AND ${column} >= ?`,
      )
      .bindParams(count, sheetId, start)
      .execute();
  } finally {
    await unparkLines(sheetId, column);
  }
};

/**
 * Saves refreshed jql results, one cell at a time.
 * a cell whose query changed since the refresh started is skipped,
 * and so is one already saved by a run that started later.
 * jql_last_synced_at becomes this run's start, i.e. how old the answer is.
 * updated_at stays put since a refresh isn't an edit
 *
 * @param sheetId the sheet's uuid
 * @param saves the ok results, each with the query text it ran
 * @param startedAt when this refresh started, before asking jira
 * @returns how many changed results actually got saved
 */
export const saveResults = async (
  sheetId: string,
  saves: ResultSave[],
  startedAt: Date,
): Promise<number> => {
  const started = toSqlTime(startedAt);
  let changed = 0;

  for (const save of saves) {
    const { rows } = await sql
      .prepare<UpdateQueryResponse>(
        `UPDATE cells
         SET cached_result = ?,
             jql_last_synced_at = ?,
             jql_changed_at = IF(? = 1, CURRENT_TIMESTAMP(3), jql_changed_at),
             updated_at = updated_at
         WHERE sheet_id = ? AND row_idx = ? AND col_idx = ?
           AND kind = 'jql' AND value = ?
           AND (jql_last_synced_at IS NULL OR jql_last_synced_at < ?)`,
      )
      .bindParams(
        String(save.result),
        started,
        save.changed ? 1 : 0,
        sheetId,
        save.rowIdx,
        save.colIdx,
        save.value,
        started,
      )
      .execute();
    // a skipped write (query changed, or a newer run won) isn't a change
    if (save.changed && rows.affectedRows > 0) changed++;
  }
  return changed;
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

/** Columns in the imported cells INSERT, one ? each. */
const IMPORT_COLUMN_COUNT = 18;

/**
 * Bulk inserts fully validated imported cells using the same cells/format columns.
 *
 * @param sheetId the sheet's uuid
 * @param cells the imported cells to insert
 * @param accountId the user importing them
 */
export const insertImportedCells = async (
  sheetId: string,
  cells: ImportedCellWrite[],
  accountId: string | null,
): Promise<void> => {
  for (const chunk of chunks(cells)) {
    const placeholders = chunk
      .map(() => `(${Array(IMPORT_COLUMN_COUNT).fill("?").join(", ")})`)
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
      null, // jql_last_synced_at
      null, // jql_changed_at
    ]);

    // Both jql_* columns are listed (and bound null) to keep the ? count at
    // IMPORT_COLUMN_COUNT. Plain INSERT makes an unexpected duplicate fail
    // instead of overwriting data.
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
