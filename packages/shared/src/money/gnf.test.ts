import { describe, expect, it } from "vitest";
import { assertAmount, formatGnf, isValidAmount, parseGnf, percentOf, sumAmounts } from "./gnf.js";

/** Montants en francs guinéens : entiers, jamais de décimales (section 5). */

const NBSP = " ";

describe("montants GNF", () => {
  it("isValidAmount / assertAmount : entier positif ou nul seulement", () => {
    for (const ok of [0, 1, 1_022_000, Number.MAX_SAFE_INTEGER]) expect(isValidAmount(ok)).toBe(true);
    for (const ko of [-1, 0.5, Number.NaN, Infinity, "100", null, Number.MAX_SAFE_INTEGER + 1]) expect(isValidAmount(ko)).toBe(false);
    expect(() => assertAmount(12.5, "prix")).toThrow(/prix/);
  });

  it("formatGnf : séparateur de milliers insécable, signe, devise facultative", () => {
    expect(formatGnf(0)).toBe(`0${NBSP}GNF`);
    expect(formatGnf(1_022_000)).toBe(`1${NBSP}022${NBSP}000${NBSP}GNF`);
    expect(formatGnf(-5000)).toBe(`-5${NBSP}000${NBSP}GNF`);
    expect(formatGnf(999, { withCurrency: false })).toBe("999");
    expect(() => formatGnf(10.5)).toThrow(RangeError);
  });

  it("parseGnf : saisies courantes acceptées, décimales et texte refusés", () => {
    expect(parseGnf("1022000")).toBe(1_022_000);
    expect(parseGnf("1 022 000")).toBe(1_022_000);
    expect(parseGnf("1.022.000 GNF")).toBe(1_022_000);
    expect(parseGnf(" 1,022,000 gnf ")).toBe(1_022_000);
    expect(parseGnf(`5${NBSP}000`)).toBe(5000);
    for (const ko of ["", "1022,50", "12 34", "-500", "abc", "10.5"]) expect(parseGnf(ko)).toBeNull();
  });

  it("sumAmounts : additionne en refusant un montant invalide", () => {
    expect(sumAmounts([])).toBe(0);
    expect(sumAmounts([1000, 2500, 0])).toBe(3500);
    expect(() => sumAmounts([1000, -1])).toThrow(RangeError);
    expect(() => sumAmounts([Number.MAX_SAFE_INTEGER, 1])).toThrow(/total/);
  });

  it("percentOf : arrondi au franc, pourcentage entre 0 et 100", () => {
    expect(percentOf(150000, 10)).toBe(15000);
    expect(percentOf(9999, 10)).toBe(1000);
    expect(percentOf(1000, 0)).toBe(0);
    expect(percentOf(1000, 100)).toBe(1000);
    expect(() => percentOf(1000, 101)).toThrow(RangeError);
    expect(() => percentOf(1000, -1)).toThrow(RangeError);
  });
});
