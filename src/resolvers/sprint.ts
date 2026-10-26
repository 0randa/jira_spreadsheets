import type { Request } from "@forge/resolver";
import type { ListSprintsResponse } from "../../shared/api";
import {
  listProjectBoards,
  listBoardSprints,
} from "../clients/jira";
import { listProjectSprints } from "../services/sprint";
import { getProjectContext } from "../utils/context";

/** Lists selectable sprints for the project supplied by Forge context. */
export const listSprints = async (
  req: Request,
): Promise<ListSprintsResponse> => {
  const { projectId } = getProjectContext(req);

  const sprints = await listProjectSprints(projectId, {
    listProjectBoards,
    listBoardSprints,
  });

  return { sprints };
};