import {
  DEFAULT_DOCUMENT_FORMATS,
  formatDocumentNumber,
  type DocumentFormat,
  type DocumentType,
} from "@micka/shared";
import type { Prisma } from "../generated/prisma/client.js";

/**
 * Numéro suivant d'un document (facture, reçu, devis…), SANS TROU NI DOUBLON (section 5).
 *
 * À appeler DANS la transaction qui crée le document :
 * - le compteur est incrémenté par une seule requête atomique (INSERT … ON CONFLICT DO UPDATE),
 *   qui verrouille la ligne jusqu'à la fin de la transaction : deux ventes simultanées
 *   obtiennent forcément deux numéros différents ;
 * - si la transaction échoue, l'incrément est annulé avec elle : aucun numéro n'est perdu.
 *
 * Fuseau Africa/Conakry = UTC toute l'année : l'année du numéro est l'année UTC.
 */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
  type: DocumentType,
  now: Date = new Date(),
): Promise<string> {
  const format = await getDocumentFormat(tx, companyId, type);
  const year = now.getUTCFullYear();
  // Sans remise à zéro annuelle, un seul compteur (année 0) pour tout l'historique.
  const counterYear = format.resetYearly ? year : 0;

  const [row] = await tx.$queryRaw<{ number: number }[]>`
    INSERT INTO "document_sequences" ("companyId", "type", "year", "prefix", "nextNumber")
    VALUES (${companyId}::uuid, ${type}::"DocumentType", ${counterYear}, ${format.prefix}, 2)
    ON CONFLICT ("companyId", "type", "year")
    DO UPDATE SET "nextNumber" = "document_sequences"."nextNumber" + 1, "prefix" = EXCLUDED."prefix"
    RETURNING "nextNumber" - 1 AS "number"`;
  if (!row) throw new Error("Numérotation impossible.");

  return formatDocumentNumber(format, year, Number(row.number));
}

/** Format en vigueur : celui des paramètres, sinon le format par défaut. */
export async function getDocumentFormat(
  db: Pick<Prisma.TransactionClient, "documentFormat">,
  companyId: string,
  type: DocumentType,
): Promise<DocumentFormat> {
  const saved = await db.documentFormat.findUnique({
    where: { companyId_type: { companyId, type } },
    select: { prefix: true, padding: true, resetYearly: true },
  });
  return saved ?? DEFAULT_DOCUMENT_FORMATS[type];
}
