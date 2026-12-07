import { priceCart, type DiscountInput, type PricingResult } from "@micka/shared";
import { useCallback, useEffect, useState } from "react";
import { deleteKv, getKv, setKv } from "@/lib/local-db";
import type { LocalPricing, LocalProduct } from "./local-copy";

/**
 * Panier hors ligne, gardé sur le téléphone (il survit à une fermeture de l'application).
 * Les totaux sont calculés avec le même code que le serveur (priceCart, @micka/shared) :
 * le total affiché est celui que le serveur recalculera à l'envoi.
 */

export interface LocalCartLine {
  productId: string;
  name: string;
  reference: string;
  unit: LocalProduct["unit"];
  trackStock: boolean;
  /** Prix affiché au vendeur (prix de la copie locale). */
  unitPrice: number;
  quantity: number;
  discount: DiscountInput | null;
}

export interface LocalCart {
  customer: { id: string; name: string; phone: string | null } | null;
  lines: LocalCartLine[];
  discount: DiscountInput | null;
}

const EMPTY: LocalCart = { customer: null, lines: [], discount: null };
const key = (userId: string) => `cart.offline.${userId}`;

/** Panier hors ligne de l'utilisateur, enregistré à chaque modification. */
export function useLocalCart(userId: string | null) {
  const [cart, setCart] = useState<LocalCart>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setCart(EMPTY);
    if (!userId) return;
    void getKv<LocalCart>(key(userId))
      .then((saved) => saved && setCart(saved))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [userId]);

  const update = useCallback(
    (fn: (c: LocalCart) => LocalCart) => {
      setCart((current) => {
        const next = fn(current);
        if (userId) void (next.lines.length === 0 && !next.customer ? deleteKv(key(userId)) : setKv(key(userId), next)).catch(() => undefined);
        return next;
      });
    },
    [userId],
  );

  return {
    cart,
    loaded,
    /** Ajoute l'article (ou une unité de plus s'il est déjà dans le panier). */
    add: (p: LocalProduct) =>
      update((c) =>
        c.lines.some((l) => l.productId === p.id)
          ? { ...c, lines: c.lines.map((l) => (l.productId === p.id ? { ...l, quantity: l.quantity + 1 } : l)) }
          : { ...c, lines: [...c.lines, { productId: p.id, name: p.name, reference: p.reference, unit: p.unit, trackStock: p.trackStock, unitPrice: p.salePrice, quantity: 1, discount: null }] },
      ),
    setQuantity: (productId: string, quantity: number) => update((c) => ({ ...c, lines: c.lines.map((l) => (l.productId === productId ? { ...l, quantity } : l)) })),
    setLineDiscount: (productId: string, discount: DiscountInput | null) => update((c) => ({ ...c, lines: c.lines.map((l) => (l.productId === productId ? { ...l, discount } : l)) })),
    remove: (productId: string) => update((c) => ({ ...c, lines: c.lines.filter((l) => l.productId !== productId) })),
    setCustomer: (customer: LocalCart["customer"]) => update((c) => ({ ...c, customer })),
    setDiscount: (discount: DiscountInput | null) => update((c) => ({ ...c, discount })),
    clear: () => update(() => EMPTY),
  };
}

/** Totaux du panier, avec les règles de l'entreprise de la copie locale (TVA). */
export function priceLocalCart(cart: LocalCart, pricing: LocalPricing): PricingResult {
  const columns = (d: DiscountInput | null) => ({ pct: d?.type === "percent" ? d.value : null, amount: d?.type === "amount" ? d.value : 0 });
  const global = columns(cart.discount);
  return priceCart({
    lines: cart.lines.map((l) => {
      const d = columns(l.discount);
      return { quantity: l.quantity, unitPrice: l.unitPrice, discountPct: d.pct, discountAmount: d.amount };
    }),
    globalDiscountPct: global.pct,
    globalDiscountAmount: global.amount,
    vatEnabled: pricing.vatEnabled,
    vatRate: pricing.vatRate,
  });
}
