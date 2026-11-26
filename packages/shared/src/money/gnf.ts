/**
 * Utilitaires pour les montants en francs guinéens (GNF).
 *
 * Règle du cahier des charges (section 5) : tous les montants sont des
 * nombres ENTIERS de GNF, sans décimales. Aucun calcul ne doit produire
 * de montant à virgule : les pourcentages sont arrondis au franc près.
 */

/** Montant en GNF (entier). */
export type AmountGnf = number;

export const CURRENCY = "GNF";

/** Espace insécable : évite qu'un montant soit coupé en fin de ligne. */
const NBSP = " ";

/** Vrai si la valeur est un montant valide : entier, positif ou nul. */
export function isValidAmount(value: unknown): value is AmountGnf {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Lève une erreur si le montant n'est pas un entier positif ou nul. */
export function assertAmount(value: unknown, label = "montant"): asserts value is AmountGnf {
  if (!isValidAmount(value)) {
    throw new RangeError(`Le ${label} doit être un nombre entier positif ou nul (GNF).`);
  }
}

/**
 * Affiche un montant : 1022000 → "1 022 000 GNF".
 * Accepte les montants négatifs (ex. écart de caisse) : -5000 → "-5 000 GNF".
 */
export function formatGnf(amount: number, options: { withCurrency?: boolean } = {}): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError("Un montant GNF doit être un nombre entier.");
  }
  const { withCurrency = true } = options;
  const digits = Math.abs(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const sign = amount < 0 ? "-" : "";
  return withCurrency ? `${sign}${digits}${NBSP}${CURRENCY}` : `${sign}${digits}`;
}

/**
 * Lit un montant saisi par l'utilisateur : "1 022 000", "1022000 GNF", "1.022.000".
 * Retourne null si la saisie n'est pas un entier positif valide.
 */
export function parseGnf(input: string): AmountGnf | null {
  const text = input.replace(/gnf/gi, "").trim();
  // Soit des chiffres seuls, soit des groupes de 3 chiffres séparés par
  // espace, point ou virgule. "1022,50" est refusé (pas de décimales en GNF).
  const grouped = /^\d{1,3}([\s  .,]\d{3})+$/;
  if (!/^\d+$/.test(text) && !grouped.test(text)) return null;
  const value = Number(text.replace(/\D/g, ""));
  return isValidAmount(value) ? value : null;
}

/** Additionne des montants en vérifiant chacun d'eux. */
export function sumAmounts(amounts: readonly AmountGnf[]): AmountGnf {
  let total = 0;
  for (const amount of amounts) {
    assertAmount(amount);
    total += amount;
  }
  assertAmount(total, "total");
  return total;
}

/**
 * Calcule un pourcentage d'un montant, arrondi au franc le plus proche.
 * Exemple : percentOf(150000, 10) → 15000.
 */
export function percentOf(amount: AmountGnf, percent: number): AmountGnf {
  assertAmount(amount);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError("Le pourcentage doit être compris entre 0 et 100.");
  }
  return Math.round((amount * percent) / 100);
}
