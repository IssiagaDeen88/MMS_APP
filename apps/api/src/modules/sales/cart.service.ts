import {
  addCartItemSchema,
  discountApprovalSchema,
  formatGnf,
  priceCart,
  posProductSearchSchema,
  updateCartItemSchema,
  updateCartSchema,
  type DiscountInput,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { notify } from "../../lib/notifications.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { computeEffectivePermissions } from "../auth/permissions.service.js";
import { productSelect, toProduct } from "../products/products.service.js";

/**
 * Panier (section 4.2), enregistré sur le serveur à chaque modification : il survit à une fermeture
 * de page ou à une coupure. Aucun effet sur le stock ni sur la caisse tant qu'il n'est pas validé.
 * Chaque utilisateur a au plus un panier « en cours » (OPEN) et autant de paniers « en attente »
 * (ON_HOLD) qu'il veut. Un panier abandonné est conservé pour contrôle.
 */

type Db = Prisma.TransactionClient;

/** Prestation d'une ligne de panier (panier mixte). */
const serviceSelect = { id: true, name: true, price: true, isActive: true, category: { select: { name: true } } } satisfies Prisma.ServiceSelect;

/** Désignation d'une ligne (produit ou prestation). */
export const lineName = (item: { product: { name: string } | null; service: { name: string } | null }) => item.product?.name ?? item.service?.name ?? "Article";

export const cartInclude = {
  customer: { select: { id: true, name: true, phone: true, balance: true, creditLimit: true, archivedAt: true } },
  items: {
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: {
      product: { select: { ...productSelect, unit: { select: { id: true, name: true, symbol: true, allowsDecimal: true } } } },
      service: { select: serviceSelect },
    },
  },
} satisfies Prisma.CartInclude;
export type CartRow = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

const notFound = () => new HttpError(404, "CART_NOT_FOUND", "Panier introuvable.");
const ACTIVE = ["OPEN", "ON_HOLD"] as const;

export async function companyPricing(db: Db, companyId: string) {
  const c = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { vatEnabled: true, vatRate: true, defaultMaxDiscountPct: true, allowNegativeStock: true },
  });
  return { vatEnabled: c.vatEnabled, vatRate: Number(c.vatRate), maxDiscountPct: Number(c.defaultMaxDiscountPct), allowNegativeStock: c.allowNegativeStock };
}

/** Prix du catalogue d'une ligne : prix de vente du produit ou tarif de la prestation. */
export const catalogPrice = (item: CartRow["items"][number]): bigint | null => item.product?.salePrice ?? item.service?.price ?? null;

/**
 * Prix repris de la fiche produit (ou du catalogue des services) : une ligne dont le prix n'a pas été
 * modifié à la main suit le prix actuel (mis à jour dans le panier).
 */
async function refreshPrices(db: Db, cart: CartRow) {
  for (const item of cart.items) {
    const price = catalogPrice(item);
    if (!item.priceOverridden && price !== null && item.unitPrice !== price) {
      await db.cartItem.update({ where: { id: item.id }, data: { unitPrice: price } });
      item.unitPrice = price;
    }
  }
}

const discountOf = (pct: Prisma.Decimal | null, amount: bigint): DiscountInput | null =>
  pct !== null ? { type: "percent", value: Number(pct) } : amount > 0n ? { type: "amount", value: Number(amount) } : null;

