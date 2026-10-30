import type {
  RenameSheetResponse,
  DeleteSheetResponse,
  Cell,
  CellInput,
  CreateSheetResponse,
  GetSheetResponse,
  ListSheetsResponse,
  SaveCellResult,
  SaveCellsResponse,
  SheetSummary,
  SheetType,
  SprintCapacityConfig,
  FromJiraConfig,
} from "../../shared/api";
import type { CapacityReadRepo } from "./capacity";
import { parseCustomColumns } from "./capacityConfig";

export const ROW_COUNT = 200;
export const COL_COUNT = 26;
export const MAX_VALUE_LENGTH = 32767;

export type SheetRow = {
  id: string;
  projectId: string;
  name: string;
  type: SheetType;
  order: number;
  config?: SprintCapacityConfig | FromJiraConfig;
  lastSyncedAt?: string | null;
  jiraChangedAt?: string | null;
};

export type CellRow = {
  rowIdx: number;
  colIdx: number;
  kind: string;
  value: string | null;
  isBold: boolean;
  isItalic: boolean;
  fontSize: number | null;
  fontColor: string | null;
  updatedBy: string | null;
  updatedAt: string;
};

export type CellWrite = {
  rowIdx: number;
  colIdx: number;
  kind: "manual" | "jql";
  value: string;
};

export type CellPosition = { rowIdx: number; colIdx: number };

export type SheetRepo = {
  findSheet: (sheetId: string) => Promise<SheetRow | null>;
  listSheets: (projectId: string) => Promise<SheetRow[]>;
  readSheetNumber: (projectId: string) => Promise<number>;
  claimSheetNumber: (projectId: string, number: number) => Promise<boolean>;
  insertSheet: (sheet: SheetRow) => Promise<boolean>;
  updateSheetName: (projectId: string, sheetId: string, name: string) => Promise<boolean>;
  removeSheetData: (projectId: string, sheetId: string) => Promise<void>;
  touchSheet: (sheetId: string) => Promise<void>;
  listCells: (sheetId: string) => Promise<CellRow[]>;
  upsertCells: (
    sheetId: string,
    cells: CellWrite[],
    accountId: string | null,
  ) => Promise<void>;
  deleteCells: (sheetId: string, cells: CellPosition[]) => Promise<void>;
};

const CREATE_RETRIES = 5;

// drops projectId, the frontend doesn't need it
const toSummary = ({ id, name, type, order }: SheetRow): SheetSummary => ({
  id,
  name,
  type,
  order,
});

/**
 * Turns a saved cell row into the Cell shape the frontend gets.
 * jql cells are stored as json text so they get parsed back here
 *
 * @param sheetId the sheet the row belongs to
 * @param row the row from the cells table
 * @returns the cell
 * @throws if the row has a kind we don't know or broken jql json
 */
export const rowToCell = (sheetId: string, row: CellRow): Cell => {
  const base = {
    sheetId,
    rowIdx: row.rowIdx,
    colIdx: row.colIdx,
    isBold: row.isBold,
    isItalic: row.isItalic,
    fontSize: row.fontSize,
    fontColor: row.fontColor,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };

  switch (row.kind) {
    case "manual":
      return { ...base, kind: "manual", value: row.value ?? "" };
    case "formula":
      return { ...base, kind: "formula", value: row.value ?? "" };
    case "jql":
      return { ...base, kind: "jql", value: JSON.parse(row.value ?? "") };
    case "empty":
      return { ...base, kind: "empty", value: null };
    default:
      throw new Error(`Unknown cell kind "${row.kind}".`);
  }
};

/**
 * Checks one cell from the frontend.
 * the payload can be anything so nothing is trusted here
 *
 * @param input one entry from the saveCells payload
 * @returns the cell if it's fine, or the reason it isn't
 */
