import type { OfflineSaleInput, OfflineServiceOrderInput } from "@micka/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * File des opérations hors connexion : envoi dans l'ordre, sans doublon, arrêt sur coupure réseau,
 * attente (caisse fermée) ou refus (à reprendre), opérations propres à chaque utilisateur.
 */

const sqlite = vi.hoisted(async () => (await import("@/test/expo-sqlite")).createSqliteMock());
vi.mock("expo-sqlite", async () => sqlite);

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { ApiError, api: { request } };
});

const { ApiError } = await import("@/lib/api-client");
const { localDb } = await import("@/lib/local-db");
const queue = await import("./queue");

const ALICE = "user-alice";
const BOB = "user-bob";
let seq = 0;

function sale(minutesAgo: number, items: OfflineSaleInput["items"] = [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 2, unitPrice: 2500 }]): OfflineSaleInput {
  seq++;
  return {
    clientId: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    occurredAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    items,
    payments: [],
    expectedTotal: 5000,
  };
}

const serviceOrder = (minutesAgo: number): OfflineServiceOrderInput => ({ ...sale(minutesAgo), serviceId: "22222222-2222-4222-8222-222222222222" }) as unknown as OfflineServiceOrderInput;

/** Réponse du serveur pour une vente reçue. */
const created = (n: number) => ({ duplicate: false, sale: { id: `sale-${n}`, number: `FAC-2026-00000${n}` } });

beforeEach(async () => {
  await (await localDb()).runAsync("DELETE FROM operations");
  request.mockReset();
});

