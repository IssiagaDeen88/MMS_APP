import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 2 du guide (Vendre). Voir playwright.guide.config.ts.
 * Caissière de démonstration « caissier2 » (Mariama Touré, Caisse 2, ouverte aujourd'hui par seed-demo.ts) ;
 * l'administrateur autorise la remise au-delà du plafond (10 %).
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));
const PASSWORD = "Micka2026!";

const shot = (page: Page, name: string) => page.screenshot({ path: `${IMAGES}${name}.png` });

/** Ferme les notifications éphémères (« Remise autorisée. »…) pour qu'elles ne masquent pas la capture. */
async function dismissToasts(page: Page) {
  const toasts = page.locator("[data-sonner-toast]");
  for (const close of await page.locator("[data-sonner-toast] [data-close-button]").all()) await close.click({ timeout: 2000 }).catch(() => undefined);
  await expect(toasts).toHaveCount(0);
}

async function addArticle(page: Page, search: string, name: string | RegExp) {
  await page.getByRole("searchbox", { name: "Rechercher un article" }).fill(search);
  await page.getByRole("button", { name }).first().click();
  await expect(page.getByRole("searchbox", { name: "Rechercher un article" })).toHaveValue("");
}

/** Bouton « + » de la ligne de cet article (juste après son champ de quantité). */
const plus = (page: Page, name: string) => page.getByLabel(`Quantité : ${name}`).locator("xpath=following-sibling::button[1]").click();

