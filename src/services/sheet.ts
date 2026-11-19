import type {
  RenameSheetResponse,
  DeleteSheetResponse,
  BorderSide,
  Cell,
  CellBorders,
  CellFormat,
  CellInput,
  CellValueType,
  ColumnWidths,
  CreateSheetResponse,
  DeleteColumnsResponse,
  DeleteRowsResponse,
  GetSheetResponse,
  HAlign,
  InsertColumnsResponse,
  InsertRowsResponse,
  ListSheetsResponse,
  MarkSheetSeenResponse,
  SaveCellResult,
  SaveCellsResponse,
  SaveSheetLayoutResponse,
  SheetSummary,
  SheetType,
  SprintCapacityConfig,
  FromJiraConfig,
  RowInput,
  RowInputFormat
} from "../../shared/api";
import type { JiraRow, CapacityReadRepo } from "./capacity";
import { insertFormulaRefs, shiftFormulaRefs } from "./formulaRefs";
import { isMetric } from "./query";
import { parseCustomColumns } from "./capacityConfig";
export const ROW_COUNT = 200;
export const COL_COUNT = 26;
export const MAX_VALUE_LENGTH = 32767;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 72;
const MIN_COLUMN_WIDTH = 24;
const MAX_COLUMN_WIDTH = 1000;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
// a font name, never anything a style attribute could misread
const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]{0,63}$/;
const H_ALIGNS = ["left", "center", "right"];
// saved in this order, so the same borders always give the same json
const BORDER_SIDES = ["top", "right", "bottom", "left"] as const;
const BORDER_STYLES = ["thin", "medium", "thick", "dashed", "dotted", "double"];
const FORMAT_FIELDS = [
  "isBold",
  "isItalic",
  "fontSize",
  "fontColor",
  "isStrikethrough",
  "fillColor",
  "hAlign",
  "fontFamily",
  "borders",
] as const;

export type SheetRow = {
  id: string;
  projectId: string;
  name: string;
  type: SheetType;
  order: number;
  config?: SprintCapacityConfig | FromJiraConfig;
  columnWidths?: ColumnWidths;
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
  isStrikethrough: boolean;
  fillColor: string | null;
  hAlign: HAlign | null;
  fontFamily: string | null;
  borders: CellBorders | null;
  cachedResult: string | null;
  syncedAt: string | null;
  updatedBy: string | null;
  updatedAt: string;
  valueType?: CellValueType | null;
};

export type CellWrite = {
  rowIdx: number;
  colIdx: number;
  kind: "manual" | "formula" | "jql";
  value: string;
  // jql only, the result the frontend already got
  result?: number | null;
};

export type CellPosition = { rowIdx: number; colIdx: number };

// one refreshed jql result to save. value is the query text it ran,
// so a query changed since then doesn't get the old result
export type ResultSave = {
  rowIdx: number;
  colIdx: number;
  value: string;
  result: number;
  changed: boolean;
};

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
  clearCells: (
    sheetId: string,
    cells: CellPosition[],
    accountId: string | null,
  ) => Promise<void>;
  formatCells: (
    sheetId: string,
    cells: CellPosition[],
    format: CellFormat,
    accountId: string | null,
  ) => Promise<void>;
  deleteLines: (
    sheetId: string,
    column: "col_idx" | "row_idx",
    start: number,
    count: number,
  ) => Promise<void>;
  insertLines: (
    sheetId: string,
    column: "col_idx" | "row_idx",
    start: number,
    count: number,
    size: number,
  ) => Promise<void>;
  saveColumnWidths: (
    sheetId: string,
    patch: Record<string, number | null>,
  ) => Promise<void>;
  // returns how many changed results were saved
  saveResults: (
    sheetId: string,
    saves: ResultSave[],
    startedAt: Date,
  ) => Promise<number>;
  markJiraSync: (
    sheetId: string,
    startedAt: Date,
    changed: boolean,
    complete: boolean,
  ) => Promise<void>;
  readLastSeen: (sheetId: string, accountId: string) => Promise<string | null>;
  markSeen: (sheetId: string, accountId: string) => Promise<void>;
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
    isStrikethrough: row.isStrikethrough,
    fontSize: row.fontSize,
    fontColor: row.fontColor,
    fillColor: row.fillColor,
    hAlign: row.hAlign,
    fontFamily: row.fontFamily,
    borders: row.borders,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
    ...(row.valueType == null ? {} : { valueType: row.valueType }),
  };

  switch (row.kind) {
    case "manual":
      return { ...base, kind: "manual", value: row.value ?? "" };
    case "formula":
      return { ...base, kind: "formula", value: row.value ?? "" };
    case "jql": {
      const query = JSON.parse(row.value ?? "");
      // cells saved before editorMode existed open in basic
      return {
        ...base,
        kind: "jql",
        value: { ...query, editorMode: query.editorMode ?? "basic" },
        // stored as text, e.g. "53"
        result: row.cachedResult === null ? null : Number(row.cachedResult),
        syncedAt: row.syncedAt,
      };
    }
    case "empty":
      return { ...base, kind: "empty", value: null };
    default:
      throw new Error(`Unknown cell kind "${row.kind}".`);
  }
};

