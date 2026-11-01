import { Queue } from "@forge/events";

// the queue the trigger fills and the project-refresh consumer reads
const queue = new Queue({ key: "project-refresh" });

/**
 * Asks for a project to be refreshed a little later.
 * the delay gives jira's search time to catch up with the change.
 * the concurrency key means one refresh per project at a time,
 * so runs never overlap and the last one has seen every change
 *
 * @param projectId the project to refresh
 * @throws if forge can't take the event
 */
export const queueProjectRefresh = async (projectId: string): Promise<void> => {
  await queue.push({
    body: { projectId },
    delayInSeconds: 10,
    concurrency: { key: `project:${projectId}`, limit: 1 },
  });
};
