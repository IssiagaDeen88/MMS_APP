import { describe, expect, it } from "vitest";
import { formatDocumentNumber } from "../documents/numbering.js";
import { amountGnfSchema, phoneGnSchema } from "./common.js";
import { quantitySchema } from "./products.js";
import { addCartItemSchema, checkoutSchema, discountInputSchema } from "./sales.js";

/** Règles de saisie partagées par l'API et les formulaires (Web, mobile). */

const ID = "7d0b8f4e-3c1a-4e2b-9a5d-1f2e3d4c5b6a";
const ID2 = "0f9e8d7c-6b5a-4c3d-8e2f-1a2b3c4d5e6f";

describe("schémas de vente", () => {
  it("montant GNF : entier positif ou nul", () => {
    expect(amountGnfSchema.safeParse(5000).success).toBe(true);
    expect(amountGnfSchema.safeParse(0).success).toBe(true);
    expect(amountGnfSchema.safeParse(10.5).success).toBe(false);
    expect(amountGnfSchema.safeParse(-1).success).toBe(false);
  });

  it("quantité : 3 décimales au maximum, jamais négative", () => {
    const q = quantitySchema();
    expect(q.parse("1.25")).toBe(1.25);
    expect(q.safeParse(0.001).success).toBe(true);
    expect(q.safeParse(0.0001).success).toBe(false);
    expect(q.safeParse(-1).success).toBe(false);
  });

  it("remise : % entre 0 et 100, ou montant entier", () => {
    expect(discountInputSchema.safeParse({ type: "percent", value: 12.5 }).success).toBe(true);
    expect(discountInputSchema.safeParse({ type: "percent", value: 101 }).success).toBe(false);
    expect(discountInputSchema.safeParse({ type: "amount", value: 500.5 }).success).toBe(false);
    expect(discountInputSchema.safeParse({ type: "other", value: 1 }).success).toBe(false);
  });

  it("ligne de panier : un produit OU une prestation, quantité 1 par défaut", () => {
    expect(addCartItemSchema.parse({ productId: ID })).toEqual({ productId: ID, quantity: 1 });
    expect(addCartItemSchema.parse({ serviceId: ID, quantity: 3 })).toEqual({ serviceId: ID, quantity: 3 });
    expect(addCartItemSchema.safeParse({}).success).toBe(false);
    expect(addCartItemSchema.safeParse({ productId: ID, serviceId: ID2 }).success).toBe(false);
    expect(addCartItemSchema.safeParse({ productId: ID, quantity: 0 }).success).toBe(false);
  });

  it("encaissement : montants > 0, 10 paiements au maximum, total attendu obligatoire", () => {
    const pay = { paymentMethodId: ID, amount: 1000 };
    expect(checkoutSchema.parse({ expectedTotal: 0 }).payments).toEqual([]);
    expect(checkoutSchema.safeParse({ payments: [pay] }).success).toBe(false);
    expect(checkoutSchema.safeParse({ payments: [{ ...pay, amount: 0 }], expectedTotal: 1000 }).success).toBe(false);
    expect(checkoutSchema.safeParse({ payments: Array(11).fill(pay), expectedTotal: 11000 }).success).toBe(false);
    expect(checkoutSchema.safeParse({ payments: [{ ...pay, tendered: 5000 }], expectedTotal: 1000 }).success).toBe(true);
  });

  it("téléphone guinéen normalisé en +224XXXXXXXXX", () => {
    for (const input of ["622 12 34 56", "+224 622123456", "00224622123456", "622-12.34.56"]) expect(phoneGnSchema.parse(input)).toBe("+224622123456");
    for (const ko of ["62212345", "6221234567", "+33622123456", "abc"]) expect(phoneGnSchema.safeParse(ko).success).toBe(false);
  });

  it("numérotation des documents : préfixe, année, zéros", () => {
    expect(formatDocumentNumber({ prefix: "FAC", padding: 6, resetYearly: true }, 2026, 125)).toBe("FAC-2026-000125");
    expect(formatDocumentNumber({ prefix: "PRE", padding: 4, resetYearly: false }, 2026, 7)).toBe("PRE-0007");
    expect(formatDocumentNumber({ prefix: "AVO", padding: 3, resetYearly: true }, 2027, 12345)).toBe("AVO-2027-12345");
  });
});
