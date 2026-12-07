import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * Remplace expo-sqlite dans les tests : même interface asynchrone (celle qu'utilise src/lib/local-db.ts),
 * appuyée sur le SQLite intégré à Node, en mémoire. Le vrai schéma (migrations de local-db) est donc testé.
 */
export function createSqliteMock() {
  const databases: DatabaseSync[] = [];
  return {
    databases,
    openDatabaseAsync: async () => {
      const db = new DatabaseSync(":memory:");
      databases.push(db);
      const all = (sql: string, params: unknown[]) => db.prepare(sql).all(...(params as SQLInputValue[]));
      return {
        execAsync: async (sql: string) => void db.exec(sql),
        getFirstAsync: async <T>(sql: string, ...params: unknown[]) => (all(sql, params)[0] ?? null) as T | null,
        getAllAsync: async <T>(sql: string, ...params: unknown[]) => all(sql, params) as T[],
        runAsync: async (sql: string, ...params: unknown[]) => {
          const r = db.prepare(sql).run(...(params as SQLInputValue[]));
          return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        },
        withTransactionAsync: async (fn: () => Promise<void>) => {
          db.exec("BEGIN");
          try {
            await fn();
            db.exec("COMMIT");
          } catch (err) {
            db.exec("ROLLBACK");
            throw err;
          }
        },
      };
    },
  };
}
