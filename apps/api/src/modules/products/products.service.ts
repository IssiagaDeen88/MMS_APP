import {
  computeMargin,
  createProductSchema,
  listProductsQuerySchema,
  updateProductSchema,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement, resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Mise en forme
// ---------------------------------------------------------------------------

export const productSelect = {
  id: true,
  reference: true,
  barcode: true,
  name: true,
  description: true,
  imageUrl: true,
  purchasePrice: true,
  salePrice: true,
  alertThreshold: true,
  trackStock: true,
  isActive: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, parentId: true } },
  unit: { select: { id: true, name: true, symbol: true, allowsDecimal: true } },
  stocks: { select: { quantity: true, averageCost: true } },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

export type StockStatus = "ok" | "low" | "out" | "untracked";

export function toProduct(row: ProductRow) {
  const { stocks, ...rest } = row;
  // V1 : une seule agence ; la somme prépare la gestion multi-agences.
  const quantity = stocks.reduce((sum, s) => sum + Number(s.quantity), 0);
  const stockValue = stocks.reduce((sum, s) => sum + Number(s.quantity) * Number(s.averageCost), 0);
  const averageCost = quantity > 0 ? Math.round(stockValue / quantity) : Number(stocks[0]?.averageCost ?? 0);
  const alertThreshold = Number(row.alertThreshold);
  const stockStatus: StockStatus = !row.trackStock ? "untracked" : quantity <= 0 ? "out" : quantity <= alertThreshold ? "low" : "ok";
  const salePrice = Number(row.salePrice);
  const purchasePrice = Number(row.purchasePrice);
  // Marge sur le coût réel du stock (CUMP) s'il existe, sinon sur le prix d'achat indiqué.
  const cost = averageCost > 0 ? averageCost : purchasePrice;
  return {
    ...rest,
    purchasePrice,
    salePrice,
    alertThreshold,
    stock: { quantity: Math.round(quantity * 1000) / 1000, averageCost, value: Math.round(stockValue) },
    stockStatus,
    margin: { ...computeMargin(salePrice, cost), basis: averageCost > 0 ? ("averageCost" as const) : ("purchasePrice" as const) },
  };
}
export type ProductDto = ReturnType<typeof toProduct>;

const notFound = () => new HttpError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");

// ---------------------------------------------------------------------------
// Contrôles
// ---------------------------------------------------------------------------

/** Référence et code-barres uniques (sans tenir compte des majuscules). */
async function assertIdentifiersFree(
  tx: Tx,
  companyId: string,
  fields: { reference?: string | null | undefined; barcode?: string | null | undefined },
  excludeId?: string,
) {
  const notSelf = excludeId ? { id: { not: excludeId } } : {};
  const conflicts: { champ: string; message: string }[] = [];
  if (fields.reference) {
    const taken = await tx.product.findFirst({
      where: { companyId, ...notSelf, reference: { equals: fields.reference, mode: "insensitive" } },
      select: { name: true },
    });
    if (taken) conflicts.push({ champ: "reference", message: `Cette référence est déjà utilisée par « ${taken.name} ».` });
  }
  if (fields.barcode) {
    const taken = await tx.product.findFirst({
      where: { companyId, ...notSelf, barcode: { equals: fields.barcode, mode: "insensitive" } },
      select: { name: true },
    });
    if (taken) conflicts.push({ champ: "barcode", message: `Ce code-barres est déjà utilisé par « ${taken.name} ».` });
  }
  if (conflicts.length > 0) throw new HttpError(409, "DUPLICATE", conflicts.map((c) => c.message).join(" "), conflicts);
}

async function assertRelations(tx: Tx, companyId: string, categoryId?: string | null, unitId?: string | null) {
  if (categoryId && !(await tx.category.count({ where: { id: categoryId, companyId } }))) {
    throw new HttpError(400, "INVALID_CATEGORY", "Catégorie introuvable.", [{ champ: "categoryId", message: "Catégorie introuvable." }]);
  }
  if (unitId && !(await tx.unit.count({ where: { id: unitId, companyId } }))) {
    throw new HttpError(400, "INVALID_UNIT", "Unité introuvable.", [{ champ: "unitId", message: "Unité introuvable." }]);
  }
}