/**
 * Checks a cell's borders from the frontend.
 * every side needs exactly a colour and a line style,
 * and an empty set means no borders at all
 *
 * @param input the borders field from one saveCells entry
 * @returns the borders in side order, null for none, or undefined if bad
 */
const parseBorders = (input: unknown): CellBorders | null | undefined => {
  if (input === null) return null;
  if (typeof input !== "object" || Array.isArray(input)) return undefined;

  const sides = input as Record<string, unknown>;
  if (
    Object.keys(sides).some(
      (key) => !(BORDER_SIDES as readonly string[]).includes(key),
    )
  ) {
    return undefined;
  }

  const borders: CellBorders = {};
  for (const key of BORDER_SIDES) {
    const side = sides[key];
    if (side === undefined) continue;
    if (typeof side !== "object" || side === null) return undefined;
    const { color, style, ...extra } = side as Record<string, unknown>;
    if (
      Object.keys(extra).length > 0 ||
      typeof color !== "string" ||
      !HEX_COLOR.test(color) ||
      !BORDER_STYLES.includes(style as string)
    ) {
      return undefined;
    }
    borders[key] = { color, style } as BorderSide;
  }
  return Object.keys(borders).length > 0 ? borders : null;
};

/**
 * Checks the formatting fields on one cell from the frontend.
 * only the fields that were sent end up in the result,
 * so merging two of them never wipes a style with undefined
 *
 * @param input one entry from the saveCells payload
 * @returns the sent formatting if it's fine, or the reason it isn't
 */
