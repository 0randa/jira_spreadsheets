import type {
  CellFormat,
  CellValueType,
  ImportCsvResponse,
} from "../../shared/api";
import {
  addSheet,
  COL_COUNT,
  parseCellInput,
  ROW_COUNT,
  type SheetRepo,
} from "./sheet";
import { isObject } from "../utils/helper";

// One bounded invoke keeps the first import contract simple. The caller must
// reject larger files rather than silently truncating or creating partial sheets.
export const MAX_IMPORT_BYTES = 400 * 1024;

export type ImportedCellWrite = CellFormat & {
  rowIdx: number;
  colIdx: number;
  kind: "manual" | "formula" | "empty";
  value: string | null;
  valueType: CellValueType | null;
};

export type ImportRepo = SheetRepo & {
  insertImportedCells: (
    sheetId: string,
    cells: ImportedCellWrite[],
    accountId: string | null,
  ) => Promise<void>;
  removeImportData: (projectId: string, sheetId: string) => Promise<void>;
};

/** Validate every cell before allocating a sheet number or writing any data. */
export const parseImportCsv = (payload: unknown): ImportedCellWrite[] => {
  if (
    !isObject(payload) ||
    typeof payload.fileName !== "string" ||
    !payload.fileName.trim() ||
    payload.fileName.length > 255 ||
    !/\.csv$/i.test(payload.fileName)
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
      "Parsed CSV exceeds the 400 KiB import limit. Use a smaller file.",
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
      (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cell.value) ||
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

/** Stage ordinary cells first; publish the sheet only when all chunks have saved. */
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