/** Référence automatique ART-000001… (compteur sans doublon, comme les factures). */
async function nextProductReference(tx: Tx, companyId: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const [row] = await tx.$queryRaw<{ number: number }[]>`
      INSERT INTO "document_sequences" ("companyId", "type", "year", "prefix", "nextNumber")
      VALUES (${companyId}::uuid, 'PRODUCT'::"DocumentType", 0, 'ART', 2)
      ON CONFLICT ("companyId", "type", "year") DO UPDATE SET "nextNumber" = "document_sequences"."nextNumber" + 1
      RETURNING "nextNumber" - 1 AS "number"`;
    const reference = `ART-${String(Number(row!.number)).padStart(6, "0")}`;
    // Une référence saisie à la main peut déjà occuper ce numéro : on passe au suivant.
    if (!(await tx.product.count({ where: { companyId, reference: { equals: reference, mode: "insensitive" } } }))) return reference;
  }
  throw new HttpError(500, "REFERENCE_FAILED", "Impossible de générer une référence : saisissez-la manuellement.");
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function listProducts(auth: AuthContext, rawQuery: unknown) {
  const query = listProductsQuerySchema.parse(rawQuery);

  let alertIds: string[] | undefined;
  if (query.stockAlert) {
    // Comparaison entre deux tables (stock ≤ seuil) : faite en SQL.
    const rows =
      query.stockAlert === "out"
        ? await prisma.$queryRaw<{ id: string }[]>`
            SELECT p."id" FROM "products" p
            LEFT JOIN (SELECT "productId", SUM("quantity") AS q FROM "product_stocks" GROUP BY "productId") s ON s."productId" = p."id"
            WHERE p."companyId" = ${auth.companyId}::uuid AND p."trackStock" AND COALESCE(s.q, 0) <= 0`
        : await prisma.$queryRaw<{ id: string }[]>`
            SELECT p."id" FROM "products" p
            LEFT JOIN (SELECT "productId", SUM("quantity") AS q FROM "product_stocks" GROUP BY "productId") s ON s."productId" = p."id"
            WHERE p."companyId" = ${auth.companyId}::uuid AND p."trackStock" AND COALESCE(s.q, 0) > 0 AND COALESCE(s.q, 0) <= p."alertThreshold"`;
    alertIds = rows.map((r) => r.id);
  }

  const where: Prisma.ProductWhereInput = {
    companyId: auth.companyId,
    ...(query.status === "active" && { archivedAt: null }),
    ...(query.status === "archived" && { archivedAt: { not: null } }),
    // Une catégorie inclut ses sous-catégories.
    ...(query.categoryId && { OR: [{ categoryId: query.categoryId }, { category: { parentId: query.categoryId } }] }),
    ...(alertIds && { id: { in: alertIds } }),
    ...(query.q && {
      AND: [
        {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { reference: { contains: query.q, mode: "insensitive" } },
            { barcode: { equals: query.q, mode: "insensitive" } },
          ],
        },
      ],
    }),
  };

  const [rows, total] = await Promise.all([
    prisma.product.findMany({ where, select: productSelect, orderBy: { name: "asc" }, ...toSkipTake(query) }),
    prisma.product.count({ where }),
  ]);
  return toPage(rows.map(toProduct), total, query);
}

