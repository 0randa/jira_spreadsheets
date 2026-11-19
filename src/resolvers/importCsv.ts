import type { Request } from "@forge/resolver";
import type { ImportCsvResponse } from "../../shared/api";
import * as sheets from "../repositories/sheets";
import * as cells from "../repositories/cells";
import { removeImportData } from "../repositories/importCsv";
import { ensureMigrated } from "../repositories/migrations";
import { importProjectCsv } from "../services/importCsv";
import { getProjectContext } from "../utils/context";

/**
 * Saves a frontend-parsed CSV as a new independent worksheet.
 *
 * @param req the request forge passes in
 * @returns the new sheet, or an IMPORT_* error if saving failed
 * @throws if the payload isn't a valid csv import
 */
export const importCsv = async (req: Request): Promise<ImportCsvResponse> => {
  const { projectId, accountId } = getProjectContext(req);
  await ensureMigrated();

  return importProjectCsv(projectId, accountId, req.payload, {
    ...sheets,
    ...cells,
    removeImportData,
  });
};
