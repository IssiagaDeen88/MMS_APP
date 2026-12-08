import { OFFLINE_MAX_AGE_DAYS, offlineSaleSchema, offlineServiceOrderSchema, type DiscountInput } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import type { RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { notify } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { isSessionExpired } from "../cash/cash-auto-close.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { productSelect, toProduct } from "../products/products.service.js";
import { cartInclude, companyPricing, newCartData } from "../sales/cart.service.js";
import { CHECKOUT_TX, checkoutCart, getSale } from "../sales/sales.service.js";
import { createServiceOrder, getServiceOrder, listAssignees } from "../services/service-orders.service.js";

/**
 * Opérations enregistrées hors connexion par l'application mobile (section 7.1).
 *
 * Le téléphone les envoie au retour d'Internet, dans leur ordre de création. Le serveur revérifie tout,
 * comme pour une opération faite en ligne (droits, stock, plafond de remise, caisse ouverte) :
 * - une vente passe par la même validation que la caisse (facture numérotée, stock, paiements, audit) ;
 * - renvoyée deux fois (réseau coupé pendant l'envoi), une opération ne crée qu'une vente ou une prestation ;
 * - prix : celui affiché au vendeur est accepté s'il est le prix actuel, ou s'il était le prix en vigueur au
 *   moment de la vente (changements de prix lus dans le journal d'audit) ; sinon il faut le droit de modifier les prix ;
 * - la vente garde son heure réelle et va dans la session de caisse ouverte à ce moment, ou à défaut dans
 *   la session ouverte actuelle du vendeur ; sans caisse ouverte, elle attend (code NO_CASH_SESSION) ;
 * - hors ligne, une vente est payée en totalité (pas de vente à crédit) ;
 * - stock insuffisant à l'arrivée (un collègue a vendu entre-temps) : la vente est refusée et les
 *   responsables du stock sont prévenus ; une fois le stock corrigé, le vendeur la renvoie.
 */

/** Moment réel de l'opération : ni dans le futur (heure du téléphone fausse), ni trop ancien. */
function checkOccurredAt(value: string, now = new Date()): Date {
  const at = new Date(value);
  if (at.getTime() > now.getTime() + 5 * 60_000) {
    throw new HttpError(400, "INVALID_DATE", "La date de l'opération est dans le futur : vérifiez la date et l'heure du téléphone.");
  }
  if (at.getTime() < now.getTime() - OFFLINE_MAX_AGE_DAYS * 86_400_000) {
    throw new HttpError(409, "OFFLINE_TOO_OLD", `Opération enregistrée hors ligne il y a plus de ${OFFLINE_MAX_AGE_DAYS} jours : elle n'est plus acceptée.`);
  }
  return at;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Prix de vente d'un produit à un moment donné : celui d'avant le premier changement de prix postérieur. */
async function priceAt(tx: Prisma.TransactionClient, companyId: string, productId: string, at: Date, current: number): Promise<number> {
  const changes = await tx.auditLog.findMany({
    where: { companyId, entityType: "Product", entityId: productId, action: "product.update", createdAt: { gt: at } },
    orderBy: { createdAt: "asc" },
    select: { before: true },
  });
  for (const c of changes) {
    const before = c.before as { salePrice?: unknown } | null;
    if (before && typeof before.salePrice === "number") return before.salePrice;
  }
  return current;
}

/** Session de caisse de la vente : celle du moment de la vente si elle est encore ouverte, sinon l'actuelle. */
async function sessionFor(tx: Prisma.TransactionClient, auth: AuthContext, cashSessionId: string | null | undefined) {
  if (cashSessionId) {
    const s = await tx.cashSession.findFirst({ where: { id: cashSessionId, openedById: auth.userId, status: "OPEN" }, select: { id: true, openedAt: true } });
    if (s && !(await isSessionExpired(s, auth.companyId))) return s;
  }
  return findOpenSession(tx, auth);
}

const discountColumns = (d: DiscountInput | null | undefined) => ({
  pct: d?.type === "percent" ? d.value : null,
  amount: BigInt(d?.type === "amount" ? d.value : 0),
});

async function existingSale(auth: AuthContext, key: string) {
  const sale = await prisma.sale.findUnique({ where: { idempotencyKey: key }, select: { id: true, sellerId: true } });
  if (!sale) return null;
  if (sale.sellerId !== auth.userId) throw new HttpError(409, "OFFLINE_CONFLICT", "Cette opération a déjà été enregistrée par un autre utilisateur.");
  return { duplicate: true, sale: await getSale(auth, sale.id) };
}

/** POST /api/v1/offline/sales */
export async function syncOfflineSale(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = offlineSaleSchema.parse(rawInput);
  const key = `offline:${input.clientId}`;
  const already = await existingSale(auth, key);
  if (already) return already;

  const occurredAt = checkOccurredAt(input.occurredAt);
  const paid = input.payments.reduce((sum, p) => sum + p.amount, 0);
  if (paid !== input.expectedTotal) {
    throw new HttpError(400, "OFFLINE_CREDIT", "Hors connexion, une vente doit être payée en totalité : la vente à crédit demande une connexion.");
  }

  try {
    const saleId = await prisma.$transaction(async (tx) => {
      const session = await sessionFor(tx, auth, input.cashSessionId);
      if (!session) throw new HttpError(409, "NO_CASH_SESSION", "Ouvrez votre caisse : les ventes faites hors connexion seront alors enregistrées.");

      const products = new Map(
        (await tx.product.findMany({ where: { companyId: auth.companyId, id: { in: input.items.map((i) => i.productId) } }, select: { id: true, name: true, salePrice: true } })).map(
          (p) => [p.id, p],
        ),
      );
      if (input.customerId) {
        const customer = await tx.customer.findFirst({ where: { id: input.customerId, companyId: auth.companyId }, select: { archivedAt: true, name: true } });
        if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.");
        if (customer.archivedAt) throw new HttpError(409, "CUSTOMER_ARCHIVED", `Le client « ${customer.name} » a été archivé.`);
      }

      // Prix affichés au vendeur : prix actuel, prix en vigueur au moment de la vente, ou prix modifié (droit requis).
      const lines: { inForce: boolean; data: Prisma.CartItemCreateWithoutCartInput }[] = [];
      for (const [index, item] of input.items.entries()) {
        const product = products.get(item.productId);
        if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Un article de la vente n'existe plus.");
        const current = Number(product.salePrice);
        let overridden = false;
        let inForce = false;
        if (item.unitPrice !== current) {
          overridden = true;
          inForce = item.unitPrice === (await priceAt(tx, auth.companyId, product.id, occurredAt, current));
          if (!inForce && !auth.permissions.has("sales.price_override")) {
            throw new HttpError(409, "PRICE_CHANGED", `Le prix de « ${product.name} » n'est pas le bon (${item.unitPrice} GNF au lieu de ${current} GNF) : vous n'avez pas le droit de modifier les prix.`);
          }
        }
        const d = discountColumns(item.discount);
        lines.push({ inForce, data: { product: { connect: { id: product.id } }, quantity: item.quantity, unitPrice: BigInt(item.unitPrice), priceOverridden: overridden, discountPct: d.pct, discountAmount: d.amount, sortOrder: index } });
      }

      const global = discountColumns(input.discount);
      const cart = await tx.cart.create({
        data: {
          ...(await newCartData(tx, auth)),
          status: "ON_HOLD",
          label: "Vente hors ligne",
          customerId: input.customerId ?? null,
          globalDiscountPct: global.pct,
          globalDiscount: global.amount,
          items: { create: lines.map((l) => l.data) },
        },
        include: cartInclude,
      });
      const pricesInForce = new Set(cart.items.filter((item) => lines[item.sortOrder]?.inForce).map((item) => item.id));

      return checkoutCart(tx, auth, cart, { payments: input.payments, expectedTotal: input.expectedTotal, note: input.note }, meta, {
        sessionId: session.id,
        occurredAt,
        idempotencyKey: key,
        pricesInForce,
      });
    }, CHECKOUT_TX);
    return { duplicate: false, sale: await getSale(auth, saleId) };
  } catch (err) {
    // Envoi simultané de la même opération : l'autre requête l'a enregistrée.
    if (isUniqueViolation(err)) {
      const again = await existingSale(auth, key);
      if (again) return again;
    }
    if (err instanceof HttpError && err.code === "INSUFFICIENT_STOCK") await warnStockRefusal(auth, input.clientId, err);
    throw err;
  }
}

/** Vente hors ligne refusée faute de stock : les responsables du stock sont prévenus (une seule fois par vente). */
async function warnStockRefusal(auth: AuthContext, clientId: string, err: HttpError) {
  const seller = await prisma.user.findUnique({ where: { id: auth.userId }, select: { fullName: true } });
  const productId = (err.details as { productId?: string } | undefined)?.productId;
  await notify(prisma, {
    companyId: auth.companyId,
    type: "offline_refused",
    title: "Vente hors ligne refusée : stock insuffisant",
    body: `${err.message} Vendeur : ${seller?.fullName ?? "—"}. L'article a été remis au client : corrigez le stock, puis le vendeur renverra la vente.`,
    link: productId ? `/produits/${productId}` : null,
    key: `offline:${clientId}`,
    to: { permission: "stock.adjust", admins: true },
  });
}

/** POST /api/v1/offline/service-orders */
export async function syncOfflineServiceOrder(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const { clientId, occurredAt: when, ...order } = offlineServiceOrderSchema.parse(rawInput);
  const existing = async () => {
    const row = await prisma.serviceOrder.findUnique({ where: { offlineId: clientId }, select: { id: true, createdById: true } });
    if (!row) return null;
    if (row.createdById !== auth.userId) throw new HttpError(409, "OFFLINE_CONFLICT", "Cette opération a déjà été enregistrée par un autre utilisateur.");
    return { duplicate: true, order: await getServiceOrder(auth, row.id) };
  };
  const already = await existing();
  if (already) return already;

  const occurredAt = checkOccurredAt(when);
  try {
    return { duplicate: false, order: await createServiceOrder(auth, order, meta, { offlineId: clientId, occurredAt }) };
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await existing();
      if (again) return again;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Copie locale pour le travail hors connexion
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/offline/catalog : tout ce dont le téléphone a besoin pour vendre et créer des prestations sans
 * réseau, en une seule fois et selon les droits de l'utilisateur : articles (prix, codes-barres, stock
 * indicatif), clients, services, employés, modes de paiement, règles de prix et sa caisse ouverte.
 */
export async function getOfflineCatalog(auth: AuthContext) {
  const can = (code: Parameters<AuthContext["permissions"]["has"]>[0]) => auth.permissions.has(code);
  const sells = can("sales.create");
  const createsServices = can("services.create");

  const [products, customers, services, assignees, methods, pricing, session] = await Promise.all([
    sells || can("products.view")
      ? prisma.product.findMany({ where: { companyId: auth.companyId, archivedAt: null, isActive: true }, select: productSelect, orderBy: { name: "asc" } })
      : [],
    can("customers.view")
      ? prisma.customer.findMany({ where: { companyId: auth.companyId, archivedAt: null }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" } })
      : [],
    createsServices
      ? prisma.service.findMany({ where: { companyId: auth.companyId, isActive: true }, select: { id: true, name: true, price: true, category: { select: { name: true } } }, orderBy: { name: "asc" } })
      : [],
    createsServices && can("services.assign") ? listAssignees(auth) : [],
    sells
      ? prisma.paymentMethod.findMany({ where: { companyId: auth.companyId, isActive: true }, select: { id: true, name: true, kind: true, requiresReference: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })
      : [],
    companyPricing(prisma, auth.companyId),
    sells ? findOpenSession(prisma, auth) : null,
  ]);

  return {
    generatedAt: new Date().toISOString(),
    products: products.map(toProduct).map((p) => ({
      id: p.id,
      name: p.name,
      reference: p.reference,
      barcode: p.barcode,
      salePrice: p.salePrice,
      unit: p.unit ? { symbol: p.unit.symbol, allowsDecimal: p.unit.allowsDecimal } : null,
      category: p.category?.name ?? null,
      trackStock: p.trackStock,
      stock: p.trackStock ? p.stock.quantity : null,
      stockStatus: p.stockStatus,
    })),
    customers,
    services: services.map((s) => ({ id: s.id, name: s.name, price: Number(s.price), category: s.category?.name ?? null })),
    assignees,
    paymentMethods: methods,
    pricing: { ...pricing, canOverrideDiscount: can("sales.discount_override"), canOverridePrice: can("sales.price_override") },
    cashSession: session ? { id: session.id, openedAt: session.openedAt.toISOString() } : null,
  };
}