test("partie 2 – vendre", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("caissier2");
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);

  // 1. La caisse, session ouverte.
  await page.goto("/ventes");
  const search = page.getByRole("searchbox", { name: "Rechercher un article" });
  await expect(search).toBeVisible();
  await expect(page.getByRole("button", { name: "Clôturer la caisse" })).toBeVisible();
  await shot(page, "02-caisse");

  // 2. Recherche d'un article.
  await search.fill("riz");
  await expect(page.getByRole("button", { name: /Riz parfumé sac 25 kg/ })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "02-recherche-article");
  await page.getByRole("button", { name: /Riz parfumé sac 25 kg/ }).click();

  // 3. Panier : deux articles, quantité augmentée.
  await addArticle(page, "huile végétale 1", /Huile végétale 1 L/);
  await plus(page, "Huile végétale 1 L");
  await expect(page.getByLabel("Quantité : Huile végétale 1 L")).toHaveValue("2");
  await page.waitForLoadState("networkidle");
  await shot(page, "02-panier");

  // 4. Remise sur une ligne, au-delà du plafond → autorisation d'un responsable.
  await page.getByRole("button", { name: "Remise", exact: true }).first().click();
  await page.getByLabel("Pourcentage").fill("15");
  await shot(page, "02-remise");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByRole("button", { name: "Faire autoriser par un responsable" })).toBeVisible();
  await shot(page, "02-remise-plafond");
  await page.getByRole("button", { name: "Faire autoriser par un responsable" }).click();
  await page.getByLabel("Identifiant du responsable").fill("admin");
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await page.getByLabel("Mot de passe", { exact: true }).fill("AdminGuide2026");
  await shot(page, "02-autorisation-responsable");
  await page.getByRole("button", { name: "Autoriser la remise" }).click();
  await expect(page.getByText(/Remise autorisée par/)).toBeVisible();
  await dismissToasts(page);

  // 5. Encaissement comptant avec monnaie à rendre.
  await page.getByRole("button", { name: /^Encaisser / }).click();
  await page.getByLabel("Montant remis").fill("300000");
  await shot(page, "02-encaissement");
  await page.getByRole("button", { name: "Valider la vente" }).click();
  await expect(page.getByText("Vente enregistrée")).toBeVisible();
  await shot(page, "02-vente-enregistree");
  await page.getByRole("button", { name: "Nouvelle vente" }).click();

  // 6. Vente à crédit à un client identifié, avec acompte.
  await expect(page.getByText("Panier vide")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /Client comptoir/ }).first().click();
  const customer = page.getByPlaceholder("Nom ou téléphone du client…");
  await customer.click();
  await customer.pressSequentially("Kadiatou");
  await expect(customer).toHaveValue("Kadiatou");
  await page.getByRole("button", { name: /Kadiatou Barry/ }).first().click();
  await addArticle(page, "lait en poudre", /Lait en poudre 400 g/);
  await plus(page, "Lait en poudre 400 g");
  await expect(page.getByLabel("Quantité : Lait en poudre 400 g")).toHaveValue("2");
  await plus(page, "Lait en poudre 400 g");
  await expect(page.getByLabel("Quantité : Lait en poudre 400 g")).toHaveValue("3");
  await page.getByRole("button", { name: /^Encaisser / }).click();
  await page.getByRole("radio", { name: "Vente à crédit" }).click();
  await page.getByLabel(/^Acompte /).first().fill("40000");
  await shot(page, "02-vente-credit");
  await page.getByRole("button", { name: "Valider la vente à crédit" }).click();
  await expect(page.getByText("Vente enregistrée")).toBeVisible();
  await page.getByRole("button", { name: "Nouvelle vente" }).click();

  // 7. Devis.
  await addArticle(page, "spaghetti", /Spaghetti 500 g/);
  await page.getByLabel("Quantité : Spaghetti 500 g").fill("20");
  await page.getByLabel("Quantité : Spaghetti 500 g").press("Tab");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Devis", exact: true }).click();
  await shot(page, "02-devis");
  await page.getByRole("button", { name: "Enregistrer le devis" }).click();
  await expect(page.getByText("Devis enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Terminé" }).click();

  // 8. Panier mis en attente pour servir un autre client.
  await addArticle(page, "eau minérale", /Eau minérale 1,5 L/);
  await page.getByRole("button", { name: "Attente", exact: true }).click();
  await expect(page.getByTitle("Reprendre ce panier").first()).toBeVisible();
  await expect(page.getByText("Panier vide")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await addArticle(page, "soda", /Soda cola 33 cl/);
  await expect(page.getByLabel("Quantité : Soda cola 33 cl")).toBeVisible();
  await dismissToasts(page);
  await shot(page, "02-paniers-en-attente");

  // 9. Historique des ventes, puis la vente à crédit : règlement, retour, annulation.
  await page.goto("/ventes/historique");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "02-historique");
  await page.getByRole("row", { name: /Kadiatou Barry/ }).first().getByRole("link").first().click();
  await expect(page.getByRole("button", { name: "Encaisser un règlement" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "02-facture");
  await page.getByRole("button", { name: "Encaisser un règlement" }).click();
  await page.getByLabel("Montant réglé").fill("30000");
  await shot(page, "02-reglement");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Retour / avoir" }).click();
  await page.getByLabel(/^Quantité retournée/).first().fill("1");
  await page.getByLabel("Motif (obligatoire)").fill("Boîte abîmée");
  await shot(page, "02-retour");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await page.getByLabel("Motif (obligatoire)").fill("Erreur de quantité");
  await shot(page, "02-annulation");
  await page.keyboard.press("Escape");

  // 10. Liste des devis.
  await page.goto("/ventes/devis");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "02-devis-liste");

  // 11. Clôture de la caisse : montant constaté par mode, avec un petit écart en espèces.
  await page.goto("/ventes");
  await page.getByRole("button", { name: "Clôturer la caisse" }).click();
  const inputs = page.getByLabel(/^Montant constaté : /);
  await expect(inputs.first()).toBeVisible();
  for (const input of await inputs.all()) {
    const row = input.locator("xpath=ancestor::div[contains(@class, 'grid')][1]");
    const label = (await input.getAttribute("aria-label")) ?? "";
    const expected = Number(((await row.textContent()) ?? "").match(/Attendu ([\d\s  ]+)/)?.[1]?.replace(/\D/g, "") ?? 0);
    await input.fill(String(/Espèces/.test(label) ? Math.max(0, expected - 5000) : expected));
  }
  await page.getByLabel(/^Explication de l'écart/).fill("Billet de 5 000 GNF rendu en trop à un client.");
  await expect(page.getByText(/Écart total -5\s?000/)).toBeVisible();
  await shot(page, "02-cloture");
  await page.getByRole("button", { name: "Clôturer la caisse" }).last().click();

  // 12. Plus de session : écran d'ouverture de la caisse.
  await expect(page.getByRole("button", { name: "Ouvrir la caisse" })).toBeVisible();
  await page.getByLabel("Fond de caisse (espèces)").fill("200000");
  await dismissToasts(page);
  await shot(page, "02-ouvrir-caisse");
});