export const parseCellFormat = (
  input: Record<string, unknown>,
): { ok: true; format: CellFormat } | { ok: false; error: string } => {
  const {
    isBold,
    isItalic,
    fontSize,
    fontColor,
    isStrikethrough,
    fillColor,
    hAlign,
    fontFamily,
    borders,
  } = input;
  const format: CellFormat = {};

  if (isBold !== undefined) {
    if (typeof isBold !== "boolean") {
      return { ok: false, error: "Bold must be true or false." };
    }
    format.isBold = isBold;
  }
  if (isItalic !== undefined) {
    if (typeof isItalic !== "boolean") {
      return { ok: false, error: "Italic must be true or false." };
    }
    format.isItalic = isItalic;
  }
  if (fontSize !== undefined) {
    if (
      fontSize !== null &&
      (!Number.isInteger(fontSize) ||
        (fontSize as number) < MIN_FONT_SIZE ||
        (fontSize as number) > MAX_FONT_SIZE)
    ) {
      return {
        ok: false,
        error: `Font size must be a whole number from ${MIN_FONT_SIZE} to ${MAX_FONT_SIZE}.`,
      };
    }
    format.fontSize = fontSize as number | null;
  }
  if (fontColor !== undefined) {
    if (
      fontColor !== null &&
      (typeof fontColor !== "string" || !HEX_COLOR.test(fontColor))
    ) {
      return { ok: false, error: "Font colour must look like #1F6FEB." };
    }
    format.fontColor = fontColor as string | null;
  }
  if (isStrikethrough !== undefined) {
    if (typeof isStrikethrough !== "boolean") {
      return { ok: false, error: "Strikethrough must be true or false." };
    }
    format.isStrikethrough = isStrikethrough;
  }
  if (fillColor !== undefined) {
    if (
      fillColor !== null &&
      (typeof fillColor !== "string" || !HEX_COLOR.test(fillColor))
    ) {
      return { ok: false, error: "Fill colour must look like #FFF59D." };
    }
    format.fillColor = fillColor as string | null;
  }
  if (hAlign !== undefined) {
    if (hAlign !== null && !H_ALIGNS.includes(hAlign as string)) {
      return {
        ok: false,
        error: 'Alignment must be "left", "center" or "right".',
      };
    }
    format.hAlign = hAlign as HAlign | null;
  }
  if (fontFamily !== undefined) {
    if (
      fontFamily !== null &&
      (typeof fontFamily !== "string" || !FONT_FAMILY.test(fontFamily))
    ) {
      return {
        ok: false,
        error: "Font must be a name of up to 64 letters, numbers and spaces.",
      };
    }
    format.fontFamily = fontFamily as string | null;
  }
  if (borders !== undefined) {
    const parsed = parseBorders(borders);
    if (parsed === undefined) {
      return {
        ok: false,
        error:
          "Borders must be top, right, bottom or left sides, " +
          "each with a #RRGGBB colour and a line style.",
      };
    }
    format.borders = parsed;
  }

  return { ok: true, format };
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

  const { rowIdx, colIdx, kind, value, result } = input as Record<
    string,
    unknown
  >;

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

  const parsedFormat = parseCellFormat(input as Record<string, unknown>);
  if (!parsedFormat.ok) return parsedFormat;

  const position = {
    rowIdx: rowIdx as number,
    colIdx: colIdx as number,
    ...parsedFormat.format,
  };

  // no kind and no value means only the formatting changes
  if (kind === undefined && value === undefined) {
    if (Object.keys(parsedFormat.format).length === 0) {
      return { ok: false, error: "Cell needs a kind or some formatting." };
    }
    return { ok: true, cell: position };
  }

  switch (kind) {
    case "empty":
      return { ok: true, cell: { ...position, kind, value: null } };

    case "manual":
    case "formula":
      if (typeof value !== "string") {
        return { ok: false, error: "Cell value must be text." };
      }
      if (value.length > MAX_VALUE_LENGTH) {
        return { ok: false, error: "Cell value is too long." };
      }
      // formulas are saved as the expression, the frontend works them out
      return { ok: true, cell: { ...position, kind, value } };

    case "jql": {
      const query = value as Record<string, unknown> | null;
      if (
        typeof query !== "object" ||
        query === null ||
        typeof query.jql !== "string" ||
        !isMetric(query.metric)
      ) {
        return {
          ok: false,
          error:
            "Jira cell needs a JQL string and a metric " +
            "(count, storyPoints or timeSpent).",
        };
      }
      if (query.jql.length > MAX_VALUE_LENGTH) {
        return { ok: false, error: "JQL is too long." };
      }
      // the frontend doesn't send it yet, so missing means basic
      const editorMode = query.editorMode ?? "basic";
      if (editorMode !== "basic" && editorMode !== "raw") {
        return { ok: false, error: 'Editor mode must be "basic" or "raw".' };
      }
      // negative is fine, story points can be
      if (result !== undefined && !Number.isFinite(result)) {
        return { ok: false, error: "Jira result must be a number." };
      }
      return {
        ok: true,
        cell: {
          ...position,
          kind,
          value: { jql: query.jql, metric: query.metric, editorMode },
          // always set, so a later save without one doesn't keep an older one
          result: result as number | undefined,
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

/** Validate and normalize sheet settings, from a create payload or the database. */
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

    // optional, so sheets saved before the name was stored still load
    const parsed: SprintCapacityConfig = { sprintId };
    if (config.sprintName !== undefined) {
      const sprintName = typeof config.sprintName === "string"
        ? config.sprintName.trim()
        : "";
      // same limit as tab names; it's display text only, never in JQL or SQL
      if (!sprintName || [...sprintName].length > 255) {
        throw new Error("Sprint name must be 1–255 characters.");
      }
      parsed.sprintName = sprintName;
    }
    if (config.customColumns !== undefined) {
      parsed.customColumns = parseCustomColumns(config.customColumns);
    }
    return parsed;
  }

  const { jql, editorMode } = config;
  // "" is the whole project, the default a new sheet is saved with
  if (typeof jql !== "string") {
    throw new Error("From Jira configuration requires a JQL string.");
  }
  if (editorMode !== undefined && editorMode !== "basic" && editorMode !== "raw") {
    throw new Error('Editor mode must be "basic" or "raw".');
  }
  if (jql.length > MAX_VALUE_LENGTH) {
    throw new Error("JQL is too long.");
  }
  return {
    jql,
    editorMode: editorMode ?? "basic",
    ...(config.customColumns === undefined ? {} : {
      customColumns: parseCustomColumns(config.customColumns),
    }),
  };
};

/**
 * Splits a sheet's saved config_json into its settings and column widths.
 * widths can sit on any sheet type, so they come off before the settings
 * get checked, and a blank sheet with only widths still loads
 *
 * @param type the sheet's type
 * @param stored the parsed config_json
 * @returns { config, columnWidths }, either can be missing
 * @throws if the settings left over are invalid
 */
export const readStoredLayout = (
  type: SheetType,
  stored: unknown,
): Pick<SheetRow, "config" | "columnWidths"> => {
  // not an object, let parseSheetConfig reject it
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) {
    return { config: parseSheetConfig(type, stored) };
  }

  const { columnWidths, ...settings } = stored as Record<string, unknown>;
  const hasSettings = Object.keys(settings).length > 0;
  const config = parseSheetConfig(type, hasSettings ? settings : undefined);
  return {
    ...(config === undefined ? {} : { config }),
    ...(columnWidths === undefined
      ? {}
      : { columnWidths: columnWidths as ColumnWidths }),
  };
};

/**
 * Checks the column widths a user sent.
 * a width is whole pixels in range, null puts the column back to the default
 *
 * @param input untrusted widths from the payload, e.g. { "2": 240 }
 * @returns the same widths, safe to merge into config_json
 * @throws if it's empty, or has a bad column or width
 */
export const parseColumnWidths = (
  input: unknown,
): Record<string, number | null> => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Column widths must be an object.");
  }
  const entries = Object.entries(input);
  if (entries.length === 0) {
    throw new Error("Send at least one column width.");
  }

  for (const [key, width] of entries) {
    // "0" to "25", no leading zeros
    if (!/^(0|[1-9][0-9]?)$/.test(key) || Number(key) >= COL_COUNT) {
      throw new Error("Choose columns inside the grid.");
    }
    if (
      width !== null &&
      (typeof width !== "number" ||
        !Number.isInteger(width) ||
        width < MIN_COLUMN_WIDTH ||
        width > MAX_COLUMN_WIDTH)
    ) {
      throw new Error(
        `Column widths must be whole numbers from ${MIN_COLUMN_WIDTH} to ${MAX_COLUMN_WIDTH}.`,
      );
    }
  }
  return input as Record<string, number | null>;
};