/** Panier mis en forme : lignes, stock disponible, totaux, contrôle du plafond de remise. */
export async function toCartDto(db: Db, auth: AuthContext, cart: CartRow) {
  const company = await companyPricing(db, auth.companyId);
  const priced = priceCart({
    lines: cart.items.map((i) => ({
      quantity: Number(i.quantity),
      unitPrice: Number(i.unitPrice),
      discountPct: i.discountPct === null ? null : Number(i.discountPct),
      discountAmount: Number(i.discountAmount),
    })),
    globalDiscountPct: cart.globalDiscountPct === null ? null : Number(cart.globalDiscountPct),
    globalDiscountAmount: Number(cart.globalDiscount),
    vatEnabled: company.vatEnabled,
    vatRate: company.vatRate,
  });

  const approver = cart.discountApprovedById
    ? await db.user.findUnique({ where: { id: cart.discountApprovedById }, select: { fullName: true } })
    : null;
  const canOverride = auth.permissions.has("sales.discount_override");
  const approvedPct = cart.discountApprovedPct === null ? null : Number(cart.discountApprovedPct);
  const overLimit = priced.discountPct > company.maxDiscountPct + 1e-9;

  const lines = cart.items.map((item, index) => {
    const product = item.product ? toProduct(item.product) : null;
    const quantity = Number(item.quantity);
    const available = product?.trackStock ? product.stock.quantity : null;
    return {
      id: item.id,
      /** product : article du stock ; service : prestation (pas de stock, fiche de prestation créée à la vente). */
      kind: item.serviceId ? ("service" as const) : ("product" as const),
      service: item.service && { id: item.service.id, name: item.service.name, category: item.service.category?.name ?? null, price: Number(item.service.price), archived: !item.service.isActive },
      product: product && {
        id: product.id,
        name: product.name,
        reference: product.reference,
        imageUrl: product.imageUrl,
        unit: product.unit,
        trackStock: product.trackStock,
        salePrice: product.salePrice,
        archived: product.archivedAt !== null,
      },
      quantity,
      unitPrice: Number(item.unitPrice),
      priceOverridden: item.priceOverridden,
      discount: discountOf(item.discountPct, item.discountAmount),
      ...priced.lines[index]!,
      /** Stock disponible (null : stock non suivi). */
      available,
      insufficientStock: available !== null && quantity > available && !company.allowNegativeStock,
    };
  });

  const customer = cart.customer && {
    id: cart.customer.id,
    name: cart.customer.name,
    phone: cart.customer.phone,
    balance: Number(cart.customer.balance),
    creditLimit: Number(cart.customer.creditLimit),
    availableCredit: Math.max(0, Number(cart.customer.creditLimit) - Number(cart.customer.balance)),
  };

  return {
    id: cart.id,
    status: cart.status,
    label: cart.label,
    /** Panier issu d'un devis : ses prix s'appliquent. */
    quoteId: cart.quoteId,
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
    customer,
    lines,
    globalDiscountInput: discountOf(cart.globalDiscountPct, cart.globalDiscount),
    totals: {
      itemsCount: lines.reduce((s, l) => s + l.quantity, 0),
      linesCount: lines.length,
      subtotal: priced.subtotal,
      lineDiscounts: priced.lineDiscounts,
      globalDiscount: priced.globalDiscount,
      discountTotal: priced.discountTotal,
      total: priced.total,
      vatTotal: priced.vatTotal,
      vatRate: priced.vatRate,
    },
    discount: {
      pct: priced.discountPct,
      maxPct: company.maxDiscountPct,
      canOverride,
      approvedPct,
      approvedBy: approver?.fullName ?? null,
      /** Remise au-delà du plafond, ni permise à l'utilisateur ni autorisée par un responsable. */
      needsApproval: overLimit && !canOverride && !(approvedPct !== null && approvedPct + 1e-9 >= priced.discountPct),
    },
    warnings: {
      insufficientStock: lines.some((l) => l.insufficientStock),
      /** Produit ou prestation qui n'est plus proposé. */
      unavailableProducts: lines.some((l) => (l.kind === "service" ? !l.service || l.service.archived : !l.product || l.product.archived)),
    },
    priced,
  };
}
export type CartDto = Awaited<ReturnType<typeof toCartDto>>;

/**
 * Verrou par utilisateur (jusqu'à la fin de la transaction) : « trouver ou créer le panier en cours »,
 * « nouveau panier » et « reprendre un panier » passent l'un après l'autre. Sans lui, deux onglets
 * ou deux requêtes simultanées pourraient créer deux paniers en cours (aussi interdit en base).
 */
