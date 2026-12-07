import { priceCart } from "@micka/shared";
import { describe, expect, it, vi } from "vitest";
import type { LocalCart, LocalCartLine } from "./local-cart";

/** Panier hors ligne : même total que le serveur (les remises du panier sont traduites pour priceCart). */

vi.mock("@/lib/local-db", () => ({ getKv: vi.fn(), setKv: vi.fn(), deleteKv: vi.fn() }));
const { priceLocalCart } = await import("./local-cart");

const line = (unitPrice: number, quantity: number, discount: LocalCartLine["discount"] = null): LocalCartLine => ({
  productId: `p-${unitPrice}`,
  name: "Article",
  reference: "",
  unit: null,
  trackStock: true,
  unitPrice,
  quantity,
  discount,
});

const pricing = { vatEnabled: true, vatRate: 18, maxDiscountPct: 10, allowNegativeStock: false, canOverrideDiscount: false, canOverridePrice: false };

describe("priceLocalCart", () => {
  it("remises en % et en montant, sur les lignes et le total : même résultat que le calcul du serveur", () => {
    const cart: LocalCart = {
      customer: null,
      lines: [line(2500, 2, { type: "percent", value: 10 }), line(12000, 1, { type: "amount", value: 1000 }), line(500, 3)],
      discount: { type: "amount", value: 700 },
    };
    const r = priceLocalCart(cart, pricing);
    expect(r).toEqual(
      priceCart({
        lines: [
          { quantity: 2, unitPrice: 2500, discountPct: 10, discountAmount: 0 },
          { quantity: 1, unitPrice: 12000, discountPct: null, discountAmount: 1000 },
          { quantity: 3, unitPrice: 500, discountPct: null, discountAmount: 0 },
        ],
        globalDiscountPct: null,
        globalDiscountAmount: 700,
        vatEnabled: true,
        vatRate: 18,
      }),
    );
    // 4 500 + 11 000 + 1 500 − 700
    expect(r.total).toBe(16300);
    expect(r.lines.reduce((s, l) => s + l.net, 0)).toBe(r.total);
  });

  it("remise globale en % ; TVA désactivée", () => {
    const r = priceLocalCart({ customer: null, lines: [line(10000, 1)], discount: { type: "percent", value: 5 } }, { ...pricing, vatEnabled: false });
    expect(r).toMatchObject({ globalDiscount: 500, total: 9500, vatTotal: 0 });
  });

  it("panier vide", () => {
    expect(priceLocalCart({ customer: null, lines: [], discount: null }, pricing).total).toBe(0);
  });
});