describe("file des opérations hors ligne", () => {
  it("le vrai schéma de la base du téléphone est créé (migrations)", async () => {
    const db = await localDb();
    expect(await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version")).toEqual({ user_version: 1 });
  });

  it("ajout : en attente, l'identifiant est le clientId ; une opération ajoutée deux fois est refusée par la base", async () => {
    const s = sale(5);
    await queue.enqueue(ALICE, "sale", "Vente 2 articles", 5000, s);
    await expect(queue.enqueue(ALICE, "sale", "Vente 2 articles", 5000, s)).rejects.toThrow();
    const ops = await queue.listOperations(ALICE);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ id: s.clientId, status: "pending", amount: 5000, attempts: 0, createdAt: s.occurredAt });
  });

  it("envoi dans l'ordre de création, avec le payload tel quel ; n° du serveur gardé", async () => {
    const later = sale(1);
    const first = sale(10);
    await queue.enqueue(ALICE, "sale", "B", 5000, later);
    await queue.enqueue(ALICE, "sale", "A", 5000, first);
    request.mockResolvedValueOnce(created(1)).mockResolvedValueOnce(created(2));

    expect(await queue.syncOperations(ALICE)).toEqual({ sent: 2, refused: 0, interrupted: false });
    expect(request.mock.calls.map((c) => [c[0], c[1].body.clientId])).toEqual([
      ["/offline/sales", first.clientId],
      ["/offline/sales", later.clientId],
    ]);
    const ops = await queue.listOperations(ALICE);
    expect(ops.map((o) => [o.label, o.status, o.result?.number, o.attempts])).toEqual([
      ["B", "sent", "FAC-2026-000002", 1],
      ["A", "sent", "FAC-2026-000001", 1],
    ]);
    // Rien à renvoyer ensuite.
    request.mockReset();
    expect(await queue.syncOperations(ALICE)).toEqual({ sent: 0, refused: 0, interrupted: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("prestation : envoyée au bon point d'entrée, n° de prestation gardé", async () => {
    const o = serviceOrder(3);
    await queue.enqueue(ALICE, "service_order", "Réparation", 150000, o);
    request.mockResolvedValueOnce({ duplicate: false, order: { id: "so-1", number: "PRE-2026-000004" } });
    await queue.syncOperations(ALICE);
    expect(request.mock.calls[0]![0]).toBe("/offline/service-orders");
    expect((await queue.listOperations(ALICE))[0]!.result).toEqual({ id: "so-1", number: "PRE-2026-000004" });
  });

  it("déjà reçue par le serveur (renvoi après coupure) : marquée envoyée, sans doublon", async () => {
    await queue.enqueue(ALICE, "sale", "A", 5000, sale(2));
    request.mockResolvedValueOnce({ duplicate: true, sale: { id: "sale-9", number: "FAC-2026-000009" } });
    expect((await queue.syncOperations(ALICE)).sent).toBe(1);
    expect((await queue.listOperations(ALICE))[0]).toMatchObject({ status: "sent", result: { number: "FAC-2026-000009" } });
  });

  for (const [what, error] of [
    ["réseau coupé", new TypeError("Network request failed")],
    ["réseau coupé (statut 0)", new ApiError(0, "NETWORK", "Pas de réseau")],
    ["serveur en panne", new ApiError(503, "UNAVAILABLE", "Indisponible")],
    ["session expirée", new ApiError(401, "UNAUTHORIZED", "Reconnectez-vous")],
  ] as const) {
    it(`${what} : l'envoi s'arrête, les opérations restent à envoyer, sans compter d'essai`, async () => {
      await queue.enqueue(ALICE, "sale", "A", 5000, sale(3));
      await queue.enqueue(ALICE, "sale", "B", 5000, sale(2));
      request.mockRejectedValueOnce(error);
      expect(await queue.syncOperations(ALICE)).toEqual({ sent: 0, refused: 0, interrupted: true });
      expect(request).toHaveBeenCalledTimes(1);
      const ops = await queue.listOperations(ALICE);
      expect(ops.map((o) => [o.status, o.attempts])).toEqual([
        ["pending", 0],
        ["pending", 0],
      ]);
    });
  }

  it("caisse fermée (NO_CASH_SESSION) : reste à envoyer avec le motif, les suivantes partent quand même", async () => {
    await queue.enqueue(ALICE, "sale", "A", 5000, sale(3));
    await queue.enqueue(ALICE, "sale", "B", 5000, sale(2));
    request.mockRejectedValueOnce(new ApiError(409, "NO_CASH_SESSION", "Ouvrez la caisse")).mockResolvedValueOnce(created(2));
    expect(await queue.syncOperations(ALICE)).toEqual({ sent: 1, refused: 0, interrupted: false });
    const [a] = (await queue.listOperations(ALICE)).filter((o) => o.label === "A");
    expect(a).toMatchObject({ status: "pending", errorCode: "NO_CASH_SESSION", error: "Ouvrez la caisse", attempts: 1 });

    // Caisse ouverte : elle repart toute seule, le motif disparaît.
    request.mockResolvedValueOnce(created(3));
    expect((await queue.syncOperations(ALICE)).sent).toBe(1);
    expect((await queue.listOperations(ALICE)).find((o) => o.label === "A")).toMatchObject({ status: "sent", errorCode: null, error: null, attempts: 2 });
  });

  it("refus du serveur (prix changé, stock) : refusée avec le motif, listée en premier ; Renvoyer puis Supprimer", async () => {
    await queue.enqueue(ALICE, "sale", "OK", 5000, sale(3));
    await queue.enqueue(ALICE, "sale", "Refusée", 5000, sale(2));
    request.mockResolvedValueOnce(created(1)).mockRejectedValueOnce(new ApiError(422, "PRICE_CHANGED", "Le prix du Savon a changé."));
    expect(await queue.syncOperations(ALICE)).toEqual({ sent: 1, refused: 1, interrupted: false });

    let ops = await queue.listOperations(ALICE);
    expect(ops[0]).toMatchObject({ label: "Refusée", status: "refused", errorCode: "PRICE_CHANGED", error: "Le prix du Savon a changé." });
    // Une refusée n'est pas renvoyée toute seule.
    request.mockReset();
    await queue.syncOperations(ALICE);
    expect(request).not.toHaveBeenCalled();

    await queue.retryOperation(ops[0]!.id);
    expect((await queue.listOperations(ALICE))[0]).toMatchObject({ status: "pending", error: null });

    // Supprimer : jamais une opération déjà reçue par le serveur.
    await queue.deleteOperation(ops[1]!.id);
    await queue.deleteOperation(ops[0]!.id);
    ops = await queue.listOperations(ALICE);
    expect(ops.map((o) => o.label)).toEqual(["OK"]);
  });

  it("chaque utilisateur ne voit et n'envoie que ses opérations", async () => {
    await queue.enqueue(ALICE, "sale", "Alice", 5000, sale(2));
    await queue.enqueue(BOB, "sale", "Bob", 5000, sale(1));
    request.mockResolvedValue(created(1));
    await queue.syncOperations(BOB);
    expect(request).toHaveBeenCalledTimes(1);
    expect((await queue.listOperations(ALICE)).map((o) => [o.label, o.status])).toEqual([["Alice", "pending"]]);
    expect((await queue.listOperations(BOB)).map((o) => [o.label, o.status])).toEqual([["Bob", "sent"]]);
  });

  it("un seul envoi à la fois : deux appels simultanés n'envoient chaque opération qu'une fois", async () => {
    await queue.enqueue(ALICE, "sale", "A", 5000, sale(2));
    let release!: (v: unknown) => void;
    request.mockReturnValueOnce(new Promise((r) => (release = r)));
    const a = queue.syncOperations(ALICE);
    const b = queue.syncOperations(ALICE);
    expect(a).toBe(b);
    release(created(1));
    await a;
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("quantités vendues hors ligne non encore reçues : comptées par article, pas les envoyées", async () => {
    const P1 = "11111111-1111-4111-8111-111111111111";
    const P2 = "33333333-3333-4333-8333-333333333333";
    await queue.enqueue(ALICE, "sale", "A", 0, sale(3, [{ productId: P1, quantity: 2, unitPrice: 1 }]));
    await queue.enqueue(ALICE, "sale", "B", 0, sale(2, [{ productId: P1, quantity: 1.5, unitPrice: 1 }, { productId: P2, quantity: 1, unitPrice: 1 }]));
    await queue.enqueue(ALICE, "service_order", "S", 0, serviceOrder(1));
    expect(Object.fromEntries(await queue.pendingSoldQuantities(ALICE))).toEqual({ [P1]: 3.5, [P2]: 1 });

    request.mockResolvedValueOnce(created(1)).mockRejectedValueOnce(new ApiError(422, "INSUFFICIENT_STOCK", "Stock insuffisant"));
    await queue.syncOperations(ALICE);
    // A envoyée (déjà déduite du stock serveur) ; B refusée : toujours comptée, elle peut être renvoyée.
    expect(Object.fromEntries(await queue.pendingSoldQuantities(ALICE))).toEqual({ [P1]: 1.5, [P2]: 1 });
  });

  it("les opérations envoyées sont gardées 7 jours", async () => {
    await queue.enqueue(ALICE, "sale", "Ancienne", 5000, sale(2));
    await queue.enqueue(ALICE, "sale", "Récente", 5000, sale(1));
    request.mockResolvedValue(created(1));
    await queue.syncOperations(ALICE);
    const db = await localDb();
    await db.runAsync("UPDATE operations SET updated_at = ? WHERE label = 'Ancienne'", new Date(Date.now() - 8 * 86_400_000).toISOString());
    await queue.syncOperations(ALICE);
    expect((await queue.listOperations(ALICE)).map((o) => o.label)).toEqual(["Récente"]);
  });

  it("les écrans sont prévenus à chaque changement de la file", async () => {
    const listener = vi.fn();
    const off = queue.onQueueChange(listener);
    await queue.enqueue(ALICE, "sale", "A", 5000, sale(1));
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    await queue.enqueue(ALICE, "sale", "B", 5000, sale(1));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
