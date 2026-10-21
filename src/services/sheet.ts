import type {
  Cell,
  CellInput,
  CreateSheetResponse,
  GetSheetResponse,
  ListSheetsResponse,
  SaveCellResult,
  SaveCellsResponse,
} from "../../shared/api";

export const ROW_COUNT = 200;
export const COL_COUNT = 26;
export const MAX_VALUE_LENGTH = 32767;

export type SheetRow = { id: string; projectId: string; name: string };

export type CellRow = {
  rowIdx: number;
  colIdx: number;
  kind: string;
  value: string | null;
  isBold: boolean;
  isItalic: boolean;
  fontSize: number | null;
  fontColor: string | null;
  version: number;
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
  findFirstSheet: (projectId: string) => Promise<SheetRow | null>;
  findSheet: (sheetId: string) => Promise<SheetRow | null>;
  listSheets: (projectId: string) => Promise<SheetRow[]>;
  claimFirstSheet: (projectId: string) => Promise<boolean>;
  insertSheet: (sheet: SheetRow, order: number) => Promise<void>;
  touchSheet: (sheetId: string) => Promise<void>;
  listCells: (sheetId: string) => Promise<CellRow[]>;
  upsertCells: (
    sheetId: string,
    cells: CellWrite[],
    accountId: string | null,
  ) => Promise<void>;
  deleteCells: (sheetId: string, cells: CellPosition[]) => Promise<void>;
};

const CLAIM_RETRIES = 3;
const CLAIM_WAIT_MS = 150;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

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
    version: row.version,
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
      return {
        ok: true,
        cell: {
          ...position,
          kind,
          value: { jql: query.jql, metric: "count" },
        },
      };
    }

    default:
      return {
        ok: false,
        error: `Cell kind "${String(kind)}" can't be saved.`,
      };
  }
};

/**
 * Finds the project's sheet, or makes "Sheet 1" the first time.
 * only the request that wins the claim creates it, the rest wait for it
 *
 * @param projectId the project from forge's context
 * @param repo where sheets are stored
 * @returns the project's first sheet
 */
const findOrCreateSheet = async (
  projectId: string,
  repo: SheetRepo,
): Promise<SheetRow> => {
  const existing = await repo.findFirstSheet(projectId);
  if (existing) return existing;

  if (!(await repo.claimFirstSheet(projectId))) {
    // someone else is creating it, give them a moment
    for (let attempt = 0; attempt < CLAIM_RETRIES; attempt++) {
      await wait(CLAIM_WAIT_MS);
      const created = await repo.findFirstSheet(projectId);
      if (created) return created;
    }
    // they never finished, so make it ourselves
  }

  await repo.insertSheet(
    { id: crypto.randomUUID(), projectId, name: "Sheet 1" },
    0,
  );

  // re-read so two creators still end up on the same sheet
  const sheet = await repo.findFirstSheet(projectId);
  if (!sheet) throw new Error("Couldn't create the sheet.");
  return sheet;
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
 * makes "Sheet 1" first if the project has none yet
 *
 * @param projectId the project from forge's context
 * @param repo where sheets are stored
 * @returns { sheets } e.g. [{ id, name: "Sheet 1" }, { id, name: "Sheet 2" }]
 */
export const listProjectSheets = async (
  projectId: string,
  repo: SheetRepo,
): Promise<ListSheetsResponse> => {
  await findOrCreateSheet(projectId, repo);
  const rows = await repo.listSheets(projectId);
  return { sheets: rows.map(({ id, name }) => ({ id, name })) };
};

/**
 * Adds a new empty tab at the end, named after how many tabs there are.
 * e.g. 2 tabs already -> "Sheet 3"
 * two clicks at the same moment can get the same name, that's fine
 *
 * @param projectId the project from forge's context
 * @param repo where sheets are stored
 * @returns { sheet } the new tab
 */
export const addSheet = async (
  projectId: string,
  repo: SheetRepo,
): Promise<CreateSheetResponse> => {
  const { sheets } = await listProjectSheets(projectId, repo);
  const sheet = {
    id: crypto.randomUUID(),
    projectId,
    name: `Sheet ${sheets.length + 1}`,
  };

  // the new tab goes last
  await repo.insertSheet(sheet, sheets.length);
  return { sheet: { id: sheet.id, name: sheet.name } };
};

/**
 * Loads a sheet and all its filled cells.
 * no sheetId loads the first tab, making "Sheet 1" if there isn't one
 *
 * @param projectId the project from forge's context
 * @param repo where sheets and cells are stored
 * @param sheetId the tab to load, optional
 * @returns { sheet, cells }
 * @throws if the sheet isn't in this project
 */
export const loadSheet = async (
  projectId: string,
  repo: SheetRepo,
  sheetId?: string,
): Promise<GetSheetResponse> => {
  const sheet = sheetId
    ? await findProjectSheet(projectId, sheetId, repo)
    : await findOrCreateSheet(projectId, repo);
  const rows = await repo.listCells(sheet.id);

  return {
    sheet: { id: sheet.id, name: sheet.name },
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
  await findProjectSheet(projectId, sheetId, repo);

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
    } else {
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
