/**
 * The contract between the frontend and the backend.
 * every request and reply that goes through invoke() is typed here, once.
 * both sides import the types with `import type`, so they never reach a
 * bundle. the only runtime value is MAX_IMPORT_BYTES
 */

// ---- context ----

/**
 * What getProjectContext returns on the backend.
 */
export type ProjectContext = {
  projectId: string;
  projectKey: string;
  accountId: string | null;
};

// ---- cells ----

/** What a jql cell measures, all three run in runQuery. */
export type Metric = "count" | "storyPoints" | "timeSpent";

/** Which query editor the cell was saved from. */
export type EditorMode = "basic" | "raw";

/**
 * The query a jql cell holds.
 * editorMode is optional because old cells were saved without it
 */
export type JqlCellValue = {
  jql: string;
  metric: Metric;
  editorMode?: EditorMode;
};

/** Fields every saved cell has, whatever its kind. */
export type CellBase = {
  sheetId: string;
  rowIdx: number;
  colIdx: number;
  isBold: boolean;
  isItalic: boolean;
  fontSize: number | null;
  fontColor: string | null;
  isStrikethrough: boolean;
  fillColor: string | null;
  hAlign: HAlign | null;
  fontFamily: string | null | undefined;
  borders: CellBorders | null;
  updatedBy: string | null;
  updatedAt: string;
  valueType?: CellValueType | null;
};

/** Whether a manual cell is treated as text or a number. */
export type CellValueType = "text" | "number";

/**
 * Horizontal alignment of a cell.
 * null means the grid default, text left and numbers right
 */
export type HAlign = "left" | "center" | "right";

/** Line style of one cell border. */
export type BorderStyle =
  | "thin"
  | "medium"
  | "thick"
  | "dashed"
  | "dotted"
  | "double";

/** Colour and style of one cell border. */
export type BorderSide = { color: string; style: BorderStyle };

/**
 * The borders of a cell.
 * a side left out has no border
 */
export type CellBorders = {
  top?: BorderSide;
  right?: BorderSide;
  bottom?: BorderSide;
  left?: BorderSide;
};

/** A saved cell, as getSheet returns it. */
export type Cell =
  | (CellBase & { kind: "empty"; value: null })
  | (CellBase & { kind: "manual"; value: string })
  | (CellBase & { kind: "formula"; value: string })
  | (CellBase & {
      kind: "jql";
      // the query the user saved, only changes when they edit it
      value: JqlCellValue;
      // jira's answer to that query, e.g. 53. one shared result for everyone,
      // null until the first one is saved or after the query changes
      result: number | null;
      // when result was last fetched from jira, null when result is
      syncedAt: string | null;
    });

/**
 * Formatting a save can change.
 * a field left out means "don't change it"
 */
export type CellFormat = {
  isBold?: boolean;
  isItalic?: boolean;
  fontSize?: number | null;
  fontColor?: string | null;
  isStrikethrough?: boolean;
  fillColor?: string | null;
  hAlign?: HAlign | null;
  fontFamily?: string | null;
  // always the cell's whole border set, null or {} clears it
  borders?: CellBorders | null;
};

/** Position plus formatting, shared by every CellInput kind. */
type CellInputBase = { rowIdx: number; colIdx: number } & CellFormat;

/**
 * One changed cell, as saveCells takes it.
 * leave out kind and value to change only the formatting
 */
export type CellInput =
  | (CellInputBase & { kind: "manual"; value: string })
  | (CellInputBase & { kind: "formula"; value: string })
  // result is the runQuery value, saved for everyone. left out means none yet
  | (CellInputBase & { kind: "jql"; value: JqlCellValue; result?: number | null })
  | (CellInputBase & { kind: "empty"; value: null })
  | (CellInputBase & { kind?: undefined; value?: undefined });

// ---- sheet (src/resolvers/sheet.ts) ----

/** Supported worksheet types, Jira-backed sheets need configuration. */
export type SheetType = "blank" | "from_jira" | "sprint_capacity" | "import_csv";

/** Config of a Sprint Capacity sheet. */
export type SprintCapacityConfig = {
  sprintId: number;
  // shown on the sheet; sheets made before it was stored don't have it
  sprintName?: string;
  customColumns?: CustomColumn[];
};

/** A user-added column on a Jira-backed sheet. */
export type CustomColumn = {
  id: string;
  name: string;
};

/** What a custom column cell holds, null is empty. */
export type RowInputValue = string | number | null;

/** Formatting of a custom column cell, same fields as CellFormat. */
export type RowInputFormat = CellFormat;

/** One custom column cell change, as saveRowInputs takes it. */
export type RowInput = {
  rowKey: string;
  columnKey: string;
  // left out means "keep the saved value" (a formatting-only save), null clears it
  value?: RowInputValue;
  format?: RowInputFormat;
};