export async function lockUserCarts(db: Db, auth: AuthContext) {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`carts:${auth.userId}`}))`;
}

/**
 * Le panier en cours laisse la place (nouveau panier, reprise d'un panier en attente) :
 * mis en attente s'il contient des articles, supprimé s'il est vide (il n'a rien à conserver).
 */
export async function setAsideOpenCarts(db: Db, auth: AuthContext, exceptId?: string) {
  const where = { companyId: auth.companyId, userId: auth.userId, status: "OPEN" as const, ...(exceptId && { id: { not: exceptId } }) };
  await db.cart.deleteMany({ where: { ...where, items: { none: {} } } });
  await db.cart.updateMany({ where, data: { status: "ON_HOLD" } });
}

/** Panier de l'utilisateur, verrouillé pour la durée de la transaction. */
export async function lockCart(db: Db, auth: AuthContext, id: string): Promise<CartRow> {
  const [row] = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "carts" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid AND "userId" = ${auth.userId}::uuid FOR UPDATE`;
  if (!row) throw notFound();
  return db.cart.findUniqueOrThrow({ where: { id }, include: cartInclude });
}

const assertEditable = (cart: { status: string }) => {
  if (cart.status === "CONVERTED") throw new HttpError(409, "CART_CONVERTED", "Ce panier a déjà été validé en vente.");
  if (cart.status === "ABANDONED") throw new HttpError(409, "CART_ABANDONED", "Ce panier a été abandonné.");
};

/** Modifie un panier dans une transaction, puis renvoie son état complet (prix mis à jour). */
async function mutateCart(auth: AuthContext, id: string, change: (tx: Db, cart: CartRow) => Promise<void>) {
  return prisma.$transaction(async (tx) => {
    await lockUserCarts(tx, auth);
    const cart = await lockCart(tx, auth, id);
    assertEditable(cart);
    await change(tx, cart);
    await tx.cart.update({ where: { id }, data: { updatedAt: new Date() } });
    const fresh = await tx.cart.findUniqueOrThrow({ where: { id }, include: cartInclude });
    await refreshPrices(tx, fresh);
    return toCartDto(tx, auth, fresh);
  }, TX_OPTIONS);
}

// ---------------------------------------------------------------------------
// Paniers
// ---------------------------------------------------------------------------

/** Paniers en cours et en attente de l'utilisateur. */
export async function listCarts(auth: AuthContext) {
  const carts = await prisma.cart.findMany({
    where: { companyId: auth.companyId, userId: auth.userId, status: { in: [...ACTIVE] } },
    include: cartInclude,
    orderBy: [{ updatedAt: "desc" }],
  });
  const result = [];
  for (const cart of carts) {
    const dto = await toCartDto(prisma, auth, cart);
    result.push({ id: dto.id, status: dto.status, label: dto.label, customer: dto.customer?.name ?? null, linesCount: dto.totals.linesCount, total: dto.totals.total, updatedAt: dto.updatedAt });
  }
  return result;
}

/** Panier en cours (créé s'il n'y en a pas). */
export async function getCurrentCart(auth: AuthContext) {
  return prisma.$transaction(async (tx) => {
    await lockUserCarts(tx, auth);
    let cart = await tx.cart.findFirst({ where: { companyId: auth.companyId, userId: auth.userId, status: "OPEN" }, orderBy: { updatedAt: "desc" }, include: cartInclude });
    if (!cart) cart = await tx.cart.create({ data: await newCartData(tx, auth), include: cartInclude });
    await refreshPrices(tx, cart);
    return toCartDto(tx, auth, cart);
  }, TX_OPTIONS);
}

export async function newCartData(tx: Db, auth: AuthContext) {
  const branch = auth.branchId ?? (await tx.branch.findFirstOrThrow({ where: { companyId: auth.companyId, isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } })).id;
  return { companyId: auth.companyId, branchId: branch, userId: auth.userId };
}

/** Nouveau panier : le panier en cours est mis en attente (servir un autre client) ; vide, il est supprimé. */
export async function createCart(auth: AuthContext) {
  return prisma.$transaction(async (tx) => {
    await lockUserCarts(tx, auth);
    await setAsideOpenCarts(tx, auth);
    const cart = await tx.cart.create({ data: await newCartData(tx, auth), include: cartInclude });
    return toCartDto(tx, auth, cart);
  }, TX_OPTIONS);
}

export async function getCart(auth: AuthContext, id: string) {
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findFirst({ where: { id, companyId: auth.companyId, userId: auth.userId }, include: cartInclude });
    if (!cart) throw notFound();
    if (cart.status === "OPEN" || cart.status === "ON_HOLD") await refreshPrices(tx, cart);
    return toCartDto(tx, auth, cart);
  }, TX_OPTIONS);
}

