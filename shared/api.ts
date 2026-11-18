/**
 * The contract between the frontend and the backend.
 * every request and reply that goes through invoke() is typed here, once.
 * both sides import these with `import type`, so nothing here ends up in a
 * bundle. keep it types only, no runtime code
 */

// ---- helpers (src/resolvers/host.ts) ----

// invoke("ping")
export type PingResponse = { ok: true };

// invoke("getContext"), also what getProjectContext returns on the backend
export type ProjectContext = {
  projectId: string;
  projectKey: string;
  accountId: string | null;
};

// invoke("countProjectIssues")
export type CountProjectIssuesResponse = { count: number };

// ---- cells ----

// only count runs for now, the other two come with the metrics feature
export type Metric = "count" | "storyPoints" | "timeSpent";

// which query editor the cell was saved from
export type EditorMode = "basic" | "raw";

// editorMode is optional until the backend saves it
export type JqlCellValue = {
  jql: string;
  metric: Metric;
  editorMode?: EditorMode;
};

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

export type CellValueType = "text" | "number";

// null alignment means the grid default, text left and numbers right
export type HAlign = "left" | "center" | "right";

export type BorderStyle =
  | "thin"
  | "medium"
  | "thick"
  | "dashed"
  | "dotted"
  | "double";

export type BorderSide = { color: string; style: BorderStyle };

// a side left out has no border
export type CellBorders = {
  top?: BorderSide;
  right?: BorderSide;
  bottom?: BorderSide;
  left?: BorderSide;
};

// a saved cell, as getSheet returns it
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

// formatting a save can change, a field left out means "don't change it"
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

type CellInputBase = { rowIdx: number; colIdx: number } & CellFormat;

// one changed cell, as saveCells takes it
// leave out kind and value to change only the formatting
export type CellInput =
  | (CellInputBase & { kind: "manual"; value: string })
  | (CellInputBase & { kind: "formula"; value: string })
  // result is the runQuery value, saved for everyone. left out means none yet
  | (CellInputBase & { kind: "jql"; value: JqlCellValue; result?: number | null })
  | (CellInputBase & { kind: "empty"; value: null })
  | (CellInputBase & { kind?: undefined; value?: undefined });

// ---- sheet (src/resolvers/sheet.ts) ----

// Supported worksheet types; Jira-backed sheets require configuration.
export type SheetType = "blank" | "from_jira" | "sprint_capacity" | "import_csv";

export type SprintCapacityConfig = {
  sprintId: number;
  // shown on the sheet; sheets made before it was stored don't have it
  sprintName?: string;
  customColumns?: CustomColumn[];
};

export type CustomColumn = {
  id: string;
  name: string;
};

export type RowInputValue = string | number | null;

export type RowInputFormat = {
  isBold?: boolean
  isItalic?: boolean
  isStrikethrough?: boolean
  fontFamily?: string | null
  fontSize?: number | null
  fontColor?: string | null
  fillColor?: string | null
  hAlign?: HAlign | null
  // always the cell's whole border set, null or {} clears it
  borders?: CellBorders | null
}

export type RowInput = {
  rowKey: string;
  columnKey: string;
  // left out means "keep the saved value" (a formatting-only save), null clears it
  value?: RowInputValue;
  format?: RowInputFormat;
};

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

export type SaveRowInputsRequest = {
  sheetId: string;
  inputs: RowInput[];
};

export type SaveRowInputsResponse = {
  saved: number;
};

// position is where among the custom columns it goes (0 = first),
// left out means after the last one
export type AddCustomColumnRequest = {
  sheetId: string;
  name: string;
  index?: number; // position among the custom columns, left out means the end
};

export type RenameCustomColumnRequest = {
  sheetId: string;
  name: string;
  columnKey: string;
};

export type DeleteCustomColumnRequest = {
  sheetId: string;
  columnKey: string;
};

export type CustomColumnsResponse = {
  customColumns: CustomColumn[];
};

// jql "" means the whole project, which is what a new sheet starts with
export type FromJiraConfig = {
  jql: string;
  editorMode?: EditorMode;
  customColumns?: CustomColumn[];
};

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

export type SetFromJiraFilterRequest = {
  sheetId: string;
  jql: string;
  editorMode: EditorMode;
  confirmed?: boolean;
};
export type SetFromJiraFilterResponse = { rowCount: number; changed: boolean };

// one tab in the footer, order is its position (0 = first)
export type SheetSummary = {
  id: string;
  name: string;
  type: SheetType;
  order: number;
};

// invoke("listSheets"), the project's tabs in order, [] if there are none
export type ListSheetsResponse = { sheets: SheetSummary[] };

// invoke("createSheet", payload), the new tab, named "Sheet N"
export type CreateSheetRequest =
  | { type: "blank"; config?: never }
  | { type: "import_csv"; config?: never }
  | { type: "sprint_capacity"; config: SprintCapacityConfig }
  | { type: "from_jira"; config?: never };

export type CreateSheetResponse = { sheet: SheetSummary };

// CSV parsing belongs to the caller. Explicit kinds keep CSV text starting with
// '=' literal unless the caller deliberately supplies a formula cell.
export type ImportCellInput = { rowIdx: number; colIdx: number } & CellFormat & (
  | { kind: "manual"; value: string; valueType?: CellValueType }
  | { kind: "formula"; value: string; valueType?: never }
  | { kind: "empty"; value: null; valueType?: never }
  | { kind?: undefined; value?: undefined; valueType?: never }
);

// One bounded invoke keeps the import contract simple. Callers reject larger
// files rather than silently truncating or creating partial sheets.
export const MAX_IMPORT_BYTES = 400 * 1024;

