import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";

/** Client Prisma ou transaction en cours : l'audit peut s'écrire dans la même transaction. */
type Db = Pick<typeof prisma, "auditLog"> | Prisma.TransactionClient;

export interface RequestMeta {
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
}

export interface AuditEntry {
  companyId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  meta?: RequestMeta;
}

/** Enregistre une ligne dans le journal d'audit (jamais modifiée ni supprimée). */
export async function writeAudit(entry: AuditEntry, db: Db = prisma): Promise<void> {
  await db.auditLog.create({
    data: {
      companyId: entry.companyId,
      userId: entry.userId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      ...(entry.before !== undefined && { before: entry.before }),
      ...(entry.after !== undefined && { after: entry.after }),
      ipAddress: entry.meta?.ipAddress ?? null,
      userAgent: entry.meta?.userAgent?.slice(0, 500) ?? null,
    },
  });
}
