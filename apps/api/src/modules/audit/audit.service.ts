import { AUDIT_ENTITY_LABELS, AUDIT_MODULES, AUDIT_MODULE_KEYS, REPORTS, auditActionLabel, isReportKey, auditQuerySchema, type AuditEntryItem, type AuditModule, type AuditQuery } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Journal d'audit (sections 3.6 et 8.1) : consultation seule. Aucune route ne modifie ni ne supprime
 * une ligne ; l'export est lui-même inscrit au journal.
 */

/** Plus de lignes que cela dans un export : réduire la période. */
export const AUDIT_EXPORT_MAX = 50_000;

const DAY = 86_400_000;

export function auditModuleOf(action: string): AuditModule | null {
  return AUDIT_MODULE_KEYS.find((m) => AUDIT_MODULES[m].prefixes.some((p) => action.startsWith(p))) ?? null;
}

/** Repère lisible tiré du détail enregistré (n° de document, nom…), dans cet ordre de préférence. */
const SUBJECT_KEYS = ["numero", "facture", "recu", "avoir", "vente", "reception", "commande", "nom", "name", "fullName", "username", "caisse", "fournisseur", "client", "mode", "report"];
export function auditSubject(after: unknown, before: unknown): string | null {
  for (const source of [after, before]) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const record = source as Record<string, unknown>;
    for (const key of SUBJECT_KEYS) {
      const v = record[key];
      // Rapport téléchargé : son titre plutôt que son code.
      if (key === "report" && typeof v === "string" && isReportKey(v)) return REPORTS[v].title;
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
    }
  }
  return null;
}

function parseQuery(rawQuery: unknown): AuditQuery {
  const query = auditQuerySchema.parse(rawQuery);
  if (query.from && query.to && query.from > query.to) {
    throw new HttpError(400, "INVALID_PERIOD", "La date de début doit précéder la date de fin.", [{ champ: "from", message: "La date de début doit précéder la date de fin." }]);
  }
  return query;
}

function whereSql(auth: AuthContext, query: AuditQuery) {
  const parts: Prisma.Sql[] = [Prisma.sql`a."companyId" = ${auth.companyId}::uuid`];
  if (query.from) parts.push(Prisma.sql`a."createdAt" >= ${new Date(`${query.from}T00:00:00Z`)}`);
  if (query.to) parts.push(Prisma.sql`a."createdAt" < ${new Date(new Date(`${query.to}T00:00:00Z`).getTime() + DAY)}`);
  if (query.userId) parts.push(Prisma.sql`a."userId" = ${query.userId}::uuid`);
  if (query.module) {
    const prefixes = AUDIT_MODULES[query.module].prefixes.map((p) => Prisma.sql`a."action" LIKE ${`${p}%`}`);
    parts.push(Prisma.sql`(${Prisma.join(prefixes, " OR ")})`);
  }
  if (query.action) parts.push(Prisma.sql`a."action" = ${query.action}`);
  if (query.q) {
    // Recherche dans le détail (avant / après), insensible à la casse ; % et _ cherchés tels quels.
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push(Prisma.sql`(a."after"::text ILIKE ${like} OR a."before"::text ILIKE ${like} OR a."entityId" ILIKE ${like} OR u."fullName" ILIKE ${like})`);
  }
  return Prisma.join(parts, " AND ");
}

interface Row {
  id: string;
  createdAt: Date;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  userId: string | null;
  fullName: string | null;
}

async function rows(auth: AuthContext, query: AuditQuery, limit: number, offset: number) {
  return prisma.$queryRaw<Row[]>`
    SELECT a."id", a."createdAt", a."action", a."entityType", a."entityId", a."before", a."after", a."ipAddress", a."userAgent",
           a."userId", u."fullName"
    FROM "audit_logs" a LEFT JOIN "users" u ON u."id" = a."userId"
    WHERE ${whereSql(auth, query)}
    ORDER BY a."createdAt" DESC, a."id" DESC
    LIMIT ${limit} OFFSET ${offset}`;
}

const toItem = (r: Row): AuditEntryItem => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  action: r.action,
  actionLabel: auditActionLabel(r.action),
  module: auditModuleOf(r.action),
  entityType: r.entityType,
  entityLabel: AUDIT_ENTITY_LABELS[r.entityType] ?? r.entityType,
  subject: auditSubject(r.after, r.before),
  user: r.userId ? { id: r.userId, fullName: r.fullName ?? "—" } : null,
  ipAddress: r.ipAddress,
  userAgent: r.userAgent,
  before: r.before ?? null,
  after: r.after ?? null,
});

export async function listAudit(auth: AuthContext, rawQuery: unknown) {
  const query = parseQuery(rawQuery);
  const [items, count] = await Promise.all([
    rows(auth, query, query.pageSize, (query.page - 1) * query.pageSize),
    prisma.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*)::bigint AS "total" FROM "audit_logs" a LEFT JOIN "users" u ON u."id" = a."userId" WHERE ${whereSql(auth, query)}`,
  ]);
  const total = Number(count[0]?.total ?? 0);
  return { items: items.map(toItem), total, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Actions présentes dans le journal (liste du filtre « Action »), avec leur libellé. */
export async function auditFilters(auth: AuthContext) {
  const [actions, users] = await Promise.all([
    prisma.auditLog.groupBy({ by: ["action"], where: { companyId: auth.companyId }, _count: true }),
    prisma.user.findMany({ where: { companyId: auth.companyId }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }),
  ]);
  return {
    actions: actions
      .map((a) => ({ action: a.action, label: auditActionLabel(a.action), module: auditModuleOf(a.action), count: a._count }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr")),
    users,
  };
}

/** Détail compact pour le fichier : « clé : valeur » séparés par des barres. */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) return value.map(flatten).join(", ");
  return Object.entries(value as Record<string, unknown>)
    .map(([k, v]) => `${k} : ${typeof v === "object" && v !== null ? `[${flatten(v)}]` : flatten(v)}`)
    .join(" | ");
}

export async function exportAuditCsv(auth: AuthContext, rawQuery: unknown, meta: RequestMeta): Promise<string> {
  const query = parseQuery({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const list = await rows(auth, query, AUDIT_EXPORT_MAX + 1, 0);
  if (list.length > AUDIT_EXPORT_MAX) {
    throw new HttpError(400, "TOO_MANY_ROWS", `Plus de ${AUDIT_EXPORT_MAX.toLocaleString("fr-FR")} opérations : réduisez la période ou ajoutez un filtre.`);
  }
  await writeAudit({
    companyId: auth.companyId,
    userId: auth.userId,
    action: "audit.export",
    entityType: "audit",
    after: { lignes: list.length, filtres: { du: query.from ?? null, au: query.to ?? null, module: query.module ?? null, action: query.action ?? null, utilisateur: query.userId ?? null, recherche: query.q ?? null } },
    meta,
  });
  return toCsv([
    ["Date", "Utilisateur", "Module", "Action", "Élément", "Repère", "Avant", "Après", "Adresse IP"],
    ...list.map((r) => {
      const item = toItem(r);
      const module = item.module ? AUDIT_MODULES[item.module].label : "";
      return [
        item.createdAt.replace("T", " ").slice(0, 19),
        item.user?.fullName ?? "Système",
        module,
        item.actionLabel,
        item.entityLabel,
        item.subject ?? "",
        flatten(item.before),
        flatten(item.after),
        item.ipAddress ?? "",
      ];
    }),
  ]);
}
