import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 7 du guide (Rapports). Voir playwright.guide.config.ts.
 * Le directeur (droits « Consulter » et « Exporter les rapports ») parcourt les principaux rapports ;
 * le responsable commercial (consultation seulement) montre ce qui change sans le droit d'export.
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));
const PASSWORD = "Micka2026!";

/** `tall` : fenêtre agrandie le temps de la capture (le défilement se fait dans l'application, pas dans la page). */
async function shot(page: Page, name: string, tall = false) {
  if (tall) await page.setViewportSize({ width: 1366, height: 1500 });
  await page.screenshot({ path: `${IMAGES}${name}.png` });
  if (tall) await page.setViewportSize({ width: 1366, height: 800 });
}

async function dismissToasts(page: Page) {
  for (const close of await page.locator("[data-sonner-toast] [data-close-button]").all()) await close.click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 10_000 });
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Chargement…")).toHaveCount(0);
  await expect(page.getByLabel("Mise à jour…")).toHaveCount(0);
  await dismissToasts(page);
  // Fin des fondus d'apparition des pages.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function login(page: Page, username: string) {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill(username);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);
}

/** Ouvre un rapport et attend son aperçu (le nombre de lignes s'affiche). */
async function openReport(page: Page, key: string, query = "") {
  await page.goto(`/rapports/${key}${query}`);
  await expect(page.getByText(/\d ligne/).first()).toBeVisible();
  await settle(page);
}

test("partie 7 – rapports (directeur)", async ({ page }) => {
  await login(page, "directeur");

  // 1. Liste des rapports.
  await page.goto("/rapports");
  await expect(page.getByText("Ventes par période")).toBeVisible();
  await settle(page);
  await shot(page, "07-rapports", true);

  // 2. Ventes par période, par semaine.
  await openReport(page, "ventes-periode");
  await page.getByLabel("Regroupement").selectOption("semaine");
  await expect(page).toHaveURL(/regroupement=semaine/);
  await settle(page);
  await shot(page, "07-ventes-periode", true);

  // Le PDF téléchargé est gardé dans test-results ; sa première page devient 07-rapport-pdf.png
  // (conversion hors navigateur, par exemple : python -c "import fitz; …", le navigateur des captures n'affiche pas les PDF).
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF" }).click();
  await (await download).saveAs(fileURLToPath(new URL("../test-results/guide/ventes-par-periode.pdf", import.meta.url)));

  // 3. Ventes par produit.
  await openReport(page, "ventes-produits");
  await shot(page, "07-ventes-produits");

  // 4. Produits à réapprovisionner.
  await openReport(page, "stock-alertes");
  await shot(page, "07-stock-alertes");

  // 5. Recettes et dépenses.
  await openReport(page, "finances-recettes-depenses");
  await shot(page, "07-recettes-depenses", true);

  // 6. Clôtures de caisse.
  await openReport(page, "finances-clotures");
  await shot(page, "07-clotures");

  // 7. Créances clients (ancienneté).
  await openReport(page, "tiers-creances");
  await shot(page, "07-creances");

  // 8. Performances des employés.
  await openReport(page, "employes-performances");
  await shot(page, "07-performances");
});

test("partie 7 – rapports sans le droit d'export (responsable commercial)", async ({ page }) => {
  await login(page, "commercial");
  await openReport(page, "ventes-journal");
  await expect(page.getByText("Le téléchargement en PDF ou en Excel demande le droit « Exporter les rapports ».")).toBeVisible();
  await shot(page, "07-sans-export");
});