export async function updateCart(auth: AuthContext, id: string, rawInput: unknown) {
  const input = updateCartSchema.parse(rawInput);
  return mutateCart(auth, id, async (tx, cart) => {
    const data: Prisma.CartUncheckedUpdateInput = {};
    if (input.customerId !== undefined) {
      if (input.customerId) {
        const customer = await tx.customer.findFirst({ where: { id: input.customerId, companyId: auth.companyId }, select: { archivedAt: true, name: true } });
        if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.");
        if (customer.archivedAt) throw new HttpError(409, "CUSTOMER_ARCHIVED", `Le client « ${customer.name} » est archivé.`);
      }
      data.customerId = input.customerId;
    }
    if (input.label !== undefined) data.label = input.label;
    if (input.discount !== undefined) {
      data.globalDiscountPct = input.discount?.type === "percent" ? input.discount.value : null;
      data.globalDiscount = BigInt(input.discount?.type === "amount" ? input.discount.value : 0);
    }
    if (input.status && input.status !== cart.status) {
      // Reprendre un panier : celui qui était en cours passe en attente.
      if (input.status === "OPEN") {
        await setAsideOpenCarts(tx, auth, id);
      }
      data.status = input.status;
    }
    await tx.cart.update({ where: { id }, data });
  });
}

/** Panier abandonné : conservé dans l'historique pour contrôle. */
export async function abandonCart(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const cart = await lockCart(tx, auth, id);
    assertEditable(cart);
    await tx.cart.update({ where: { id }, data: { status: "ABANDONED" } });
    if (cart.items.length > 0) {
      const dto = await toCartDto(tx, auth, cart);
      await writeAudit(
        {
          companyId: auth.companyId,
          userId: auth.userId,
          action: "sale.cart_abandon",
          entityType: "Cart",
          entityId: id,
          after: { lignes: dto.totals.linesCount, total: dto.totals.total, articles: dto.lines.slice(0, 10).map((l) => `${l.quantity} × ${l.product?.name ?? l.service?.name ?? "?"}`) },
          meta,
        },
        tx,
      );
    }
  }, TX_OPTIONS);
  return getCurrentCart(auth);
}

// ---------------------------------------------------------------------------
// Lignes
// ---------------------------------------------------------------------------

async function assertSellable(tx: Db, auth: AuthContext, productId: string) {
  const product = await tx.product.findFirst({ where: { id: productId, companyId: auth.companyId }, select: { name: true, archivedAt: true, isActive: true, salePrice: true, unit: { select: { allowsDecimal: true, symbol: true } } } });
  if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
  if (product.archivedAt || !product.isActive) throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${product.name} » n'est plus en vente.`);
  return product;
}

function assertQuantity(product: { name: string; unit: { allowsDecimal: boolean; symbol: string } | null }, quantity: number) {
  if (product.unit && !product.unit.allowsDecimal && !Number.isInteger(quantity)) {
    throw new HttpError(400, "INVALID_QUANTITY", `« ${product.name} » se vend en ${product.unit.symbol} entiers : pas de décimales.`);
  }
}

async function assertOffered(tx: Db, auth: AuthContext, serviceId: string) {
  const service = await tx.service.findFirst({ where: { id: serviceId, companyId: auth.companyId }, select: { name: true, isActive: true, price: true } });
  if (!service) throw new HttpError(404, "SERVICE_NOT_FOUND", "Service introuvable.");
  if (!service.isActive) throw new HttpError(409, "SERVICE_INACTIVE", `Le service « ${service.name} » n'est plus proposé.`);
  return service;
}

/** Une prestation se compte en unités entières. */
function assertServiceQuantity(name: string, quantity: number) {
  if (!Number.isInteger(quantity)) throw new HttpError(400, "INVALID_QUANTITY", `« ${name} » se compte en unités entières : pas de décimales.`);
}

