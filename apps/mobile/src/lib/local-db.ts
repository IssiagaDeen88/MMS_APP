import * as SQLite from "expo-sqlite";

/**
 * Base locale du téléphone (SQLite) pour le travail hors connexion :
 * - copie locale (articles, clients, services, employés, modes de paiement, règles de prix, caisse ouverte) ;
 * - profil de l'utilisateur, pour démarrer sans réseau ;
 * - file des opérations faites hors ligne (ventes, prestations), envoyées au retour d'Internet.
 * Les jetons de connexion restent dans le coffre sécurisé (SecureStore), jamais ici.
 */

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, reference TEXT NOT NULL, barcode TEXT, sale_price INTEGER NOT NULL,
    unit TEXT, category TEXT, track_stock INTEGER NOT NULL, stock REAL, stock_status TEXT NOT NULL, search TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS products_barcode ON products(barcode);
  CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, phone TEXT, search TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS services (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, category TEXT, search TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS assignees (id TEXT PRIMARY KEY NOT NULL, full_name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS payment_methods (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, requires_reference INTEGER NOT NULL, sort INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS operations (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    amount INTEGER NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    error_code TEXT,
    error TEXT,
    result TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS operations_user_status ON operations(user_id, status, created_at);
  `,
];

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

/** Base ouverte une seule fois, schéma mis à jour au besoin (PRAGMA user_version). */
export function localDb(): Promise<SQLite.SQLiteDatabase> {
  opening ??= (async () => {
    const db = await SQLite.openDatabaseAsync("micka.db");
    await db.execAsync("PRAGMA journal_mode = WAL;");
    const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
    const version = row?.user_version ?? 0;
    for (let v = version; v < MIGRATIONS.length; v++) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(MIGRATIONS[v]!);
        await db.execAsync(`PRAGMA user_version = ${v + 1}`);
      });
    }
    return db;
  })();
  return opening;
}

/** Texte de recherche : minuscules, sans accents. */
export const searchKey = (...parts: (string | null | undefined)[]) =>
  parts
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export async function getKv<T>(key: string): Promise<T | null> {
  const row = await (await localDb()).getFirstAsync<{ value: string }>("SELECT value FROM kv WHERE key = ?", key);
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await (await localDb()).runAsync("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
}

export async function deleteKv(key: string): Promise<void> {
  await (await localDb()).runAsync("DELETE FROM kv WHERE key = ?", key);
}
