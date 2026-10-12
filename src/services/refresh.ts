export type RefreshCell = { ref: string; jql?: string; value?: unknown };

export type RefreshResult =
  | { cell: string; ok: true; count: number }
  | { cell: string; ok: false; error: string };

/**
 * Reruns every Jira-backed cell and returns the new counts.
 *
 * @param cells all cells in the sheet
 * @param runQuery returns the count for a JQL query
 * @returns one result per Jira-backed cell, ok or with an error message
 */
export const refreshCells = async (
  cells: RefreshCell[],
  runQuery: (jql: string) => Promise<number>,
): Promise<{ results: RefreshResult[] }> => {
  // keep only the Jira-backed cells (the ones with a jql)
  const jiraCells = cells.filter(
    (cell): cell is RefreshCell & { jql: string } => Boolean(cell.jql),
  );

  // run every query at the same time with Promise.allSettled,
  // so one failing query doesn't stop the others
  const settled = await Promise.allSettled(
    jiraCells.map((cell) => runQuery(cell.jql)),
  );

  // turn each settled result into
  //   { cell, ok: true, count }  if it worked
  //   { cell, ok: false, error } if it failed
  // the error might not be an Error object, so handle plain strings too
  const results = settled.map((result, i): RefreshResult => {
    const cell = jiraCells[i].ref;

    if (result.status === "fulfilled") {
      return { cell, ok: true, count: result.value };
    }

    const error =
      result.reason instanceof Error
        ? result.reason.message
        : String(result.reason);
    return { cell, ok: false, error };
  });

  return { results };
};
