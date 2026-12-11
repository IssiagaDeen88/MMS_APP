import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 8 du guide (Administration). Voir playwright.guide.config.ts.
 * L'administrateur crée le compte d'une nouvelle caissière, regarde ses rôles et ses permissions,
 * les rôles, les paramètres, lui attribue la Caisse 1, puis consulte le journal d'audit.
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));
const NEW_USER = "Fanta Camara";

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

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Chargement…")).toHaveCount(0);
  await dismissToasts(page);
  // Fin des fondus d'apparition des pages et des fenêtres.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

test("partie 8 – administration", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("admin");
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await page.getByLabel("Mot de passe", { exact: true }).fill("AdminGuide2026");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);

  // 1. Liste des utilisateurs.
  await page.goto("/utilisateurs");
  await expect(page.getByText("Aïssatou Sylla").first()).toBeVisible();
  await settle(page);
  await shot(page, "08-utilisateurs");

  // 2. Nouvel utilisateur : une caissière.
  await page.getByRole("button", { name: "Nouvel utilisateur" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Nom complet").fill(NEW_USER);
  await form.getByLabel("Identifiant de connexion").fill("fanta.camara");
  await form.getByLabel("Téléphone (facultatif)").fill("664 12 58 03");
  await form.getByRole("checkbox", { name: /^Caissier/ }).check();
  await settle(page);
  await shot(page, "08-nouvel-utilisateur", true);
  await form.getByRole("button", { name: "Créer l'utilisateur" }).click();

  // 3. Le mot de passe provisoire, affiché une seule fois.
  const created = page.getByRole("dialog", { name: "Compte créé" });
  await expect(created.getByText("Mot de passe provisoire")).toBeVisible();
  await settle(page);
  await shot(page, "08-mot-de-passe-provisoire");
  await created.getByRole("button", { name: "J'ai noté le mot de passe" }).click();

  // 4. Fiche de l'utilisateur : rôles, puis permissions.
  await expect(page.getByRole("heading", { name: NEW_USER })).toBeVisible();
  await page.getByRole("tab", { name: "Rôles" }).click();
  await settle(page);
  await shot(page, "08-utilisateur-roles");
  await page.getByRole("tab", { name: "Permissions" }).click();
  await settle(page);
  await shot(page, "08-utilisateur-permissions", true);

  // 5. Les rôles.
  await page.goto("/utilisateurs/roles");
  await expect(page.getByText("Caissier").first()).toBeVisible();
  await settle(page);
  await shot(page, "08-roles", true);

  // 6. Un rôle ouvert : ses permissions, module par module.
  await page.locator('[data-slot="card"]', { has: page.getByText("Caissier", { exact: true }) }).getByRole("link", { name: "Modifier" }).click();
  await expect(page.getByLabel("Nom du rôle")).toHaveValue("Caissier");
  await settle(page);
  await shot(page, "08-role-caissier", true);

  // 7. Paramètres : un onglet par sujet.
  await page.goto("/parametres");
  await expect(page.getByLabel("Nom commercial")).toBeVisible();
  await settle(page);
  await shot(page, "08-parametres-entreprise", true);
  for (const [tab, name] of [
    ["Factures & numérotation", "08-parametres-factures"],
    ["Règles & seuils", "08-parametres-regles"],
    ["Modes de paiement", "08-parametres-paiements"],
    ["Agence & caisses", "08-parametres-caisses"],
  ] as const) {
    await page.getByRole("tab", { name: tab }).click();
    await settle(page);
    await shot(page, name, true);
  }

  // 8. Attribuer la Caisse 1 à la nouvelle caissière.
  // La ligne de la caisse : le premier bloc « nom à gauche, boutons à droite » qui contient son nom.
  await page.getByText("Caisse 1", { exact: true }).locator("xpath=ancestor::div[contains(@class, 'sm:justify-between')][1]").getByRole("button", { name: "Employés" }).click();
  const assign = page.getByRole("dialog");
  await expect(assign.getByText("Employés de « Caisse 1 »")).toBeVisible();
  await assign.getByRole("checkbox", { name: new RegExp(NEW_USER) }).check();
  await settle(page);
  await shot(page, "08-caisse-employes");
  await assign.getByRole("button", { name: "Enregistrer" }).click();
  await expect(assign).toBeHidden();

  // 9. Journal d'audit, puis le détail d'une opération (l'attribution de la caisse).
  await page.goto("/journal");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await settle(page);
  await shot(page, "08-journal-audit");
  await page.locator("tbody tr").first().click();
  await expect(page.getByRole("dialog").getByText("Après")).toBeVisible();
  await settle(page);
  await shot(page, "08-audit-detail");
});
