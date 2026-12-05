import { MODULES, PERMISSIONS } from "@micka/shared";
import { env } from "../../config/env.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import {
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  signAccessToken,
} from "../../lib/tokens.js";
import type { AuthContext } from "../../types/express.js";

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

const invalidCredentials = () =>
  new HttpError(401, "INVALID_CREDENTIALS", "Identifiant ou mot de passe incorrect.");

const invalidSession = () =>
  new HttpError(401, "INVALID_SESSION", "Votre session a expiré. Veuillez vous reconnecter.");

/**
 * Empreinte factice : quand l'identifiant n'existe pas, on vérifie quand même un mot de passe
 * pour que la réponse prenne le même temps (on ne révèle pas quels comptes existent).
 */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("compte-inexistant-0000"));

/**
 * Délai pendant lequel un jeton de session qui vient d'être renouvelé est simplement refusé
 * (deux onglets qui renouvellent en même temps), au lieu d'être traité comme un vol.
 */
const ROTATION_GRACE_MS = 30_000;

async function openSession(user: { id: string; companyId: string }, meta: RequestMeta): Promise<AuthTokens & { sessionId: string }> {
  const refreshToken = generateRefreshToken();
  const refreshTokenExpiresAt = refreshTokenExpiry();
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
    },
  });
  const access = await signAccessToken({ userId: user.id, companyId: user.companyId, sessionId: session.id });
  return {
    sessionId: session.id,
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken,
    refreshTokenExpiresAt,
  };
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

export async function login(loginValue: string, password: string, meta: RequestMeta) {
  // Un identifiant peut avoir la forme d'un e-mail : la correspondance exacte sur l'identifiant est prioritaire.
  const candidates = await prisma.user.findMany({
    where: { OR: [{ username: loginValue }, { email: loginValue }] },
    take: 2,
  });
  const user = candidates.find((u) => u.username === loginValue) ?? candidates[0];

  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    throw invalidCredentials();
  }

  const passwordOk = await verifyPassword(user.passwordHash, password);
  const now = new Date();

  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000);
    throw new HttpError(
      423,
      "ACCOUNT_LOCKED",
      `Compte temporairement bloqué après plusieurs tentatives incorrectes. Réessayez dans ${minutes} minute${minutes > 1 ? "s" : ""}.`,
    );
  }

  if (!passwordOk) {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    const locked = updated.failedLoginCount >= env.LOGIN_MAX_FAILURES;
    if (locked) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + env.LOGIN_LOCK_MINUTES * 60_000) },
      });
    }
    await writeAudit({
      companyId: user.companyId,
      userId: user.id,
      action: locked ? "auth.locked" : "auth.login_failed",
      entityType: "User",
      entityId: user.id,
      after: { tentativesEchouees: updated.failedLoginCount },
      meta,
    });
    if (locked) {
      throw new HttpError(
        423,
        "ACCOUNT_LOCKED",
        `Trop de tentatives incorrectes : compte bloqué pendant ${env.LOGIN_LOCK_MINUTES} minutes.`,
      );
    }
    throw invalidCredentials();
  }

  if (user.status !== "ACTIVE") {
    throw new HttpError(403, "ACCOUNT_DISABLED", "Votre compte est désactivé. Contactez l'administrateur.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
  });

  const tokens = await openSession(user, meta);
  await writeAudit({
    companyId: user.companyId,
    userId: user.id,
    action: "auth.login",
    entityType: "Session",
    entityId: tokens.sessionId,
    meta,
  });

  return { tokens, mustChangePassword: user.mustChangePassword };
}

// ---------------------------------------------------------------------------
// Renouvellement (rotation du jeton de session)
// ---------------------------------------------------------------------------

