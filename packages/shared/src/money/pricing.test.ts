import { describe, expect, it } from "vitest";
import { priceCart, type PricingInput, type PricingLineInput } from "./pricing.js";

/**
 * Calcul des montants d'un panier (section 8.4 : tests automatisés des montants et remises).
 * Le même code sert à l'API et à la caisse hors ligne du mobile : ces cas fixent le résultat attendu des deux côtés.
 */

const line = (quantity: number, unitPrice: number, discount: Partial<Pick<PricingLineInput, "discountPct" | "discountAmount">> = {}): PricingLineInput => ({
  quantity,
  unitPrice,
  discountPct: discount.discountPct ?? null,
  discountAmount: discount.discountAmount ?? 0,
});

const cart = (lines: PricingLineInput[], extra: Partial<Omit<PricingInput, "lines">> = {}): PricingInput => ({
  lines,
  globalDiscountPct: null,
  globalDiscountAmount: 0,
  vatEnabled: false,
  vatRate: 0,
  ...extra,
});

/** Contrôles valables pour tout panier : montants entiers, nets = total, remises cohérentes. */
function expectConsistent(r: ReturnType<typeof priceCart>) {
  const all = [r.subtotal, r.lineDiscounts, r.globalDiscount, r.discountTotal, r.total, r.vatTotal, ...r.lines.flatMap((l) => [l.gross, l.lineDiscount, l.globalShare, l.net])];
  for (const v of all) {
    expect(Number.isSafeInteger(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
  }
  expect(r.lines.reduce((s, l) => s + l.net, 0)).toBe(r.total);
  expect(r.lines.reduce((s, l) => s + l.globalShare, 0)).toBe(r.globalDiscount);
  expect(r.discountTotal).toBe(r.lineDiscounts + r.globalDiscount);
  expect(r.total).toBe(r.subtotal - r.discountTotal);
}

describe("priceCart", () => {
  it("panier vide : tout à zéro", () => {
    const r = priceCart(cart([], { globalDiscountAmount: 5000 }));
    expect(r).toMatchObject({ subtotal: 0, globalDiscount: 0, total: 0, vatTotal: 0, discountPct: 0 });
    expect(r.lines).toEqual([]);
  });

  it("sans remise : brut = quantité × prix, total = somme des bruts", () => {
    const r = priceCart(cart([line(2, 2500), line(1, 12000), line(1, 150000)]));
    expect(r.lines.map((l) => l.gross)).toEqual([5000, 12000, 150000]);
    expect(r).toMatchObject({ subtotal: 167000, discountTotal: 0, total: 167000, discountPct: 0 });
    expectConsistent(r);
  });

  it("quantité décimale : brut arrondi au franc", () => {
    // 1,25 kg à 3 333 GNF = 4 166,25 → 4 166
    const r = priceCart(cart([line(1.25, 3333)]));
    expect(r.lines[0]!.gross).toBe(4166);
    expect(r.total).toBe(4166);
    expectConsistent(r);
  });

  it("remise de ligne en % : arrondie au franc", () => {
    const r = priceCart(cart([line(3, 3333, { discountPct: 10 })]));
    // 9 999 × 10 % = 999,9 → 1 000
    expect(r.lines[0]).toMatchObject({ gross: 9999, lineDiscount: 1000, net: 8999 });
    expectConsistent(r);
  });

  it("remise de ligne en montant : plafonnée au brut ; le % l'emporte sur le montant", () => {
    const capped = priceCart(cart([line(1, 2000, { discountAmount: 5000 }), line(1, 1000)]));
    expect(capped.lines[0]).toMatchObject({ lineDiscount: 2000, net: 0 });
    expect(capped.total).toBe(1000);
    expectConsistent(capped);

    const both = priceCart(cart([line(1, 10000, { discountPct: 20, discountAmount: 500 })]));
    expect(both.lines[0]!.lineDiscount).toBe(2000);
  });

  it("montant de remise négatif ignoré", () => {
    const r = priceCart(cart([line(1, 10000, { discountAmount: -500 })], { globalDiscountAmount: -1000 }));
    expect(r.total).toBe(10000);
    expectConsistent(r);
  });

  it("remise globale en % calculée après les remises de ligne", () => {
    const r = priceCart(cart([line(1, 10000, { discountAmount: 2000 }), line(1, 2000)], { globalDiscountPct: 10 }));
    // après lignes : 8 000 + 2 000 = 10 000 ; 10 % = 1 000
    expect(r).toMatchObject({ subtotal: 12000, lineDiscounts: 2000, globalDiscount: 1000, total: 9000 });
    expectConsistent(r);
  });

  it("remise globale en montant : plafonnée au reste à payer", () => {
    const r = priceCart(cart([line(1, 3000)], { globalDiscountAmount: 10000 }));
    expect(r).toMatchObject({ globalDiscount: 3000, total: 0, discountPct: 100 });
    expectConsistent(r);
  });

  it("remise globale répartie au prorata : la somme des nets vaut exactement le total", () => {
    // 1 000 à répartir sur 3 lignes égales : 333,33 chacune → 334 / 333 / 333 (plus fort reste, puis ordre des lignes)
    const r = priceCart(cart([line(1, 5000), line(1, 5000), line(1, 5000)], { globalDiscountAmount: 1000 }));
    expect(r.lines.map((l) => l.globalShare)).toEqual([334, 333, 333]);
    expect(r.lines.map((l) => l.net)).toEqual([4666, 4667, 4667]);
    expectConsistent(r);
  });

  it("répartition proportionnelle aux montants après remise de ligne ; ligne à 0 : aucune part", () => {
    const r = priceCart(cart([line(1, 30000), line(1, 10000), line(1, 5000, { discountPct: 100 })], { globalDiscountAmount: 4000 }));
    expect(r.lines.map((l) => l.globalShare)).toEqual([3000, 1000, 0]);
    expectConsistent(r);
  });

  it("répartition sur de nombreuses lignes aux montants irréguliers", () => {
    const lines = Array.from({ length: 17 }, (_, i) => line(1 + (i % 3), 997 + i * 131, i % 4 === 0 ? { discountPct: 7 } : {}));
    for (const globalDiscountAmount of [1, 13, 999, 12345]) {
      expectConsistent(priceCart(cart(lines, { globalDiscountAmount })));
    }
    expectConsistent(priceCart(cart(lines, { globalDiscountPct: 33.33 })));
  });

  it("TVA extraite d'un prix TTC, seulement si elle est activée", () => {
    const lines = [line(1, 118000)];
    expect(priceCart(cart(lines, { vatEnabled: true, vatRate: 18 }))).toMatchObject({ total: 118000, vatTotal: 18000, vatRate: 18 });
    expect(priceCart(cart(lines, { vatEnabled: false, vatRate: 18 }))).toMatchObject({ vatTotal: 0, vatRate: 0 });
    // Arrondi : 10 000 × 18 / 118 = 1 525,42 → 1 525
    expect(priceCart(cart([line(1, 10000)], { vatEnabled: true, vatRate: 18 })).vatTotal).toBe(1525);
  });

  it("pourcentage de remise total (plafond de remise), arrondi à 2 décimales", () => {
    const r = priceCart(cart([line(1, 30000)], { globalDiscountAmount: 1000 }));
    expect(r.discountPct).toBe(3.33);
    const mixed = priceCart(cart([line(1, 10000, { discountPct: 10 }), line(1, 10000)], { globalDiscountPct: 10 }));
    // lignes : 1 000 ; global : 10 % de 19 000 = 1 900 ; total des remises 2 900 / 20 000 = 14,5 %
    expect(mixed.discountPct).toBe(14.5);
  });
});
