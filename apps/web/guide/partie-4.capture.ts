import { expect, test, type Locator, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 4 du guide (Stock et achats). Voir playwright.guide.config.ts.
 * L'administrateur de la base du guide crée un produit, fait un inventaire, puis suit un achat :
 * commande → réception partielle → facture → retour → règlement.
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));

/** `tall` : fenêtre agrandie le temps de la capture (le défilement se fait dans l'application, pas dans la page). */
async function shot(page: Page, name: string, tall = false) {
  if (tall) await page.setViewportSize({ width: 1366, height: 1500 });
  await page.screenshot({ path: `${IMAGES}${name}.png` });
  if (tall) await page.setViewportSize({ width: 1366, height: 800 });
}

async function dismissToasts(page: Page) {
  for (const close of await page.locator("[data-sonner-toast] [data-close-button]").all()) await close.click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
}

async function selectByText(select: Locator, text: string) {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await dismissToasts(page);
}

test("partie 4 – stock et achats", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("admin");
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await page.getByLabel("Mot de passe", { exact: true }).fill("AdminGuide2026");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);

  // 1. Liste des produits.
  await page.goto("/produits");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await settle(page);
  await shot(page, "04-produits");

  // 2. Import CSV (fenêtre seulement).
  await page.getByRole("button", { name: "Importer" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "04-import");
  await page.keyboard.press("Escape");

  // 3. Nouveau produit, avec un stock de départ.
  await page.goto("/produits/nouveau");
  await page.getByLabel("Désignation").fill("Savon de Marseille 400 g");
  await selectByText(page.getByLabel("Catégorie"), "Hygiène");
  await selectByText(page.getByLabel("Unité de mesure"), "Pièce");
  await page.getByLabel("Prix d'achat").fill("8000");
  await page.getByLabel("Prix de vente").fill("10000");
  await page.getByLabel(/^Seuil d'alerte/).fill("10");
  await page.getByLabel(/^Quantité en stock/).fill("24");
  await shot(page, "04-nouveau-produit", true);
  await page.getByRole("button", { name: "Créer le produit" }).click();

  // 4. Fiche du produit.
  await expect(page.getByRole("button", { name: "Entrée", exact: true })).toBeVisible();
  await settle(page);
  await shot(page, "04-fiche-produit");

  // 5. Entrée de stock.
  await page.getByRole("button", { name: "Entrée", exact: true }).click();
  const entry = page.getByRole("dialog");
  await entry.getByLabel(/^Quantité/).fill("12");
  await shot(page, "04-entree-stock");
  await entry.getByRole("button", { name: "Enregistrer l'entrée" }).click();
  await expect(entry).toBeHidden();
  await settle(page);

  // 6. Correction après recomptage.
  await page.getByRole("button", { name: "Corriger", exact: true }).click();
  const adjust = page.getByRole("dialog");
  await adjust.getByLabel(/^Quantité réellement constatée/).fill("34");
  await adjust.getByLabel("Motif de la correction").fill("Recomptage : 2 savons abîmés retirés");
  await shot(page, "04-correction-stock");
  await page.keyboard.press("Escape");

  // 7. Alertes & valeur, mouvements.
  await page.goto("/produits/stock");
  await expect(page.getByText("Valeur du stock par catégorie")).toBeVisible();
  await settle(page);
  await shot(page, "04-alertes-valeur");
  await page.goto("/produits/mouvements");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await settle(page);
  await shot(page, "04-mouvements");

  // 8. Inventaire des boissons : comptage, écarts, validation.
  await page.goto("/produits/inventaires");
  await page.getByRole("button", { name: "Nouvel inventaire" }).click();
  const newInventory = page.getByRole("dialog");
  await selectByText(newInventory.getByLabel("Produits à compter"), "Boissons");
  await newInventory.getByLabel("Note (facultatif)").fill("Inventaire de fin de mois");
  await shot(page, "04-nouvel-inventaire");
  await newInventory.getByRole("button", { name: "Ouvrir l'inventaire" }).click();
  const counts = page.getByLabel(/^Quantité comptée : /);
  await expect(counts.first()).toBeVisible();
  const inputs = await counts.all();
  for (const [i, input] of inputs.entries()) {
    if (i >= 4) break;
    const row = input.locator("xpath=ancestor::*[contains(., 'Attendu')][1]");
    const expected = Number(((await row.textContent()) ?? "").match(/Attendu\s*:\s*([\d\s  ]+)/)?.[1]?.replace(/\D/g, "") ?? 0);
    await input.fill(String(i === 1 ? Math.max(0, expected - 3) : expected));
  }
  await expect(page.getByText("Enregistré automatiquement")).toBeVisible();
  await settle(page);
  await shot(page, "04-inventaire");
  await page.getByRole("button", { name: "Valider", exact: true }).click();
  await shot(page, "04-valider-inventaire");
  await page.getByRole("button", { name: "Valider et ajuster le stock" }).click();
  await expect(page.getByText("Inventaire validé")).toBeVisible();

  // 9. Commandes fournisseurs.
  await page.goto("/achats");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await settle(page);
  await shot(page, "04-commandes");

  // 10. Nouvelle commande à partir des produits en rupture ou en stock faible.
  await page.goto("/achats/commandes/nouvelle");
  await page.getByPlaceholder("Rechercher un fournisseur…").pressSequentially("Télécom");
  await page.getByRole("button", { name: /Télécom Accessoires Conakry/ }).first().click();
  await page.getByLabel("Note pour le fournisseur (facultatif)").fill("Livraison au magasin");
  await page.getByRole("button", { name: "Voir les produits en rupture" }).click();
  const shortage = page.getByRole("dialog");
  // Par défaut, seuls les produits achetés en dernier chez ce fournisseur : on les montre tous.
  await shortage.getByRole("checkbox", { name: /^Seulement les produits achetés en dernier/ }).uncheck();
  await expect(shortage.getByLabel("Tout cocher")).toBeVisible();
  await settle(page);
  await shot(page, "04-produits-rupture");
  await shortage.getByLabel("Tout cocher").check();
  await shortage.getByRole("button", { name: /^Ajouter/ }).click();
  await expect(shortage).toBeHidden();
  await settle(page);
  await shot(page, "04-nouvelle-commande", true);
  await page.getByRole("button", { name: "Enregistrer et passer la commande" }).click();

  // 11. Fiche de la commande.
  await expect(page.getByRole("link", { name: "Réceptionner" })).toBeVisible();
  await settle(page);
  await shot(page, "04-commande");

  // 12. Réception partielle : un produit n'est pas livré.
  await page.getByRole("link", { name: "Réceptionner" }).click();
  const received = page.getByLabel(/^Quantité reçue : /);
  await expect(received.first()).toBeVisible();
  await received.last().fill("0");
  await page.getByLabel("Note (facultatif)").fill("Bon de livraison BL-2291");
  await settle(page);
  await shot(page, "04-reception", true);
  await page.getByRole("button", { name: "Valider la réception" }).click();
  await expect(page.getByRole("button", { name: "Enregistrer la facture" })).toBeVisible();
  await settle(page);
  await shot(page, "04-fiche-reception");

  // 13. Retour au fournisseur (fenêtre seulement).
  await page.getByRole("button", { name: "Retour au fournisseur" }).click();
  const back = page.getByRole("dialog");
  await back.getByLabel(/^Quantité retournée : /).first().fill("1");
  await back.getByLabel("Motif (obligatoire)").fill("Carton abîmé à la livraison");
  await shot(page, "04-retour-fournisseur");
  await page.keyboard.press("Escape");

  // 14. Facture du fournisseur (crée la dette) ; l'application ouvre ensuite la facture.
  await page.getByRole("button", { name: "Enregistrer la facture" }).click();
  const invoice = page.getByRole("dialog");
  await invoice.getByLabel("N° chez le fournisseur (facultatif)").fill("F-2026-118");
  await shot(page, "04-facture-fournisseur");
  await invoice.getByRole("button", { name: "Enregistrer la facture" }).click();
  await expect(invoice).toBeHidden();
  await settle(page);

  // 15. Factures et règlement d'un fournisseur.
  await page.goto("/achats/factures");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await settle(page);
  await shot(page, "04-factures");
  await page.getByRole("row", { name: /Télécom Accessoires Conakry/ }).first().getByRole("link").first().click();
  await page.getByRole("button", { name: "Régler", exact: true }).click();
  const pay = page.getByRole("dialog");
  await pay.getByLabel("Montant réglé").fill("100000");
  await selectByText(pay.getByLabel("Mode de paiement"), "Orange Money");
  const reference = pay.getByLabel(/^Référence Orange Money/);
  if (await reference.isVisible()) await reference.fill("OM-784512");
  await shot(page, "04-reglement-fournisseur");
});
