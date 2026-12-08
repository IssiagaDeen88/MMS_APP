import { api } from "@/lib/api-client";
import { getKv, localDb, searchKey, setKv } from "@/lib/local-db";

/**
 * Copie locale (GET /api/v1/offline/catalog) : rafraîchie à chaque retour du réseau et régulièrement,
 * elle permet de chercher, scanner et vendre sans connexion. Elle appartient à l'utilisateur connecté :
 * un autre compte sur le même téléphone repart d'une copie vide.
 */

export interface LocalProduct {
  id: string;
  name: string;
  reference: string;
  barcode: string | null;
  salePrice: number;
  unit: { symbol: string; allowsDecimal: boolean } | null;
  category: string | null;
  trackStock: boolean;
  /** Stock au moment de la copie (indicatif hors ligne). */
  stock: number | null;
  stockStatus: "ok" | "low" | "out" | "untracked";
}
export interface LocalCustomer {
  id: string;
  name: string;
  phone: string | null;
}
export interface LocalService {
  id: string;
  name: string;
  price: number;
  category: string | null;
}
export interface LocalPaymentMethod {
  id: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
}
export interface LocalPricing {
  vatEnabled: boolean;
  vatRate: number;
  maxDiscountPct: number;
  allowNegativeStock: boolean;
  canOverrideDiscount: boolean;
  canOverridePrice: boolean;
}
interface Catalog {
  generatedAt: string;
  products: LocalProduct[];
  customers: LocalCustomer[];
  services: LocalService[];
  assignees: { id: string; fullName: string }[];
  paymentMethods: LocalPaymentMethod[];
  pricing: LocalPricing;
  cashSession: { id: string; openedAt: string } | null;
}

/** Informations générales de la copie (dans la table kv). */
export interface LocalCopyInfo {
  userId: string;
  generatedAt: string;
  pricing: LocalPricing;
  cashSession: { id: string; openedAt: string } | null;
}

const INFO_KEY = "copy.info";

/** Télécharge la copie et remplace l'ancienne, d'un seul coup (jamais de copie à moitié écrite). */
export async function refreshLocalCopy(userId: string): Promise<LocalCopyInfo> {
  const c = await api.request<Catalog>("/offline/catalog");
  const db = await localDb();
  await db.withTransactionAsync(async () => {
    await db.execAsync("DELETE FROM products; DELETE FROM customers; DELETE FROM services; DELETE FROM assignees; DELETE FROM payment_methods;");
    // Des milliers d'articles : une requête préparée une seule fois.
    const insert = await db.prepareAsync(
      "INSERT INTO products (id, name, reference, barcode, sale_price, unit, category, track_stock, stock, stock_status, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    try {
      for (const p of c.products) {
        await insert.executeAsync(
          p.id,
          p.name,
          p.reference,
          p.barcode,
          p.salePrice,
          p.unit ? JSON.stringify(p.unit) : null,
          p.category,
          p.trackStock ? 1 : 0,
          p.stock,
          p.stockStatus,
          searchKey(p.name, p.reference, p.barcode, p.category),
        );
      }
    } finally {
      await insert.finalizeAsync();
    }
    for (const x of c.customers) await db.runAsync("INSERT INTO customers (id, name, phone, search) VALUES (?, ?, ?, ?)", x.id, x.name, x.phone, searchKey(x.name, x.phone));
    for (const s of c.services) await db.runAsync("INSERT INTO services (id, name, price, category, search) VALUES (?, ?, ?, ?, ?)", s.id, s.name, s.price, s.category, searchKey(s.name, s.category));
    for (const a of c.assignees) await db.runAsync("INSERT INTO assignees (id, full_name) VALUES (?, ?)", a.id, a.fullName);
    for (const [i, m] of c.paymentMethods.entries()) {
      await db.runAsync("INSERT INTO payment_methods (id, name, kind, requires_reference, sort) VALUES (?, ?, ?, ?, ?)", m.id, m.name, m.kind, m.requiresReference ? 1 : 0, i);
    }
  });
  const info: LocalCopyInfo = { userId, generatedAt: c.generatedAt, pricing: c.pricing, cashSession: c.cashSession };
  await setKv(INFO_KEY, info);
  return info;
}

