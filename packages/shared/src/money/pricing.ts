/**
 * Partagé par l'API et le mobile (caisse hors ligne) : le téléphone calcule exactement le même total que le serveur.
 *
 * Calcul des montants d'un panier / d'une vente (GNF entiers) : l'utilisateur ne saisit jamais un total.
 *
 *   ligne : brut = quantité × prix unitaire ; remise de ligne (en % ou en montant, plafonnée au brut)
 *   total : sous-total des bruts − remises de ligne − remise globale (en % ou en montant)
 *   TVA   : prix TTC ; la TVA est extraite du total : total × taux / (100 + taux)
 *
 * La remise globale est répartie sur les lignes au prorata (méthode du plus fort reste) : la somme des
 * montants nets des lignes est exactement le total, ce qui servira aux retours partiels.
 */

export interface PricingLineInput {
  quantity: number;
  unitPrice: number;
  /** Remise de ligne : pourcentage (prioritaire) ou montant. */
  discountPct: number | null;
  discountAmount: number;
}

export interface PricingInput {
  lines: PricingLineInput[];
  globalDiscountPct: number | null;
  globalDiscountAmount: number;
  vatEnabled: boolean;
  vatRate: number;
}

export interface PricedLine {
  gross: number;
  /** Remise de la ligne seule. */
  lineDiscount: number;
  /** Part de la remise globale affectée à cette ligne. */
  globalShare: number;
  /** Montant net de la ligne (après toutes les remises). */
  net: number;
}

export interface PricingResult {
  lines: PricedLine[];
  subtotal: number;
  lineDiscounts: number;
  globalDiscount: number;
  discountTotal: number;
  total: number;
  vatTotal: number;
  vatRate: number;
  /** Remise totale en % du sous-total (contrôle du plafond de remise). */
  discountPct: number;
}

const pct = (amount: number, rate: number) => Math.round((amount * rate) / 100);

export function priceCart(input: PricingInput): PricingResult {
  const base = input.lines.map((l) => {
    const gross = Math.round(l.quantity * l.unitPrice);
    const lineDiscount = Math.min(gross, l.discountPct !== null ? pct(gross, l.discountPct) : Math.max(0, l.discountAmount));
    return { gross, lineDiscount, afterLine: gross - lineDiscount };
  });
  const subtotal = base.reduce((s, l) => s + l.gross, 0);
  const lineDiscounts = base.reduce((s, l) => s + l.lineDiscount, 0);
  const afterLines = subtotal - lineDiscounts;
  const globalDiscount = Math.min(
    afterLines,
    input.globalDiscountPct !== null ? pct(afterLines, input.globalDiscountPct) : Math.max(0, input.globalDiscountAmount),
  );

  // Répartition de la remise globale au prorata des montants après remise de ligne.
  const shares = base.map((l) => (afterLines > 0 ? (globalDiscount * l.afterLine) / afterLines : 0));
  const floors = shares.map(Math.floor);
  let remainder = globalDiscount - floors.reduce((s, v) => s + v, 0);
  const order = shares.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i]! += 1;
    remainder -= 1;
  }

  const lines = base.map((l, i) => ({ gross: l.gross, lineDiscount: l.lineDiscount, globalShare: floors[i]!, net: l.afterLine - floors[i]! }));
  const discountTotal = lineDiscounts + globalDiscount;
  const total = subtotal - discountTotal;
  const vatRate = input.vatEnabled ? input.vatRate : 0;
  return {
    lines,
    subtotal,
    lineDiscounts,
    globalDiscount,
    discountTotal,
    total,
    vatTotal: vatRate > 0 ? Math.round((total * vatRate) / (100 + vatRate)) : 0,
    vatRate,
    discountPct: subtotal > 0 ? Math.round((discountTotal / subtotal) * 10000) / 100 : 0,
  };
}
