import { migrationRunner } from "@forge/sql";

const CREATE_PROJECTS = `
CREATE TABLE IF NOT EXISTS projects (
  project_id          VARCHAR(64)   PRIMARY KEY,
  next_sheet_number   INT           NOT NULL DEFAULT 1,
  created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                    ON UPDATE CURRENT_TIMESTAMP
)`;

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

const CREATE_SHEET_USER_STATE = `
CREATE TABLE IF NOT EXISTS sheet_user_state (
  sheet_id            VARCHAR(36)   NOT NULL,
  account_id          VARCHAR(128)  NOT NULL,
  last_seen_at        TIMESTAMP     NULL,
  PRIMARY KEY (sheet_id, account_id)
)`;

// never rename or edit a step once deployed, add a new one instead
migrationRunner
  .enqueue("v001_create_projects", CREATE_PROJECTS)
  .enqueue("v002_create_sheets", CREATE_SHEETS)
  .enqueue("v003_create_cells", CREATE_CELLS)
  .enqueue("v004_create_jira_cell_state", CREATE_JIRA_CELL_STATE)
  .enqueue("v005_create_sheet_user_state", CREATE_SHEET_USER_STATE);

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