/**
 * Adds a new empty tab at the end, named "Sheet N".
 * N comes from the project's counter, so it's never reused after a delete
 * if someone already renamed a tab to "Sheet N", it moves on to the next N
 * a preferred name (e.g. the sprint name) wins over "Sheet N" when it's
 * valid and no other tab has it, ignoring case
 *
 * @param projectId the project from forge's context
 * @param type what kind of sheet, from the payload
 * @param repo where sheets are stored
 * @returns { sheet } the new tab
 * @param config untrusted settings for this sheet type
 * @param preferredName optional tab name, falls back to "Sheet N" if empty, too long or taken
 * @throws if type/config is invalid or contention exhausts the bounded retries
 */
export const addSheet = async (
  projectId: string,
  type: unknown,
  repo: SheetRepo,
  config: unknown = undefined,
  preferredName?: string,
): Promise<CreateSheetResponse> => {
  if (
    type !== "blank" &&
    type !== "from_jira" &&
    type !== "sprint_capacity" &&
    type !== "import_csv"
  ) {
    throw new Error("Unsupported sheet type.");
  }

  // from jira has no filter prompt, it starts on the whole project and the
  // user picks a filter later. "" works because every query gets the
  // project clause added (Schema §Q.2)
  if (type === "from_jira" && config !== undefined) {
    throw new Error("From Jira sheets start without settings.");
  }
  const validatedConfig = type === "from_jira"
    ? { jql: "", editorMode: "basic" as const }
    : parseSheetConfig(type, config);

  for (let attempt = 0; attempt < CREATE_RETRIES; attempt++) {
    const number = await repo.readSheetNumber(projectId);
    // someone else took this number first, read the next one
    if (!(await repo.claimSheetNumber(projectId, number))) continue;

    // The unique project/order index arbitrates concurrent inserts. A loser
    // must read the end again; retaining its old position cannot append safely.
    const existing = await repo.listSheets(projectId);
    const last = existing[existing.length - 1];
    const order = last ? last.order + 1 : 0;

    // use the preferred name unless it's blank, too long or already taken
    let name = `Sheet ${number}`;
    const wanted = preferredName ? preferredName.trim() : "";
    if (wanted && [...wanted].length <= 255) {
      const isTaken = existing.some(
        (tab) => tab.name.toLowerCase() === wanted.toLowerCase(),
      );
      if (!isTaken) name = wanted;
    }

    const sheet: SheetRow = {
      id: crypto.randomUUID(),
      projectId,
      name,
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
 * also says when the viewer last saw it, read before anything marks
 * this visit, so the frontend can tell if jira changed while they were away
 *
 * @param projectId the project from forge's context
 * @param repo where sheets and cells are stored
 * @param sheetId the tab to load
 * @param templates row storage, needed for template sheets
 * @param accountId the viewer from forge's context, null means no last visit
 * @returns { sheet, columnWidths, cells, lastSyncedAt, jiraChangedAt, lastSeenAt }
 * @throws if the sheet isn't in this project
 */
export const loadSheet = async (
  projectId: string,
  repo: SheetRepo,
  sheetId: string,
  templates?: CapacityReadRepo<JiraRow>,
  accountId: string | null = null,
): Promise<GetSheetResponse> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  const times = {
    lastSyncedAt: sheet.lastSyncedAt ?? null,
    jiraChangedAt: sheet.jiraChangedAt ?? null,
    lastSeenAt: accountId ? await repo.readLastSeen(sheetId, accountId) : null,
  };

  if (sheet.type === "sprint_capacity" || sheet.type === "from_jira") {
    if (!templates) {
      throw new Error("Template row storage is required.");
    }

    const rows = await templates.listJiraRows(sheetId);
    const inputs = await templates.listRowInputs(sheetId);
    const customColumns = sheet.config
      ? sheet.config.customColumns ?? []
      : [];
    const allowedColumns = new Set([
      ...(sheet.type === "sprint_capacity" ? ["available_hours"] : []),
      ...customColumns.map(column => column.id),
    ]);

    // grouped by row once: 3000 rows each filtering 9000 inputs is 27M checks
    const inputsByRow = new Map<string, RowInput[]>();
    for (const input of inputs) {
      if (!allowedColumns.has(input.columnKey)) continue;
      const rowInputs = inputsByRow.get(input.rowKey) ?? [];
      rowInputs.push(input);
      inputsByRow.set(input.rowKey, rowInputs);
    }

    const capacityRows = rows.map(row => {
      const mine = inputsByRow.get(row.rowKey) ?? [];
      const formats: Record<string, RowInputFormat> = {};
      for (const input of mine) {
        if (input.format) formats[input.columnKey] = input.format;
      }

      return {
        ...row,
        inputs: Object.fromEntries(mine.map(input => [input.columnKey, input.value ?? null])),
        formats,
      };
    });

    return {
      sheet: toSummary(sheet),
      config: sheet.config,
      columnWidths: sheet.columnWidths ?? {},
      cells: [],
      rows: capacityRows,
      ...times,
    };
  }

  const rows = await repo.listCells(sheet.id);

  return {
    sheet: toSummary(sheet),
    ...(sheet.config === undefined ? {} : { config: sheet.config }),
    columnWidths: sheet.columnWidths ?? {},
    cells: rows.map((row) => rowToCell(sheet.id, row)),
    ...times,
  };
};

/**
 * Records that the viewer has seen the sheet as it is now.
 * the frontend calls this after the sheet is on screen,
 * never before, or a change would count as seen without being shown
 *
 * @param projectId the project from forge's context
 * @param accountId the viewer from forge's context
 * @param sheetId the sheet from the payload
 * @param repo where sheets and visits are stored
 * @returns { ok: true }, also when there's no user to record
 * @throws if the sheet isn't this project's
 */
export const markProjectSheetSeen = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  repo: SheetRepo,
): Promise<MarkSheetSeenResponse> => {
  await findProjectSheet(projectId, sheetId, repo);
  if (accountId) await repo.markSeen(sheetId, accountId);
  return { ok: true };
};

/**
 * Saves the column widths a user dragged.
 * merged into the sheet, so other columns and settings stay put
 * and two people resizing different columns both keep theirs
 *
 * @param projectId the project from forge's context
 * @param sheetId the sheet from the payload
 * @param input the changed widths from the payload, e.g. { "2": 240 }
 * @param repo where sheets are stored
 * @returns { columnWidths } every saved width, other people's too
 * @throws if the sheet isn't this project's or a width is bad
 */
export const saveSheetLayout = async (
  projectId: string,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<SaveSheetLayoutResponse> => {
  await findProjectSheet(projectId, sheetId, repo);
  const patch = parseColumnWidths(input);
  await repo.saveColumnWidths(sheetId, patch);

  const sheet = await repo.findSheet(sheetId);
  return { columnWidths: sheet?.columnWidths ?? {} };
};

/**
 * Saves the cells the user changed.
 * cleared cells lose their row unless they're formatted,
 * so only filled or formatted cells have one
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
  if (sheet.type === "sprint_capacity" || sheet.type === "from_jira") {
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
    const key = `${cell.rowIdx}:${cell.colIdx}`;
    // applied in order, so content then style-only keeps both
    changes.set(key, { ...changes.get(key), ...cell } as CellInput);
    results.push({ rowIdx: cell.rowIdx, colIdx: cell.colIdx, ok: true });
  }

  const clears: CellPosition[] = [];
  const upserts: CellWrite[] = [];
  // cells with the same formatting are saved together
  const formats = new Map<
    string,
    { format: CellFormat; cells: CellPosition[] }
  >();

  for (const cell of changes.values()) {
    const { rowIdx, colIdx } = cell;

    const sent = FORMAT_FIELDS.filter((field) => cell[field] !== undefined);
    if (sent.length > 0) {
      // json keeps undefined and null apart, and borders by their sides
      const formatKey = FORMAT_FIELDS.map((field) =>
        JSON.stringify(cell[field]),
      ).join("|");
      const group = formats.get(formatKey) ?? {
        format: Object.fromEntries(
          sent.map((field) => [field, cell[field]]),
        ) as CellFormat,
        cells: [] as CellPosition[],
      };
      group.cells.push({ rowIdx, colIdx });
      formats.set(formatKey, group);
    }

    if (cell.kind === undefined) {
      // style only, the content stays as it is
    } else if (cell.kind === "empty" || cell.value === "") {
      clears.push({ rowIdx, colIdx });
    } else if (cell.kind === "manual" || cell.kind === "formula") {
      upserts.push({ rowIdx, colIdx, kind: cell.kind, value: cell.value });
    } else if (cell.kind === "jql") {
      upserts.push({
        rowIdx,
        colIdx,
        kind: "jql",
        value: JSON.stringify(cell.value),
        result: cell.result,
      });
    }
  }

  // formats go last so a style sent with a clear lands on the kept row
  if (clears.length > 0) await repo.clearCells(sheetId, clears, accountId);
  if (upserts.length > 0) await repo.upsertCells(sheetId, upserts, accountId);
  for (const { format, cells } of formats.values()) {
    await repo.formatCells(sheetId, cells, format, accountId);
  }
  if (clears.length > 0 || upserts.length > 0 || formats.size > 0) {
    await repo.touchSheet(sheetId);
  }

  return { results };
};

/**
 * Checks a sheet can have lines deleted or inserted, and reads the range.
 *
 * @param sheet the sheet, already checked to be this project's
 * @param axis "col" for columns, "row" for rows
 * @param startInput the first line from the payload, 0-based
 * @param countInput how many lines from the payload
 * @param verb "deleted" or "inserted", for the error message
 * @returns { start, count } once they're whole numbers inside the grid
 * @throws if the sheet is a template or the range is bad
 */
const readLineRange = (
  sheet: SheetRow,
  axis: "col" | "row",
  startInput: unknown,
  countInput: unknown,
  verb: "deleted" | "inserted",
): { start: number; count: number } => {
  // template sheets keep their rows in jira_rows, not cells
  if (sheet.type !== "blank" && sheet.type !== "import_csv") {
    throw new Error(
      `${axis === "col" ? "Columns" : "Rows"} can only be ${verb} on ` +
        "Blank and Import CSV sheets.",
    );
  }

  const size = axis === "col" ? COL_COUNT : ROW_COUNT;
  if (
    !Number.isInteger(startInput) ||
    !Number.isInteger(countInput) ||
    (startInput as number) < 0 ||
    (countInput as number) < 1 ||
    (startInput as number) + (countInput as number) > size
  ) {
    const lines = axis === "col" ? "columns" : "rows";
    throw new Error(`Choose ${lines} inside the grid.`);
  }
  return { start: startInput as number, count: countInput as number };
};

/**
 * Deletes some columns or rows, moves the cells after them back
 * and fixes formulas that pointed at the moved or deleted cells.
 * not atomic: the frontend reloads on an error and never retries,
 * since a retry would delete another column or row
 *
 * @param projectId the project from forge's context
 * @param accountId the user deleting, from forge's context
 * @param sheetId the sheet from the payload
 * @param axis "col" to delete columns, "row" to delete rows
 * @param startInput the first one to delete from the payload, 0-based
 * @param countInput how many to delete from the payload
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the delete, like getSheet
 * @throws if the sheet isn't this project's, is a template, or the range is bad
 */
const deleteSheetLines = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  axis: "col" | "row",
  startInput: unknown,
  countInput: unknown,
  repo: SheetRepo,
): Promise<GetSheetResponse> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  const range = readLineRange(sheet, axis, startInput, countInput, "deleted");
  const start = range.start;
  const deleted = range.count;
  const field = axis === "col" ? "colIdx" : "rowIdx";

  // work out the new formulas before the cells move
  const rewrites: CellWrite[] = [];
  for (const row of await repo.listCells(sheetId)) {
    if (row.kind !== "formula" || row.value === null) continue;
    const index = row[field];
    if (index >= start && index < start + deleted) continue;

    const value = shiftFormulaRefs(row.value, axis, start, deleted);
    if (value === row.value) continue;
    rewrites.push({
      rowIdx: row.rowIdx,
      colIdx: row.colIdx,
      [field]: index < start ? index : index - deleted,
      kind: "formula",
      value,
    });
  }

  await repo.deleteLines(
    sheetId,
    axis === "col" ? "col_idx" : "row_idx",
    start,
    deleted,
  );
  if (rewrites.length > 0) {
    await repo.upsertCells(sheetId, rewrites, accountId);
  }

  // widths move left with their cells, the freed columns at the end reset
  const widths = sheet.columnWidths ?? {};
  if (axis === "col" && Object.keys(widths).length > 0) {
    const patch: Record<string, number | null> = {};
    for (let col = start; col < COL_COUNT; col++) {
      patch[col] = widths[col + deleted] ?? null;
    }
    await repo.saveColumnWidths(sheetId, patch);
  }
  await repo.touchSheet(sheetId);

  return loadSheet(projectId, repo, sheetId, undefined, accountId);
};

