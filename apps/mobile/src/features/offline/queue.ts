import type { OfflineSaleInput, OfflineServiceOrderInput } from "@micka/shared";
import { api, ApiError } from "@/lib/api-client";
import { localDb } from "@/lib/local-db";

/**
 * File des opérations faites hors connexion (table « operations » de la base du téléphone).
 *
 * - Chaque opération porte un identifiant unique créé sur le téléphone (clientId) : renvoyée deux fois
 *   (réseau coupé pendant l'envoi), elle ne crée qu'une vente ou une prestation côté serveur.
 * - Envoi une par une, dans l'ordre de création.
 * - États : « pending » (à envoyer, ou en attente d'une action : caisse à ouvrir), « sent » (reçue par le
 *   serveur, gardée 7 jours pour l'historique), « refused » (refus du serveur, à reprendre : « Renvoyer » ou « Supprimer »).
 * - Une opération appartient à l'utilisateur qui l'a faite : un autre compte ne la voit ni ne l'envoie.
 */

export type OperationKind = "sale" | "service_order";
export type OperationStatus = "pending" | "sent" | "refused";

export interface Operation {
  id: string;
  kind: OperationKind;
  label: string;
  amount: number;
  createdAt: string;
  status: OperationStatus;
  errorCode: string | null;
  error: string | null;
  /** Une fois envoyée : n° de la vente ou de la prestation, et son identifiant sur le serveur. */
  result: { id: string; number: string } | null;
  attempts: number;
}

interface Row {
  id: string;
  kind: OperationKind;
  label: string;
  amount: number;
  payload: string;
  created_at: string;
  status: OperationStatus;
  error_code: string | null;
  error: string | null;
  result: string | null;
  attempts: number;
}

const toOperation = (r: Row): Operation => ({
  id: r.id,
  kind: r.kind,
  label: r.label,
  amount: r.amount,
  createdAt: r.created_at,
  status: r.status,
  errorCode: r.error_code,
  error: r.error,
  result: r.result ? (JSON.parse(r.result) as Operation["result"]) : null,
  attempts: r.attempts,
});

const SENT_KEPT_DAYS = 7;

// Les écrans se mettent à jour à chaque changement de la file.
const listeners = new Set<() => void>();
export function onQueueChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = () => listeners.forEach((l) => l());

type Payload = { sale: OfflineSaleInput; service_order: OfflineServiceOrderInput };

/** Ajoute une opération à la file (son identifiant est celui de l'opération : payload.clientId). */
export async function enqueue<K extends OperationKind>(userId: string, kind: K, label: string, amount: number, payload: Payload[K]): Promise<void> {
  const now = new Date().toISOString();
  await (await localDb()).runAsync(
    "INSERT INTO operations (id, user_id, kind, label, amount, payload, created_at, status, attempts, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)",
    payload.clientId,
    userId,
    kind,
    label,
    amount,
    JSON.stringify(payload),
    payload.occurredAt,
    now,
  );
  changed();
}

/** Opérations de l'utilisateur : à traiter d'abord, puis les envoyées (les plus récentes en premier). */
export async function listOperations(userId: string): Promise<Operation[]> {
  const rows = await (await localDb()).getAllAsync<Row>(
    "SELECT * FROM operations WHERE user_id = ? ORDER BY CASE status WHEN 'refused' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, created_at DESC",
    userId,
  );
  return rows.map(toOperation);
}

/** Quantités vendues hors ligne et pas encore reçues par le serveur, par article (stock disponible sur le téléphone). */
export async function pendingSoldQuantities(userId: string): Promise<Map<string, number>> {
  const rows = await (await localDb()).getAllAsync<{ payload: string }>("SELECT payload FROM operations WHERE user_id = ? AND kind = 'sale' AND status != 'sent'", userId);
  const map = new Map<string, number>();
  for (const r of rows) {
    for (const item of (JSON.parse(r.payload) as OfflineSaleInput).items) map.set(item.productId, (map.get(item.productId) ?? 0) + Number(item.quantity));
  }
  return map;
}

/** « Renvoyer » : l'opération refusée repart dans la file. */
export async function retryOperation(id: string): Promise<void> {
  await (await localDb()).runAsync("UPDATE operations SET status = 'pending', error_code = NULL, error = NULL, updated_at = ? WHERE id = ? AND status = 'refused'", new Date().toISOString(), id);
  changed();
}

/** « Supprimer » : seulement une opération qui n'a pas été reçue par le serveur. */
export async function deleteOperation(id: string): Promise<void> {
  await (await localDb()).runAsync("DELETE FROM operations WHERE id = ? AND status != 'sent'", id);
  changed();
}

const ENDPOINT: Record<OperationKind, string> = { sale: "/offline/sales", service_order: "/offline/service-orders" };

/** Réponse du serveur : la vente (n° de facture) ou la prestation (n°) créée, ou déjà reçue. */
interface SyncResponse {
  duplicate: boolean;
  sale?: { id: string; number: string };
  order?: { id: string; number: string };
}

/** Refus « en attente d'une action » : l'opération reste à envoyer et repartira toute seule. */
const WAITING_CODES = new Set(["NO_CASH_SESSION"]);

export interface SyncReport {
  sent: number;
  refused: number;
  /** Envoi interrompu (réseau coupé, serveur indisponible) : à reprendre plus tard. */
  interrupted: boolean;
}

let syncing: Promise<SyncReport> | null = null;

/** Envoie les opérations à envoyer, une par une et dans l'ordre. Un seul envoi à la fois. */
export function syncOperations(userId: string): Promise<SyncReport> {
  syncing ??= runSync(userId).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function runSync(userId: string): Promise<SyncReport> {
  const db = await localDb();
  const report: SyncReport = { sent: 0, refused: 0, interrupted: false };
  const rows = await db.getAllAsync<Row>("SELECT * FROM operations WHERE user_id = ? AND status = 'pending' ORDER BY created_at ASC", userId);
  for (const row of rows) {
    const now = new Date().toISOString();
    try {
      const res = await api.request<SyncResponse>(ENDPOINT[row.kind], { method: "POST", body: JSON.parse(row.payload) });
      const created = res.sale ?? res.order;
      await db.runAsync(
        "UPDATE operations SET status = 'sent', error_code = NULL, error = NULL, result = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
        created ? JSON.stringify({ id: created.id, number: created.number }) : null,
        now,
        row.id,
      );
      report.sent++;
    } catch (err) {
      // Réseau coupé ou serveur en panne : on s'arrête, tout repartira au retour du réseau.
      if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500 || err.status === 401) {
        report.interrupted = true;
        break;
      }
      const waiting = WAITING_CODES.has(err.code);
      await db.runAsync(
        "UPDATE operations SET status = ?, error_code = ?, error = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
        waiting ? "pending" : "refused",
        err.code,
        err.message,
        now,
        row.id,
      );
      if (!waiting) report.refused++;
    }
    changed();
  }
  await db.runAsync("DELETE FROM operations WHERE user_id = ? AND status = 'sent' AND updated_at < ?", userId, new Date(Date.now() - SENT_KEPT_DAYS * 86_400_000).toISOString());
  changed();
  return report;
}
