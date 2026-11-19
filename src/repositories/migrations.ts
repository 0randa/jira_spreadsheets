import { migrationRunner } from "@forge/sql";

/** v1 table that counts each project's sheets. */
const CREATE_PROJECTS = `
CREATE TABLE IF NOT EXISTS projects (
  project_id          VARCHAR(64)   PRIMARY KEY,
  next_sheet_number   INT           NOT NULL DEFAULT 1,
  created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                    ON UPDATE CURRENT_TIMESTAMP
)`;

/** v1 table of sheets, with an index to list a project's in order. */
const CREATE_SHEETS = `
CREATE TABLE IF NOT EXISTS sheets (
  id                  VARCHAR(36)   PRIMARY KEY,
  project_id          VARCHAR(64)   NOT NULL,
  name                VARCHAR(255)  NOT NULL,
  sheet_order         INT           NOT NULL DEFAULT 0,
  created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                    ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sheets_project_order (project_id, sheet_order)
)`;

/** v1 table of cells, keyed by sheet, row and column. */
const CREATE_CELLS = `
CREATE TABLE IF NOT EXISTS cells (
  sheet_id            VARCHAR(36)   NOT NULL,
  row_idx             INT           NOT NULL,
  col_idx             INT           NOT NULL,
  kind                VARCHAR(16)   NOT NULL,
  value               TEXT          NULL,
  is_bold             BOOLEAN       NOT NULL DEFAULT FALSE,
  is_italic           BOOLEAN       NOT NULL DEFAULT FALSE,
  font_size           SMALLINT      NULL,
  font_color          VARCHAR(9)    NULL,
  version             INT           NOT NULL DEFAULT 0,
  updated_by          VARCHAR(128)  NULL,
  updated_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (sheet_id, row_idx, col_idx)
)`;

/** v1 table of each user's saved jql result for a cell. */
const CREATE_JIRA_CELL_STATE = `
CREATE TABLE IF NOT EXISTS jira_cell_state (
  sheet_id            VARCHAR(36)   NOT NULL,
  row_idx             INT           NOT NULL,
  col_idx             INT           NOT NULL,
  account_id          VARCHAR(128)  NOT NULL,
  query_hash          VARCHAR(64)   NOT NULL,
  value               TEXT          NULL,
  last_synced_at      TIMESTAMP     NULL,
  jira_changed_at     TIMESTAMP     NULL,
  PRIMARY KEY (sheet_id, row_idx, col_idx, account_id)
)`;

/** v1 table of when each user last saw a sheet. */
const CREATE_SHEET_USER_STATE = `
CREATE TABLE IF NOT EXISTS sheet_user_state (
  sheet_id            VARCHAR(36)   NOT NULL,
  account_id          VARCHAR(128)  NOT NULL,
  last_seen_at        TIMESTAMP     NULL,
  PRIMARY KEY (sheet_id, account_id)
)`;

/** v3 projects table, with millisecond timestamps. */
const V3_CREATE_PROJECTS = `
CREATE TABLE IF NOT EXISTS projects (
  project_id          VARCHAR(64)     NOT NULL PRIMARY KEY,
  next_sheet_number   INT             NOT NULL DEFAULT 1,
  created_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                      ON UPDATE CURRENT_TIMESTAMP(3)
)`;

/** v3 sheets table, adds sheet type, config and sync times. */
const V3_CREATE_SHEETS = `
CREATE TABLE IF NOT EXISTS sheets (
  id                  VARCHAR(36)     NOT NULL PRIMARY KEY,
  project_id          VARCHAR(64)     NOT NULL,
  name                VARCHAR(255)    NOT NULL,
  sheet_order         INT             NOT NULL DEFAULT 0,
  sheet_type          VARCHAR(24)     NOT NULL DEFAULT 'blank',
  config_json         TEXT            NULL,
  last_synced_at      TIMESTAMP(3)    NULL,
  jira_changed_at     TIMESTAMP(3)    NULL,
  created_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                      ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_sheets_project_order (project_id, sheet_order)
)`;

