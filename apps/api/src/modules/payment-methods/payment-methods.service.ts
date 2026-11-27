import { paymentMethodSchema, reorderSchema, updatePaymentMethodSchema } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Modes de paiement (section 4.11) : simples libellés, aucune connexion aux opérateurs.
 * Un mode déjà utilisé ne peut pas être supprimé (historique) : il est désactivé.
 */

type Tx = Prisma.TransactionClient;

const notFound = () => new HttpError(404, "NOT_FOUND", "Mode de paiement introuvable.");
const duplicate = () =>
  new HttpError(409, "DUPLICATE", "Un mode de paiement porte déjà ce nom.", [{ champ: "name", message: "Un mode de paiement porte déjà ce nom." }]);

/** Nombre d'opérations enregistrées avec ce mode (toutes tables confondues). */
async function usageCount(tx: Tx, paymentMethodId: string): Promise<number> {
  const where = { paymentMethodId };
  const counts = await Promise.all([
    tx.payment.count({ where }),
    tx.expense.count({ where }),
    tx.moneyMovement.count({ where }),
    tx.supplierPayment.count({ where }),
    tx.cashSessionCount.count({ where }),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

async function assertNameFree(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const taken = await tx.paymentMethod.findFirst({
    where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true },
  });
  if (taken) throw duplicate();
}

export async function listPaymentMethods(auth: AuthContext) {
  const methods = await prisma.paymentMethod.findMany({
    where: { companyId: auth.companyId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, kind: true, requiresReference: true, isActive: true, sortOrder: true },
  });
  return Promise.all(methods.map(async (m) => ({ ...m, inUse: (await usageCount(prisma, m.id)) > 0 })));
}

export async function createPaymentMethod(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = paymentMethodSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    await assertNameFree(tx, auth.companyId, input.name);
    const last = await tx.paymentMethod.aggregate({ where: { companyId: auth.companyId }, _max: { sortOrder: true } });
    const method = await tx.paymentMethod.create({
      data: { companyId: auth.companyId, ...input, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "payment_method.create", entityType: "PaymentMethod", entityId: method.id, after: input, meta },
      tx,
    );
    return method;
  }, TX_OPTIONS);
}

export async function updatePaymentMethod(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updatePaymentMethodSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const method = await tx.paymentMethod.findFirst({ where: { id, companyId: auth.companyId } });
    if (!method) throw notFound();
    if (input.name !== undefined) await assertNameFree(tx, auth.companyId, input.name, id);

    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && method[k] !== input[k]);
    if (changed.length === 0) return method;

    // Toujours au moins un mode de paiement actif : sinon aucune vente ne pourrait être encaissée.
    if (input.isActive === false && method.isActive) {
      const othersActive = await tx.paymentMethod.count({ where: { companyId: auth.companyId, isActive: true, id: { not: id } } });
      if (othersActive === 0) throw new HttpError(409, "LAST_PAYMENT_METHOD", "Au moins un mode de paiement doit rester actif.");
    }

    const updated = await tx.paymentMethod.update({ where: { id }, data: input });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "payment_method.update",
        entityType: "PaymentMethod",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, method[k]])),
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])),
        meta,
      },
      tx,
    );
    return updated;
  }, TX_OPTIONS);
}

export async function reorderPaymentMethods(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const { ids } = reorderSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const methods = await tx.paymentMethod.findMany({ where: { companyId: auth.companyId }, select: { id: true } });
    const known = new Set(methods.map((m) => m.id));
    if (ids.length !== known.size || !ids.every((id) => known.has(id)) || new Set(ids).size !== ids.length) {
      throw new HttpError(400, "INVALID_ORDER", "La liste doit contenir chaque mode de paiement une seule fois.");
    }
    for (const [index, id] of ids.entries()) {
      await tx.paymentMethod.update({ where: { id }, data: { sortOrder: index + 1 } });
    }
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "payment_method.reorder", entityType: "PaymentMethod", after: { ordre: ids }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return listPaymentMethods(auth);
}

export async function deletePaymentMethod(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const method = await tx.paymentMethod.findFirst({ where: { id, companyId: auth.companyId } });
    if (!method) throw notFound();
    if ((await usageCount(tx, id)) > 0) {
      throw new HttpError(409, "IN_USE", "Ce mode de paiement a déjà été utilisé : désactivez-le au lieu de le supprimer.");
    }
    if (method.isActive) {
      const othersActive = await tx.paymentMethod.count({ where: { companyId: auth.companyId, isActive: true, id: { not: id } } });
      if (othersActive === 0) throw new HttpError(409, "LAST_PAYMENT_METHOD", "Au moins un mode de paiement doit rester actif.");
    }
    await tx.paymentMethod.delete({ where: { id } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "payment_method.delete",
        entityType: "PaymentMethod",
        entityId: id,
        before: { name: method.name, kind: method.kind, requiresReference: method.requiresReference },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
}