/** Ajout d'un article ou d'une prestation (scanné ou choisi deux fois : la quantité augmente). */
export async function addItem(auth: AuthContext, id: string, rawInput: unknown) {
  const input = addCartItemSchema.parse(rawInput);
  return mutateCart(auth, id, async (tx, cart) => {
    const sortOrder = cart.items.reduce((m, i) => Math.max(m, i.sortOrder), 0) + 1;
    if (input.serviceId) {
      const service = await assertOffered(tx, auth, input.serviceId);
      const existing = cart.items.find((i) => i.serviceId === input.serviceId);
      const quantity = (existing ? Number(existing.quantity) : 0) + input.quantity;
      assertServiceQuantity(service.name, quantity);
      if (existing) await tx.cartItem.update({ where: { id: existing.id }, data: { quantity } });
      else await tx.cartItem.create({ data: { cartId: id, serviceId: input.serviceId, quantity, unitPrice: service.price, sortOrder } });
      return;
    }
    const product = await assertSellable(tx, auth, input.productId!);
    const existing = cart.items.find((i) => i.productId === input.productId);
    const quantity = Math.round(((existing ? Number(existing.quantity) : 0) + input.quantity) * 1000) / 1000;
    assertQuantity(product, quantity);
    if (existing) await tx.cartItem.update({ where: { id: existing.id }, data: { quantity } });
    else await tx.cartItem.create({ data: { cartId: id, productId: input.productId, quantity, unitPrice: product.salePrice, sortOrder } });
  });
}

export async function updateItem(auth: AuthContext, id: string, itemId: string, rawInput: unknown) {
  const input = updateCartItemSchema.parse(rawInput);
  return mutateCart(auth, id, async (tx, cart) => {
    const item = cart.items.find((i) => i.id === itemId);
    if (!item) throw new HttpError(404, "CART_ITEM_NOT_FOUND", "Ligne introuvable.");
    const data: Prisma.CartItemUpdateInput = {};
    if (input.quantity !== undefined) {
      if (item.productId) assertQuantity(await assertSellable(tx, auth, item.productId), input.quantity);
      if (item.serviceId) assertServiceQuantity((await assertOffered(tx, auth, item.serviceId)).name, input.quantity);
      data.quantity = input.quantity;
    }
    if (input.unitPrice !== undefined) {
      const price = catalogPrice(item);
      const catalog = price === null ? null : Number(price);
      if (input.unitPrice === catalog) {
        data.unitPrice = BigInt(input.unitPrice);
        data.priceOverridden = false;
      } else {
        if (!auth.permissions.has("sales.price_override")) {
          throw new HttpError(403, "PRICE_OVERRIDE_FORBIDDEN", "Vous n'avez pas l'autorisation de modifier le prix de vente.");
        }
        data.unitPrice = BigInt(input.unitPrice);
        data.priceOverridden = true;
      }
    }
    if (input.discount !== undefined) {
      data.discountPct = input.discount?.type === "percent" ? input.discount.value : null;
      data.discountAmount = BigInt(input.discount?.type === "amount" ? input.discount.value : 0);
    }
    await tx.cartItem.update({ where: { id: itemId }, data });
  });
}

export async function removeItem(auth: AuthContext, id: string, itemId: string) {
  return mutateCart(auth, id, async (tx, cart) => {
    if (!cart.items.some((i) => i.id === itemId)) throw new HttpError(404, "CART_ITEM_NOT_FOUND", "Ligne introuvable.");
    await tx.cartItem.delete({ where: { id: itemId } });
  });
}

/** Vider le panier (lignes, remise globale et autorisation de remise). */
export async function clearCart(auth: AuthContext, id: string) {
  return mutateCart(auth, id, async (tx) => {
    await tx.cartItem.deleteMany({ where: { cartId: id } });
    await tx.cart.update({
      where: { id },
      data: { globalDiscount: 0n, globalDiscountPct: null, discountApprovedById: null, discountApprovedPct: null, discountApprovedAt: null },
    });
  });
}

// ---------------------------------------------------------------------------
// Remise au-delà du plafond : validation sur place par un responsable
// ---------------------------------------------------------------------------

