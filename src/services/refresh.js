/**
 * Reruns every Jira-backed cell and returns the new counts.
 *
 * @param {Array<{ ref: string, jql?: string, value?: unknown }>} cells all cells in the sheet
 * @param {(jql: string) => Promise<number>} runQuery returns the count for a JQL query
 * @returns {Promise<{ results: Array<
 *   { cell: string, ok: true, count: number } |
 *   { cell: string, ok: false, error: string }
 * > }>}
 */
export const refreshCells = async (cells, runQuery) => {
  // keep only the Jira-backed cells (the ones with a jql)
  const jiraCells = cells.filter((cell) => cell.jql);

  // run every query at the same time with Promise.allSettled,
  // so one failing query doesn't stop the others
  const settled = await Promise.allSettled(
    jiraCells.map((cell) => runQuery(cell.jql)),
  );

  // turn each settled result into
  //   { cell, ok: true, count }  if it worked
  //   { cell, ok: false, error } if it failed
  // the error might not be an Error object, so handle plain strings too
  const results = settled.map((result, i) => {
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
