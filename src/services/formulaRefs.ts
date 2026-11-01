// a "quoted string", or an A1 ref with an optional :B2 end.
// a ref can't follow a letter, digit, $ or ! (so not Sheet2!A1 or 1E5)
// and can't come before ( or another letter/digit (so not LOG10()
const REFERENCE =
  /"(?:[^"]|"")*"|(?<![A-Za-z0-9_.!$])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])/g;

const toIndex = (letters: string): number =>
  [...letters.toUpperCase()].reduce(
    (index, letter) => index * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

const toLetters = (index: number, lower: boolean): string => {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return lower ? letters.toLowerCase() : letters;
};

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
  // the 0-based column or row a ref is on, a1 rows start at 1
  const lineOf = (col: string, row: string) =>
    axis === "col" ? toIndex(col) : Number(row) - 1;
  // writes a ref back with its column or row moved to index
  const write = (d1: string, col: string, d2: string, row: string, index: number) =>
    axis === "col"
      ? `${d1}${toLetters(index, col !== col.toUpperCase())}${d2}${row}`
      : `${d1}${col}${d2}${index + 1}`;

  return expr.replace(
    REFERENCE,
    (match, d1, c1, d2, r1, d3, c2, d4, r2) => {
      if (c1 === undefined) return match; // a quoted string

      if (c2 === undefined) {
        const index = shift(lineOf(c1, r1), null);
        if (index === null) return "#REF!";
        return write(d1, c1, d2, r1, index);
      }

      const first = shift(lineOf(c1, r1), start) as number;
      const last = shift(lineOf(c2, r2), start - 1) as number;
      if (last < first) return "#REF!";
      return `${write(d1, c1, d2, r1, first)}:${write(d3, c2, d4, r2, last)}`;
    },
  );
};
