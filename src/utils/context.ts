import type { Request } from "@forge/resolver";

export type ProjectContext = {
  projectId: string;
  projectKey: string;
  accountId: string | null;
};

/**
 * Gets the project and user from Forge's context instead of the payload.
 * the frontend can put anything in the payload, but it can't change the context
 * use this in any resolver that needs the current project
 *
 * @param req the request forge passes in
 * @returns { projectId, projectKey, accountId }
 * @throws if there's no project, e.g. called from outside the project page
 */
export const getProjectContext = (req: Request): ProjectContext => {
  const project = req.context?.extension?.project;

  if (!project?.id || !project?.key) {
    throw new Error(
      "No Jira project in context. Resolvers must be called from the project page.",
    );
  }

  return {
    projectId: String(project.id),
    projectKey: project.key,
    accountId: req.context.accountId ?? null,
  };
};