export const parseCellInput = (
  input: unknown,
): { ok: true; cell: CellInput } | { ok: false; error: string } => {
  if (typeof input !== "object" || input === null) {
    return { ok: false, error: "Cell must be an object." };
  }

  const { rowIdx, colIdx, kind, value } = input as Record<string, unknown>;

  if (
    !Number.isInteger(rowIdx) ||
    !Number.isInteger(colIdx) ||
    (rowIdx as number) < 0 ||
    (rowIdx as number) >= ROW_COUNT ||
    (colIdx as number) < 0 ||
    (colIdx as number) >= COL_COUNT
  ) {
    return { ok: false, error: "Cell is outside the 200 × 26 sheet." };
  }

  const position = { rowIdx: rowIdx as number, colIdx: colIdx as number };

  switch (kind) {
    case "empty":
      return { ok: true, cell: { ...position, kind, value: null } };

    case "manual":
      if (typeof value !== "string") {
        return { ok: false, error: "Manual cell value must be text." };
      }
      if (value.length > MAX_VALUE_LENGTH) {
        return { ok: false, error: "Cell value is too long." };
      }
      return { ok: true, cell: { ...position, kind, value } };

    case "jql": {
      const query = value as Record<string, unknown> | null;
      // TODO(#2): allow storyPoints and timeSpent, see backend-spec §3
      if (
        typeof query !== "object" ||
        query === null ||
        typeof query.jql !== "string" ||
        query.metric !== "count"
      ) {
        return {
          ok: false,
          error: "Jira cell needs a JQL string and the Count metric.",
        };
      }
      if (query.jql.length > MAX_VALUE_LENGTH) {
        return { ok: false, error: "JQL is too long." };
      }
      // TODO(#9): keep editorMode, it's dropped here, see backend-spec §2
      return {
        ok: true,
        cell: {
          ...position,
          kind,
          value: { jql: query.jql, metric: "count" },
        },
      };
    }

    // TODO(#9): accept formula and formatting, see backend-spec §2
    default:
      return {
        ok: false,
        error: `Cell kind "${String(kind)}" can't be saved.`,
      };
  }
};

/**
 * Gets a sheet, but only if it's in this project.
 *
 * @param projectId the project from forge's context
 * @param sheetId the sheet from the payload
 * @param repo where sheets are stored
 * @returns the sheet
 * @throws if the sheet doesn't exist or belongs to another project
 */
const findProjectSheet = async (
  projectId: string,
  sheetId: string,
  repo: SheetRepo,
): Promise<SheetRow> => {
  const sheet = await repo.findSheet(sheetId);

  // same message for both so other projects' sheet ids don't leak
  if (!sheet || sheet.projectId !== projectId) {
    throw new Error("Sheet not found.");
  }
  return sheet;
};

/**
 * Gets the project's tabs, in order.
 * never makes one, a new project just gets []
 *
 * @param projectId the project from forge's context
 * @param repo where sheets are stored
 * @returns { sheets } e.g. [{ id, name: "Sheet 1", type: "blank", order: 0 }]
 */
export const listProjectSheets = async (
  projectId: string,
  repo: SheetRepo,
): Promise<ListSheetsResponse> => {
  const rows = await repo.listSheets(projectId);
  return { sheets: rows.map(toSummary) };
};

/** Validate and normalize sheet settings before allocating a sheet number. */
export const parseSheetConfig = (
  type: SheetType,
  input: unknown,
): SprintCapacityConfig | FromJiraConfig | undefined => {
  if (type === "blank" || type === "import_csv") {
    if (input !== undefined) {
      throw new Error("This sheet type does not accept configuration.");
    }
    return undefined;
  }

  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Sheet configuration must be an object.");
  }
  const config = input as Record<string, unknown>;

  if (type === "sprint_capacity") {
    const { sprintId } = config;
    if (typeof sprintId !== "number" || !Number.isSafeInteger(sprintId) || sprintId <= 0) {
      throw new Error("Sprint ID must be a positive integer.");
    }
    if (config.customColumns === undefined) {
      return { sprintId };
    }

    return {
      sprintId,
      customColumns: parseCustomColumns(config.customColumns),
    };
  }

  const { jql, editorMode } = config;
  if (typeof jql !== "string" || jql.trim().length === 0) {
    throw new Error("From Jira configuration requires a JQL string.");
  }
  if (editorMode !== undefined && editorMode !== "basic" && editorMode !== "raw") {
    throw new Error('Editor mode must be "basic" or "raw".');
  }
  return { jql, editorMode: editorMode ?? "basic" };
};

