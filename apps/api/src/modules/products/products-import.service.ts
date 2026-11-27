import {
  createProductSchema,
  normalizeHeader,
  PRODUCT_IMPORT_COLUMNS,
  PRODUCT_IMPORT_MAX_BYTES,
  PRODUCT_IMPORT_MAX_ROWS,
  type ProductImportAnalysis,
  type ProductImportColumnKey,
  type ProductImportError,
  type ProductImportPreviewRow,
  type ProductImportResult,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { decodeCsv, parseCsv, toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { recordInitialStocks, resolveBranchId } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Import de produits depuis un fichier CSV (Excel), en 2 temps :
 *  1. analyse sans rien enregistrer → aperçu et liste des erreurs ligne par ligne ;
 *  2. import en TOUT OU RIEN : le fichier est réanalysé dans la transaction ; à la moindre
 *     erreur, rien n'est enregistré.
 * Les produits existants ne sont jamais modifiés (référence ou code-barres déjà pris = erreur).
 */

type Tx = Prisma.TransactionClient;

/** Un import de 2 000 produits avec stock initial tient en quelques requêtes groupées. */
const IMPORT_TX_OPTIONS = { maxWait: 15_000, timeout: 120_000 } as const;
const MAX_ERRORS_SHOWN = 200;
const MAX_PREVIEW_ROWS = 50;

const HEADER_OF = Object.fromEntries(PRODUCT_IMPORT_COLUMNS.map((c) => [c.key, c.header])) as Record<ProductImportColumnKey, string>;

// ---------------------------------------------------------------------------
// Modèle
// ---------------------------------------------------------------------------

export function templateCsv(): string {
  return toCsv([
    PRODUCT_IMPORT_COLUMNS.map((c) => c.header),
    ["", "Coca-Cola 33 cl", "Boissons > Sodas", "pce", "5449000000996", "4500", "6000", "24", "Oui", "48", "4500"],
    ["RIZ-25", "Riz parfumé (sac de 25 kg)", "Alimentation", "sac", "", "310000", "350000", "5", "Oui", "", ""],
  ]);
}

// ---------------------------------------------------------------------------
// Lecture des valeurs
// ---------------------------------------------------------------------------

const stripSpaces = (v: string) => v.replace(/[\s  ]/g, "");

/** Montant GNF : « 15 000 », « 15000 », « 15.000 » ou « 15 000 GNF ». */
function parseAmount(raw: string): number | null {
  let v = stripSpaces(raw).replace(/gnf$/i, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}

/** Quantité : « 12 », « 1,5 », « 1.5 », « 1 250 ». */
function parseQuantity(raw: string): number | null {
  const v = stripSpaces(raw).replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  return Number(v);
}

function parseYesNo(raw: string): boolean | null {
  const v = normalizeHeader(raw);
  if (["oui", "o", "yes", "y", "vrai", "true", "1", "x"].includes(v)) return true;
  if (["non", "n", "no", "faux", "false", "0"].includes(v)) return false;
  return null;
}

// ---------------------------------------------------------------------------
// Analyse
// ---------------------------------------------------------------------------

interface ParsedRow {
  line: number;
  reference: string | null;
  name: string;
  barcode: string | null;
  /** Clé (minuscules) de la catégorie, existante ou à créer. */
  categoryKey: string | null;
  categoryLabel: string | null;
  unitId: string | null;
  unitLabel: string | null;
  purchasePrice: number;
  salePrice: number;
  alertThreshold: number | undefined;
  trackStock: boolean;
  initialStock: { quantity: number; unitCost: number } | null;
}

interface NewCategory {
  name: string;
  /** Clé (minuscules) du parent ; null pour une catégorie principale. */
  parentKey: string | null;
}

interface Analysis {
  report: ProductImportAnalysis;
  rows: ParsedRow[];
  newCategories: Map<string, NewCategory>;
}

/** « 2 000 » (espace simple, lisible partout). */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, " ");
const lower = (v: string) => v.toLocaleLowerCase("fr");

async function analyse(db: Tx, auth: AuthContext, body: unknown): Promise<Analysis> {
  const errors: ProductImportError[] = [];
  const empty = (): Analysis => ({
    report: { totalRows: 0, validRows: 0, errorCount: errors.length, errors, newCategories: [], ignoredColumns: [], preview: [] },
    rows: [],
    newCategories: new Map(),
  });

  if (!Buffer.isBuffer(body) || body.length === 0) {
    errors.push({ line: null, column: null, message: "Le fichier est vide." });
    return empty();
  }
  if (body.length > PRODUCT_IMPORT_MAX_BYTES) {
    errors.push({ line: null, column: null, message: "Le fichier dépasse 2 Mo : découpez-le en plusieurs fichiers." });
    return empty();
  }

  const records = parseCsv(decodeCsv(body));
  const [header, ...data] = records;
  if (!header) {
    errors.push({ line: null, column: null, message: "Le fichier est vide." });
    return empty();
  }

  // En-têtes → colonnes (ordre libre, accents et majuscules indifférents).
  const index = new Map<ProductImportColumnKey, number>();
  const ignoredColumns: string[] = [];
  header.cells.forEach((cell, i) => {
    const h = normalizeHeader(cell);
    if (!h) return;
    const column = PRODUCT_IMPORT_COLUMNS.find((c) => normalizeHeader(c.header) === h || c.aliases.includes(h));
    if (!column) return void ignoredColumns.push(cell.trim());
    if (index.has(column.key)) errors.push({ line: 1, column: column.header, message: `La colonne « ${column.header} » apparaît 2 fois.` });
    else index.set(column.key, i);
  });
  for (const c of PRODUCT_IMPORT_COLUMNS.filter((c) => c.required && !index.has(c.key))) {
    errors.push({ line: 1, column: c.header, message: `Colonne obligatoire absente : « ${c.header} ». Utilisez le modèle à télécharger.` });
  }
  if (data.length === 0) errors.push({ line: null, column: null, message: "Le fichier ne contient aucun produit (seulement la ligne d'en-têtes)." });
  if (data.length > PRODUCT_IMPORT_MAX_ROWS) {
    errors.push({ line: null, column: null, message: `${thousands(data.length)} produits : ${thousands(PRODUCT_IMPORT_MAX_ROWS)} au maximum par fichier. Découpez-le en plusieurs fichiers.` });
  }
  if (errors.length > 0) return { ...empty(), report: { ...empty().report, totalRows: data.length, ignoredColumns } };

  // Données de référence, chargées une seule fois.
  // L'une après l'autre : dans une transaction, la connexion n'exécute qu'une requête à la fois.
  const units = await db.unit.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true, symbol: true, allowsDecimal: true } });
  const categories = await db.category.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true, parentId: true } });
  const existing = await db.product.findMany({ where: { companyId: auth.companyId }, select: { name: true, reference: true, barcode: true } });
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const categoryByKey = new Map(categories.map((c) => [lower(c.name), c]));
  const existingRefs = new Map(existing.map((p) => [lower(p.reference), p.name]));
  const existingBarcodes = new Map(existing.filter((p) => p.barcode).map((p) => [lower(p.barcode!), p.name]));
  const canCreateCategories = auth.isSystemAdmin || auth.permissions.has("products.update");
  const unitList = units.map((u) => u.symbol).join(", ") || "aucune (ajoutez-les dans Produits › Unités)";

  const newCategories = new Map<string, NewCategory>();
  const seenRefs = new Map<string, number>();
  const seenBarcodes = new Map<string, number>();
  const rows: ParsedRow[] = [];
  let validRows = 0;

  for (const record of data) {
    const line = record.line;
    const rowErrors: ProductImportError[] = [];
    const flagged = new Set<ProductImportColumnKey>();
    const fail = (key: ProductImportColumnKey, message: string) => {
      flagged.add(key);
      rowErrors.push({ line, column: HEADER_OF[key], message });
    };
    const get = (key: ProductImportColumnKey) => {
      const i = index.get(key);
      return i === undefined ? "" : (record.cells[i] ?? "").trim();
    };

    // Montants, quantités, Oui/Non
    const amount = (key: ProductImportColumnKey, fallback: number | null) => {
      const raw = get(key);
      if (raw === "") return fallback;
      const n = parseAmount(raw);
      if (n === null) fail(key, `Montant invalide « ${raw} » : un nombre entier en GNF, sans décimales (ex. 15000).`);
      return n;
    };
    const quantity = (key: ProductImportColumnKey) => {
      const raw = get(key);
      if (raw === "") return undefined;
      const n = parseQuantity(raw);
      if (n === null) fail(key, `Quantité invalide « ${raw} » (ex. 12 ou 1,5).`);
      return n ?? undefined;
    };

    const salePriceRaw = get("salePrice");
    if (salePriceRaw === "") fail("salePrice", "Le prix de vente est obligatoire.");
    const salePrice = salePriceRaw === "" ? null : amount("salePrice", null);
    const purchasePrice = amount("purchasePrice", 0);
    const alertThreshold = quantity("alertThreshold");
    const trackRaw = get("trackStock");
    const trackStock = trackRaw === "" ? true : parseYesNo(trackRaw);
    if (trackStock === null) fail("trackStock", `Valeur « ${trackRaw} » non reconnue : écrivez Oui ou Non.`);
    const initialQuantity = quantity("initialQuantity");
    const initialCost = amount("initialCost", purchasePrice);

    // Unité
    let unit: (typeof units)[number] | undefined;
    const unitRaw = get("unit");
    if (unitRaw) {
      const u = lower(unitRaw);
      unit = units.find((x) => lower(x.name) === u) ?? units.find((x) => lower(x.symbol) === u);
      if (!unit) fail("unit", `Unité inconnue « ${unitRaw} ». Unités disponibles : ${unitList}.`);
    }

    // Catégorie : « Boissons » ou « Boissons > Jus » (2 niveaux au maximum)
    let categoryKey: string | null = null;
    let categoryLabel: string | null = null;
    const categoryRaw = get("category");
    if (categoryRaw) {
      const parts = categoryRaw.split(/\s*[>›]\s*/).map((p) => p.trim());
      const leaf = parts[parts.length - 1] ?? "";
      const parentName = parts.length === 2 ? parts[0]! : null;
      if (parts.length > 2) fail("category", "2 niveaux au maximum : « Catégorie > Sous-catégorie ».");
      else if (parts.some((p) => p === "")) fail("category", `Catégorie invalide « ${categoryRaw} ».`);
      else if (parts.some((p) => p.length > 80)) fail("category", "Le nom d'une catégorie ne doit pas dépasser 80 caractères.");
      else {
        const leafKey = lower(leaf);
        const parentKey = parentName ? lower(parentName) : null;
        const found = categoryByKey.get(leafKey);
        if (found) {
          // Catégorie existante : le parent indiqué doit être le bon.
          const actualParent = found.parentId ? categoryById.get(found.parentId) : undefined;
          if (parentKey && (!actualParent || lower(actualParent.name) !== parentKey)) {
            fail(
              "category",
              actualParent
                ? `La catégorie « ${found.name} » existe déjà dans « ${actualParent.name} », pas dans « ${parentName} ».`
                : `La catégorie « ${found.name} » existe déjà comme catégorie principale : écrivez simplement « ${found.name} ».`,
            );
          } else {
            categoryKey = leafKey;
            categoryLabel = actualParent ? `${actualParent.name} › ${found.name}` : found.name;
          }
        } else if (!canCreateCategories) {
          fail("category", `Catégorie inconnue « ${leaf} » : vous n'avez pas le droit de créer des catégories. Demandez à un responsable de la créer.`);
        } else {
          // Catégorie à créer (et son parent, s'il n'existe pas encore).
          let ok = true;
          if (parentKey && parentName) {
            const parent = categoryByKey.get(parentKey);
            const plannedParent = newCategories.get(parentKey);
            if (parent?.parentId) {
              ok = false;
              fail("category", `« ${parent.name} » est déjà une sous-catégorie : 2 niveaux au maximum.`);
            } else if (plannedParent?.parentKey) {
              ok = false;
              fail("category", `« ${parentName} » est utilisée plus haut comme sous-catégorie : 2 niveaux au maximum.`);
            } else if (!parent && !plannedParent) {
              newCategories.set(parentKey, { name: parentName, parentKey: null });
            }
          }
          const planned = newCategories.get(leafKey);
          if (ok && planned && planned.parentKey !== parentKey) {
            ok = false;
            fail("category", `La catégorie « ${leaf} » est rangée différemment sur une autre ligne du fichier.`);
          }
          if (ok) {
            if (!planned) newCategories.set(leafKey, { name: leaf, parentKey });
            categoryKey = leafKey;
            const parentDisplay = parentKey ? (categoryByKey.get(parentKey)?.name ?? newCategories.get(parentKey)?.name) : null;
            categoryLabel = parentDisplay ? `${parentDisplay} › ${leaf}` : leaf;
          }
        }
      }
    }

    // Stock initial
    let initialStock: ParsedRow["initialStock"] = null;
    if (initialQuantity !== undefined && initialQuantity > 0) {
      if (trackStock === false) fail("initialQuantity", "Un stock initial n'est possible que si le stock est suivi (Suivi du stock = Oui).");
      else if (unit && !unit.allowsDecimal && !Number.isInteger(initialQuantity)) {
        fail("initialQuantity", `Ce produit se compte en ${unit.symbol} entiers : pas de décimales.`);
      } else if (initialCost !== null) initialStock = { quantity: initialQuantity, unitCost: initialCost };
    }

    // Règles communes avec le formulaire (longueurs, caractères autorisés…).
    const reference = get("reference") || null;
    const barcode = get("barcode") || null;
    const checked = createProductSchema.safeParse({
      reference,
      barcode,
      name: get("name"),
      purchasePrice: purchasePrice ?? 0,
      salePrice: salePrice ?? 0,
      alertThreshold,
      trackStock: trackStock ?? true,
      ...(initialStock && { initialStock }),
    });
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        const [first, second] = issue.path;
        const key: ProductImportColumnKey | undefined =
          first === "initialStock"
            ? second === "unitCost" ? "initialCost" : "initialQuantity"
            : (PRODUCT_IMPORT_COLUMNS.find((c) => c.key === first)?.key);
        if (key && !flagged.has(key)) fail(key, issue.message);
      }
    }

    // Doublons : en base, puis dans le fichier.
    if (reference && !flagged.has("reference")) {
      const k = lower(reference);
      const taken = existingRefs.get(k);
      if (taken) fail("reference", `La référence « ${reference} » est déjà utilisée par « ${taken} ».`);
      else if (seenRefs.has(k)) fail("reference", `La référence « ${reference} » apparaît déjà ligne ${seenRefs.get(k)}.`);
      else seenRefs.set(k, line);
    }
    if (barcode && !flagged.has("barcode")) {
      const k = lower(barcode);
      const taken = existingBarcodes.get(k);
      if (taken) fail("barcode", `Le code-barres « ${barcode} » est déjà utilisé par « ${taken} ».`);
      else if (seenBarcodes.has(k)) fail("barcode", `Le code-barres « ${barcode} » apparaît déjà ligne ${seenBarcodes.get(k)}.`);
      else seenBarcodes.set(k, line);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }
    validRows++;
    rows.push({
      line,
      reference: checked.success ? (checked.data.reference ?? null) : reference,
      name: checked.success ? checked.data.name : get("name"),
      barcode: checked.success ? (checked.data.barcode ?? null) : barcode,
      categoryKey,
      categoryLabel,
      unitId: unit?.id ?? null,
      unitLabel: unit?.symbol ?? null,
      purchasePrice: purchasePrice ?? 0,
      salePrice: salePrice ?? 0,
      alertThreshold,
      trackStock: trackStock ?? true,
      initialStock,
    });
  }

  const preview: ProductImportPreviewRow[] = rows.slice(0, MAX_PREVIEW_ROWS).map((r) => ({
    line: r.line,
    reference: r.reference,
    name: r.name,
    category: r.categoryLabel,
    unit: r.unitLabel,
    salePrice: r.salePrice,
    purchasePrice: r.purchasePrice,
    trackStock: r.trackStock,
    initialQuantity: r.initialStock?.quantity ?? null,
  }));
  const newCategoryLabels = [...newCategories.values()].map((c) => {
    const parent = c.parentKey ? (categoryByKey.get(c.parentKey)?.name ?? newCategories.get(c.parentKey)?.name) : null;
    return parent ? `${parent} › ${c.name}` : c.name;
  });

  return {
    report: {
      totalRows: data.length,
      validRows,
      errorCount: errors.length,
      errors: errors.slice(0, MAX_ERRORS_SHOWN),
      newCategories: newCategoryLabels,
      ignoredColumns,
      preview,
    },
    rows,
    newCategories,
  };
}

