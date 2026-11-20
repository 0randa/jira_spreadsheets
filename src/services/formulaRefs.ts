/**
 * Matches a "quoted string", or an A1 ref with an optional :B2 end.
 * a ref can't follow a letter, digit, $ or ! (so not Sheet2!A1 or 1E5)
 * and can't come before ( or another letter/digit (so not LOG10()
 */
const REFERENCE =
  /"(?:[^"]|"")*"|(?<![A-Za-z0-9_.!$])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])/g;

/**
 * Turns column letters into a 0-based column index.
 *
 * @param letters the column letters, e.g. "A" or "AB"
 * @returns the index, "A" is 0 and "AA" is 26
 */
const toIndex = (letters: string): number =>
  [...letters.toUpperCase()].reduce(
    (index, letter) => index * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

/**
 * Turns a 0-based column index into column letters.
 *
 * @param index the column index, 0 is "A"
 * @param lower true to give lowercase letters
 * @returns the letters, e.g. "A" or "AB"
 */
const toLetters = (index: number, lower: boolean): string => {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return lower ? letters.toLowerCase() : letters;
};

/**
 * Finds the column or row a reference is on.
 *
 * @param axis "col" for its column, "row" for its row
 * @param col the reference's letters, e.g. "B"
 * @param row the reference's row number, e.g. "3"
 * @returns the 0-based column or row, a1 rows start at 1
 */
const lineOf = (axis: "col" | "row", col: string, row: string): number =>
  axis === "col" ? toIndex(col) : Number(row) - 1;

/**
 * Writes a reference back with its column or row moved.
 * keeps its $ markers and lower case letters
 *
 * @param axis "col" to move its column, "row" to move its row
 * @param d1 the $ before the letters, or ""
 * @param col the reference's letters
 * @param d2 the $ before the row, or ""
 * @param row the reference's row number
 * @param index the 0-based column or row it moves to
 * @returns the reference text, e.g. "$C4"
 */
const write = (
  axis: "col" | "row",
  d1: string,
  col: string,
  d2: string,
  row: string,
  index: number,
): string =>
  axis === "col"
    ? `${d1}${toLetters(index, col !== col.toUpperCase())}${d2}${row}`
    : `${d1}${col}${d2}${index + 1}`;

/**
 * Fixes a formula's cell references after some columns or rows are deleted.
 * refs after the deleted lines move back, refs into them become #REF!
 * and a range across them shrinks, like sheets and excel do
 *
 * @param expr the saved formula, e.g. "=SUM(B1:E1)"
 * @param axis "col" for deleted columns, "row" for deleted rows
 * @param start the first deleted column or row, 0-based
 * @param count how many were deleted
 * @returns the formula with its refs moved, unchanged if none needed it
 */
export const shiftFormulaRefs = (
  expr: string,
  axis: "col" | "row",
  start: number,
  count: number,
): string => {
  const end = start + count;
  // where a line ends up, inside means it was deleted
  const shift = (index: number, inside: number | null) =>
    index < start ? index : index >= end ? index - count : inside;

  return expr.replace(
    REFERENCE,
    (match, d1, c1, d2, r1, d3, c2, d4, r2) => {
      if (c1 === undefined) return match; // a quoted string

      if (c2 === undefined) {
        const index = shift(lineOf(axis, c1, r1), null);
        if (index === null) return "#REF!";
        return write(axis, d1, c1, d2, r1, index);
      }

      const first = shift(lineOf(axis, c1, r1), start) as number;
      const last = shift(lineOf(axis, c2, r2), start - 1) as number;
      if (last < first) return "#REF!";
      return `${write(axis, d1, c1, d2, r1, first)}:${write(axis, d3, c2, d4, r2, last)}`;
    },
  );
};

/**
 * Fixes a formula's cell references after some columns or rows are inserted.
 * refs at or after the insert point move forward, so a range the insert
 * falls inside grows, like sheets and excel do.
 * the grid doesn't grow: a ref pushed off the end becomes #REF!,
 * and a range end pushed off stops at the last line
 *
 * @param expr the saved formula, e.g. "=SUM(A1:A5)"
 * @param axis "col" for inserted columns, "row" for inserted rows
 * @param start where the new lines go, 0-based
 * @param count how many were inserted
 * @param size how many columns or rows the grid has
 * @returns the formula with its refs moved, unchanged if none needed it
 */
export const insertFormulaRefs = (
  expr: string,
  axis: "col" | "row",
  start: number,
  count: number,
  size: number,
): string => {
  // where a line ends up, maybe past the end of the grid
  const shift = (index: number) => (index < start ? index : index + count);

  return expr.replace(
    REFERENCE,
    (match, d1, c1, d2, r1, d3, c2, d4, r2) => {
      if (c1 === undefined) return match; // a quoted string

      const first = shift(lineOf(axis, c1, r1));
      if (first >= size) return "#REF!";
      if (c2 === undefined) return write(axis, d1, c1, d2, r1, first);

      const last = Math.min(shift(lineOf(axis, c2, r2)), size - 1);
      return `${write(axis, d1, c1, d2, r1, first)}:${write(axis, d3, c2, d4, r2, last)}`;
    },
  );
};
