import type { Request, RequestHandler } from "express";
import { describeAccess } from "../docs/access.js";
import { HttpError } from "../lib/http-error.js";
import { prisma } from "../lib/prisma.js";
import { verifyAccessToken } from "../lib/tokens.js";
import { getEffectivePermissions } from "../modules/auth/permissions.service.js";
import type { AuthContext } from "../types/express.js";

interface AuthenticateOptions {
  /**
   * Autorise un utilisateur qui doit encore changer son mot de passe
   * (uniquement pour « me », « change-password » et « logout »).
   */
  allowPendingPasswordChange?: boolean;
}

const unauthorized = (message = "Vous devez être connecté.") => new HttpError(401, "UNAUTHENTICATED", message);

/**
 * Vérifie le jeton d'accès (en-tête « Authorization: Bearer … »), puis à chaque requête :
 * session non fermée, compte actif. Une déconnexion ou une désactivation prend donc effet immédiatement.
 */
export function authenticate(options: AuthenticateOptions = {}): RequestHandler {
  return describeAccess({ authenticated: true }, async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return next(unauthorized());

    const check = await verifyAccessToken(header.slice("Bearer ".length).trim());
    if (!check.ok) {
      return next(
        check.reason === "expired"
          ? new HttpError(401, "TOKEN_EXPIRED", "Votre session a expiré, reconnexion en cours.")
          : unauthorized(),
      );
    }

    const session = await prisma.session.findUnique({
      where: { id: check.claims.sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: { companyId: true, branchId: true, status: true, mustChangePassword: true, permissionsVersion: true },
        },
      },
    });

    if (
      !session ||
      session.userId !== check.claims.userId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.companyId !== check.claims.companyId
    ) {
      return next(unauthorized("Votre session n'est plus valide. Veuillez vous reconnecter."));
    }

    if (session.user.status !== "ACTIVE") {
      return next(new HttpError(403, "ACCOUNT_DISABLED", "Votre compte est désactivé. Contactez l'administrateur."));
    }

    if (session.user.mustChangePassword && !options.allowPendingPasswordChange) {
      return next(
        new HttpError(403, "PASSWORD_CHANGE_REQUIRED", "Vous devez changer votre mot de passe avant de continuer."),
      );
    }

    const effective = await getEffectivePermissions(check.claims.userId, session.user.permissionsVersion);
    req.auth = {
      userId: check.claims.userId,
      companyId: session.user.companyId,
      branchId: session.user.branchId,
      sessionId: check.claims.sessionId,
      mustChangePassword: session.user.mustChangePassword,
      isSystemAdmin: effective.isSystemAdmin,
      permissions: effective.permissions,
      scopes: effective.scopes,
    };
    next();
  });
}

/** Utilisateur connecté (à utiliser après authenticate). */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}