export async function getProduct(auth: AuthContext, id: string) {
  const row = await prisma.product.findFirst({
    where: { id, companyId: auth.companyId },
    select: { ...productSelect, createdById: true, _count: { select: { movements: true } } },
  });
  if (!row) throw notFound();
  const { createdById, _count, ...product } = row;
  const createdBy = createdById ? await prisma.user.findUnique({ where: { id: createdById }, select: { id: true, fullName: true } }) : null;
  return { ...toProduct(product), createdBy, movementsCount: _count.movements };
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

export async function createProduct(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createProductSchema.parse(rawInput);
  if (input.initialStock && !input.trackStock) {
    throw new HttpError(400, "STOCK_NOT_TRACKED", "Un stock initial n'est possible que si le stock est suivi.");
  }

  const id = await prisma.$transaction(async (tx) => {
    await assertRelations(tx, auth.companyId, input.categoryId, input.unitId);
    await assertIdentifiersFree(tx, auth.companyId, input);
    const company = await tx.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: { defaultAlertThreshold: true } });
    const reference = input.reference ?? (await nextProductReference(tx, auth.companyId));

    const product = await tx.product.create({
      data: {
        companyId: auth.companyId,
        reference,
        barcode: input.barcode ?? null,
        name: input.name,
        description: input.description ?? null,
        categoryId: input.categoryId ?? null,
        unitId: input.unitId ?? null,
        purchasePrice: BigInt(input.purchasePrice),
        salePrice: BigInt(input.salePrice),
        alertThreshold: input.alertThreshold ?? Number(company.defaultAlertThreshold),
        trackStock: input.trackStock,
        createdById: auth.userId,
      },
      select: { id: true },
    });

    if (input.initialStock) {
      await recordStockMovement(tx, {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        productId: product.id,
        type: "MANUAL_IN",
        quantity: input.initialStock.quantity,
        unitCost: input.initialStock.unitCost,
        reason: "Stock initial",
        sourceType: "product.create",
        sourceId: product.id,
        userId: auth.userId,
      });
    }

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "product.create",
        entityType: "Product",
        entityId: product.id,
        after: {
          reference,
          name: input.name,
          salePrice: input.salePrice,
          purchasePrice: input.purchasePrice,
          ...(input.initialStock && { stockInitial: input.initialStock }),
        },
        meta,
      },
      tx,
    );
    return product.id;
  }, TX_OPTIONS);

  return getProduct(auth, id);
}

export async function updateProduct(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateProductSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const before = await tx.product.findFirst({
      where: { id, companyId: auth.companyId },
      select: { ...productSelect, _count: { select: { movements: true } } },
    });
    if (!before) throw notFound();
    if (before.archivedAt) throw new HttpError(409, "PRODUCT_ARCHIVED", "Ce produit est archivé : restaurez-le avant de le modifier.");

    await assertRelations(tx, auth.companyId, input.categoryId, input.unitId);
    await assertIdentifiersFree(tx, auth.companyId, { reference: input.reference, barcode: input.barcode }, id);

    // La référence ne peut pas être vidée (elle identifie le produit sur les documents).
    if (input.reference === null) {
      throw new HttpError(400, "VALIDATION_ERROR", "La référence est obligatoire.", [{ champ: "reference", message: "La référence est obligatoire." }]);
    }
    if (input.unitId !== undefined && (input.unitId ?? null) !== (before.unit?.id ?? null) && before._count.movements > 0) {
      throw new HttpError(409, "UNIT_LOCKED", "Ce produit a déjà des mouvements de stock : son unité ne peut plus changer.", [
        { champ: "unitId", message: "Unité verrouillée : le produit a déjà des mouvements de stock." },
      ]);
    }
    const currentQty = before.stocks.reduce((sum, s) => sum + Number(s.quantity), 0);
    if (input.trackStock === false && before.trackStock && currentQty !== 0) {
      throw new HttpError(409, "STOCK_NOT_EMPTY", "Le stock de ce produit n'est pas à zéro : impossible d'arrêter son suivi.");
    }

    const current: Record<string, unknown> = {
      reference: before.reference,
      barcode: before.barcode,
      name: before.name,
      description: before.description,
      categoryId: before.category?.id ?? null,
      unitId: before.unit?.id ?? null,
      purchasePrice: Number(before.purchasePrice),
      salePrice: Number(before.salePrice),
      alertThreshold: Number(before.alertThreshold),
      trackStock: before.trackStock,
    };
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && current[k] !== (input[k] ?? null));
    if (changed.length === 0) return;

    const data: Record<string, unknown> = {};
    for (const k of changed) {
      const value = input[k] ?? null;
      data[k] = k === "purchasePrice" || k === "salePrice" ? BigInt(value as number) : value;
    }
    await tx.product.update({ where: { id }, data: data as Prisma.ProductUncheckedUpdateInput });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "product.update",
        entityType: "Product",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, current[k] ?? null])) as Prisma.InputJsonObject,
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])) as Prisma.InputJsonObject,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getProduct(auth, id);
}