/**
 * Deletes some columns and moves the cells right of them left.
 *
 * @param projectId the project from forge's context
 * @param accountId the user deleting, from forge's context
 * @param sheetId the sheet from the payload
 * @param input { startCol, count } from the payload, e.g. { 2, 1 } is C
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the delete, like getSheet
 * @throws if the sheet isn't this project's, is a template, or the range is bad
 */
export const deleteSheetColumns = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<DeleteColumnsResponse> => {
  const { startCol, count } = (input ?? {}) as Record<string, unknown>;
  return deleteSheetLines(
    projectId, accountId, sheetId, "col", startCol, count, repo,
  );
};

/**
 * Deletes some rows and moves the cells below them up.
 *
 * @param projectId the project from forge's context
 * @param accountId the user deleting, from forge's context
 * @param sheetId the sheet from the payload
 * @param input { startRow, count } from the payload, e.g. { 2, 1 } is row 3
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the delete, like getSheet
 * @throws if the sheet isn't this project's, is a template, or the range is bad
 */
export const deleteSheetRows = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<DeleteRowsResponse> => {
  const { startRow, count } = (input ?? {}) as Record<string, unknown>;
  return deleteSheetLines(
    projectId, accountId, sheetId, "row", startRow, count, repo,
  );
};

/**
 * Inserts some blank columns or rows, moves the cells from there on forward
 * and fixes formulas that pointed at the moved cells.
 * the grid stays 200 × 26, so the last lines fall off the end:
 * refused if anything but formatting is there, like excel.
 * not atomic: the frontend reloads on an error and never retries,
 * since a retry would insert more lines
 *
 * @param projectId the project from forge's context
 * @param accountId the user inserting, from forge's context
 * @param sheetId the sheet from the payload
 * @param axis "col" to insert columns, "row" to insert rows
 * @param startInput where the new lines go from the payload, 0-based
 * @param countInput how many to insert from the payload
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the insert, like getSheet
 * @throws if the sheet isn't this project's, is a template, the range is bad
 *   or the last lines aren't blank
 */
