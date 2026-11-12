import { test, assert } from "vitest";

import { insertFormulaRefs, shiftFormulaRefs } from "../../src/services/formulaRefs";

// delete column C (index 2) unless a test says otherwise
const deleteC = (expr: string) => shiftFormulaRefs(expr, "col", 2, 1);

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
  assert.equal(shiftFormulaRefs("=SUM(C1:D3)", "col", 2, 2), "=SUM(#REF!)");
});

test("a range right of the deleted columns moves as a whole", () => {
  assert.equal(shiftFormulaRefs("=SUM(F2:H5)", "col", 1, 3), "=SUM(C2:E5)");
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

// delete row 3 (index 2) unless a test says otherwise
const deleteRow3 = (expr: string) => shiftFormulaRefs(expr, "row", 2, 1);

test("leaves references above the deleted rows alone", () => {
  assert.equal(deleteRow3("=A2+B1"), "=A2+B1");
});

test("moves references below the deleted rows up", () => {
  assert.equal(deleteRow3("=A5*2"), "=A4*2");
});

test("a reference to a deleted row becomes #REF!", () => {
  assert.equal(deleteRow3("=A3+1"), "=#REF!+1");
});

test("a range across the deleted row shrinks", () => {
  assert.equal(deleteRow3("=SUM(A1:A5)"), "=SUM(A1:A4)");
});

test("a range inside the deleted rows becomes #REF!", () => {
  assert.equal(deleteRow3("=SUM(A3:B3)"), "=SUM(#REF!)");
});

test("deleting rows keeps $ markers and leaves columns alone", () => {
  assert.equal(deleteRow3("=$E$5+e4"), "=$E$4+e3");
});

test("deleting several rows moves references by that many", () => {
  assert.equal(shiftFormulaRefs("=A10", "row", 0, 3), "=A7");
});

test("inserting rows moves later refs down and grows ranges across the insert", () => {
  // 2 rows inserted above row 3
  const insertAbove3 = (expr: string) => insertFormulaRefs(expr, "row", 2, 2, 200);

  assert.equal(insertAbove3("=A2+A3+$B$5"), "=A2+A5+$B$7");
  assert.equal(insertAbove3("=SUM(A1:A5)"), "=SUM(A1:A7)");
  assert.equal(insertAbove3("=SUM(A3:A4)"), "=SUM(A5:A6)");
  assert.equal(insertAbove3('=A199&"A3"'), '=#REF!&"A3"');
  assert.equal(insertAbove3("=SUM(A1:A200)"), "=SUM(A1:A200)");
});

test("inserting columns moves later refs right and keeps $ and case", () => {
  // 1 column inserted left of C
  const insertAtC = (expr: string) => insertFormulaRefs(expr, "col", 2, 1, 26);

  assert.equal(insertAtC("=B1+c1+$D$2"), "=B1+d1+$E$2");
  assert.equal(insertAtC("=SUM(B1:E1)"), "=SUM(B1:F1)");
  assert.equal(insertAtC("=Z1+SUM(Y1:Z1)"), "=#REF!+SUM(Z1:Z1)");
});
