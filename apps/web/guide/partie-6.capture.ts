import { expect, test, type Locator, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 6 du guide (Finances). Voir playwright.guide.config.ts.
 * 1. L'administrateur : trésorerie, correction, transfert entre modes, journal, catégories de dépenses.
 * 2. Une caissière saisit une dépense au-delà du seuil (500 000 GNF dans les données de démonstration) : elle attend.
 * 3. Le directeur la valide et la paie.
 * Trois tests à la suite (un navigateur neuf chacun, donc une connexion par personne).
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));
const PASSWORD = "Micka2026!";
const EXPENSE = "Réparation du climatiseur du magasin";

/** `tall` : fenêtre agrandie le temps de la capture (le défilement se fait dans l'application, pas dans la page). */
async function shot(page: Page, name: string, tall = false) {
  if (tall) await page.setViewportSize({ width: 1366, height: 1500 });
  await page.screenshot({ path: `${IMAGES}${name}.png` });
  if (tall) await page.setViewportSize({ width: 1366, height: 800 });
}

async function dismissToasts(page: Page) {
  for (const close of await page.locator("[data-sonner-toast] [data-close-button]").all()) await close.click({ timeout: 2000 }).catch(() => undefined);
  // Fenêtre ouverte : les notifications ne se ferment pas au clic, on attend qu'elles disparaissent seules.
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 10_000 });
}

async function selectByText(select: Locator, text: string) {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Chargement…")).toHaveCount(0);
  await dismissToasts(page);
  // Fin des fondus d'apparition des pages et des fenêtres.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function login(page: Page, username: string, password = PASSWORD) {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill(username);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);
}

test("partie 6 – finances (administrateur)", async ({ page }) => {
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await login(page, "admin", "AdminGuide2026");

  // 1. Trésorerie : un solde par mode de paiement.
  await page.goto("/finances");
  await expect(page.getByText("Solde total disponible")).toBeVisible();
  await settle(page);
  await shot(page, "06-tresorerie", true);

  // 2. Correction : frais bancaires prélevés sur le compte.
  await page.getByRole("button", { name: "Solde de départ / correction" }).click();
  const adjust = page.getByRole("dialog");
  await selectByText(adjust.getByLabel("Mode de paiement"), "Virement");
  await adjust.getByLabel("Nature").selectOption("adjustment");
  await adjust.getByLabel("Sens").selectOption("out");
  await adjust.getByLabel("Montant").fill("15000");
  await adjust.getByLabel("Motif").fill("Frais de tenue de compte de novembre");
  await settle(page);
  await shot(page, "06-correction");
  await adjust.getByRole("button", { name: "Enregistrer" }).click();
  await expect(adjust).toBeHidden();

  // 3. Transfert : retrait Orange Money converti en espèces.
  await settle(page);
  await page.getByRole("button", { name: "Transfert entre modes" }).click();
  const transfer = page.getByRole("dialog");
  await selectByText(transfer.getByLabel("Depuis"), "Orange Money");
  await selectByText(transfer.getByLabel("Vers"), "Espèces");
  await transfer.getByLabel("Montant").fill("200000");
  await transfer.getByLabel("Référence de l'opération").fill("OM-RET-55120");
  await transfer.getByLabel("Note (facultatif)").fill("Retrait pour le fonds de caisse");
  await settle(page);
  await shot(page, "06-transfert");
  await transfer.getByRole("button", { name: "Transférer" }).click();
  await expect(transfer).toBeHidden();

  // 4. Liste des transferts.
  await page.goto("/finances/transferts");
  await expect(page.getByText("OM-RET-55120")).toBeVisible();
  await settle(page);
  await shot(page, "06-transferts");

  // 5. Journal de trésorerie.
  await page.goto("/finances/journal");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await settle(page);
  await shot(page, "06-journal");

  // 6. Catégories de dépenses.
  await page.goto("/finances/categories");
  await expect(page.getByText("Loyer", { exact: true })).toBeVisible();
  await settle(page);
  await shot(page, "06-categories");
});

test("partie 6 – dépense à valider (caissière)", async ({ page }) => {
  await login(page, "caissier1");
  await page.goto("/finances");
  // Sans le droit « Consulter les finances », la rubrique s'ouvre sur les dépenses.
  await expect(page).toHaveURL(/\/finances\/depenses/);
  await settle(page);

  await page.getByRole("button", { name: "Nouvelle dépense" }).click();
  const form = page.getByRole("dialog");
  await selectByText(form.getByLabel("Catégorie"), "Entretien et réparations");
  await form.getByLabel("Description").fill(EXPENSE);
  await form.getByLabel("Montant").fill("750000");
  await selectByText(form.getByLabel("Payée par"), "Espèces");
  await settle(page);
  await shot(page, "06-nouvelle-depense");
  await form.getByRole("button", { name: "Enregistrer" }).click();

  // La fiche s'ouvre : « À valider ».
  const detail = page.getByRole("dialog");
  await expect(detail.getByText(EXPENSE)).toBeVisible();
  await expect(detail.getByText("À valider")).toBeVisible();
  await settle(page);
  await shot(page, "06-depense-a-valider");
});

test("partie 6 – validation d'une dépense (directeur)", async ({ page }) => {
  await login(page, "directeur");
  await page.goto("/finances/depenses");
  await expect(page.getByText("En attente de validation")).toBeVisible();
  await settle(page);
  await shot(page, "06-depenses");

  await page.getByRole("row", { name: new RegExp(EXPENSE) }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("button", { name: "Valider et payer" })).toBeVisible();
  await settle(page);
  await shot(page, "06-valider-depense");
  await detail.getByRole("button", { name: "Valider et payer" }).click();
  await expect(detail.getByText("Validée par")).toBeVisible();
});