/** Étape 1 : analyse, sans rien enregistrer. */
export async function previewImport(auth: AuthContext, body: unknown): Promise<ProductImportAnalysis> {
  return (await analyse(prisma, auth, body)).report;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/**
 * Réserve `count` références automatiques ART-000001… d'un coup (même compteur que la création
 * d'un produit), en sautant les numéros déjà pris par une référence saisie à la main.
 */
async function reserveReferences(tx: Tx, companyId: string, count: number, taken: Set<string>): Promise<string[]> {
  const references: string[] = [];
  while (references.length < count) {
    const missing = count - references.length;
    const [row] = await tx.$queryRaw<{ first: number }[]>`
      INSERT INTO "document_sequences" ("companyId", "type", "year", "prefix", "nextNumber")
      VALUES (${companyId}::uuid, 'PRODUCT'::"DocumentType", 0, 'ART', ${missing + 1})
      ON CONFLICT ("companyId", "type", "year") DO UPDATE SET "nextNumber" = "document_sequences"."nextNumber" + ${missing}
      RETURNING "nextNumber" - ${missing} AS "first"`;
    const first = Number(row!.first);
    for (let n = first; n < first + missing; n++) {
      const reference = `ART-${String(n).padStart(6, "0")}`;
      if (!taken.has(lower(reference))) references.push(reference);
    }
  }
  return references;
}

/** Étape 2 : import en tout ou rien. */
export async function importProducts(auth: AuthContext, body: unknown, meta: RequestMeta): Promise<ProductImportResult> {
  return prisma.$transaction(async (tx) => {
    const { report, rows, newCategories } = await analyse(tx, auth, body);
    if (report.errorCount > 0) {
      throw new HttpError(
        422,
        "IMPORT_INVALID",
        `Le fichier contient ${report.errorCount} erreur${report.errorCount > 1 ? "s" : ""} : aucun produit n'a été importé.`,
        report.errors,
      );
    }

    // 1. Catégories : les principales, puis les sous-catégories.
    const categoryIds = new Map(
      (await tx.category.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true } })).map((c) => [lower(c.name), c.id]),
    );
    const planned = [...newCategories.entries()];
    for (const level of [planned.filter(([, c]) => !c.parentKey), planned.filter(([, c]) => c.parentKey)]) {
      if (level.length === 0) continue;
      const created = await tx.category.createManyAndReturn({
        data: level.map(([, c]) => ({ companyId: auth.companyId, name: c.name, parentId: c.parentKey ? categoryIds.get(c.parentKey)! : null })),
        select: { id: true, name: true },
      });
      for (const c of created) categoryIds.set(lower(c.name), c.id);
    }

    // 2. Références automatiques.
    const taken = new Set([
      ...(await tx.product.findMany({ where: { companyId: auth.companyId }, select: { reference: true } })).map((p) => lower(p.reference)),
      ...rows.filter((r) => r.reference).map((r) => lower(r.reference!)),
    ]);
    const autoReferences = await reserveReferences(tx, auth.companyId, rows.filter((r) => !r.reference).length, taken);
    let nextAuto = 0;
    const withReference = rows.map((r) => ({ ...r, reference: r.reference ?? autoReferences[nextAuto++]! }));

    // 3. Produits, par lots.
    const company = await tx.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: { defaultAlertThreshold: true } });
    const idByReference = new Map<string, string>();
    for (let i = 0; i < withReference.length; i += 500) {
      const created = await tx.product.createManyAndReturn({
        data: withReference.slice(i, i + 500).map((r) => ({
          companyId: auth.companyId,
          reference: r.reference,
          barcode: r.barcode,
          name: r.name,
          categoryId: r.categoryKey ? categoryIds.get(r.categoryKey)! : null,
          unitId: r.unitId,
          purchasePrice: BigInt(r.purchasePrice),
          salePrice: BigInt(r.salePrice),
          alertThreshold: r.alertThreshold ?? Number(company.defaultAlertThreshold),
          trackStock: r.trackStock,
          createdById: auth.userId,
        })),
        select: { id: true, reference: true },
      });
      for (const p of created) idByReference.set(p.reference, p.id);
    }

    // 4. Stocks de départ (entrées de stock tracées, comme sur la fiche produit).
    const initial = withReference.filter((r) => r.initialStock);
    if (initial.length > 0) {
      await recordInitialStocks(tx, {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        userId: auth.userId,
        sourceType: "product.import",
        items: initial.map((r) => ({ productId: idByReference.get(r.reference)!, ...r.initialStock! })),
      });
    }

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "product.import",
        entityType: "Product",
        after: {
          produits: rows.length,
          categoriesCreees: newCategories.size,
          stocksInitiaux: initial.length,
          references: withReference.slice(0, 20).map((r) => r.reference),
        },
        meta,
      },
      tx,
    );

    return { created: rows.length, categoriesCreated: newCategories.size, initialStocks: initial.length };
  }, IMPORT_TX_OPTIONS);
}
