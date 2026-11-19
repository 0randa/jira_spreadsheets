import {
  MAX_IMPORT_BYTES,
  type CellFormat,
  type CellValueType,
  type ImportCsvResponse,
} from "../../shared/api";
import {
  addSheet,
  COL_COUNT,
  parseCellInput,
  ROW_COUNT,
  type SheetRepo,
} from "./sheet";
import { isObject } from "../utils/helper";

/** Plain decimal or scientific number text, no leading zeros, so 00123 stays text. */
const NUMBER_TEXT_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** One validated csv cell, ready to insert with its format. */
export type ImportedCellWrite = CellFormat & {
  rowIdx: number;
  colIdx: number;
  kind: "manual" | "formula" | "empty";
  value: string | null;
  valueType: CellValueType | null;
};

/** The sheet repo plus the two calls an import needs, bulk insert and cleanup. */
export type ImportRepo = SheetRepo & {
  insertImportedCells: (
    sheetId: string,
    cells: ImportedCellWrite[],
    accountId: string | null,
  ) => Promise<void>;
  removeImportData: (projectId: string, sheetId: string) => Promise<void>;
};

/**
 * Validates every cell before allocating a sheet number or writing any data.
 *
 * @param payload the request payload, with fileName and cells
 * @returns the cells to insert
 * @throws if the file isn't a .csv or a cell is invalid
 */
export const parseImportCsv = (payload: unknown): ImportedCellWrite[] => {
  if (
    !isObject(payload) ||
    typeof payload.fileName !== "string" ||
    !payload.fileName.trim() ||
    payload.fileName.length > 255 ||
    !payload.fileName.toLowerCase().endsWith(".csv")
  ) {
    throw new Error("Choose a .csv file. XLSX import is not supported.");
  }

  if (
    !Array.isArray(payload.cells) ||
    payload.cells.length > ROW_COUNT * COL_COUNT
  ) {
    throw new Error(
      `Import requires at most ${ROW_COUNT * COL_COUNT} cells in a ${ROW_COUNT} × ${COL_COUNT} worksheet.`,
    );
  }

  if (
    new TextEncoder().encode(JSON.stringify(payload)).byteLength >
    MAX_IMPORT_BYTES
  ) {
    throw new Error(
      `Parsed CSV exceeds the ${MAX_IMPORT_BYTES / 1024} KiB import limit. Use a smaller file.`,
    );
  }

  const positions = new Set<string>();
  const cells: ImportedCellWrite[] = [];

  for (const input of payload.cells) {
    if (!isObject(input) || input.kind === "jql") {
      throw new Error("Imported cells cannot contain Jira queries.");
    }

    if (input.kind === "empty" && input.value !== null) {
      throw new Error("An empty imported cell must have a null value.");
    }

    const parsed = parseCellInput(input);
    if (!parsed.ok) {
      throw new Error(`Invalid imported cell: ${parsed.error}`);
    }

    const cell = parsed.cell;
    if (cell.kind === "jql") {
      throw new Error("Imported cells cannot contain Jira queries.");
    }

    const position = `${cell.rowIdx}:${cell.colIdx}`;
    if (positions.has(position)) {
      throw new Error(
        "Imported cells must have unique row and column positions.",
      );
    }
    positions.add(position);

    const valueType = input.valueType;
    if (
      valueType !== undefined &&
      (cell.kind !== "manual" ||
        (valueType !== "text" && valueType !== "number"))
    ) {
      throw new Error("Only manual cells can have a text or number valueType.");
    }

    if (
      cell.kind === "manual" &&
      valueType === "number" &&
      (!NUMBER_TEXT_PATTERN.test(cell.value) ||
        !Number.isFinite(Number(cell.value)))
    ) {
      throw new Error(
        "Numeric imported cells need finite numeric text. Preserve identifiers such as 00123 as text.",
      );
    }

    const { kind, value, ...positionAndFormat } = cell;
    const empty = kind === undefined || kind === "empty" || value === "";
    const hasFormat = Object.keys(positionAndFormat).some(
      (key) => key !== "rowIdx" && key !== "colIdx",
    );
    if (empty && !hasFormat) {
      continue;
    }

    cells.push({
      ...positionAndFormat,
      kind: empty ? "empty" : kind,
      value: empty ? null : value,
      valueType: !empty && kind === "manual" ? (valueType ?? "text") : null,
    });
  }

  return cells;
};

/**
 * Imports a csv as a new sheet.
 * stages ordinary cells first, publishes the sheet only when all chunks have saved
 *
 * @param projectId the trusted project
 * @param accountId the user importing, null if unknown
 * @param payload the request payload, with fileName and cells
 * @param repo the import repo
 * @returns the new sheet and cell count, or an IMPORT_* error if saving failed
 * @throws if the payload isn't a valid csv import
 */
export const importProjectCsv = async (
  projectId: string,
  accountId: string | null,
  payload: unknown,
  repo: ImportRepo,
): Promise<ImportCsvResponse> => {
  const cells = parseImportCsv(payload);
  let stagedSheetId: string | null = null;
  let cleanupIncomplete = false;

  const cleanStaging = async (sheetId: string): Promise<boolean> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await repo.removeImportData(projectId, sheetId);
        return true;
      } catch {
        // Cleanup is idempotent, including when an earlier attempt removed some rows.
      }
    }
    return false;
  };

  try {
    const response = await addSheet(projectId, "import_csv", {
      ...repo,
      // addSheet inserts the sheet last, so stage the cells first and clean
      // them up if the sheet row can't be published
      insertSheet: async (sheet) => {
        // A fresh server-generated ID must never overwrite a pre-existing sheet.
        if (await repo.findSheet(sheet.id)) {
          return false;
        }

        stagedSheetId = sheet.id;
        await repo.insertImportedCells(sheet.id, cells, accountId);
        const inserted = await repo.insertSheet(sheet);
        if (!inserted) {
          if (!(await cleanStaging(sheet.id))) {
            cleanupIncomplete = true;
            throw new Error("Import staging cleanup failed.");
          }
          stagedSheetId = null;
        }
        return inserted;
      },
    });

    return { sheet: response.sheet, importedCells: cells.length };
  } catch {
    if (stagedSheetId !== null && !cleanupIncomplete) {
      cleanupIncomplete = !(await cleanStaging(stagedSheetId));
    }

    if (cleanupIncomplete) {
      return {
        error: {
          code: "IMPORT_CLEANUP_INCOMPLETE",
          message:
            "Import failed and cleanup could not be completed. Do not treat this import as successful; administrator cleanup may be needed.",
          sheetId: stagedSheetId ?? undefined,
        },
      };
    }

    return {
      error: {
        code: "IMPORT_FAILED",
        message:
          "Import failed. Any staged data was removed. Please retry the import.",
      },
    };
  }
};
