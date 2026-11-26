import { randomInt } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/**
 * Mots de passe : jamais stockés en clair, uniquement leur empreinte Argon2id
 * (paramètres recommandés par l'OWASP).
 */
const ARGON2_OPTIONS = {
  memoryCost: 19_456, // 19 Mio
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Caractères ambigus exclus (0/O, 1/l/I) pour faciliter la recopie.
const LOWER = "abcdefghjkmnpqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const ALL = LOWER + UPPER + DIGITS;

/** Mot de passe provisoire aléatoire (au moins une minuscule, une majuscule et un chiffre). */
export function generateTemporaryPassword(length = 14): string {
  const pick = (chars: string) => chars.charAt(randomInt(chars.length));
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  while (chars.length < length) chars.push(pick(ALL));

  // Mélange de Fisher-Yates pour ne pas placer les 3 premiers caractères en tête.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}
