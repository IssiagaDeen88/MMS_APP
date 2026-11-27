import { countInventorySchema, createInventorySchema, paginationSchema } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement, resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Inventaires (section 4.3) :
 * 1. ouverture : la quantité attendue de chaque produit est FIGÉE ;
 * 2. comptage (en une ou plusieurs fois) ;
 * 3. validation : chaque écart (compté − attendu) devient un mouvement d'ajustement tracé.
 *    Les ventes faites pendant le comptage restent donc prises en compte.
 */

const notFound = () => new HttpError(404, "NOT_FOUND", "Inventaire introuvable.");
const toMilli = (q: number) => Math.round(q * 1000);

async function userNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
  return new Map(users.map((u) => [u.id, u.fullName]));
}

export async function listInventories(auth: AuthContext, rawQuery: unknown) {
  const query = paginationSchema.parse(rawQuery);
  const where = { companyId: auth.companyId };
  const [rows, total] = await Promise.all([
    prisma.inventory.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { lines: { select: { countedQty: true } } },
      ...toSkipTake(query),
    }),
    prisma.inventory.count({ where }),
  ]);
  const names = await userNames(rows.flatMap((r) => [r.createdById, r.validatedById]));
  return toPage(
    rows.map((r) => ({
      id: r.id,
      status: r.status,
      note: r.note,
      createdAt: r.createdAt,
      validatedAt: r.validatedAt,
      createdBy: names.get(r.createdById) ?? "—",
      validatedBy: r.validatedById ? (names.get(r.validatedById) ?? "—") : null,
      linesCount: r.lines.length,
      countedCount: r.lines.filter((l) => l.countedQty !== null).length,
    })),
    total,
    query,
  );
}

export async function getInventory(auth: AuthContext, id: string) {
  const inventory = await prisma.inventory.findFirst({
    where: { id, companyId: auth.companyId },
    include: {
      lines: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              reference: true,
              barcode: true,
              category: { select: { name: true } },
              unit: { select: { symbol: true, allowsDecimal: true } },
              stocks: { select: { averageCost: true } },
            },
          },
        },
        orderBy: { product: { name: "asc" } },
      },
    },
  });
  if (!inventory) throw notFound();
  const names = await userNames([inventory.createdById, inventory.validatedById]);

  const lines = inventory.lines.map((l) => {
    const expected = Number(l.expectedQty);
    const counted = l.countedQty === null ? null : Number(l.countedQty);
    const difference = counted === null ? null : (toMilli(counted) - toMilli(expected)) / 1000;
    const averageCost = Number(l.product.stocks[0]?.averageCost ?? 0);
    return {
      productId: l.product.id,
      name: l.product.name,
      reference: l.product.reference,
      barcode: l.product.barcode,
      category: l.product.category?.name ?? null,
      unit: l.product.unit?.symbol ?? null,
      allowsDecimal: l.product.unit ? l.product.unit.allowsDecimal : true,
      expectedQty: expected,
      countedQty: counted,
      difference,
      /** Valeur de l'écart au CUMP (négative = manquant). */
      differenceValue: difference === null ? null : Math.round(difference * averageCost),
    };
  });

  const counted = lines.filter((l) => l.countedQty !== null);
  return {
    id: inventory.id,
    status: inventory.status,
    note: inventory.note,
    createdAt: inventory.createdAt,
    validatedAt: inventory.validatedAt,
    createdBy: names.get(inventory.createdById) ?? "—",
    validatedBy: inventory.validatedById ? (names.get(inventory.validatedById) ?? "—") : null,
    summary: {
      lines: lines.length,
      counted: counted.length,
      withDifference: counted.filter((l) => l.difference !== 0).length,
      missingValue: counted.reduce((sum, l) => sum + Math.min(0, l.differenceValue ?? 0), 0),
      surplusValue: counted.reduce((sum, l) => sum + Math.max(0, l.differenceValue ?? 0), 0),
    },
    lines,
  };
}

/** Ouverture : une seule inventaire en cours à la fois par agence. */
export async function createInventory(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createInventorySchema.parse(rawInput ?? {});
  const id = await prisma.$transaction(async (tx) => {
    const branchId = await resolveBranchId(tx, auth.companyId, auth.branchId);
    const open = await tx.inventory.findFirst({ where: { companyId: auth.companyId, branchId, status: "DRAFT" }, select: { id: true } });
    if (open) throw new HttpError(409, "INVENTORY_OPEN", "Un inventaire est déjà en cours : terminez-le ou annulez-le avant d'en ouvrir un autre.", { inventoryId: open.id });

    if (input.categoryId && !(await tx.category.count({ where: { id: input.categoryId, companyId: auth.companyId } }))) {
      throw new HttpError(400, "INVALID_CATEGORY", "Catégorie introuvable.");
    }
    const products = await tx.product.findMany({
      where: {
        companyId: auth.companyId,
        trackStock: true,
        archivedAt: null,
        ...(input.categoryId && { OR: [{ categoryId: input.categoryId }, { category: { parentId: input.categoryId } }] }),
      },
      select: { id: true, stocks: { where: { branchId }, select: { quantity: true } } },
    });
    if (products.length === 0) throw new HttpError(400, "NO_PRODUCTS", "Aucun produit suivi en stock à inventorier.");

    const inventory = await tx.inventory.create({
      data: { companyId: auth.companyId, branchId, note: input.note ?? null, createdById: auth.userId },
      select: { id: true },
    });
    await tx.inventoryLine.createMany({
      data: products.map((p) => ({ inventoryId: inventory.id, productId: p.id, expectedQty: Number(p.stocks[0]?.quantity ?? 0) })),
    });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "inventory.create", entityType: "Inventory", entityId: inventory.id, after: { produits: products.length, categorie: input.categoryId ?? null }, meta },
      tx,
    );
    return inventory.id;
  }, TX_OPTIONS);
  return getInventory(auth, id);
}

