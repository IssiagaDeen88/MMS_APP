import type { Express } from "express";
import request from "supertest";
import type { PermissionCode } from "@micka/shared";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { clearPermissionsCache } from "../modules/auth/permissions.service.js";
import { createFirstAdmin } from "../modules/setup/install.service.js";
import { E2E_DATABASE, GUIDE_DATABASE, TEST_DATABASE } from "./test-env.js";

export const ADMIN_PASSWORD = "AdminTest2026";

/** Vide toutes les tables de la base de test (refuse toute autre base). */
export async function resetDatabase(): Promise<void> {
  const [{ db }] = (await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`) as [{ db: string }];
  if (db !== TEST_DATABASE && db !== E2E_DATABASE && db !== GUIDE_DATABASE) throw new Error(`Refus de vider la base « ${db} » : seules ${TEST_DATABASE}, ${E2E_DATABASE} et ${GUIDE_DATABASE} sont autorisées.`);

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length > 0) {
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${tables.map((t) => `"public"."${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`,
    );
  }
  clearPermissionsCache();
}

/** Installe l'entreprise et son premier administrateur (identifiant « admin »). */
export async function seedAdmin() {
  await createFirstAdmin(prisma, {
    companyName: "Entreprise Test",
    adminFullName: "Admin Test",
    adminEmail: "admin@test.gn",
    adminUsername: "admin",
    password: ADMIN_PASSWORD,
  });
  return prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
}

/** Crée un utilisateur ordinaire avec un rôle portant les permissions données. */
export async function createUser(options: {
  username: string;
  password?: string;
  permissions?: PermissionCode[];
  mustChangePassword?: boolean;
  status?: "ACTIVE" | "DISABLED";
}) {
  const company = await prisma.company.findFirstOrThrow();
  const role = await prisma.role.create({
    data: {
      companyId: company.id,
      name: `Rôle ${options.username}`,
      permissions: { create: (options.permissions ?? []).map((permission) => ({ permission })) },
    },
  });
  const user = await prisma.user.create({
    data: {
      companyId: company.id,
      fullName: `Utilisateur ${options.username}`,
      username: options.username,
      passwordHash: await hashPassword(options.password ?? "Utilisateur2026"),
      mustChangePassword: options.mustChangePassword ?? false,
      status: options.status ?? "ACTIVE",
      roles: { create: { roleId: role.id } },
    },
  });
  // Les caisses déjà créées lui sont attribuées (voir assignRegister pour une caisse créée ensuite).
  const registers = await prisma.cashRegister.findMany({ where: { branch: { companyId: company.id } }, select: { id: true } });
  await prisma.cashRegisterUser.createMany({ data: registers.map((r) => ({ cashRegisterId: r.id, userId: user.id })) });
  return user;
}

/** Attribue une caisse à un employé (seuls les employés attribués peuvent l'ouvrir). */
export async function assignRegister(cashRegisterId: string, userId: string) {
  await prisma.cashRegisterUser.createMany({ data: [{ cashRegisterId, userId }], skipDuplicates: true });
}

/** Connexion (client mobile) et en-tête Authorization prêt à l'emploi. */
export async function bearerFor(app: Express, login: string, password: string): Promise<string> {
  const res = await request(app).post("/api/v1/auth/login").send({ login, password, client: "mobile" });
  if (res.status !== 200) throw new Error(`Connexion impossible pour ${login} : ${res.status} ${JSON.stringify(res.body)}`);
  return `Bearer ${res.body.accessToken as string}`;
}
