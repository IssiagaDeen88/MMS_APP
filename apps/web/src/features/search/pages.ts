import { REPORT_KEYS, REPORTS, type ModuleKey } from "@micka/shared";
import { NAV_ITEMS } from "@/config/navigation";

/** Pages de l'application trouvables par la recherche globale (« caisse », « dépenses », « rapport ventes »…). */

export interface SearchPage {
  label: string;
  path: string;
  /** Rubrique affichée sous le nom. */
  section: string;
  /** Mots supplémentaires reconnus. */
  keywords?: string;
  /** Visible si l'utilisateur a accès à au moins un de ces modules. */
  modules: ModuleKey[];
}

const SUB_PAGES: SearchPage[] = [
  { label: "Caisse (point de vente)", path: "/ventes", section: "Ventes", keywords: "panier vendre encaisser pos", modules: ["sales"] },
  { label: "Historique des ventes", path: "/ventes/historique", section: "Ventes", keywords: "factures liste", modules: ["sales"] },
  { label: "Sessions de caisse", path: "/ventes/sessions", section: "Ventes", keywords: "clôture ouverture fond de caisse comptage", modules: ["cash"] },
  { label: "Devis", path: "/ventes/devis", section: "Ventes", keywords: "proforma", modules: ["sales"] },
  { label: "Paniers abandonnés", path: "/ventes/abandons", section: "Ventes", modules: ["sales"] },
  { label: "Commandes fournisseurs", path: "/achats", section: "Achats", keywords: "bon de commande", modules: ["purchases"] },
  { label: "Nouvelle commande fournisseur", path: "/achats/commandes/nouvelle", section: "Achats", keywords: "créer commander réapprovisionner", modules: ["purchases"] },
  { label: "Réceptions", path: "/achats/receptions", section: "Achats", keywords: "livraison marchandise", modules: ["purchases"] },
  { label: "Nouvelle réception", path: "/achats/receptions/nouvelle", section: "Achats", keywords: "réceptionner achat direct", modules: ["purchases"] },
  { label: "Factures fournisseurs", path: "/achats/factures", section: "Achats", keywords: "dettes", modules: ["purchases"] },
  { label: "Règlements fournisseurs", path: "/achats/reglements", section: "Achats", keywords: "payer fournisseur", modules: ["purchases"] },
  { label: "Retours fournisseurs", path: "/achats/retours", section: "Achats", modules: ["purchases"] },
  { label: "Catalogue des produits", path: "/produits", section: "Produits & stocks", keywords: "articles", modules: ["products", "stock"] },
  { label: "Nouveau produit", path: "/produits/nouveau", section: "Produits & stocks", keywords: "créer article", modules: ["products"] },
  { label: "Catégories de produits", path: "/produits/categories", section: "Produits & stocks", modules: ["products"] },
  { label: "Unités de mesure", path: "/produits/unites", section: "Produits & stocks", keywords: "kilogramme litre pièce", modules: ["products"] },
  { label: "État du stock", path: "/produits/stock", section: "Produits & stocks", keywords: "alertes rupture valeur", modules: ["stock"] },
  { label: "Mouvements de stock", path: "/produits/mouvements", section: "Produits & stocks", keywords: "entrées sorties correction", modules: ["stock"] },
  { label: "Inventaires", path: "/produits/inventaires", section: "Produits & stocks", keywords: "comptage écarts", modules: ["stock"] },
  { label: "Prestations", path: "/services", section: "Services", keywords: "réparations demandes", modules: ["services"] },
  { label: "Catalogue des services", path: "/services/catalogue", section: "Services", keywords: "tarifs", modules: ["services"] },
  { label: "Trésorerie", path: "/finances", section: "Finances", keywords: "soldes modes de paiement argent", modules: ["finance"] },
  { label: "Journal de trésorerie", path: "/finances/journal", section: "Finances", keywords: "entrées sorties argent", modules: ["finance"] },
  { label: "Dépenses", path: "/finances/depenses", section: "Finances", keywords: "frais charges", modules: ["finance"] },
  { label: "Transferts entre modes", path: "/finances/transferts", section: "Finances", keywords: "orange money espèces retrait", modules: ["finance"] },
  { label: "Catégories de dépenses", path: "/finances/categories", section: "Finances", modules: ["finance"] },
  { label: "Rôles et permissions", path: "/utilisateurs/roles", section: "Utilisateurs & permissions", keywords: "droits", modules: ["roles"] },
  { label: "Notifications", path: "/notifications", section: "Mon compte", keywords: "alertes", modules: [] },
  { label: "Changer mon mot de passe", path: "/mon-compte/mot-de-passe", section: "Mon compte", modules: [] },
];

const REPORT_PAGES: SearchPage[] = REPORT_KEYS.map((key) => ({
  label: `Rapport : ${REPORTS[key].title}`,
  path: `/rapports/${key}`,
  section: "Rapports",
  keywords: `${REPORTS[key].description} pdf excel`,
  modules: ["reports"],
}));

export const SEARCH_PAGES: SearchPage[] = [
  ...NAV_ITEMS.map((item) => ({ label: item.label, path: item.path, section: "Menu", modules: item.modules })),
  ...SUB_PAGES,
  ...REPORT_PAGES,
];

/** Minuscules sans accents : « Dépenses » ≈ « depenses ». */
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Pages dont le nom (en priorité) ou les mots-clés contiennent tous les mots saisis. */
export function matchPages(query: string, canSee: (page: SearchPage) => boolean, limit = 5): SearchPage[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set<string>();
  return SEARCH_PAGES.filter(canSee)
    .map((page) => {
      const label = normalize(page.label);
      const all = `${label} ${normalize(page.section)} ${normalize(page.keywords ?? "")}`;
      if (!words.every((w) => all.includes(w))) return null;
      return { page, score: words.every((w) => label.includes(w)) ? (label.startsWith(words[0]!) ? 0 : 1) : 2 };
    })
    .filter((x): x is { page: SearchPage; score: number } => x !== null)
    .sort((a, b) => a.score - b.score)
    .filter(({ page }) => (seen.has(page.path) ? false : (seen.add(page.path), true)))
    .slice(0, limit)
    .map(({ page }) => page);
}
