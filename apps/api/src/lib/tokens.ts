import { createHash, randomBytes } from "node:crypto";
import { errors, jwtVerify, SignJWT } from "jose";
import { env } from "../config/env.js";

/**
 * Deux jetons :
 * - jeton d'accès (JWT signé, courte durée) : envoyé à chaque requête ;
 * - jeton de session (aléatoire, longue durée) : sert uniquement à obtenir un
 *   nouveau jeton d'accès. Seule son empreinte SHA-256 est stockée en base.
 */

const ISSUER = "micka-api";
const AUDIENCE = "micka-clients";
const secret = new TextEncoder().encode(env.JWT_SECRET);

export interface AccessTokenClaims {
  userId: string;
  companyId: string;
  sessionId: string;
}

export async function signAccessToken(claims: AccessTokenClaims): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + env.ACCESS_TOKEN_TTL_MINUTES * 60_000);
  const token = await new SignJWT({ cid: claims.companyId, sid: claims.sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secret);
  return { token, expiresAt };
}

export type AccessTokenCheck =
  | { ok: true; claims: AccessTokenClaims }
  | { ok: false; reason: "expired" | "invalid" };

export async function verifyAccessToken(token: string): Promise<AccessTokenCheck> {
  try {
    const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.cid !== "string" || typeof payload.sid !== "string") {
      return { ok: false, reason: "invalid" };
    }
    return { ok: true, claims: { userId: payload.sub, companyId: payload.cid, sessionId: payload.sid } };
  } catch (err) {
    return { ok: false, reason: err instanceof errors.JWTExpired ? "expired" : "invalid" };
  }
}

export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function refreshTokenExpiry(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
}
