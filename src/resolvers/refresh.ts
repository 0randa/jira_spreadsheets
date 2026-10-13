import type { Request } from "@forge/resolver";
import type { RefreshSheetResponse } from "../../shared/api";
import { getProjectContext } from "../utils/context";
import { refreshCells } from "../services/refresh";
import { MOCK_CELLS, mockRunQuery } from "../mocks/refresh";

// Frontend calls: invoke('refreshSheet')
export const refreshSheet = async (
  req: Request,
): Promise<RefreshSheetResponse> => {
  // throws if there's no project. At integration, the project is passed to
  // BE1's getSheet and BE2's runQuery.
  getProjectContext(req);

  // TODO (integration): swap MOCK_CELLS for BE1's getSheet
  const cells = MOCK_CELLS;

  // TODO (integration): swap mockRunQuery for BE2's runQuery
  return refreshCells(cells, mockRunQuery);
};
