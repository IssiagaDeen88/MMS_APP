/**
 * Erreur métier « attendue » : son message (en français) peut être montré à l'utilisateur.
 * Toute autre erreur est considérée comme technique et masquée.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