const insertSheetLines = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  axis: "col" | "row",
  startInput: unknown,
  countInput: unknown,
  repo: SheetRepo,
): Promise<GetSheetResponse> => {
  const sheet = await findProjectSheet(projectId, sheetId, repo);
  const { start, count } = readLineRange(
    sheet, axis, startInput, countInput, "inserted",
  );
  const size = axis === "col" ? COL_COUNT : ROW_COUNT;
  const field = axis === "col" ? "colIdx" : "rowIdx";
  const firstPushedOff = size - count;
  const cells = await repo.listCells(sheetId);

  // refuse rather than lose what's in the lines that fall off the end
  for (const row of cells) {
    if (row[field] >= firstPushedOff && row.kind !== "empty") {
      let pushedOff = axis === "col" ? `${count} columns` : `${count} rows`;
      if (count === 1) pushedOff = axis === "col" ? "column" : "row";
      throw new Error(`Clear the last ${pushedOff} first.`);
    }
  }

  // work out the new formulas before the cells move
  const rewrites: CellWrite[] = [];
  for (const row of cells) {
    if (row.kind !== "formula" || row.value === null) continue;
    const value = insertFormulaRefs(row.value, axis, start, count, size);
    if (value === row.value) continue;
    const index = row[field];
    rewrites.push({
      rowIdx: row.rowIdx,
      colIdx: row.colIdx,
      [field]: index < start ? index : index + count,
      kind: "formula",
      value,
    });
  }

  await repo.insertLines(
    sheetId,
    axis === "col" ? "col_idx" : "row_idx",
    start,
    count,
    size,
  );
  if (rewrites.length > 0) {
    await repo.upsertCells(sheetId, rewrites, accountId);
  }

  // widths move right with their cells, the new columns get the default
  const widths = sheet.columnWidths ?? {};
  if (axis === "col" && Object.keys(widths).length > 0) {
    const patch: Record<string, number | null> = {};
    for (let col = start; col < COL_COUNT; col++) {
      patch[col] = col < start + count ? null : widths[col - count] ?? null;
    }
    await repo.saveColumnWidths(sheetId, patch);
  }
  await repo.touchSheet(sheetId);

  return loadSheet(projectId, repo, sheetId, undefined, accountId);
};

