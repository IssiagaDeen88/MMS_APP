import type { PermissionCode } from "@micka/shared";
import type { PartnerKind } from "./api";

/** Textes, droits et adresses propres aux clients et aux fournisseurs (écrans communs). */
export interface PartnerConfig {
  kind: PartnerKind;
  basePath: string;
  title: string;
  subtitle: string;
  one: string;
  many: string;
  /** « le client », « le fournisseur ». */
  the: string;
  newLabel: string;
  perms: { view: PermissionCode; create: PermissionCode; update: PermissionCode; archive: PermissionCode; export: PermissionCode };
  /** Libellé du solde (fiche et liste). */
  balanceLabel: string;
  dueFilterLabel: string;
  totalDueLabel: string;
  openingBalanceLabel: string;
  openingBalanceHint: string;
  exportName: string;
}

export const PARTNER_CONFIG: Record<PartnerKind, PartnerConfig> = {
  customer: {
    kind: "customer",
    basePath: "/clients",
    title: "Clients",
    subtitle: "Fiches clients, plafonds de crédit et créances.",
    one: "client",
    many: "clients",
    the: "le client",
    newLabel: "Nouveau client",
    perms: { view: "customers.view", create: "customers.create", update: "customers.update", archive: "customers.delete", export: "customers.export" },
    balanceLabel: "Doit",
    dueFilterLabel: "Doivent de l'argent",
    totalDueLabel: "Créances clients",
    openingBalanceLabel: "Solde de départ (ce qu'il doit déjà)",
    openingBalanceHint: "Facultatif : reprise d'une créance existante (cahier, ancien logiciel). Elle sera tracée.",
    exportName: "clients.csv",
  },
  supplier: {
    kind: "supplier",
    basePath: "/fournisseurs",
    title: "Fournisseurs",
    subtitle: "Fiches fournisseurs, conditions de paiement et dettes.",
    one: "fournisseur",
    many: "fournisseurs",
    the: "le fournisseur",
    newLabel: "Nouveau fournisseur",
    perms: { view: "suppliers.view", create: "suppliers.create", update: "suppliers.update", archive: "suppliers.delete", export: "suppliers.view" },
    balanceLabel: "Nous lui devons",
    dueFilterLabel: "Nous leur devons",
    totalDueLabel: "Dettes fournisseurs",
    openingBalanceLabel: "Solde de départ (ce que nous lui devons déjà)",
    openingBalanceHint: "Facultatif : reprise d'une dette existante. Elle sera tracée.",
    exportName: "fournisseurs.csv",
  },
};

/** « +224622123456 » → « 622 12 34 56 ». */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "—";
  const digits = phone.replace(/^\+224/, "");
  return /^\d{9}$/.test(digits) ? `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 7)} ${digits.slice(7)}` : phone;
}
