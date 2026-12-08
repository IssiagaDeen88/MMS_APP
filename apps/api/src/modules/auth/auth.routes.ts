import { Router, type Request, type Response, type Router as ExpressRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { env, isProduction } from "../../config/env.js";
import type { RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { changePasswordSchema, loginSchema, logoutSchema, refreshSchema } from "./auth.schemas.js";
import * as authService from "./auth.service.js";

export const authRouter: ExpressRouter = Router();

/** Cookie du jeton de session (Web) : illisible par le JavaScript de la page. */
export const REFRESH_COOKIE = "micka_rt";
const COOKIE_PATH = "/api/v1/auth";

function setRefreshCookie(res: Response, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    path: COOKIE_PATH,
    expires: expiresAt,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: isProduction, sameSite: "strict", path: COOKIE_PATH });
}

function requestMeta(req: Request): RequestMeta {
  return { ipAddress: req.ip, userAgent: req.get("user-agent") };
}

function readCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[REFRESH_COOKIE];
  return typeof value === "string" && value ? value : undefined;
}

/** Réponse commune connexion / renouvellement. Le jeton de session n'est dans le corps que pour le mobile. */
function sendTokens(res: Response, client: "web" | "mobile", tokens: authService.AuthTokens, extra: object = {}) {
  if (client === "web") setRefreshCookie(res, tokens.refreshToken, tokens.refreshTokenExpiresAt);
  res.json({
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt,
    ...(client === "mobile" && {
      refreshToken: tokens.refreshToken,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
    }),
    ...extra,
  });
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.NODE_ENV === "test" ? 1_000 : 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(
      new HttpError(429, "TOO_MANY_ATTEMPTS", "Trop de tentatives de connexion. Réessayez dans quelques minutes."),
    ),
});

/** POST /api/v1/auth/login */
authRouter.post("/login", loginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body ?? {});
  const result = await authService.login(input.login, input.password, requestMeta(req));
  sendTokens(res, input.client, result.tokens, { mustChangePassword: result.mustChangePassword });
});

/** POST /api/v1/auth/refresh */
authRouter.post("/refresh", async (req, res) => {
  const input = refreshSchema.parse(req.body ?? {});
  const token = input.client === "mobile" ? input.refreshToken : readCookie(req);
  if (!token) throw new HttpError(401, "INVALID_SESSION", "Votre session a expiré. Veuillez vous reconnecter.");
  // En cas d'échec, le cookie n'est PAS effacé : si deux onglets renouvellent au même moment,
  // l'échec de l'un effacerait le cookie tout juste renouvelé par l'autre. Un cookie périmé est de toute façon refusé.
  sendTokens(res, input.client, await authService.refresh(token, requestMeta(req)));
});

/** POST /api/v1/auth/logout : toujours 204, même si la session était déjà fermée. */
authRouter.post("/logout", async (req, res) => {
  const input = logoutSchema.parse(req.body ?? {});
  const refreshToken = input.refreshToken ?? readCookie(req);

  let sessionId: string | undefined;
  if (!refreshToken && req.headers.authorization) {
    // Sans jeton de session, on se rabat sur le jeton d'accès (s'il est encore valide).
    await new Promise<void>((resolve) => {
      authenticate({ allowPendingPasswordChange: true })(req, res, () => resolve());
    });
    sessionId = req.auth?.sessionId;
  }

  await authService.logout({ refreshToken, sessionId }, requestMeta(req));
  clearRefreshCookie(res);
  res.status(204).end();
});

/** GET /api/v1/auth/me */
authRouter.get("/me", authenticate({ allowPendingPasswordChange: true }), async (req, res) => {
  res.json(await authService.getMe(getAuth(req)));
});

/** POST /api/v1/auth/change-password */
authRouter.post("/change-password", authenticate({ allowPendingPasswordChange: true }), async (req, res) => {
  const input = changePasswordSchema.parse(req.body ?? {});
  await authService.changePassword(getAuth(req), input.currentPassword, input.newPassword, requestMeta(req));
  res.status(204).end();
});
