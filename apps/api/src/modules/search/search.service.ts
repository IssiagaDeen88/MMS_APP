import { SEARCH_GROUPS, SEARCH_GROUP_LIMIT, formatGnf, globalSearchSchema, type SearchGroupKey, type SearchResultGroup, type SearchResultItem } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Recherche globale : une requête, plusieurs catégories. Chaque catégorie n'est cherchée que si
 * l'utilisateur a le droit de la consulter, avec le même périmètre que la liste du module
 * (« ses propres données » : seulement ses ventes, ses prestations…).
 */

const take = SEARCH_GROUP_LIMIT;
const money = (v: bigint | number) => formatGnf(Number(v));
const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Africa/Conakry" });
const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });

/**
 * Numéro de document : « FAC-2026-000125 » (exact) ou seulement « 125 » (fin du numéro, complétée à 6 chiffres).
 * Renvoie les conditions sur le champ « number » et le test d'égalité exacte.
 */
function numberMatch(q: string) {
  const upper = q.toUpperCase();
  const digits = /^\d{1,6}$/.test(q) ? `-${q.padStart(6, "0")}` : null;
  const where = [{ number: contains(q) }, ...(digits ? [{ number: { endsWith: digits } }] : [])];
  const isExact = (number: string) => number.toUpperCase() === upper || (digits !== null && number.endsWith(digits));
  return { where, isExact };
}

/** Résultats exacts d'abord, en gardant l'ordre de la base pour le reste. */
const exactFirst = <T extends { number: string }>(rows: T[], isExact: (n: string) => boolean) =>
  [...rows].sort((a, b) => Number(isExact(b.number)) - Number(isExact(a.number)));

