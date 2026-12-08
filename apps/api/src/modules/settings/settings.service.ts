import {
  DEFAULT_DOCUMENT_FORMATS,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPES,
  formatDocumentNumber,
  updateNumberingSchema,
  updateSettingsSchema,
  type DocumentType,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";

// ---------------------------------------------------------------------------
// Entreprise, factures et seuils
// ---------------------------------------------------------------------------

const companySelect = {
  id: true,
  name: true,
  legalName: true,
  nif: true,
  rccm: true,
  address: true,
  phone: true,
  email: true,
  logoUrl: true,
  currency: true,
  timezone: true,
  vatEnabled: true,
  vatRate: true,
  invoiceFooter: true,
  receiptFooter: true,
  allowNegativeStock: true,
  defaultMaxDiscountPct: true,
  expenseApprovalThreshold: true,
  defaultAlertThreshold: true,
  cashDifferenceAlert: true,
  cancellationAlertCount: true,
  updatedAt: true,
} satisfies Prisma.CompanySelect;

type CompanyRow = Prisma.CompanyGetPayload<{ select: typeof companySelect }>;

/** Décimaux et entiers longs convertis en nombres pour le JSON. */
function toSettings(company: CompanyRow) {
  return {
    ...company,
    vatRate: Number(company.vatRate),
    defaultMaxDiscountPct: Number(company.defaultMaxDiscountPct),
    expenseApprovalThreshold: Number(company.expenseApprovalThreshold),
    defaultAlertThreshold: Number(company.defaultAlertThreshold),
    cashDifferenceAlert: Number(company.cashDifferenceAlert),
  };
}
export type Settings = ReturnType<typeof toSettings>;

export async function getSettings(auth: AuthContext): Promise<Settings> {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: companySelect });
  return toSettings(company);
}

export async function updateSettings(auth: AuthContext, rawInput: unknown, meta: RequestMeta): Promise<Settings> {
  const input = updateSettingsSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const before = toSettings(await tx.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: companySelect }));
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter(
      (key) => input[key] !== undefined && (before as Record<string, unknown>)[key] !== (input[key] ?? null),
    );
    if (changed.length === 0) return;

    const data: Prisma.CompanyUpdateInput = {};
    for (const key of changed) {
      const value = input[key] ?? null;
      (data as Record<string, unknown>)[key] = key === "expenseApprovalThreshold" || key === "cashDifferenceAlert" ? BigInt(value as number) : value;
    }
    await tx.company.update({ where: { id: auth.companyId }, data });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "settings.update",
        entityType: "Company",
        entityId: auth.companyId,
        before: Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k] ?? null])) as Prisma.InputJsonObject,
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])) as Prisma.InputJsonObject,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getSettings(auth);
}

// ---------------------------------------------------------------------------
// Logo (stocké en base)
// ---------------------------------------------------------------------------

export const LOGO_MAX_BYTES = 500 * 1024;