export async function refresh(refreshToken: string, meta: RequestMeta): Promise<AuthTokens> {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashRefreshToken(refreshToken) },
    include: { user: { select: { id: true, companyId: true, status: true } } },
  });
  if (!session) throw invalidSession();

  const now = new Date();

  if (session.revokedAt) {
    // Jeton déjà renouvelé et réutilisé au-delà du délai de grâce : vol probable.
    const reused = session.replacedById && now.getTime() - session.revokedAt.getTime() > ROTATION_GRACE_MS;
    if (reused) {
      await prisma.session.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await writeAudit({
        companyId: session.user.companyId,
        userId: session.userId,
        action: "auth.token_reuse",
        entityType: "Session",
        entityId: session.id,
        after: { mesure: "Toutes les sessions de l'utilisateur ont été fermées." },
        meta,
      });
    }
    throw invalidSession();
  }

  if (session.expiresAt <= now) throw invalidSession();

  if (session.user.status !== "ACTIVE") {
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
    throw new HttpError(403, "ACCOUNT_DISABLED", "Votre compte est désactivé. Contactez l'administrateur.");
  }

  const tokens = await openSession(session.user, meta);
  // Ne remplace la session que si elle n'a pas été renouvelée entre-temps par une autre requête.
  const { count } = await prisma.session.updateMany({
    where: { id: session.id, revokedAt: null },
    data: { revokedAt: now, replacedById: tokens.sessionId },
  });
  if (count === 0) {
    await prisma.session.update({ where: { id: tokens.sessionId }, data: { revokedAt: now } });
    throw invalidSession();
  }
  // L'appareil garde ses notifications push : il suit la session renouvelée.
  await prisma.pushDevice.updateMany({ where: { sessionId: session.id }, data: { sessionId: tokens.sessionId } });
  return tokens;
}

// ---------------------------------------------------------------------------
// Déconnexion
// ---------------------------------------------------------------------------

/** Ferme la session désignée par le jeton de session, ou à défaut par le jeton d'accès. Idempotent. */
export async function logout(target: { refreshToken?: string | undefined; sessionId?: string | undefined }, meta: RequestMeta) {
  const where = target.refreshToken
    ? { tokenHash: hashRefreshToken(target.refreshToken) }
    : target.sessionId
      ? { id: target.sessionId }
      : null;
  if (!where) return;

  const session = await prisma.session.findUnique({
    where,
    select: { id: true, userId: true, revokedAt: true, user: { select: { companyId: true } } },
  });
  if (!session || session.revokedAt) return;

  await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  await prisma.pushDevice.deleteMany({ where: { sessionId: session.id } });
  await writeAudit({
    companyId: session.user.companyId,
    userId: session.userId,
    action: "auth.logout",
    entityType: "Session",
    entityId: session.id,
    meta,
  });
}

// ---------------------------------------------------------------------------
// Changement de mot de passe
// ---------------------------------------------------------------------------

export async function changePassword(auth: AuthContext, currentPassword: string, newPassword: string, meta: RequestMeta) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });

  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new HttpError(400, "WRONG_PASSWORD", "Le mot de passe actuel est incorrect.", {
      champ: "currentPassword",
    });
  }

  const passwordHash = await hashPassword(newPassword);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
    });
    // Les autres appareils sont déconnectés ; la session en cours reste ouverte.
    await tx.session.updateMany({
      where: { userId: user.id, revokedAt: null, id: { not: auth.sessionId } },
      data: { revokedAt: now },
    });
    await writeAudit(
      {
        companyId: user.companyId,
        userId: user.id,
        action: "auth.password_changed",
        entityType: "User",
        entityId: user.id,
        meta,
      },
      tx,
    );
  }, { maxWait: 15_000, timeout: 30_000 });
}

// ---------------------------------------------------------------------------
// Utilisateur connecté
// ---------------------------------------------------------------------------

export async function getMe(auth: AuthContext) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.userId },
    select: {
      id: true,
      fullName: true,
      username: true,
      email: true,
      phone: true,
      mustChangePassword: true,
      lastLoginAt: true,
      company: { select: { id: true, name: true, logoUrl: true, currency: true } },
      branch: { select: { id: true, name: true } },
      roles: { select: { role: { select: { id: true, name: true, isSystem: true } } } },
    },
  });

  const permissions = [...auth.permissions].sort();
  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      email: user.email,
      phone: user.phone,
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt,
    },
    company: user.company,
    branch: user.branch,
    roles: user.roles.map(({ role }) => role),
    isSystemAdmin: auth.isSystemAdmin,
    permissions,
    /** Périmètre de chaque permission : own, branch ou all (section 3.4). */
    scopes: Object.fromEntries(auth.scopes),
    /** Modules accessibles : le Web s'en sert pour afficher ou masquer les menus. */
    modules: Object.keys(MODULES).filter((module) => permissions.some((code) => PERMISSIONS[code].module === module)),
  };
}