export async function approveDiscount(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = discountApprovalSchema.parse(rawInput);
  const candidates = await prisma.user.findMany({ where: { companyId: auth.companyId, OR: [{ username: input.login }, { email: input.login }] }, take: 2 });
  const manager = candidates.find((u) => u.username === input.login) ?? candidates[0];
  const refused = async (message: string) => {
    await writeAudit({
      companyId: auth.companyId,
      userId: auth.userId,
      action: "sale.discount_refused",
      entityType: "Cart",
      entityId: id,
      after: { responsable: input.login, motif: message },
      meta,
    });
    return new HttpError(403, "APPROVAL_REFUSED", message);
  };
  if (!manager || manager.status !== "ACTIVE" || (manager.lockedUntil && manager.lockedUntil > new Date()) || !(await verifyPassword(manager.passwordHash, input.password))) {
    throw await refused("Identifiant ou mot de passe du responsable incorrect.");
  }
  if (manager.id === auth.userId) throw await refused("La remise doit être autorisée par un autre responsable.");
  const rights = await computeEffectivePermissions(manager.id);
  if (!rights.permissions.has("sales.discount_override")) throw await refused(`${manager.fullName} n'a pas le droit d'accorder une remise au-delà du plafond.`);

  return mutateCart(auth, id, async (tx, cart) => {
    const dto = await toCartDto(tx, auth, cart);
    await tx.cart.update({ where: { id }, data: { discountApprovedById: manager.id, discountApprovedPct: Math.ceil(dto.discount.pct * 100) / 100, discountApprovedAt: new Date() } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: manager.id,
        action: "sale.discount_approval",
        entityType: "Cart",
        entityId: id,
        after: { vendeur: auth.userId, remisePct: dto.discount.pct, plafondPct: dto.discount.maxPct, montant: dto.totals.discountTotal },
        meta,
      },
      tx,
    );
    const seller = await tx.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { fullName: true } });
    const pct = (v: number) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
    await notify(tx, {
      companyId: auth.companyId,
      type: "unusual_discount",
      title: `Remise au-delà du plafond : ${pct(dto.discount.pct)}`,
      body: `Autorisée par ${manager.fullName} pour ${seller.fullName} (plafond : ${pct(dto.discount.maxPct)}, remise : ${formatGnf(dto.totals.discountTotal)}).`,
      link: `/journal?action=sale.discount_approval`,
      to: { admins: true },
      excludeUserId: manager.id,
    });
  });
}

// ---------------------------------------------------------------------------
// Recherche d'articles pour la caisse
// ---------------------------------------------------------------------------

/**
 * Nom, référence ou code-barres ; un code-barres ou une référence exacte passe en premier.
 * Les prestations du catalogue (nom, catégorie) suivent les produits (kind « service », panier mixte).
 */
export async function searchProducts(auth: AuthContext, rawQuery: unknown) {
  const { q } = posProductSearchSchema.parse(rawQuery);
  const services = await prisma.service.findMany({
    where: { companyId: auth.companyId, isActive: true, OR: [{ name: { contains: q, mode: "insensitive" } }, { category: { name: { contains: q, mode: "insensitive" } } }] },
    select: serviceSelect,
    orderBy: { name: "asc" },
    take: 10,
  });
  const rows = await prisma.product.findMany({
    where: {
      companyId: auth.companyId,
      archivedAt: null,
      isActive: true,
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { reference: { contains: q, mode: "insensitive" } },
        { barcode: { equals: q, mode: "insensitive" } },
        { category: { name: { contains: q, mode: "insensitive" } } },
      ],
    },
    select: productSelect,
    orderBy: { name: "asc" },
    take: 30,
  });
  const lower = q.toLowerCase();
  const products = rows
    .map(toProduct)
    .map((p) => ({
      kind: "product" as const,
      id: p.id,
      name: p.name,
      reference: p.reference,
      barcode: p.barcode,
      imageUrl: p.imageUrl,
      salePrice: p.salePrice,
      unit: p.unit,
      category: p.category?.name ?? null,
      trackStock: p.trackStock,
      stock: p.trackStock ? p.stock.quantity : null,
      stockStatus: p.stockStatus,
      exact: p.barcode?.toLowerCase() === lower || p.reference.toLowerCase() === lower,
    }))
    .sort((a, b) => Number(b.exact) - Number(a.exact))
    .slice(0, 20);
  return [
    ...products,
    ...services.map((s) => ({
      kind: "service" as const,
      id: s.id,
      name: s.name,
      reference: "",
      barcode: null,
      imageUrl: null,
      salePrice: Number(s.price),
      unit: null,
      category: s.category?.name ?? null,
      trackStock: false,
      stock: null,
      stockStatus: "untracked" as const,
      exact: false,
    })),
  ];
}