export type ImportCsvRequest = {
  fileName: string;
  cells: ImportCellInput[];
};

export type ImportCsvResponse =
  | { sheet: SheetSummary; importedCells: number }
  | {
      error: {
        code: "IMPORT_FAILED" | "IMPORT_CLEANUP_INCOMPLETE";
        message: string;
        sheetId?: string;
      };
    };

// Expected worksheet mutation failures are data, not parsed Forge error messages.
export type SheetMutationError = {
  error: {
    code: "INVALID_NAME" | "NAME_CONFLICT" | "NOT_FOUND" | "DELETE_INCOMPLETE";
    message: string;
  };
};
export type RenameSheetRequest = { sheetId: string; name: string };
export type RenameSheetResponse = { sheet: SheetSummary } | SheetMutationError;
export type DeleteSheetRequest = { sheetId: string };
export type DeleteSheetResponse = { deletedSheetId: string } | SheetMutationError;

// invoke("getSheet", payload)
export type GetSheetRequest = { sheetId: string };

// column index ("0" = A) to width in pixels, unlisted columns use the default
export type ColumnWidths = Record<string, number>;

export type GetSheetResponse = {
  sheet: SheetSummary;
  config?: SprintCapacityConfig | FromJiraConfig;
  columnWidths: ColumnWidths; // {} when none are saved
  cells: Cell[];
  rows?: (SprintCapacityRow | FromJiraRow)[];
  // the backend always sends these three
  lastSyncedAt?: string | null; // every jira part last refreshed ok
  jiraChangedAt?: string | null; // saved jira data last changed
  // this viewer's previous visit, read before markSheetSeen. null on a first
  // visit. show "updated since your last visit" when jiraChangedAt is later
  lastSeenAt?: string | null;
};

// invoke("markSheetSeen", payload), after the sheet is on screen
export type MarkSheetSeenRequest = { sheetId: string };
export type MarkSheetSeenResponse = { ok: true };

// invoke("getRealtimeToken"), then subscribeGlobal(channel, cb, { token }).
// expiresAt is in epoch seconds, ask again before it
export type RealtimeTokenResponse = {
  channel: string;
  token: string;
  expiresAt: number;
};

// what arrives on the channel after a save. ids only, refetch the sheet
export type SheetEvent = {
  type: "cell_changed" | "jira_changed";
  sheetId: string;
};

// invoke("saveCells", payload)
export type SaveCellsRequest = {
  sheetId: string;
  cells: CellInput[];
};

export type SaveCellResult =
  | { rowIdx: number; colIdx: number; ok: true }
  | { rowIdx: number; colIdx: number; ok: false; error: string };

export type SaveCellsResponse = {
  results: SaveCellResult[];
};

// invoke("deleteColumns", payload)
export type DeleteColumnsRequest = {
  sheetId: string;
  startCol: number; // 0-based, first column to delete
  count: number; // how many columns, at least 1
};

// the whole sheet after the delete. its own name, like every call here,
// so it can change later without touching getSheet
export type DeleteColumnsResponse = GetSheetResponse;

// invoke("saveSheetLayout", payload), only the changed columns, null resets one
export type SaveSheetLayoutRequest = {
  sheetId: string;
  columnWidths: Record<string, number | null>;
};

export type SaveSheetLayoutResponse = { columnWidths: ColumnWidths };

// invoke("deleteRows", payload)
export type DeleteRowsRequest = {
  sheetId: string;
  startRow: number; // 0-based, first row to delete
  count: number; // how many rows, at least 1
};

// the whole sheet after the delete, named like DeleteColumnsResponse
export type DeleteRowsResponse = GetSheetResponse;

// invoke("insertColumns", payload)
export type InsertColumnsRequest = {
  sheetId: string;
  startCol: number; // 0-based, where the new columns go
  count: number; // how many columns, at least 1
};

// the whole sheet after the insert, named like DeleteColumnsResponse
export type InsertColumnsResponse = GetSheetResponse;

// invoke("insertRows", payload)
export type InsertRowsRequest = {
  sheetId: string;
  startRow: number; // 0-based, where the new rows go
  count: number; // how many rows, at least 1
};

// the whole sheet after the insert, named like DeleteColumnsResponse
export type InsertRowsResponse = GetSheetResponse;

// ---- jira counts (src/resolvers/query.ts) ----

// invoke("runQuery", payload)
export type RunQueryRequest = {
  metric: Metric;
  jql: string;
};

// count is approximate, story point and time sums are exact
export type RunQueryResponse = {
  metric: Metric;
  value: number;
  approximate: boolean;
};

// ---- refresh (src/resolvers/refresh.ts) ----

// count is the cell's metric value, whichever metric it uses
export type RefreshResult =
  | { cell: string; ok: true; count: number }
  | { cell: string; ok: false; error: string };

// invoke("refreshSheet", payload), reruns that tab's jql cells
export type RefreshSheetRequest = { sheetId: string };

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

export type FilterOption = {
  // what goes in the JQL, e.g. a status name, an accountId or an issue key
  value: string;
  // what the user sees
  label: string;
  // statuses only: Jira's status category key (new, indeterminate, done)
  category?: string;
};

// invoke("getFilterOptions", payload)
export type GetFilterOptionsRequest = {
  field: FilterField;
  // search text, only used by the user and parent fields
  query?: string;
};

export type GetFilterOptionsResponse = {
  options: FilterOption[];
};

// ---- sprint options (src/resolvers/sprint.ts) ----
export type SprintOption = {
  id: number;
  name: string;
  state: "future" | "active" | "closed";
};

export type ListSprintsResponse = {
  sprints: SprintOption[];
  // sprints that already have a Sprint Capacity sheet in this project
  usedSprintIds: number[];
};