async function loadDraft(tx: Prisma.TransactionClient, auth: AuthContext, id: string) {
  const inventory = await tx.inventory.findFirst({ where: { id, companyId: auth.companyId } });
  if (!inventory) throw notFound();
  if (inventory.status !== "DRAFT") {
    throw new HttpError(409, "INVENTORY_CLOSED", inventory.status === "VALIDATED" ? "Cet inventaire est déjà validé." : "Cet inventaire est annulé.");
  }
  return inventory;
}

/** Comptage : enregistre une ou plusieurs quantités comptées (null = non comptée). */
export async function countInventory(auth: AuthContext, id: string, rawInput: unknown) {
  const input = countInventorySchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    await loadDraft(tx, auth, id);
    const lines = await tx.inventoryLine.findMany({
      where: { inventoryId: id, productId: { in: input.lines.map((l) => l.productId) } },
      select: { id: true, productId: true, product: { select: { name: true, unit: { select: { allowsDecimal: true, symbol: true } } } } },
    });
    const byProduct = new Map(lines.map((l) => [l.productId, l]));
    for (const entry of input.lines) {
      const line = byProduct.get(entry.productId);
      if (!line) throw new HttpError(400, "NOT_IN_INVENTORY", "Un des produits ne fait pas partie de cet inventaire.");
      if (entry.countedQty !== null && line.product.unit && !line.product.unit.allowsDecimal && !Number.isInteger(entry.countedQty)) {
        throw new HttpError(400, "INVALID_QUANTITY", `« ${line.product.name} » se compte en ${line.product.unit.symbol} entiers : pas de décimales.`, {
          productId: entry.productId,
        });
      }
      await tx.inventoryLine.update({ where: { id: line.id }, data: { countedQty: entry.countedQty } });
    }
  }, TX_OPTIONS);
  return getInventory(auth, id);
}

/** Validation (opération sensible) : un mouvement d'ajustement par écart, en une seule opération. */
export async function validateInventory(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const inventory = await loadDraft(tx, auth, id);
    const lines = await tx.inventoryLine.findMany({ where: { inventoryId: id, countedQty: { not: null } }, select: { productId: true, expectedQty: true, countedQty: true } });
    if (lines.length === 0) throw new HttpError(400, "NOTHING_COUNTED", "Aucune quantité comptée : rien à valider.");

    let adjustments = 0;
    for (const line of lines) {
      const differenceMilli = toMilli(Number(line.countedQty)) - toMilli(Number(line.expectedQty));
      if (differenceMilli === 0) continue;
      let unitCost: number | undefined;
      if (differenceMilli > 0) {
        const stock = await tx.productStock.findUnique({ where: { productId_branchId: { productId: line.productId, branchId: inventory.branchId } }, select: { averageCost: true } });
        unitCost = Number(stock?.averageCost ?? 0);
        if (unitCost === 0) {
          const product = await tx.product.findUnique({ where: { id: line.productId }, select: { purchasePrice: true } });
          unitCost = Number(product?.purchasePrice ?? 0);
        }
      }
      await recordStockMovement(tx, {
        companyId: auth.companyId,
        branchId: inventory.branchId,
        productId: line.productId,
        type: "INVENTORY_ADJUSTMENT",
        quantity: differenceMilli / 1000,
        unitCost,
        reason: "Inventaire",
        sourceType: "inventory",
        sourceId: id,
        userId: auth.userId,
        allowNegative: true,
      });
      adjustments++;
    }

    await tx.inventory.update({ where: { id }, data: { status: "VALIDATED", validatedById: auth.userId, validatedAt: new Date() } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "inventory.validate", entityType: "Inventory", entityId: id, after: { lignesComptees: lines.length, ajustements: adjustments }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getInventory(auth, id);
}

export async function cancelInventory(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    await loadDraft(tx, auth, id);
    await tx.inventory.update({ where: { id }, data: { status: "CANCELLED" } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "inventory.cancel", entityType: "Inventory", entityId: id, meta }, tx);
  }, TX_OPTIONS);
  return getInventory(auth, id);
}
