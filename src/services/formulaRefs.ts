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
 * Fixes a formula's cell references after some columns are deleted.
 * refs right of the deleted columns move left, refs into them become #REF!
 * and a range across them shrinks, like sheets and excel do
 *
 * @param expr the saved formula, e.g. "=SUM(B1:E1)"
 * @param startCol the first deleted column, 0-based
 * @param count how many columns were deleted
 * @returns the formula with its refs moved, unchanged if none needed it
 */
export const shiftFormulaColumns = (
  expr: string,
  startCol: number,
  count: number,
): string => {
  const endCol = startCol + count;
  // where a column ends up, inside means it was deleted
  const shift = (col: number, inside: number | null) =>
    col < startCol ? col : col >= endCol ? col - count : inside;

  return expr.replace(
    REFERENCE,
    (match, d1, c1, d2, r1, d3, c2, d4, r2) => {
      if (c1 === undefined) return match; // a quoted string

      if (c2 === undefined) {
        const col = shift(toIndex(c1), null);
        if (col === null) return "#REF!";
        return `${d1}${toLetters(col, c1 !== c1.toUpperCase())}${d2}${r1}`;
      }

      const start = shift(toIndex(c1), startCol) as number;
      const end = shift(toIndex(c2), startCol - 1) as number;
      if (end < start) return "#REF!";
      return `${d1}${toLetters(start, c1 !== c1.toUpperCase())}${d2}${r1}:` +
        `${d3}${toLetters(end, c2 !== c2.toUpperCase())}${d4}${r2}`;
    },
  );
};