/** One Sprint Capacity row: Jira's numbers plus the user's inputs. */
export type SprintCapacityRow = {
  rowKey: string;
  jiraValues: {
    name: string;
    allocatedHours: number;
    hasMissingEstimates: boolean;
    // how many of their sprint issues there are, and how many have no estimate.
    // rows saved before these were stored don't have them until the next refresh
    issueCount?: number;
    missingEstimateCount?: number;
  };
  inputs: Record<string, RowInputValue>;
  formats?: Record<string, RowInputFormat>;
};

/** invoke("saveRowInputs", payload). */
export type SaveRowInputsRequest = {
  sheetId: string;
  inputs: RowInput[];
};

/** How many inputs were saved. */
export type SaveRowInputsResponse = {
  saved: number;
};

/** invoke("addCustomColumn", payload). */
export type AddCustomColumnRequest = {
  sheetId: string;
  name: string;
  index?: number; // position among the custom columns (0 = first), left out means the end
};

/** invoke("renameCustomColumn", payload). */
export type RenameCustomColumnRequest = {
  sheetId: string;
  name: string;
  columnKey: string;
};

/** invoke("deleteCustomColumn", payload). */
export type DeleteCustomColumnRequest = {
  sheetId: string;
  columnKey: string;
};

/** The sheet's custom columns after a column change. */
export type CustomColumnsResponse = {
  customColumns: CustomColumn[];
};

/**
 * Config of a From Jira sheet.
 * jql "" means the whole project, which is what a new sheet starts with
 */
export type FromJiraConfig = {
  jql: string;
  editorMode?: EditorMode;
  customColumns?: CustomColumn[];
};

/** One From Jira row: the issue's fields plus the user's inputs. */
export type FromJiraRow = {
  rowKey: string;
  jiraValues: {
    issueId: string;
    key: string;
    summary: string;
    status: string;
    assignee: string | null;
    issueType: string;
    priority: string | null;
  };
  inputs: Record<string, RowInputValue>;
  formats?: Record<string, RowInputFormat>;
};

/** invoke("setFromJiraFilter", payload). */
export type SetFromJiraFilterRequest = {
  sheetId: string;
  jql: string;
  editorMode: EditorMode;
  confirmed?: boolean;
};

/** How many rows the filter gives, and whether that changed the sheet. */
export type SetFromJiraFilterResponse = { rowCount: number; changed: boolean };

/**
 * One tab in the footer.
 * order is its position (0 = first)
 */
export type SheetSummary = {
  id: string;
  name: string;
  type: SheetType;
  order: number;
};

/** invoke("listSheets"), the project's tabs in order, [] if there are none. */
export type ListSheetsResponse = { sheets: SheetSummary[] };

/**
 * invoke("createSheet", payload), makes the new tab.
 * named "Sheet N", or the sprint's name for a sprint_capacity sheet
 */
export type CreateSheetRequest =
  | { type: "blank"; config?: never }
  | { type: "import_csv"; config?: never }
  | { type: "sprint_capacity"; config: SprintCapacityConfig }
  | { type: "from_jira"; config?: never };

/** The new tab. */
export type CreateSheetResponse = { sheet: SheetSummary };

/**
 * One imported cell.
 * CSV parsing belongs to the caller. explicit kinds keep CSV text starting with
 * '=' literal unless the caller deliberately supplies a formula cell
 */
export type ImportCellInput = { rowIdx: number; colIdx: number } & CellFormat & (
  | { kind: "manual"; value: string; valueType?: CellValueType }
  | { kind: "formula"; value: string; valueType?: never }
  | { kind: "empty"; value: null; valueType?: never }
  | { kind?: undefined; value?: undefined; valueType?: never }
);

/**
 * Biggest CSV the import takes, in bytes.
 * one bounded invoke keeps the import contract simple. callers reject larger
 * files rather than silently truncating or creating partial sheets
 */
export const MAX_IMPORT_BYTES = 400 * 1024;

/** invoke("importCsv", payload). */
export type ImportCsvRequest = {
  fileName: string;
  cells: ImportCellInput[];
};

/** The imported sheet, or why the import failed. */
export type ImportCsvResponse =
  | { sheet: SheetSummary; importedCells: number }
  | {
      error: {
        code: "IMPORT_FAILED" | "IMPORT_CLEANUP_INCOMPLETE";
        message: string;
        sheetId?: string;
      };
    };

/** Expected worksheet mutation failures are data, not parsed Forge error messages. */
export type SheetMutationError = {
  error: {
    code: "INVALID_NAME" | "NAME_CONFLICT" | "NOT_FOUND" | "DELETE_INCOMPLETE";
    message: string;
  };
};

/** invoke("renameSheet", payload). */
export type RenameSheetRequest = { sheetId: string; name: string };

