import type { DataScope, PermissionCode } from "./catalog.js";
import type { ScopedPermission } from "./resolve.js";

/**
 * Modèles de rôles proposés par le cahier des charges (section 3.1).
 * Ce ne sont PAS des rôles créés en base (décision 0002) : l'administrateur
 * s'en sert comme point de départ, puis ajuste avant d'enregistrer.
 */
export interface RoleTemplate {
  key: string;
  name: string;
  description: string;
  permissions: ScopedPermission[];
}

const all = (...codes: PermissionCode[]): ScopedPermission[] => codes.map((code) => ({ code, scope: "all" }));
const scoped = (scope: DataScope, ...codes: PermissionCode[]): ScopedPermission[] =>
  codes.map((code) => ({ code, scope }));

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    key: "director",
    name: "Directeur",
    description: "Consultation des tableaux de bord, rapports et validations.",
    permissions: all(
      "dashboard.view",
      "sales.view",
      "sales.export",
      "products.view",
      "stock.view",
      "stock.validate",
      "suppliers.view",
      "purchases.view",
      "purchases.validate",
      "customers.view",
      "services.view",
      "cash.view",
      "finance.view",
      "finance.expense_validate",
      "reports.view",
      "reports.export",
      "users.view",
      "audit.view",
    ),
  },
  {
    key: "sales_manager",
    name: "Responsable commercial",
    description: "Ventes, clients, commandes et performances commerciales.",
    permissions: all(
      "dashboard.view",
      "sales.view",
      "sales.create",
      "sales.cancel",
      "sales.discount_override",
      "sales.credit",
      "sales.export",
      "products.view",
      "stock.view",
      "customers.view",
      "customers.create",
      "customers.update",
      "customers.credit_limit",
      "customers.export",
      "reports.view",
    ),
  },
  {
    key: "stock_manager",
    name: "Gestionnaire de stock",
    description: "Produits, entrées et sorties, inventaires, alertes et fournisseurs.",
    permissions: all(
      "dashboard.view",
      "products.view",
      "products.create",
      "products.update",
      "products.export",
      "stock.view",
      "stock.create",
      "stock.adjust",
      "stock.inventory",
      "stock.export",
      "suppliers.view",
      "suppliers.create",
      "suppliers.update",
      "purchases.view",
      "purchases.create",
      "purchases.receive",
    ),
  },
  {
    key: "cashier",
    name: "Caissier",
    description: "Encaissements, reçus, ouverture et clôture de sa caisse, dépenses courantes, suivi de ses opérations.",
    permissions: [
      ...scoped("own", "sales.view", "cash.view", "cash.open_close", "cash.collect"),
      ...all("sales.create", "products.view", "customers.view", "customers.create", "finance.expense_create"),
    ],
  },
  {
    key: "service_employee",
    name: "Employé multiservice",
    description: "Prestations autorisées : demandes, exécution et mise à jour des statuts.",
    permissions: [
      ...scoped("own", "services.view", "services.update"),
      ...all("services.create", "customers.view", "customers.create"),
    ],
  },
];
