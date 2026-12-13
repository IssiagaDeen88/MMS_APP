import { z } from "zod";
import { paginationSchema } from "./common.js";

/** Notifications (section 4.10) : types, libellés, filtres de la liste. */

export const NOTIFICATION_TYPES = {
  stock_out: "Rupture de stock",
  stock_low: "Stock faible",
  purchase_order: "Nouvelle commande fournisseur",
  service_order: "Nouvelle prestation",
  service_assigned: "Prestation attribuée",
  payment: "Paiement enregistré",
  expense_pending: "Dépense à valider",
  cash_to_validate: "Clôture de caisse à valider",
  cash_to_count: "Caisse à compter",
  unusual_cancellations: "Annulations répétées",
  unusual_cash_difference: "Écart de caisse important",
  unusual_discount: "Remise au-delà du plafond",
  offline_refused: "Opération hors ligne refusée",
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

/** Types « à traiter » (affichés en couleur d'alerte). */
export const URGENT_NOTIFICATION_TYPES: readonly NotificationType[] = [
  "stock_out",
  "offline_refused",
  "expense_pending",
  "cash_to_validate",
  "cash_to_count",
  "unusual_cancellations",
  "unusual_cash_difference",
  "unusual_discount",
];

export const notificationListSchema = paginationSchema.extend({
  etat: z.enum(["toutes", "non_lues"]).default("toutes"),
});

export const notificationReadSchema = z.object({
  /** Sans liste : toutes les notifications non lues de l'utilisateur. */
  ids: z.array(z.uuid({ error: "Identifiant invalide." })).max(200).optional(),
});

export const notificationHideSchema = z.object({
  /** Sans liste : toutes les notifications déjà lues de l'utilisateur. */
  ids: z.array(z.uuid({ error: "Identifiant invalide." })).max(200).optional(),
});

export interface NotificationItem {
  id: string;
  type: NotificationType;
  typeLabel: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

/** Appareil mobile qui reçoit les notifications push (jeton Expo). */
export const pushDeviceSchema = z.object({
  token: z
    .string()
    .trim()
    .max(200)
    .regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, { error: "Jeton de notification invalide." }),
  platform: z.enum(["android", "ios"]),
});
export type PushDeviceInput = z.infer<typeof pushDeviceSchema>;

export const pushDeviceRemoveSchema = pushDeviceSchema.pick({ token: true });