/** Copie de l'utilisateur (null : pas encore de copie, ou copie d'un autre compte). */
export async function localCopyInfo(userId: string): Promise<LocalCopyInfo | null> {
  const info = await getKv<LocalCopyInfo>(INFO_KEY);
  return info && info.userId === userId ? info : null;
}

/** Oublie la copie (déconnexion) : les opérations en attente, elles, ne sont jamais effacées ici. */
export async function clearLocalCopy(): Promise<void> {
  const db = await localDb();
  await db.execAsync("DELETE FROM products; DELETE FROM customers; DELETE FROM services; DELETE FROM assignees; DELETE FROM payment_methods; DELETE FROM kv;");
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

interface ProductRow {
  id: string;
  name: string;
  reference: string;
  barcode: string | null;
  sale_price: number;
  unit: string | null;
  category: string | null;
  track_stock: number;
  stock: number | null;
  stock_status: LocalProduct["stockStatus"];
}
const toProduct = (r: ProductRow): LocalProduct => ({
  id: r.id,
  name: r.name,
  reference: r.reference,
  barcode: r.barcode,
  salePrice: r.sale_price,
  unit: r.unit ? (JSON.parse(r.unit) as LocalProduct["unit"]) : null,
  category: r.category,
  trackStock: r.track_stock === 1,
  stock: r.stock,
  stockStatus: r.stock_status,
});

/** Recherche : chaque mot doit apparaître (nom, référence, code-barres, catégorie). */
function likeWords(q: string): { where: string; params: string[] } {
  const words = searchKey(q).split(/\s+/).filter(Boolean).slice(0, 5);
  return { where: words.map(() => "search LIKE ?").join(" AND ") || "1 = 1", params: words.map((w) => `%${w}%`) };
}

export async function searchLocalProducts(q: string, limit = 50): Promise<LocalProduct[]> {
  const { where, params } = likeWords(q);
  const rows = await (await localDb()).getAllAsync<ProductRow>(`SELECT * FROM products WHERE ${where} ORDER BY name LIMIT ${limit}`, params);
  return rows.map(toProduct);
}

export async function localProductByCode(code: string): Promise<LocalProduct | null> {
  const row = await (await localDb()).getFirstAsync<ProductRow>("SELECT * FROM products WHERE barcode = ? OR lower(reference) = lower(?) LIMIT 1", code.trim(), code.trim());
  return row ? toProduct(row) : null;
}

export async function localProduct(id: string): Promise<LocalProduct | null> {
  const row = await (await localDb()).getFirstAsync<ProductRow>("SELECT * FROM products WHERE id = ?", id);
  return row ? toProduct(row) : null;
}

export async function searchLocalCustomers(q: string, limit = 50): Promise<LocalCustomer[]> {
  const { where, params } = likeWords(q);
  return (await localDb()).getAllAsync<LocalCustomer>(`SELECT id, name, phone FROM customers WHERE ${where} ORDER BY name LIMIT ${limit}`, params);
}

export async function searchLocalServices(q: string, limit = 50): Promise<LocalService[]> {
  const { where, params } = likeWords(q);
  return (await localDb()).getAllAsync<LocalService>(`SELECT id, name, price, category FROM services WHERE ${where} ORDER BY name LIMIT ${limit}`, params);
}

export async function localAssignees(): Promise<{ id: string; fullName: string }[]> {
  return (await localDb()).getAllAsync<{ id: string; fullName: string }>("SELECT id, full_name AS fullName FROM assignees ORDER BY full_name");
}

export async function localPaymentMethods(): Promise<LocalPaymentMethod[]> {
  const rows = await (await localDb()).getAllAsync<{ id: string; name: string; kind: LocalPaymentMethod["kind"]; requires_reference: number }>(
    "SELECT id, name, kind, requires_reference FROM payment_methods ORDER BY sort",
  );
  return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, requiresReference: r.requires_reference === 1 }));
}
