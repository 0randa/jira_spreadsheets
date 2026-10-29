import { test, assert } from "vitest";

import { shiftFormulaColumns } from "../../src/services/formulaRefs";

// delete column C (index 2) unless a test says otherwise
const deleteC = (expr: string) => shiftFormulaColumns(expr, 2, 1);

test("leaves references left of the deleted columns alone", () => {
  assert.equal(deleteC("=B1+A2"), "=B1+A2");
});

test("moves references right of the deleted columns left", () => {
  assert.equal(deleteC("=E1*2"), "=D1*2");
});

test("a reference to a deleted column becomes #REF!", () => {
  assert.equal(deleteC("=C1+1"), "=#REF!+1");
});

test("a range across the deleted column shrinks", () => {
  assert.equal(deleteC("=SUM(B1:E1)"), "=SUM(B1:D1)");
});

test("a range starting in the deleted column starts at the next one", () => {
  assert.equal(deleteC("=SUM(C1:E1)"), "=SUM(C1:D1)");
});

test("a range ending in the deleted column ends before it", () => {
  assert.equal(deleteC("=SUM(A1:C1)"), "=SUM(A1:B1)");
});

test("a range inside the deleted columns becomes #REF!", () => {
  assert.equal(shiftFormulaColumns("=SUM(C1:D3)", 2, 2), "=SUM(#REF!)");
});

test("a range right of the deleted columns moves as a whole", () => {
  assert.equal(shiftFormulaColumns("=SUM(F2:H5)", 1, 3), "=SUM(C2:E5)");
});

test("keeps $ markers and lower case", () => {
  assert.equal(deleteC("=$E$1+e2+$D3"), "=$D$1+d2+$C3");
});

test("doesn't touch text inside quotes", () => {
  assert.equal(deleteC('=IF(E1>0,"E1 ok","D4")'), '=IF(D1>0,"E1 ok","D4")');
});

test("doesn't treat function names as references", () => {
  assert.equal(deleteC("=LOG10(E1)"), "=LOG10(D1)");
});

test("doesn't touch references to another sheet", () => {
  assert.equal(deleteC("=Sheet2!E1+E1"), "=Sheet2!E1+D1");
});

test("leaves a formula with no references unchanged", () => {
  assert.equal(deleteC("=1+2"), "=1+2");
});