/** v3 cells table, adds value type, cached jql result and sync times. */
const V3_CREATE_CELLS = `
CREATE TABLE IF NOT EXISTS cells (
  sheet_id            VARCHAR(36)     NOT NULL,
  row_idx             INT             NOT NULL,
  col_idx             INT             NOT NULL,
  kind                VARCHAR(16)     NOT NULL DEFAULT 'manual',
  value               TEXT            NULL,
  value_type          VARCHAR(16)     NULL,
  cached_result       TEXT            NULL,
  jql_last_synced_at  TIMESTAMP(3)    NULL,
  jql_changed_at      TIMESTAMP(3)    NULL,
  is_bold             BOOLEAN         NOT NULL DEFAULT FALSE,
  is_italic           BOOLEAN         NOT NULL DEFAULT FALSE,
  font_size           SMALLINT        NULL,
  font_color          VARCHAR(9)      NULL,
  updated_by          VARCHAR(128)    NULL,
  updated_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                      ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (sheet_id, row_idx, col_idx)
)`;

/** v3 table of the Jira rows a From Jira or Sprint Capacity sheet shows. */
const V3_CREATE_JIRA_ROWS = `
CREATE TABLE IF NOT EXISTS jira_rows (
  sheet_id            VARCHAR(36)     NOT NULL,
  row_key             VARCHAR(192)    NOT NULL,
  row_order           INT             NOT NULL DEFAULT 0,
  jira_values_json    TEXT            NOT NULL,
  updated_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                      ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (sheet_id, row_key),
  INDEX idx_jira_rows_order (sheet_id, row_order)
)`;

/** v3 table of the cells users type into those Jira rows' custom columns. */
const V3_CREATE_JIRA_ROW_INPUTS = `
CREATE TABLE IF NOT EXISTS jira_row_inputs (
  sheet_id            VARCHAR(36)     NOT NULL,
  row_key             VARCHAR(192)    NOT NULL,
  column_key          VARCHAR(128)    NOT NULL,
  kind                VARCHAR(16)     NOT NULL DEFAULT 'manual',
  value               TEXT            NULL,
  value_type          VARCHAR(16)     NULL,
  is_bold             BOOLEAN         NOT NULL DEFAULT FALSE,
  is_italic           BOOLEAN         NOT NULL DEFAULT FALSE,
  font_size           SMALLINT        NULL,
  font_color          VARCHAR(9)      NULL,
  updated_by          VARCHAR(128)    NULL,
  updated_at          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                      ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (sheet_id, row_key, column_key)
)`;

/** v3 table of when each user last saw a sheet. */
const V3_CREATE_SHEET_USER_STATE = `
CREATE TABLE IF NOT EXISTS sheet_user_state (
  sheet_id            VARCHAR(36)     NOT NULL,
  account_id          VARCHAR(128)    NOT NULL,
  last_seen_at        TIMESTAMP(3)    NULL,
  PRIMARY KEY (sheet_id, account_id)
)`;

