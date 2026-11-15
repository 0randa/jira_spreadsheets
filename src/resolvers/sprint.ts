import type { Request } from "@forge/resolver";
import type { ListSprintsResponse } from "../../shared/api";
import {
  listProjectBoards,
  listBoardSprints,
} from "../clients/jira";
import { ensureMigrated } from "../repositories/migrations";
import { listSheets } from "../repositories/sheets";
import { findUsedSprintIds, listProjectSprints } from "../services/sprint";
import { getProjectContext } from "../utils/context";

/**
 * Lists the sprints a capacity sheet can be made from.
 * frontend calls: invoke("listSprints")
 * the project comes from Forge context, never the payload
 *
 * @param req the request forge passes in
 * @returns { sprints: [{ id, name, state }], usedSprintIds } the ids are
 * sprints that already have a capacity sheet, so the picker can disable them
 * @throws if there's no project or Jira fails
 */
export const listSprints = async (
  req: Request,
): Promise<ListSprintsResponse> => {
  const { projectId } = getProjectContext(req);

  const sprints = await listProjectSprints(projectId, {
    listProjectBoards,
    listBoardSprints,
  });

  await ensureMigrated();
  const usedSprintIds = findUsedSprintIds(await listSheets(projectId));

  return { sprints, usedSprintIds };
};
