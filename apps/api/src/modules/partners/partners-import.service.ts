import {
  createCustomerSchema,
  createSupplierSchema,
  CUSTOMER_IMPORT_COLUMNS,
  PARTNER_IMPORT_MAX_BYTES,
  PARTNER_IMPORT_MAX_ROWS,
  SUPPLIER_IMPORT_COLUMNS,
  type ImportColumn,
  type ImportError,
  type PartnerImportAnalysis,
  type PartnerImportPreviewRow,
  type PartnerImportResult,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { toCsv } from "../../lib/csv.js";
import { parseAmount, readCsvTable } from "../../lib/csv-table.js";
import { HttpError } from "../../lib/http-error.js";
import { uuidv7 } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Import de clients ou de fournisseurs depuis un fichier CSV (Excel), en 2 temps comme les produits :
 * analyse sans rien enregistrer, puis import en TOUT OU RIEN (réanalyse dans la transaction).
 * Le solde dû de chaque ligne devient un « solde de départ » tracé dans le registre des soldes.
 * Un téléphone ou un nom déjà connu n'est pas bloquant : il est signalé pour vérification.
 */

type Tx = Prisma.TransactionClient;
export type PartnerKind = "customer" | "supplier";

const IMPORT_TX_OPTIONS = { maxWait: 15_000, timeout: 120_000 } as const;
const MAX_SHOWN = 200;
const MAX_PREVIEW_ROWS = 50;

type AnyKey = string;
const CONFIG = {
  customer: { columns: CUSTOMER_IMPORT_COLUMNS as readonly ImportColumn<AnyKey>[], noun: "client", the: "Un client" },
  supplier: { columns: SUPPLIER_IMPORT_COLUMNS as readonly ImportColumn<AnyKey>[], noun: "fournisseur", the: "Un fournisseur" },
} as const;

export function templateCsv(kind: PartnerKind): string {
  return kind === "customer"
    ? toCsv([
        CUSTOMER_IMPORT_COLUMNS.map((c) => c.header),
        ["Mamadou Diallo", "622 12 34 56", "", "Kaloum, Conakry", "Client fidèle", "500000", "150000"],
        ["Boutique Sow & Fils", "+224 655 98 76 54", "contact@sowetfils.gn", "Madina", "", "", ""],
      ])
    : toCsv([
        SUPPLIER_IMPORT_COLUMNS.map((c) => c.header),
        ["Grossiste Bah", "Ibrahima Bah", "620 11 22 33", "", "Marché de Madina", "30 jours", "Livre le mardi", "2500000"],
        ["SODIBO Boissons", "Service commercial", "+224 664 00 00 00", "commandes@sodibo.gn", "Matoto", "Comptant à la livraison", "", ""],
      ]);
}

interface ParsedPartner {
  line: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  creditLimit: number;
  contactName: string | null;
  paymentTerms: string | null;
  openingBalance: number;
}

const lower = (v: string) => v.toLocaleLowerCase("fr");

async function analyse(db: Tx, auth: AuthContext, kind: PartnerKind, body: unknown): Promise<{ report: PartnerImportAnalysis; rows: ParsedPartner[] }> {
  const config = CONFIG[kind];
  const header = (key: string) => config.columns.find((c) => c.key === key)?.header ?? key;
  const table = readCsvTable(body, config.columns, { maxRows: PARTNER_IMPORT_MAX_ROWS, maxBytes: PARTNER_IMPORT_MAX_BYTES, noun: config.noun });
  const report = (errors: ImportError[], warnings: ImportError[], rows: ParsedPartner[]): PartnerImportAnalysis => ({
    totalRows: table.totalRows,
    validRows: rows.length,
    errorCount: errors.length,
    errors: errors.slice(0, MAX_SHOWN),
    warnings: warnings.slice(0, MAX_SHOWN),
    warningCount: warnings.length,
    ignoredColumns: table.ignoredColumns,
    preview: rows.slice(0, MAX_PREVIEW_ROWS).map(
      (r): PartnerImportPreviewRow => ({
        line: r.line,
        name: r.name,
        phone: r.phone,
        email: r.email,
        contactName: kind === "supplier" ? r.contactName : null,
        creditLimit: kind === "customer" ? r.creditLimit : null,
        openingBalance: r.openingBalance,
      }),
    ),
    totalOpeningBalance: rows.reduce((sum, r) => sum + r.openingBalance, 0),
  });
  if (table.errors.length > 0) return { report: report(table.errors, [], []), rows: [] };

  // Fiches actives déjà connues : pour signaler les doublons probables.
  const where = { companyId: auth.companyId, archivedAt: null };
  const existing = kind === "customer"
    ? await db.customer.findMany({ where, select: { name: true, phone: true }, orderBy: { createdAt: "asc" } })
    : await db.supplier.findMany({ where, select: { name: true, phone: true }, orderBy: { createdAt: "asc" } });
  // Numéro partagé par plusieurs fiches : on cite la plus ancienne (la première créée).
  const phoneOwner = new Map<string, string>();
  for (const e of existing) if (e.phone && !phoneOwner.has(e.phone)) phoneOwner.set(e.phone, e.name);
  const knownNames = new Map(existing.map((e) => [lower(e.name), e.name]));

  const errors: ImportError[] = [];
  const warnings: ImportError[] = [];
  const seenPhones = new Map<string, number>();
  const seenNames = new Map<string, number>();
  const rows: ParsedPartner[] = [];

  for (const row of table.rows) {
    const { line } = row;
    const rowErrors: ImportError[] = [];
    const flagged = new Set<string>();
    const fail = (key: string, message: string) => {
      flagged.add(key);
      rowErrors.push({ line, column: header(key), message });
    };
    const amount = (key: string) => {
      const raw = row.get(key);
      if (raw === "") return undefined;
      const n = parseAmount(raw);
      if (n === null) fail(key, `Montant invalide « ${raw} » : un nombre entier en GNF, sans décimales (ex. 150000).`);
      return n ?? undefined;
    };

    const openingBalance = amount("openingBalance");
    const creditLimit = kind === "customer" ? amount("creditLimit") : undefined;
    if (creditLimit && creditLimit > 0 && !auth.permissions.has("customers.credit_limit")) {
      fail("creditLimit", "Vous n'avez pas le droit de fixer un plafond de crédit : laissez cette colonne vide ou à 0.");
    }
    const common = { name: row.get("name"), phone: row.get("phone"), email: row.get("email"), address: row.get("address"), notes: row.get("notes") };
    const checked =
      kind === "customer"
        ? createCustomerSchema.safeParse({ ...common, creditLimit: creditLimit ?? 0, openingBalance })
        : createSupplierSchema.safeParse({ ...common, contactName: row.get("contactName"), paymentTerms: row.get("paymentTerms"), openingBalance });
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (!flagged.has(key)) fail(key, key === "phone" ? `Numéro invalide « ${row.get("phone")} » : 9 chiffres attendus (ex. 622 12 34 56).` : issue.message);
      }
    }
    if (rowErrors.length > 0 || !checked.success) {
      errors.push(...rowErrors);
      continue;
    }

    const data = checked.data;
    const parsed: ParsedPartner = {
      line,
      name: data.name,
      phone: data.phone ?? null,
      email: data.email ?? null,
      address: data.address ?? null,
      notes: data.notes ?? null,
      creditLimit: "creditLimit" in data ? data.creditLimit : 0,
      contactName: "contactName" in data ? (data.contactName ?? null) : null,
      paymentTerms: "paymentTerms" in data ? (data.paymentTerms ?? null) : null,
      openingBalance: data.openingBalance ?? 0,
    };

    // Doublons probables : signalés, non bloquants.
    const warn = (key: string, message: string) => warnings.push({ line, column: header(key), message });
    if (parsed.phone) {
      const owner = phoneOwner.get(parsed.phone);
      if (owner) warn("phone", `Ce numéro est déjà celui de « ${owner} ».`);
      else if (seenPhones.has(parsed.phone)) warn("phone", `Même numéro que la ligne ${seenPhones.get(parsed.phone)}.`);
      else seenPhones.set(parsed.phone, line);
    }
    const nameKey = lower(parsed.name);
    const known = knownNames.get(nameKey);
    if (known) warn("name", `${config.the} « ${known} » existe déjà : vérifiez qu'il ne s'agit pas d'un doublon.`);
    else if (seenNames.has(nameKey)) warn("name", `Même nom que la ligne ${seenNames.get(nameKey)}.`);
    else seenNames.set(nameKey, line);

    rows.push(parsed);
  }
  return { report: report(errors, warnings, rows), rows };
}

