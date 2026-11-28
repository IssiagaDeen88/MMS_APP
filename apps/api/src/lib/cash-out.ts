import type { Prisma } from "../generated/prisma/client.js";
import { sessionTotals } from "../modules/cash/cash-sessions.service.js";
import { HttpError } from "./http-error.js";

/**
 * Sortie d'argent depuis une session de caisse ouverte (dépense, transfert…) : la caisse doit contenir
 * la somme dans ce mode. Seules les espèces sont contrôlées (le solde d'un compte Orange Money ou
 * bancaire dépasse ce qui a été encaissé pendant la session). La session est verrouillée pendant le
 * contrôle : deux sorties simultanées ne peuvent pas dépenser le même argent.
 */
export async function assertCashAvailable(
  tx: Prisma.TransactionClient,
  companyId: string,
  session: { id: string; openingFloat: bigint },
  method: { id: string; name: string; kind: string },
  amount: number,
): Promise<void> {
  if (method.kind !== "CASH") return;
  await tx.$queryRaw`SELECT "id" FROM "cash_sessions" WHERE "id" = ${session.id}::uuid FOR UPDATE`;
  const totals = await sessionTotals(tx, companyId, session);
  const available = totals.methods.find((m) => m.paymentMethodId === method.id)?.expected ?? 0;
  if (amount > available) {
    const fmt = (n: number) => `${String(Math.max(0, n)).replace(/\B(?=(\d{3})+$)/g, " ")} GNF`;
    throw new HttpError(409, "INSUFFICIENT_CASH", `La caisse ne contient que ${fmt(available)} en ${method.name} : impossible de sortir ${fmt(amount)}.`, { disponible: available });
  }
}
