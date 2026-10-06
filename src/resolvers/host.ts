import type { Request } from "@forge/resolver";
import { getProjectContext } from "../utils/context";
import { countIssues } from "../services/jira";

// Checks that the frontend can reach the backend.
export const ping = () => ({ ok: true });

export const getContext = (req: Request) => getProjectContext(req);

// Checks that the backend can query Jira for the current project only.
// Uses the project id from Forge's context, so there's nothing to quote or escape.
export const countProjectIssues = async (req: Request) => {
  const { projectId } = getProjectContext(req);
  return { count: await countIssues(`project = ${projectId}`) };
};