// never rename or edit a step once deployed, add a new one instead
// v001-v005 are the old v1 tables. the v3_000 steps drop them, so every env
// loses its v1 data once, then v3 makes the new tables fresh
// forge sql runs one statement per step, so one drop each
migrationRunner
  .enqueue("v001_create_projects", CREATE_PROJECTS)
  .enqueue("v002_create_sheets", CREATE_SHEETS)
  .enqueue("v003_create_cells", CREATE_CELLS)
  .enqueue("v004_create_jira_cell_state", CREATE_JIRA_CELL_STATE)
  .enqueue("v005_create_sheet_user_state", CREATE_SHEET_USER_STATE)
  .enqueue("v3_000a_drop_projects", "DROP TABLE IF EXISTS projects")
  .enqueue("v3_000b_drop_sheets", "DROP TABLE IF EXISTS sheets")
  .enqueue("v3_000c_drop_cells", "DROP TABLE IF EXISTS cells")
  .enqueue(
    "v3_000d_drop_jira_cell_state",
    "DROP TABLE IF EXISTS jira_cell_state",
  )
  .enqueue(
    "v3_000e_drop_sheet_user_state",
    "DROP TABLE IF EXISTS sheet_user_state",
  )
  .enqueue("v3_001_projects", V3_CREATE_PROJECTS)
  .enqueue("v3_002_sheets", V3_CREATE_SHEETS)
  .enqueue("v3_003_cells", V3_CREATE_CELLS)
  .enqueue("v3_004_jira_rows", V3_CREATE_JIRA_ROWS)
  .enqueue("v3_005_jira_row_inputs", V3_CREATE_JIRA_ROW_INPUTS)
  .enqueue("v3_006_sheet_user_state", V3_CREATE_SHEET_USER_STATE)
  // no two tabs in a project can share a name
  .enqueue(
    "v3_007_sheets_unique_name",
    `ALTER TABLE sheets
     ADD UNIQUE INDEX uq_sheets_project_name (project_id, name)`,
  )
  // Reject competing append positions instead of resolving ties by UUID.
  // Existing duplicate positions must be reviewed before this migration runs;
  // do not silently renumber worksheets or reset their data.
  .enqueue(
    "v3_008_sheets_unique_order",
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_sheets_project_order
     ON sheets (project_id, sheet_order)`,
  )
  // the new toolbar's styles, one column per step. old rows get the defaults
  .enqueue(
    "v3_009_cells_strikethrough",
    `ALTER TABLE cells
     ADD COLUMN is_strikethrough BOOLEAN NOT NULL DEFAULT FALSE`,
  )
  .enqueue(
    "v3_010_cells_fill_color",
    "ALTER TABLE cells ADD COLUMN fill_color VARCHAR(9) NULL",
  )
  .enqueue(
    "v3_011_cells_h_align",
    "ALTER TABLE cells ADD COLUMN h_align VARCHAR(8) NULL",
  )
  .enqueue(
    "v3_012_cells_font_family",
    "ALTER TABLE cells ADD COLUMN font_family VARCHAR(64) NULL",
  )
  // each cell's border sides as json text, null means no borders
  .enqueue(
    "v3_013_cells_borders",
    "ALTER TABLE cells ADD COLUMN borders VARCHAR(256) NULL",
  )
  // v3_015 on was reserved for the capacity backend (BE2) to avoid id clashes
  // between branches. v3_014 was never used and the gap is fine. Leases fence concurrent template writes; pending keeps
  // change notification correct when a multi-statement refresh needs a retry.
  .enqueue("v3_015_capacity_operations", `ALTER TABLE sheets
    ADD COLUMN capacity_token VARCHAR(36) NULL,
    ADD COLUMN capacity_expires_at TIMESTAMP(3) NULL,
    ADD COLUMN capacity_pending BOOLEAN NOT NULL DEFAULT FALSE`)

  .enqueue(
    "v3_016_row_inputs_strikethrough",
    "ALTER TABLE jira_row_inputs ADD COLUMN is_strikethrough BOOLEAN NOT NULL DEFAULT FALSE",
  )
  .enqueue(
    "v3_017_row_inputs_font_family",
    "ALTER TABLE jira_row_inputs ADD COLUMN font_family VARCHAR(64) NULL",
  )
  // the rest of the toolbar's styles for custom and Available Hours cells,
  // same column types as the cells table
  .enqueue(
    "v3_018_row_inputs_fill_color",
    "ALTER TABLE jira_row_inputs ADD COLUMN fill_color VARCHAR(9) NULL",
  )
  .enqueue(
    "v3_019_row_inputs_h_align",
    "ALTER TABLE jira_row_inputs ADD COLUMN h_align VARCHAR(8) NULL",
  )
  .enqueue(
    "v3_020_row_inputs_borders",
    "ALTER TABLE jira_row_inputs ADD COLUMN borders VARCHAR(256) NULL",
  );

/** The running or finished migration, so it only runs once per warm function. */
let migrated: Promise<string[]> | null = null;

/**
 * Creates the tables if they don't exist yet.
 * runs once per warm function, the runner skips steps it already ran
 * if it fails the next call tries again
 *
 * @returns nothing, resolves once the tables exist
 * @throws the forge sql error if a step fails
 */
export const ensureMigrated = async (): Promise<void> => {
  migrated ??= migrationRunner.run().catch((error: unknown) => {
    migrated = null;
    throw error;
  });
  await migrated;
};
