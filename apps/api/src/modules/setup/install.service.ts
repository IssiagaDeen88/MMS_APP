import { requiredText } from "@micka/shared";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { generateTemporaryPassword, hashPassword } from "../../lib/password.js";

/**
 * Installation initiale (décision 0002) : crée le strict nécessaire pour
 * que le premier administrateur puisse se connecter. La base doit être vide.
 */

export const SYSTEM_ADMIN_ROLE_NAME = "Administrateur général";
export const MAIN_BRANCH_NAME = "Siège";

const DEFAULT_PAYMENT_METHODS = [
  { name: "Espèces", kind: "CASH", requiresReference: false },
  { name: "Orange Money", kind: "MOBILE_MONEY", requiresReference: true },
  { name: "MTN MoMo", kind: "MOBILE_MONEY", requiresReference: true },
  { name: "Virement", kind: "BANK_TRANSFER", requiresReference: true },
  { name: "Chèque", kind: "CHEQUE", requiresReference: true },
] as const;

export const installInputSchema = z.object({
  companyName: requiredText("Le nom de l'entreprise", 150),
  adminFullName: requiredText("Le nom complet", 120),
  adminUsername: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,40}$/, {
      error: "L'identifiant doit faire 3 à 40 caractères : lettres sans accent, chiffres, point, tiret ou souligné.",
    }),
  adminEmail: z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide." })),
});
export type InstallInput = z.infer<typeof installInputSchema>;

export class AlreadyInstalledError extends Error {
  constructor() {
    super("Installation déjà effectuée : la base contient déjà une entreprise. Aucune modification n'a été faite.");
    this.name = "AlreadyInstalledError";
  }
}

export interface InstallResult {
  companyId: string;
  adminUsername: string;
  adminEmail: string;
  /** Affiché une seule fois ; seule son empreinte est enregistrée. */
  temporaryPassword: string;
}

/** Verrou PostgreSQL empêchant deux installations simultanées. */
const INSTALL_LOCK_KEY = 7_260_001;

export async function installSystem(prisma: PrismaClient, rawInput: InstallInput): Promise<InstallResult> {
  const input = installInputSchema.parse(rawInput);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${INSTALL_LOCK_KEY})`;

    if ((await tx.company.count()) > 0) throw new AlreadyInstalledError();

    const company = await tx.company.create({ data: { name: input.companyName } });

    const branch = await tx.branch.create({ data: { companyId: company.id, name: MAIN_BRANCH_NAME } });

    // Rôle système : l'API lui accorde toujours toutes les permissions du catalogue,
    // aucune ligne role_permissions n'est donc nécessaire.
    const adminRole = await tx.role.create({
      data: {
        companyId: company.id,
        name: SYSTEM_ADMIN_ROLE_NAME,
        description: "Accès complet à toute l'application. Rôle protégé : ne peut être ni supprimé ni restreint.",
        isSystem: true,
      },
    });

    const admin = await tx.user.create({
      data: {
        companyId: company.id,
        branchId: branch.id,
        fullName: input.adminFullName,
        username: input.adminUsername,
        email: input.adminEmail,
        passwordHash,
        mustChangePassword: true,
        roles: { create: { roleId: adminRole.id } },
      },
    });

    await tx.paymentMethod.createMany({
      data: DEFAULT_PAYMENT_METHODS.map((method, index) => ({
        companyId: company.id,
        ...method,
        sortOrder: index + 1,
      })),
    });

    await tx.auditLog.create({
      data: {
        companyId: company.id,
        userId: null,
        action: "system.install",
        entityType: "Company",
        entityId: company.id,
        after: {
          entreprise: company.name,
          agence: branch.name,
          role: adminRole.name,
          administrateur: admin.username,
          modesDePaiement: DEFAULT_PAYMENT_METHODS.map((method) => method.name),
        },
      },
    });

    return {
      companyId: company.id,
      adminUsername: admin.username,
      adminEmail: input.adminEmail,
      temporaryPassword,
    };
  });
}
