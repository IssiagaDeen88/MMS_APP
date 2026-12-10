import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 5 du guide (Clients et fournisseurs). Voir playwright.guide.config.ts.
 * L'administrateur de la base du guide crée un client avec un plafond de crédit et un solde de départ
 * (en passant par l'alerte « numéro déjà utilisé »), essaie de l'archiver, puis consulte les fournisseurs.
 * S'exécute après la partie 4 (le fournisseur « Télécom Accessoires Conakry » a alors des factures).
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

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Chargement…")).toHaveCount(0);
  await dismissToasts(page);
  // Fin des fondus d'apparition des pages.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

test("partie 5 – clients et fournisseurs", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("admin");
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await page.getByLabel("Mot de passe", { exact: true }).fill("AdminGuide2026");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);

  // 1. Liste des clients.
  await page.goto("/clients");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await settle(page);
  await shot(page, "05-clients");

  // 2. Filtre « doivent de l'argent » (carte des créances).
  await page.getByRole("button", { name: /Créances clients/ }).click();
  await expect(page).toHaveURL(/solde=due/);
  await settle(page);
  await shot(page, "05-clients-creances");

  // 3. Nouveau client, d'abord avec le numéro d'un client existant (Kadiatou Barry).
  await page.goto("/clients");
  await settle(page);
  await page.getByRole("button", { name: "Nouveau client" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Nom du client ou de l'entreprise").fill("Alpha Oumar Sylla");
  await form.getByLabel("Téléphone").fill("621 45 23 18");
  await form.getByLabel("Adresse").fill("Lambanyi, Ratoma");
  await form.getByLabel("Plafond de crédit").fill("600000");
  await form.getByLabel(/^Solde de départ/).fill("150000");
  await form.getByLabel("Notes").fill("Client du cahier de crédit : reprise du solde au 1er décembre.");
  await form.getByRole("button", { name: "Créer" }).click();
  await expect(form.getByText("S'agit-il de la même personne ?")).toBeVisible();
  await shot(page, "05-doublon-telephone", true);

  // 4. Le bon numéro : l'alerte disparaît.
  await form.getByLabel("Téléphone").fill("664 25 81 37");
  await expect(form.getByText("S'agit-il de la même personne ?")).toBeHidden();
  await shot(page, "05-nouveau-client", true);
  await form.getByRole("button", { name: "Créer" }).click();

  // 5. Fiche du nouveau client : solde de départ, plafond, crédit disponible.
  await expect(page.getByRole("heading", { name: "Alpha Oumar Sylla" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Solde de départ" }).first()).toBeVisible();
  await settle(page);
  await shot(page, "05-fiche-client", true);

  // 6. Archivage refusé tant que le client doit de l'argent.
  await page.getByRole("button", { name: "Archiver" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archiver" }).click();
  await expect(page.getByText(/doit encore 150 000 GNF/)).toBeVisible();
  await shot(page, "05-archivage-refuse");
  await dismissToasts(page);

  // 7. Fiche d'un client qui achète à crédit depuis longtemps : historique du solde.
  await page.goto("/clients?q=Djénabou");
  await page.locator("tbody a", { hasText: "Djénabou Baldé" }).click();
  await expect(page.getByRole("heading", { name: "Djénabou Baldé" })).toBeVisible();
  await expect(page.getByText("Historique du solde")).toBeVisible();
  await settle(page);
  await shot(page, "05-historique-solde", true);

  // 8. Liste des fournisseurs.
  await page.goto("/fournisseurs");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await settle(page);
  await shot(page, "05-fournisseurs");

  // 9. Nouveau fournisseur (formulaire seulement).
  await page.getByRole("button", { name: "Nouveau fournisseur" }).click();
  const supplierForm = page.getByRole("dialog");
  await supplierForm.getByLabel("Nom du fournisseur").fill("Imprimerie Moderne de Matam");
  await supplierForm.getByLabel("Personne à contacter").fill("M. Fodé Camara");
  await supplierForm.getByLabel("Téléphone").fill("662 48 15 90");
  await supplierForm.getByLabel("Adresse").fill("Matam, Conakry");
  await supplierForm.getByLabel("Conditions de paiement").fill("30 jours fin de mois");
  await shot(page, "05-nouveau-fournisseur", true);
  await page.keyboard.press("Escape");

  // 10. Fiche du fournisseur suivi dans la partie 4 (facture en partie réglée).
  await page.goto("/fournisseurs?q=Télécom");
  await page.locator("tbody a", { hasText: "Télécom Accessoires Conakry" }).click();
  await expect(page.getByRole("heading", { name: "Télécom Accessoires Conakry" })).toBeVisible();
  await expect(page.getByText("Historique du solde")).toBeVisible();
  await settle(page);
  await shot(page, "05-fiche-fournisseur", true);
});
