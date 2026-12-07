import { z } from "zod";
import { idSchema } from "./common.js";
import { quantitySchema } from "./products.js";
import { checkoutSchema, discountInputSchema } from "./sales.js";
import { createServiceOrderSchema } from "./services.js";

/**
 * Opérations enregistrées hors connexion par l'application mobile (section 7.1), envoyées au retour
 * d'Internet dans leur ordre de création. Chacune porte un identifiant unique créé sur le téléphone :
 * renvoyée deux fois, elle ne crée qu'une vente ou une prestation.
 */

/** Une opération hors ligne n'est plus acceptée au-delà de ce délai. */
export const OFFLINE_MAX_AGE_DAYS = 7;

const offlineBase = {
  /** Identifiant unique de l'opération, créé sur le téléphone. */
  clientId: z.uuid({ error: "Identifiant d'opération invalide." }),
  /** Moment réel de l'opération (heure du téléphone). */
  occurredAt: z.iso.datetime({ offset: true, error: "Date de l'opération invalide." }),
};

/** Vente au comptant faite hors ligne : le panier complet, tel qu'il a été affiché au vendeur. */
export const offlineSaleSchema = z.object({
  ...offlineBase,
  /** Session de caisse ouverte au moment de la vente. */
  cashSessionId: idSchema.nullable().optional(),
  customerId: idSchema.nullable().optional(),
  items: z
    .array(
      z.object({
        productId: idSchema,
        quantity: quantitySchema("La quantité").refine((q) => q > 0, { error: "La quantité doit être supérieure à 0." }),
        /** Prix affiché au vendeur au moment de la vente. */
        unitPrice: checkoutSchema.shape.expectedTotal,
        discount: discountInputSchema.nullable().optional(),
      }),
    )
    .min(1, { error: "La vente ne contient aucun article." })
    .max(200, { error: "200 articles au maximum." }),
  discount: discountInputSchema.nullable().optional(),
  payments: checkoutSchema.shape.payments,
  expectedTotal: checkoutSchema.shape.expectedTotal,
  note: checkoutSchema.shape.note,
});
export type OfflineSaleInput = z.input<typeof offlineSaleSchema>;

/** Prestation créée hors ligne (sans acompte : il s'encaisse une fois en ligne). */
export const offlineServiceOrderSchema = createServiceOrderSchema.extend(offlineBase);
export type OfflineServiceOrderInput = z.input<typeof offlineServiceOrderSchema>;