/**
 * Adds a new empty tab at the end, named "Sheet N".
 * N comes from the project's counter, so it's never reused after a delete
 * if someone already renamed a tab to "Sheet N", it moves on to the next N
 *
 * @param projectId the project from forge's context
 * @param type what kind of sheet, from the payload
 * @param repo where sheets are stored
 * @returns { sheet } the new tab
 * @param config untrusted settings for this sheet type
 * @throws if type/config is invalid or contention exhausts the bounded retries
 */
export const addSheet = async (
  projectId: string,
  type: unknown,
  repo: SheetRepo,
  config: unknown = undefined,
): Promise<CreateSheetResponse> => {
  if (
    type !== "blank" &&
    type !== "from_jira" &&
    type !== "sprint_capacity" &&
    type !== "import_csv"
  ) {
    throw new Error("Unsupported sheet type.");
  }

  const validatedConfig = parseSheetConfig(type, config);

  for (let attempt = 0; attempt < CREATE_RETRIES; attempt++) {
    const number = await repo.readSheetNumber(projectId);
    // someone else took this number first, read the next one
    if (!(await repo.claimSheetNumber(projectId, number))) continue;

    // The unique project/order index arbitrates concurrent inserts. A loser
    // must read the end again; retaining its old position cannot append safely.
    const existing = await repo.listSheets(projectId);
    const last = existing[existing.length - 1];
    const order = last ? last.order + 1 : 0;

    const sheet: SheetRow = {
      id: crypto.randomUUID(),
      projectId,
      name: `Sheet ${number}`,
      type,
      order,
      config: validatedConfig,
    };
    if (await repo.insertSheet(sheet)) return { sheet: toSummary(sheet) };
  }

  throw new Error("Couldn't create the new sheet, please try again.");
};

/**
 * Loads a sheet and all its filled cells.
 *
 * @param projectId the project from forge's context
 * @param repo where sheets and cells are stored
 * @param sheetId the tab to load
 * @returns { sheet, cells }
 * @throws if the sheet isn't in this project
 */
export const loadSheet = async (
  projectId: string,
  repo: SheetRepo,
  sheetId: string,
  templates?: CapacityReadRepo,
): Promise<GetSheetResponse> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);

  if (sheet.type === "sprint_capacity") {
    if (!templates) {
      throw new Error("Template row storage is required.");
    }

    const rows = await templates.listJiraRows(sheetId);
    const inputs = await templates.listRowInputs(sheetId);
    const customColumns = sheet.config && "sprintId" in sheet.config
      ? sheet.config.customColumns ?? []
      : [];
    const allowedColumns = new Set([
      "available_hours",
      ...customColumns.map(column => column.id),
    ]);

    const capacityRows = rows.map(row => {
      const editableInputs = inputs.filter(input => {
        return input.rowKey === row.rowKey && allowedColumns.has(input.columnKey);
      });

      return {
        ...row,
        inputs: Object.fromEntries(
          editableInputs.map(input => [input.columnKey, input.value]),
        ),
      };
    });

    return {
      sheet: toSummary(sheet),
      config: sheet.config,
      cells: [],
      rows: capacityRows,
      lastSyncedAt: sheet.lastSyncedAt ?? null,
      jiraChangedAt: sheet.jiraChangedAt ?? null,
    };
  }

  if (sheet.type === "from_jira") {
    return {
      sheet: toSummary(sheet),
      config: sheet.config,
      cells: [],
    };
  }

  const rows = await repo.listCells(sheet.id);

  return {
    sheet: toSummary(sheet),
    ...(sheet.config === undefined ? {} : { config: sheet.config }),
    cells: rows.map((row) => rowToCell(sheet.id, row)),
  };
};