/**
 * Inserts some blank columns and moves the cells from there on right.
 *
 * @param projectId the project from forge's context
 * @param accountId the user inserting, from forge's context
 * @param sheetId the sheet from the payload
 * @param input { startCol, count } from the payload, e.g. { 2, 1 } is a new C
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the insert, like getSheet
 * @throws if the sheet isn't this project's, is a template, the range is bad
 *   or the last columns aren't blank
 */
export const insertSheetColumns = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<InsertColumnsResponse> => {
  const { startCol, count } = (input ?? {}) as Record<string, unknown>;
  return insertSheetLines(
    projectId, accountId, sheetId, "col", startCol, count, repo,
  );
};

/**
 * Inserts some blank rows and moves the cells from there on down.
 *
 * @param projectId the project from forge's context
 * @param accountId the user inserting, from forge's context
 * @param sheetId the sheet from the payload
 * @param input { startRow, count } from the payload, e.g. { 2, 1 } is a new row 3
 * @param repo where sheets and cells are stored
 * @returns the whole sheet after the insert, like getSheet
 * @throws if the sheet isn't this project's, is a template, the range is bad
 *   or the last rows aren't blank
 */
export const insertSheetRows = async (
  projectId: string,
  accountId: string | null,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<InsertRowsResponse> => {
  const { startRow, count } = (input ?? {}) as Record<string, unknown>;
  return insertSheetLines(
    projectId, accountId, sheetId, "row", startRow, count, repo,
  );
};

/** Case-insensitive UI semantics, with database uniqueness as a second guard. */
export const renameProjectSheet = async (
  projectId: string,
  sheetId: string,
  input: unknown,
  repo: SheetRepo,
): Promise<RenameSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);
  if (!sheet || sheet.projectId !== projectId) {
    return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  }

  const name = typeof input === "string" ? input.trim() : "";
  if (!name || [...name].length > 255) {
    return {
      error: {
        code: "INVALID_NAME",
        message: "Enter a worksheet name of 1–255 characters.",
      },
    };
  }

  const conflict = (): RenameSheetResponse => ({
    error: {
      code: "NAME_CONFLICT",
      message: `A sheet with the name ‘${name}’ already exists. Please enter another name.`,
    },
  });
  const others = await repo.listSheets(projectId);
  if (
    others.some(
      (other) => other.id !== sheetId && other.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    return conflict();
  }
  if (name !== sheet.name && !(await repo.updateSheetName(projectId, sheetId, name))) {
    return conflict();
  }

  const updated = await repo.findSheet(sheetId);
  if (!updated || updated.projectId !== projectId) {
    return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  }
  return { sheet: toSummary(updated) };
};

export const deleteProjectSheet = async (
  projectId: string,
  sheetId: string,
  repo: SheetRepo,
): Promise<DeleteSheetResponse> => {
  const sheet = await repo.findSheet(sheetId);
  if (!sheet || sheet.projectId !== projectId) {
    return { error: { code: "NOT_FOUND", message: "Sheet not found." } };
  }

  try {
    await repo.removeSheetData(projectId, sheetId);
  } catch {
    // Some children may already be gone. Never report rollback or success.
    return {
      error: {
        code: "DELETE_INCOMPLETE",
        message: "Deletion could not be completed. Some data may already have been removed. Retry deletion.",
      },
    };
  }
  return { deletedSheetId: sheetId };
};
