import type { Request } from "@forge/resolver";
import { getProjectContext } from "../utils/context";
import { countIssues } from "../services/jira";

/**
 * Checks that the frontend can reach the backend.
 * frontend calls: invoke("ping")
 *
 * @returns { ok: true }
 */
export const ping = () => ({ ok: true });

/**
 * Gets the current project and user for the frontend.
 * frontend calls: invoke("getContext")
 *
 * @param req the request forge passes in
 * @returns { projectId, projectKey, accountId }
 */
export const getContext = (req: Request) => getProjectContext(req);

/**
 * Checks that the backend can query Jira for the current project only.
 * uses the project id from forge's context so theres nothing to quote or escape
 * frontend calls: invoke("countProjectIssues")
 *
 * @param req the request forge passes in
 * @returns { count } the number of issues in the current project
 */
export const countProjectIssues = async (req: Request) => {
  const { projectId } = getProjectContext(req);
  return { count: await countIssues(`project = ${projectId}`) };
};
