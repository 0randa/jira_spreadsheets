import { Queue } from "@forge/events";

/** The queue the trigger fills and the project-refresh consumer reads. */
const queue = new Queue({ key: "project-refresh" });

/** Seconds to wait so jira's search can catch up with the change. */
const DELAY_SECONDS = 10;

/**
 * Asks for a project to be refreshed a little later.
 * the concurrency key means one refresh per project at a time,
 * so runs never overlap and the last one has seen every change.
 * coveredFrom is when this run would start: a sheet refreshed after that
 * has already seen the change, so a burst of events costs one real refresh
 *
 * @param projectId the project to refresh
 * @throws if forge can't take the event
 */
export const queueProjectRefresh = async (projectId: string): Promise<void> => {
  const coveredFrom = new Date(Date.now() + DELAY_SECONDS * 1000);
  await queue.push({
    body: { projectId, coveredFrom: coveredFrom.toISOString() },
    delayInSeconds: DELAY_SECONDS,
    concurrency: { key: `project:${projectId}`, limit: 1 },
  });
};
