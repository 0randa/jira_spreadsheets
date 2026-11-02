// DEMO ONLY: a sample sprint for client demos while MSD has no Scrum board.
// To remove: delete this file and the two "DEMO ONLY" blocks that use it.
import type { SprintOption } from "../../shared/api";
import type { CapacityIssue } from "../services/sprint";

export const DEMO_ENABLED = true;
export const DEMO_SPRINT_ID = 9001;

export const demoSprints: SprintOption[] = [
  { id: DEMO_SPRINT_ID, name: "Sprint 12", state: "active" },
];

const hours = (n: number) => n * 3600;
const priya = { accountId: "demo-priya", name: "Priya Nair" };
const tom = { accountId: "demo-tom", name: "Tom Becker" };
const aisha = { accountId: "demo-aisha", name: "Aisha Khan" };

// Priya 32h, Tom 44h, Aisha 12h plus one unestimated issue (shows the warning).
// The unassigned issue is skipped by the real aggregation, like in Jira.
export const demoCapacityIssues: CapacityIssue[] = [
  { id: "demo-1", assignee: priya, originalEstimateSeconds: hours(8) },
  { id: "demo-2", assignee: priya, originalEstimateSeconds: hours(8) },
  { id: "demo-3", assignee: priya, originalEstimateSeconds: hours(8) },
  { id: "demo-4", assignee: priya, originalEstimateSeconds: hours(8) },
  { id: "demo-5", assignee: tom, originalEstimateSeconds: hours(12) },
  { id: "demo-6", assignee: tom, originalEstimateSeconds: hours(16) },
  { id: "demo-7", assignee: tom, originalEstimateSeconds: hours(16) },
  { id: "demo-8", assignee: aisha, originalEstimateSeconds: hours(6) },
  { id: "demo-9", assignee: aisha, originalEstimateSeconds: hours(6) },
  { id: "demo-10", assignee: aisha, originalEstimateSeconds: null },
  { id: "demo-11", assignee: null, originalEstimateSeconds: hours(4) },
];

// buildProjectScopedJql ends the sprint query with "(sprint = <id>)"
export const isDemoSprintJql = (jql: string): boolean =>
  DEMO_ENABLED && jql.endsWith(`(sprint = ${DEMO_SPRINT_ID})`);