import { sql } from "@forge/sql";
import type { CellPosition, CellRow, CellWrite } from "../services/sheet";

// keeps each statement's parameter list a sensible size
const CHUNK_SIZE = 500;

type CellDbRow = Omit<CellRow, "isBold" | "isItalic" | "updatedAt"> & {
  isBold: number | boolean;
  isItalic: number | boolean;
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
      `SELECT row_idx AS rowIdx, col_idx AS colIdx, kind, value,
              is_bold AS isBold, is_italic AS isItalic,
              font_size AS fontSize, font_color AS fontColor,
              version, updated_by AS updatedBy, updated_at AS updatedAt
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
    updatedAt:
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : String(row.updatedAt),
  }));
};

/**
 * Saves cells, adding new ones and overwriting existing ones.
 * each overwrite bumps the version, formatting is left alone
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

    await sql
      .prepare(
        `INSERT INTO cells (sheet_id, row_idx, col_idx, kind, value, updated_by)
         VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE
           kind = VALUES(kind),
           value = VALUES(value),
           updated_by = VALUES(updated_by),
           version = version + 1`,
      )
      .bindParams(...params)
      .execute();
  }
};

/**
 * Removes cleared cells.
 *
 * @param sheetId the sheet's uuid
 * @param cells the positions to clear
 */
export const deleteCells = async (
  sheetId: string,
  cells: CellPosition[],
): Promise<void> => {
  for (const chunk of chunks(cells)) {
    const conditions = chunk
      .map(() => "(row_idx = ? AND col_idx = ?)")
      .join(" OR ");
    const params = chunk.flatMap((cell) => [cell.rowIdx, cell.colIdx]);

    await sql
      .prepare(`DELETE FROM cells WHERE sheet_id = ? AND (${conditions})`)
      .bindParams(sheetId, ...params)
      .execute();
  }
};