/** Archivage : le produit disparaît des listes de vente, son historique est conservé. */
export async function setArchived(auth: AuthContext, id: string, archived: boolean, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id, companyId: auth.companyId }, select: { archivedAt: true, name: true } });
    if (!product) throw notFound();
    if (!!product.archivedAt === archived) return;
    await tx.product.update({
      where: { id },
      data: archived ? { archivedAt: new Date(), isActive: false } : { archivedAt: null, isActive: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: archived ? "product.archive" : "product.restore",
        entityType: "Product",
        entityId: id,
        after: { name: product.name },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getProduct(auth, id);
}

// ---------------------------------------------------------------------------
// Image (réduite par le navigateur, stockée en base)
// ---------------------------------------------------------------------------

export const IMAGE_MAX_BYTES = 300 * 1024;

function detectImageType(data: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function setImage(auth: AuthContext, id: string, body: unknown, meta: RequestMeta) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, "INVALID_FILE", "Envoyez une image PNG, JPEG ou WebP.");
  if (body.length > IMAGE_MAX_BYTES) throw new HttpError(413, "FILE_TOO_LARGE", "L'image ne doit pas dépasser 300 Ko.");
  const mimeType = detectImageType(body);
  if (!mimeType) throw new HttpError(400, "INVALID_FILE", "Format non reconnu : l'image doit être en PNG, JPEG ou WebP.");

  await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id, companyId: auth.companyId }, select: { id: true } });
    if (!product) throw notFound();
    await tx.productImage.upsert({
      where: { productId: id },
      create: { productId: id, data: new Uint8Array(body), mimeType, size: body.length },
      update: { data: new Uint8Array(body), mimeType, size: body.length },
    });
    await tx.product.update({ where: { id }, data: { imageUrl: `/api/v1/products/${id}/image?v=${Date.now()}` } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "product.image_updated", entityType: "Product", entityId: id, after: { format: mimeType, taille: body.length }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getProduct(auth, id);
}

export async function removeImage(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id, companyId: auth.companyId }, select: { imageUrl: true } });
    if (!product) throw notFound();
    await tx.productImage.deleteMany({ where: { productId: id } });
    await tx.product.update({ where: { id }, data: { imageUrl: null } });
    if (product.imageUrl) {
      await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "product.image_removed", entityType: "Product", entityId: id, meta }, tx);
    }
  }, TX_OPTIONS);
  return getProduct(auth, id);
}

export function getImage(productId: string) {
  return prisma.productImage.findUnique({ where: { productId }, select: { data: true, mimeType: true, updatedAt: true } });
}

// ---------------------------------------------------------------------------
// Export CSV (séparateur « ; » et BOM UTF-8 : s'ouvre directement dans Excel en français)
// ---------------------------------------------------------------------------

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csvNumber = (n: number) => String(n).replace(".", ",");

export async function exportProductsCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listProductsQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows: ProductDto[] = [];
  for (let page = 1; ; page++) {
    const batch = await listProducts(auth, { ...query, page, pageSize: 100 });
    rows.push(...batch.items);
    if (page >= batch.pageCount) break;
  }
  const header = [
    "Référence", "Désignation", "Catégorie", "Unité", "Code-barres",
    "Prix d'achat (GNF)", "Prix de vente (GNF)", "Coût moyen (GNF)", "Seuil d'alerte", "Stock", "Valeur du stock (GNF)", "Suivi du stock", "État",
  ];
  const lines = rows.map((p) =>
    [
      p.reference, p.name, p.category?.name ?? "", p.unit?.symbol ?? "", p.barcode ?? "",
      p.purchasePrice, p.salePrice, p.stock.averageCost, csvNumber(p.alertThreshold),
      p.trackStock ? csvNumber(p.stock.quantity) : "", p.trackStock ? p.stock.value : "",
      p.trackStock ? "Oui" : "Non", p.archivedAt ? "Archivé" : "Actif",
    ].map(csvCell).join(";"),
  );
  return `﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}
