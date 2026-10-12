// Fake data for C22 until BE1's saved cells and BE2's runQuery are ready.
// Swap these out at the Saturday integration.
import type { RefreshCell } from "../services/refresh";

export const MOCK_CELLS: RefreshCell[] = [
  { ref: "A1", jql: "status = Done" },
  { ref: "A2", jql: "assignee = currentUser()" },
];

const MOCK_COUNTS: Record<string, number> = {
  "status = Done": 7,
  "assignee = currentUser()": 3,
};

export const mockRunQuery = async (jql: string): Promise<number> => {
  if (!(jql in MOCK_COUNTS)) {
    throw new Error(`Error in the JQL Query: '${jql}'`);
  }
  return MOCK_COUNTS[jql];
};