/**
 * Saves the cells the user changed.
 * empty cells get deleted so only filled cells have a row
 * a bad cell gets an error but doesn't stop the others saving
 *
 * @param projectId the project from forge's context
 * @param accountId the user saving, from forge's context
 * @param sheetId the sheet from the payload
 * @param inputs the changed cells from the payload
 * @param repo where sheets and cells are stored
 * @returns one result per cell, in the order they were sent
 * @throws if the sheet doesn't exist or belongs to another project
 */
export const saveSheetCells = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  inputs: unknown[],
  repo: SheetRepo,
): Promise<SaveCellsResponse> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  if (sheet.type !== "blank" && sheet.type !== "import_csv") {
    throw new Error("Template sheets must be edited through row inputs.");
  }

  const results: SaveCellResult[] = [];
  // keyed by position so the last edit to a cell wins
  const changes = new Map<string, CellInput>();

  for (const input of inputs) {
    const parsed = parseCellInput(input);

    if (!parsed.ok) {
      const { rowIdx, colIdx } = (input ?? {}) as Record<string, unknown>;
      results.push({
        rowIdx: typeof rowIdx === "number" ? rowIdx : -1,
        colIdx: typeof colIdx === "number" ? colIdx : -1,
        ok: false,
        error: parsed.error,
      });
      continue;
    }

    const { cell } = parsed;
    changes.set(`${cell.rowIdx}:${cell.colIdx}`, cell);
    results.push({ rowIdx: cell.rowIdx, colIdx: cell.colIdx, ok: true });
  }

  const deletes: CellPosition[] = [];
  const upserts: CellWrite[] = [];

  for (const cell of changes.values()) {
    const { rowIdx, colIdx } = cell;

    if (cell.kind === "empty" || (cell.kind === "manual" && cell.value === "")) {
      deletes.push({ rowIdx, colIdx });
    } else if (cell.kind === "manual") {
      upserts.push({ rowIdx, colIdx, kind: "manual", value: cell.value });
    } else if (cell.kind === "jql") {
      upserts.push({
        rowIdx,
        colIdx,
        kind: "jql",
        value: JSON.stringify(cell.value),
      });
    }
  }

  if (deletes.length > 0) await repo.deleteCells(sheetId, deletes);
  if (upserts.length > 0) await repo.upsertCells(sheetId, upserts, accountId);
  if (deletes.length > 0 || upserts.length > 0) await repo.touchSheet(sheetId);

  return { results };
};

/** Case-insensitive UI semantics, with database uniqueness as a second guard. */
export const renameProjectSheet = async (
  projectId: string, sheetId: string, input: unknown, repo: SheetRepo,
): Promise<RenameSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);
  if (!sheet || sheet.projectId !== projectId) {
    return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  }
  const name = typeof input === "string" ? input.trim() : "";
  if (!name || [...name].length > 255) {
    return { error: { code: "INVALID_NAME", message: "Enter a worksheet name of 1–255 characters." } };
  }
  const conflict = () => ({ error: { code: "NAME_CONFLICT" as const,
    message: `A sheet with the name ‘${name}’ already exists. Please enter another name.` } });
  const others = await repo.listSheets(projectId);
  if (others.some(other => other.id !== sheetId && other.name.toLowerCase() === name.toLowerCase())) return conflict();
  if (name !== sheet.name && !await repo.updateSheetName(projectId, sheetId, name)) return conflict();
  const updated = await repo.findSheet(sheetId);
  if (!updated || updated.projectId !== projectId) return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  return { sheet: toSummary(updated) };
};

export const deleteProjectSheet = async (
  projectId: string, sheetId: string, repo: SheetRepo,
): Promise<DeleteSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);
  if (!sheet || sheet.projectId !== projectId) return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  try {
    await repo.removeSheetData(projectId, sheetId);
  } catch {
    // Some children may already be gone. Never report rollback or success.
    return { error: { code: "DELETE_INCOMPLETE", message: "Deletion could not be completed. Some data may already have been removed. Retry deletion." } };
  }
  return { deletedSheetId: sheetId };
};