/** Étape 1 : analyse, sans rien enregistrer. */
export async function previewImport(auth: AuthContext, kind: PartnerKind, body: unknown): Promise<PartnerImportAnalysis> {
  return (await analyse(prisma, auth, kind, body)).report;
}

/** Étape 2 : import en tout ou rien. */
export async function importPartners(auth: AuthContext, kind: PartnerKind, body: unknown, meta: RequestMeta): Promise<PartnerImportResult> {
  return prisma.$transaction(async (tx) => {
    const { report, rows } = await analyse(tx, auth, kind, body);
    if (report.errorCount > 0) {
      throw new HttpError(
        422,
        "IMPORT_INVALID",
        `Le fichier contient ${report.errorCount} erreur${report.errorCount > 1 ? "s" : ""} : aucun ${CONFIG[kind].noun} n'a été importé.`,
        report.errors,
      );
    }

    // Identifiants connus d'avance : fiches et soldes de départ écrits en lot.
    const withIds = rows.map((r) => ({ ...r, id: uuidv7() }));
    for (let i = 0; i < withIds.length; i += 500) {
      const chunk = withIds.slice(i, i + 500);
      const common = (r: (typeof withIds)[number]) => ({
        id: r.id,
        companyId: auth.companyId,
        name: r.name,
        phone: r.phone,
        email: r.email,
        address: r.address,
        notes: r.notes,
        // Fiche neuve : son solde est exactement le solde de départ, tracé ci-dessous.
        balance: BigInt(r.openingBalance),
        createdById: auth.userId,
      });
      if (kind === "customer") await tx.customer.createMany({ data: chunk.map((r) => ({ ...common(r), creditLimit: BigInt(r.creditLimit) })) });
      else await tx.supplier.createMany({ data: chunk.map((r) => ({ ...common(r), contactName: r.contactName, paymentTerms: r.paymentTerms })) });

      const opening = chunk.filter((r) => r.openingBalance > 0);
      if (opening.length > 0) {
        await tx.balanceEntry.createMany({
          data: opening.map((r) => ({
            companyId: auth.companyId,
            customerId: kind === "customer" ? r.id : null,
            supplierId: kind === "supplier" ? r.id : null,
            type: "OPENING_BALANCE" as const,
            amount: BigInt(r.openingBalance),
            balanceAfter: BigInt(r.openingBalance),
            reason: "Solde de départ (import)",
            sourceType: `${kind}.import`,
            sourceId: r.id,
            createdById: auth.userId,
          })),
        });
      }
    }

    const openingBalances = rows.filter((r) => r.openingBalance > 0).length;
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: `${kind}.import`,
        entityType: kind === "customer" ? "Customer" : "Supplier",
        after: { fiches: rows.length, soldesDeDepart: openingBalances, totalSoldes: report.totalOpeningBalance, exemples: rows.slice(0, 20).map((r) => r.name) },
        meta,
      },
      tx,
    );
    return { created: rows.length, openingBalances, totalOpeningBalance: report.totalOpeningBalance };
  }, IMPORT_TX_OPTIONS);
}
