import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";

/**
 * Réinitialisation des données de l'entreprise : réservée au développeur, depuis le serveur
 * (script « donnees:reinitialiser »). Aucune route de l'API ne l'appelle, et ce doit rester ainsi.
 *
 * Chaque table de la base est classée ci-dessous ; un test échoue si une nouvelle table est oubliée.
 */

/** Opérations : toujours effacées. */
export const OPERATION_TABLES = [
  "audit_logs",
  "balance_entries",
  "cart_items",
  "carts",
  "cash_session_counts",
  "cash_sessions",
  "expense_attachments",
  "expenses",
  "fund_transfers",
  "goods_receipt_items",
  "goods_receipts",
  "inventories",
  "inventory_lines",
  "money_movements",
  "notifications",
  "payments",
  "product_stocks",
  "purchase_order_items",
  "purchase_orders",
  "push_devices",
  "quote_items",
  "quotes",
  "sale_items",
  "sale_return_items",
  "sale_returns",
  "sales",
  "service_order_status_history",
  "service_orders",
  "sessions",
  "stock_movements",
  "supplier_invoices",
  "supplier_payments",
  "supplier_return_items",
  "supplier_returns",
  "sync_operations",
] as const;

/** Fiches : effacées seulement si on le demande. */
export const OPTIONAL_TABLES = {
  produits: ["products", "product_images"],
  services: ["services"],
  clients: ["customers"],
  fournisseurs: ["suppliers"],
} as const;

export type ResetOption = keyof typeof OPTIONAL_TABLES;
export const RESET_OPTIONS = Object.keys(OPTIONAL_TABLES) as ResetOption[];

/** Réglages et comptes : conservés (sauf réinitialisation totale). */
export const KEPT_TABLES = [
  "branches",
  "cash_register_users",
  "cash_registers",
  "categories",
  "companies",
  "company_logos",
  "document_formats",
  // Numérotation : traitée à part (voir resetData).
  "document_sequences",
  "expense_categories",
  "payment_methods",
  "role_permissions",
  "roles",
  "service_categories",
  "units",
  "user_permission_overrides",
  "user_roles",
  "users",
] as const;

const MIGRATIONS_TABLE = "_prisma_migrations";
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 120_000 } as const;

/** Toutes les tables de l'application présentes dans la base. */
export async function listTables(db: PrismaClient | Prisma.TransactionClient): Promise<string[]> {
  const rows = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename::text FROM pg_tables WHERE schemaname = 'public' AND tablename <> ${MIGRATIONS_TABLE} ORDER BY tablename`;
  return rows.map((r) => r.tablename);
}

/** Les noms viennent des listes ci-dessus ou du catalogue PostgreSQL, jamais d'une saisie. Sans CASCADE : une table
 *  conservée qui dépendrait d'une table effacée fait échouer l'opération au lieu d'être vidée sans prévenir. */
async function truncate(tx: Prisma.TransactionClient, tables: readonly string[]) {
  await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '10s'");
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"public"."${t}"`).join(", ")}`);
}

/**
 * Efface les opérations et, au choix, des fiches. Tout ou rien : en cas d'erreur, rien n'est modifié.
 * - soldes des clients et fournisseurs conservés remis à zéro ;
 * - numéros de documents repris à 1 (les références de produits continuent si les produits sont gardés) ;
 * - tout le monde est déconnecté ;
 * - le journal d'audit repart avec une seule ligne : cette réinitialisation.
 */
export async function resetData(prisma: PrismaClient, erase: readonly ResetOption[], backup: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await truncate(tx, [...OPERATION_TABLES, ...erase.flatMap((o) => OPTIONAL_TABLES[o])]);
    await tx.customer.updateMany({ data: { balance: 0n } });
    await tx.supplier.updateMany({ data: { balance: 0n } });
    await tx.documentSequence.deleteMany({ where: erase.includes("produits") ? {} : { type: { not: "PRODUCT" } } });
    for (const company of await tx.company.findMany({ select: { id: true } })) {
      await tx.auditLog.create({
        data: {
          companyId: company.id,
          action: "system.reset",
          entityType: "Company",
          entityId: company.id,
          after: {
            efface: ["opérations", ...erase],
            conserve: RESET_OPTIONS.filter((o) => !erase.includes(o)),
            sauvegarde: backup ?? "aucune",
          },
        },
      });
    }
  }, TRANSACTION_OPTIONS);
}

/** Vide toute la base, comptes et entreprise compris : il faut ensuite recréer le premier administrateur. */
export async function resetEverything(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => truncate(tx, await listTables(tx)), TRANSACTION_OPTIONS);
}