export async function globalSearch(auth: AuthContext, rawQuery: unknown): Promise<{ q: string; groups: SearchResultGroup[] }> {
  const { q } = globalSearchSchema.parse(rawQuery);
  const can = (p: Parameters<typeof auth.permissions.has>[0]) => auth.permissions.has(p);
  const own = (p: Parameters<typeof auth.scopes.get>[0]) => auth.scopes.get(p) === "own";
  const companyId = auth.companyId;
  const num = numberMatch(q);
  const phoneDigits = q.replace(/\D/g, "");
  const phone = phoneDigits.length >= 3 ? [{ phone: { contains: phoneDigits } }] : [];

  const tasks: Promise<SearchResultGroup | null>[] = [];
  const group = (key: SearchGroupKey, items: SearchResultItem[], exact = false): SearchResultGroup | null =>
    items.length ? { key, label: SEARCH_GROUPS[key], items, exact } : null;

  if (can("products.view")) {
    tasks.push(
      prisma.product
        .findMany({
          where: { companyId, archivedAt: null, OR: [{ name: contains(q) }, { reference: contains(q) }, { barcode: { equals: q, mode: "insensitive" } }] },
          orderBy: { name: "asc" },
          take,
          select: { id: true, name: true, reference: true, barcode: true, salePrice: true },
        })
        .then((rows) =>
          group(
            "products",
            rows.map((p) => ({ id: p.id, title: p.name, subtitle: `${p.reference} · ${money(p.salePrice)}`, link: `/produits/${p.id}` })),
            rows.some((p) => p.barcode?.toLowerCase() === q.toLowerCase() || p.reference.toLowerCase() === q.toLowerCase()),
          ),
        ),
    );
  }

  if (can("customers.view")) {
    tasks.push(
      prisma.customer
        .findMany({ where: { companyId, archivedAt: null, OR: [{ name: contains(q) }, ...phone] }, orderBy: { name: "asc" }, take, select: { id: true, name: true, phone: true, balance: true } })
        .then((rows) =>
          group(
            "customers",
            rows.map((c) => ({
              id: c.id,
              title: c.name,
              subtitle: [c.phone, c.balance > 0n ? `doit ${money(c.balance)}` : null].filter(Boolean).join(" · ") || null,
              link: `/clients/${c.id}`,
            })),
          ),
        ),
    );
  }

  if (can("suppliers.view")) {
    tasks.push(
      prisma.supplier
        .findMany({ where: { companyId, archivedAt: null, OR: [{ name: contains(q) }, ...phone] }, orderBy: { name: "asc" }, take, select: { id: true, name: true, phone: true, balance: true } })
        .then((rows) =>
          group(
            "suppliers",
            rows.map((s) => ({
              id: s.id,
              title: s.name,
              subtitle: [s.phone, s.balance > 0n ? `nous lui devons ${money(s.balance)}` : null].filter(Boolean).join(" · ") || null,
              link: `/fournisseurs/${s.id}`,
            })),
          ),
        ),
    );
  }

  if (can("sales.view")) {
    const where: Prisma.SaleWhereInput = {
      companyId,
      ...(own("sales.view") && { sellerId: auth.userId }),
      OR: [...num.where, { customer: { name: contains(q) } }],
    };
    tasks.push(
      prisma.sale
        .findMany({ where, orderBy: { createdAt: "desc" }, take, select: { id: true, number: true, total: true, status: true, createdAt: true, customer: { select: { name: true } } } })
        .then((rows) => {
          const sorted = exactFirst(rows, num.isExact);
          return group(
            "sales",
            sorted.map((s) => ({
              id: s.id,
              title: `Vente ${s.number}${s.status === "CANCELLED" ? " (annulée)" : ""}`,
              subtitle: `${s.customer?.name ?? "Client comptoir"} · ${money(s.total)} · ${day(s.createdAt)}`,
              link: `/ventes/${s.id}`,
            })),
            sorted.some((s) => num.isExact(s.number)),
          );
        }),
    );
    tasks.push(
      prisma.quote
        .findMany({
          where: { companyId, ...(own("sales.view") && { createdById: auth.userId }), OR: [...num.where, { customer: { name: contains(q) } }] },
          orderBy: { createdAt: "desc" },
          take,
          select: { id: true, number: true, total: true, createdAt: true, customer: { select: { name: true } } },
        })
        .then((rows) => {
          const sorted = exactFirst(rows, num.isExact);
          return group(
            "quotes",
            sorted.map((d) => ({
              id: d.id,
              title: `Devis ${d.number}`,
              subtitle: `${d.customer?.name ?? "Sans client"} · ${money(d.total)} · ${day(d.createdAt)}`,
              link: `/ventes/devis/${d.id}`,
            })),
            sorted.some((d) => num.isExact(d.number)),
          );
        }),
    );
  }

  if (can("services.view")) {
    const scope: Prisma.ServiceOrderWhereInput = own("services.view") ? { OR: [{ assignedToId: auth.userId }, { createdById: auth.userId }] } : {};
    tasks.push(
      prisma.serviceOrder
        .findMany({
          where: { companyId, AND: [scope, { OR: [...num.where, { customer: { name: contains(q) } }, { service: { name: contains(q) } }, { description: contains(q) }] }] },
          orderBy: { createdAt: "desc" },
          take,
          select: { id: true, number: true, total: true, createdAt: true, service: { select: { name: true } }, customer: { select: { name: true } } },
        })
        .then((rows) => {
          const sorted = exactFirst(rows, num.isExact);
          return group(
            "services",
            sorted.map((o) => ({
              id: o.id,
              title: `Prestation ${o.number} · ${o.service.name}`,
              subtitle: `${o.customer?.name ?? "Client comptoir"} · ${money(o.total)} · ${day(o.createdAt)}`,
              link: `/services/prestations/${o.id}`,
            })),
            sorted.some((o) => num.isExact(o.number)),
          );
        }),
    );
  }

  if (can("purchases.view")) {
    const mine = own("purchases.view") ? { createdById: auth.userId } : {};
    tasks.push(
      Promise.all([
        prisma.purchaseOrder.findMany({
          where: { companyId, ...mine, OR: [...num.where, { supplier: { name: contains(q) } }] },
          orderBy: { createdAt: "desc" },
          take,
          select: { id: true, number: true, total: true, createdAt: true, supplier: { select: { name: true } } },
        }),
        prisma.goodsReceipt.findMany({
          where: { companyId, ...mine, OR: num.where },
          orderBy: { receivedAt: "desc" },
          take,
          select: { id: true, number: true, total: true, receivedAt: true, supplier: { select: { name: true } } },
        }),
        prisma.supplierInvoice.findMany({
          where: { companyId, ...mine, OR: [...num.where, { reference: contains(q) }] },
          orderBy: { invoiceDate: "desc" },
          take,
          select: { id: true, number: true, reference: true, amount: true, invoiceDate: true, supplier: { select: { name: true } } },
        }),
      ]).then(([orders, receipts, invoices]) => {
        const items = [
          ...orders.map((o) => ({ number: o.number, at: o.createdAt, item: { id: o.id, title: `Commande ${o.number}`, subtitle: `${o.supplier.name} · ${money(o.total)} · ${day(o.createdAt)}`, link: `/achats/commandes/${o.id}` } })),
          ...receipts.map((r) => ({ number: r.number, at: r.receivedAt, item: { id: r.id, title: `Réception ${r.number}`, subtitle: `${r.supplier.name} · ${money(r.total)} · ${day(r.receivedAt)}`, link: `/achats/receptions/${r.id}` } })),
          ...invoices.map((f) => ({
            number: f.number,
            at: f.invoiceDate,
            item: {
              id: f.id,
              title: `Facture fournisseur ${f.number}${f.reference ? ` (n° ${f.reference})` : ""}`,
              subtitle: `${f.supplier.name} · ${money(f.amount)} · ${day(f.invoiceDate)}`,
              link: `/achats/factures/${f.id}`,
            },
          })),
        ].sort((a, b) => Number(num.isExact(b.number)) - Number(num.isExact(a.number)) || b.at.getTime() - a.at.getTime());
        return group("purchases", items.slice(0, take).map((x) => x.item), items.some((x) => num.isExact(x.number)));
      }),
    );
  }

  if (can("finance.view") || can("finance.expense_create") || can("finance.expense_validate")) {
    const scope: Prisma.ExpenseWhereInput = can("finance.view") ? {} : { createdById: auth.userId };
    tasks.push(
      prisma.expense
        .findMany({
          where: { companyId, ...scope, OR: [...num.where, { description: contains(q) }, { category: { name: contains(q) } }] },
          orderBy: { createdAt: "desc" },
          take,
          select: { id: true, number: true, amount: true, description: true, expenseDate: true, category: { select: { name: true } } },
        })
        .then((rows) => {
          const sorted = exactFirst(rows, num.isExact);
          return group(
            "expenses",
            sorted.map((e) => ({
              id: e.id,
              title: `Dépense ${e.number} · ${e.description}`,
              subtitle: `${e.category.name} · ${money(e.amount)} · ${day(e.expenseDate)}`,
              link: `/finances/depenses?voir=${e.id}`,
            })),
            sorted.some((e) => num.isExact(e.number)),
          );
        }),
    );
  }

  const groups = (await Promise.all(tasks)).filter((g): g is SearchResultGroup => g !== null);
  // Un numéro de document exact passe devant le reste.
  groups.sort((a, b) => Number(b.exact) - Number(a.exact));
  return { q, groups };
}
