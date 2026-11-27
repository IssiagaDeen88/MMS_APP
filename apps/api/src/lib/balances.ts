import type { BalanceEntryType, Prisma } from "../generated/prisma/client.js";
import { HttpError } from "./http-error.js";

/**
 * Registre des soldes (créances clients, dettes fournisseurs) : TOUTE variation de solde passe par
 * recordBalanceEntry, comme le stock passe par recordStockMovement.
 *
 * - Une ligne n'est jamais modifiée ni supprimée ; une erreur se corrige par une nouvelle ligne.
 * - La fiche (client ou fournisseur) est verrouillée (SELECT … FOR UPDATE) jusqu'à la fin de la
 *   transaction : deux opérations simultanées ne peuvent pas « perdre » une mise à jour du solde.
 * - Le solde de la fiche est toujours égal au « balanceAfter » de la dernière ligne.
 *
 * À appeler DANS la transaction de l'opération (vente à crédit, facture, règlement…).
 */

type Tx = Prisma.TransactionClient;

export type BalanceParty = { kind: "customer"; id: string } | { kind: "supplier"; id: string };

export interface BalanceEntryInput {
  companyId: string;
  party: BalanceParty;
  type: BalanceEntryType;
  /** Positif = le montant dû augmente ; négatif = il diminue. GNF entiers. */
  amount: number;
  reason?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  userId: string;
}

export interface BalanceEntryResult {
  entryId: string;
  balanceBefore: number;
  balanceAfter: number;
}

export async function recordBalanceEntry(tx: Tx, input: BalanceEntryInput): Promise<BalanceEntryResult> {
  if (!Number.isSafeInteger(input.amount) || input.amount === 0) {
    throw new HttpError(400, "INVALID_AMOUNT", "Le montant doit être un nombre entier de GNF, différent de 0.");
  }

  const { kind, id } = input.party;
  const rows =
    kind === "customer"
      ? await tx.$queryRaw<{ balance: bigint }[]>`
          SELECT "balance" FROM "customers" WHERE "id" = ${id}::uuid AND "companyId" = ${input.companyId}::uuid FOR UPDATE`
      : await tx.$queryRaw<{ balance: bigint }[]>`
          SELECT "balance" FROM "suppliers" WHERE "id" = ${id}::uuid AND "companyId" = ${input.companyId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row) {
    throw kind === "customer"
      ? new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.")
      : new HttpError(404, "SUPPLIER_NOT_FOUND", "Fournisseur introuvable.");
  }

  const balanceBefore = Number(row.balance);
  const balanceAfter = balanceBefore + input.amount;
  if (!Number.isSafeInteger(balanceAfter)) throw new HttpError(400, "INVALID_AMOUNT", "Montant trop élevé.");

  if (kind === "customer") await tx.customer.update({ where: { id }, data: { balance: BigInt(balanceAfter) } });
  else await tx.supplier.update({ where: { id }, data: { balance: BigInt(balanceAfter) } });

  const entry = await tx.balanceEntry.create({
    data: {
      companyId: input.companyId,
      customerId: kind === "customer" ? id : null,
      supplierId: kind === "supplier" ? id : null,
      type: input.type,
      amount: BigInt(input.amount),
      balanceAfter: BigInt(balanceAfter),
      reason: input.reason ?? null,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      createdById: input.userId,
    },
    select: { id: true },
  });
  return { entryId: entry.id, balanceBefore, balanceAfter };
}