/** Type réel du fichier, d'après ses premiers octets (on ne se fie pas à l'extension). */
function detectImageType(data: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function setLogo(auth: AuthContext, body: unknown, meta: RequestMeta): Promise<Settings> {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new HttpError(400, "INVALID_FILE", "Envoyez une image PNG, JPEG ou WebP.");
  }
  if (body.length > LOGO_MAX_BYTES) throw new HttpError(413, "FILE_TOO_LARGE", "Le logo ne doit pas dépasser 500 Ko.");
  const mimeType = detectImageType(body);
  if (!mimeType) throw new HttpError(400, "INVALID_FILE", "Format non reconnu : le logo doit être une image PNG, JPEG ou WebP.");

  await prisma.$transaction(async (tx) => {
    await tx.companyLogo.upsert({
      where: { companyId: auth.companyId },
      create: { companyId: auth.companyId, data: new Uint8Array(body), mimeType, size: body.length },
      update: { data: new Uint8Array(body), mimeType, size: body.length },
    });
    // Le numéro de version force les navigateurs à recharger le nouveau logo.
    await tx.company.update({
      where: { id: auth.companyId },
      data: { logoUrl: `/api/v1/settings/logo/${auth.companyId}?v=${Date.now()}` },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "settings.logo_updated",
        entityType: "Company",
        entityId: auth.companyId,
        after: { format: mimeType, taille: body.length },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getSettings(auth);
}

export async function removeLogo(auth: AuthContext, meta: RequestMeta): Promise<Settings> {
  await prisma.$transaction(async (tx) => {
    const deleted = await tx.companyLogo.deleteMany({ where: { companyId: auth.companyId } });
    await tx.company.update({ where: { id: auth.companyId }, data: { logoUrl: null } });
    if (deleted.count > 0) {
      await writeAudit(
        { companyId: auth.companyId, userId: auth.userId, action: "settings.logo_removed", entityType: "Company", entityId: auth.companyId, meta },
        tx,
      );
    }
  }, TX_OPTIONS);
  return getSettings(auth);
}

export async function getLogo(companyId: string) {
  return prisma.companyLogo.findUnique({ where: { companyId }, select: { data: true, mimeType: true, updatedAt: true } });
}

// ---------------------------------------------------------------------------
// Numérotation
// ---------------------------------------------------------------------------

export async function getNumbering(auth: AuthContext) {
  const year = new Date().getUTCFullYear();
  const [saved, counters] = await Promise.all([
    prisma.documentFormat.findMany({ where: { companyId: auth.companyId } }),
    prisma.documentSequence.findMany({ where: { companyId: auth.companyId, year: { in: [year, 0] } } }),
  ]);

  return DOCUMENT_TYPES.map((type) => {
    const format = saved.find((f) => f.type === type) ?? DEFAULT_DOCUMENT_FORMATS[type];
    const counter = counters.find((c) => c.type === type && c.year === (format.resetYearly ? year : 0));
    const next = counter?.nextNumber ?? 1;
    return {
      type,
      label: DOCUMENT_TYPE_LABELS[type],
      prefix: format.prefix,
      padding: format.padding,
      resetYearly: format.resetYearly,
      /** Numéros déjà émis (année en cours, ou total sans remise annuelle). */
      issued: next - 1,
      nextNumber: formatDocumentNumber(format, year, next),
    };
  });
}

export async function updateNumbering(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = updateNumberingSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const before = await tx.documentFormat.findMany({ where: { companyId: auth.companyId } });
    const current = (type: DocumentType) => before.find((f) => f.type === type) ?? DEFAULT_DOCUMENT_FORMATS[type];

    // Un préfixe ne doit pas être déjà pris par un autre type de document (formats non envoyés compris).
    const finalPrefix = new Map<DocumentType, string>(DOCUMENT_TYPES.map((t) => [t, current(t).prefix]));
    for (const f of input.formats) finalPrefix.set(f.type, f.prefix);
    const seen = new Map<string, DocumentType>();
    for (const [type, prefix] of finalPrefix) {
      const other = seen.get(prefix);
      if (other) {
        throw new HttpError(
          409,
          "DUPLICATE",
          `Le préfixe « ${prefix} » est déjà utilisé pour « ${DOCUMENT_TYPE_LABELS[other]} ».`,
        );
      }
      seen.set(prefix, type);
    }

    const changes = input.formats.filter((f) => {
      const c = current(f.type);
      return c.prefix !== f.prefix || c.padding !== f.padding || c.resetYearly !== f.resetYearly;
    });
    if (changes.length === 0) return;

    for (const f of changes) {
      await tx.documentFormat.upsert({
        where: { companyId_type: { companyId: auth.companyId, type: f.type } },
        create: { companyId: auth.companyId, type: f.type, prefix: f.prefix, padding: f.padding, resetYearly: f.resetYearly },
        update: { prefix: f.prefix, padding: f.padding, resetYearly: f.resetYearly },
      });
    }
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "settings.numbering_updated",
        entityType: "Company",
        entityId: auth.companyId,
        before: Object.fromEntries(changes.map((f) => [f.type, { ...pick(current(f.type)) }])),
        after: Object.fromEntries(changes.map((f) => [f.type, pick(f)])),
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getNumbering(auth);
}

const pick = (f: { prefix: string; padding: number; resetYearly: boolean }) => ({
  prefix: f.prefix,
  padding: f.padding,
  resetYearly: f.resetYearly,
});
