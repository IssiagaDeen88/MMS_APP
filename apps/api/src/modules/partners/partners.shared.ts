import { BALANCE_ENTRY_LABELS, type BalanceEntryType } from "@micka/shared";
import { prisma } from "../../lib/prisma.js";

/**
 * Recherche par téléphone : les numéros sont enregistrés sous la forme « +224622123456 ».
 * « 622 12 34 », « +224 622… » ou « 00224622… » cherchent donc les chiffres sans l'indicatif.
 * Renvoie null si la recherche ne ressemble pas à un numéro (moins de 3 chiffres).
 */
export function phoneSearch(q: string): string | null {
  if (!/^[\d\s+.\-()]+$/.test(q)) return null;
  const digits = q.replace(/\D/g, "").replace(/^(00)?224(?=\d{3})/, "");
  return digits.length >= 3 ? digits : null;
}

/** « 150 000 GNF » (espace simple, pour les messages d'erreur). */
export const formatAmount = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, " ")} GNF`;

/** Lignes du registre des soldes, avec le libellé du type et le nom de l'auteur. */
export async function withAuthors(rows: { id: string; createdAt: Date; type: string; amount: bigint; balanceAfter: bigint; reason: string | null; sourceType: string | null; sourceId: string | null; createdById: string }[]) {
  const users = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]),
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    type: r.type as BalanceEntryType,
    typeLabel: BALANCE_ENTRY_LABELS[r.type as BalanceEntryType],
    amount: Number(r.amount),
    balanceAfter: Number(r.balanceAfter),
    reason: r.reason,
    sourceType: r.sourceType,
    sourceId: r.sourceId,
    createdBy: { id: r.createdById, fullName: users.get(r.createdById) ?? "—" },
  }));
}