/** The renamed tab, or why it failed. */
export type RenameSheetResponse = { sheet: SheetSummary } | SheetMutationError;

/** The deleted tab's id, or why it failed. */
export type DeleteSheetResponse = { deletedSheetId: string } | SheetMutationError;

/** invoke("getSheet", { sheetId }). */
export type GetSheetResponse = {
  sheet: SheetSummary;
  config?: SprintCapacityConfig | FromJiraConfig;
  cells: Cell[];
  rows?: (SprintCapacityRow | FromJiraRow)[];
  // the backend sends these three, left optional in the type
  lastSyncedAt?: string | null; // every jira part last refreshed ok
  jiraChangedAt?: string | null; // saved jira data last changed
  // this viewer's previous visit, read before markSheetSeen. null on a first
  // visit. show "updated since your last visit" when jiraChangedAt is later
  lastSeenAt?: string | null;
};

/** invoke("markSheetSeen", payload), after the sheet is on screen. */
export type MarkSheetSeenResponse = { ok: true };

/**
 * invoke("getRealtimeToken"), then subscribeGlobal(channel, cb, { token }).
 * expiresAt is in epoch seconds, ask again before it
 */
export type RealtimeTokenResponse = {
  channel: string;
  token: string;
  expiresAt: number;
};

/**
 * What arrives on the channel after a save.
 * ids only, refetch the sheet. tabs_changed means a tab was
 * created, renamed or deleted, so refetch the tab list
 */
export type SheetEvent = {
  type: "cell_changed" | "jira_changed" | "tabs_changed";
  sheetId: string;
};

/** invoke("saveCells", payload). */
export type SaveCellsRequest = {
  sheetId: string;
  cells: CellInput[];
};

/** Whether one cell in a save went through. */
export type SaveCellResult =
  | { rowIdx: number; colIdx: number; ok: true }
  | { rowIdx: number; colIdx: number; ok: false; error: string };

/** One result per cell in the request. */
export type SaveCellsResponse = {
  results: SaveCellResult[];
};

/**
 * invoke("deleteColumns" | "deleteRows" | "insertColumns" | "insertRows").
 * the whole sheet after the change. each call has its own name, so it can
 * change later without touching getSheet
 */
export type DeleteColumnsResponse = GetSheetResponse;

/** The whole sheet after deleteRows. */
export type DeleteRowsResponse = GetSheetResponse;

/** The whole sheet after insertColumns. */
export type InsertColumnsResponse = GetSheetResponse;

/** The whole sheet after insertRows. */
export type InsertRowsResponse = GetSheetResponse;

// ---- jira counts (src/resolvers/query.ts) ----

/** invoke("runQuery", payload). */
export type RunQueryRequest = {
  metric: Metric;
  jql: string;
};

/**
 * The metric's value for a query.
 * count is approximate, story point and time sums are exact
 */
export type RunQueryResponse = {
  metric: Metric;
  value: number;
  approximate: boolean;
};

// ---- refresh (src/resolvers/refresh.ts) ----

/**
 * Refresh outcome of one cell.
 * count is the cell's metric value, whichever metric it uses
 */
export type RefreshResult =
  | { cell: string; ok: true; count: number }
  | { cell: string; ok: false; error: string };

/** invoke("refreshSheet", payload), reruns that tab's jql cells. */
export type RefreshSheetResponse = {
  results: RefreshResult[];
  template?: {
    rowCount: number;
    changed: boolean;
  };
  // the sheet's times after this run, same meaning as in GetSheetResponse
  lastSyncedAt?: string | null;
  jiraChangedAt?: string | null;
};

// ---- filter options (src/resolvers/filter.ts) ----

/** A field the filter bar can offer options for. */
export type FilterField =
  | "parent"
  | "assignee"
  | "status"
  | "type"
  | "labels"
  | "priority"
  | "reporter"
  | "component"
  | "fixVersion";

/** One choice in a filter dropdown. */
export type FilterOption = {
  // what goes in the JQL, e.g. a status name, an accountId or an issue key
  value: string;
  // what the user sees
  label: string;
  // statuses only: Jira's status category key (new, indeterminate, done)
  category?: string;
};

/** invoke("getFilterOptions", payload). */
export type GetFilterOptionsRequest = {
  field: FilterField;
  // search text, only used by the user and parent fields
  query?: string;
};

/** The matching options. */
export type GetFilterOptionsResponse = {
  options: FilterOption[];
};

// ---- sprint options (src/resolvers/sprint.ts) ----

/** One sprint the user can pick for a Sprint Capacity sheet. */
export type SprintOption = {
  id: number;
  name: string;
  state: "future" | "active" | "closed";
};

/** invoke("listSprints"), the project's sprints. */
export type ListSprintsResponse = {
  sprints: SprintOption[];
  // sprints that already have a Sprint Capacity sheet in this project
  usedSprintIds: number[];
};
