import { passwordSchema, requiredText } from "@micka/shared";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { hashPassword } from "../../lib/password.js";

/**
 * Création du premier administrateur (décision 0002) : crée le strict nécessaire
 * pour qu'il puisse se connecter. La base doit être vide.
 */

export const SYSTEM_ADMIN_ROLE_NAME = "Administrateur général";
export const MAIN_BRANCH_NAME = "Siège";

export const DEFAULT_PAYMENT_METHODS = [
  { name: "Espèces", kind: "CASH", requiresReference: false },
  { name: "Orange Money", kind: "MOBILE_MONEY", requiresReference: true },
  { name: "MTN MoMo", kind: "MOBILE_MONEY", requiresReference: true },
  { name: "Virement", kind: "BANK_TRANSFER", requiresReference: true },
  { name: "Chèque", kind: "CHEQUE", requiresReference: true },
] as const;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide." }));

/** Identifiant de connexion : court (ex. « admin », « jean.camara ») ou au format e-mail. */
const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => /^[a-z0-9._-]{3,40}$/.test(value) || z.email().safeParse(value).success, {
    error: "L'identifiant doit être une adresse e-mail, ou 3 à 40 caractères : lettres sans accent, chiffres, point, tiret ou souligné.",
  });

export const firstAdminInputSchema = z
  .object({
    companyName: requiredText("Le nom de l'entreprise", 150),
    adminFullName: requiredText("Le nom complet", 120),
    adminEmail: emailSchema,
    /** Facultatif : si vide, l'identifiant est l'e-mail. */
    adminUsername: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value ? value : undefined))
      .pipe(usernameSchema.optional()),
    password: passwordSchema,
  })
  .transform(({ adminUsername, ...rest }) => ({ ...rest, adminUsername: adminUsername ?? rest.adminEmail }));

export type FirstAdminInput = z.input<typeof firstAdminInputSchema>;

/** Schémas champ par champ, pour valider chaque réponse dès sa saisie. */
export const firstAdminFieldSchemas = {
  companyName: requiredText("Le nom de l'entreprise", 150),
  adminFullName: requiredText("Le nom complet", 120),
  adminEmail: emailSchema,
  adminUsername: usernameSchema,
  password: passwordSchema,
};

export class AlreadyInstalledError extends Error {
  constructor() {
    super("Un administrateur existe déjà : la base contient déjà une entreprise. Aucune modification n'a été faite.");
    this.name = "AlreadyInstalledError";
  }
}

export interface FirstAdminResult {
  companyId: string;
  adminUsername: string;
  adminEmail: string;
}

/** Verrou PostgreSQL empêchant deux créations simultanées. */
const INSTALL_LOCK_KEY = 7_260_001;

/** Neon (offre gratuite) peut mettre plusieurs secondes à sortir de veille. */
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 30_000 } as const;

export async function isInstalled(prisma: PrismaClient): Promise<boolean> {
  return (await prisma.company.count()) > 0;
}

export async function createFirstAdmin(prisma: PrismaClient, rawInput: FirstAdminInput): Promise<FirstAdminResult> {
  const input = firstAdminInputSchema.parse(rawInput);
  const passwordHash = await hashPassword(input.password);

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
        // Mot de passe choisi par l'administrateur lui-même : pas de changement forcé.
        mustChangePassword: false,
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
        userId: admin.id,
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

    return { companyId: company.id, adminUsername: admin.username, adminEmail: input.adminEmail };
  }, TRANSACTION_OPTIONS);
}
