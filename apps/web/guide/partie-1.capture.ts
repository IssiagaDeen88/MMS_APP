import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/** Captures de la partie 1 du guide (Premiers pas). Voir playwright.guide.config.ts. */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));
const LOGIN = "directeur";
// Compte de démonstration (base locale « micka_guide » uniquement, apps/api/src/scripts/seed-demo.ts).
const PASSWORD = "Micka2026!";

const shot = (page: Page, name: string) => page.screenshot({ path: `${IMAGES}${name}.png` });

test("partie 1 – premiers pas", async ({ page }) => {
  // 1. Écran de connexion (champs remplis, mot de passe masqué).
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill(LOGIN);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await shot(page, "01-connexion");

  // 2. Tableau de bord, avec le menu à gauche.
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);
  await page.goto("/tableau-de-bord");
  await expect(page.getByText("Chiffre d'affaires").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "01-tableau-de-bord");

  // 3. Recherche globale.
  const search = page.getByRole("combobox", { name: "Recherche globale" });
  await search.click();
  await search.fill("caisse");
  await expect(page.getByRole("listbox", { name: "Résultats de la recherche" })).toBeVisible();
  await expect(page.getByText("Recherche en cours")).toBeHidden();
  await shot(page, "01-recherche");
  await page.keyboard.press("Escape");

  // 4. Notifications.
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.waitForLoadState("networkidle");
  await shot(page, "01-notifications");
  await page.keyboard.press("Escape");

  // 5. Menu du compte (changer son mot de passe, se déconnecter).
  await page.locator('header button[aria-haspopup="menu"]:not([aria-label])').click();
  await expect(page.getByRole("menuitem", { name: /Changer mon mot de passe/ })).toBeVisible();
  await shot(page, "01-menu-compte");
  await page.keyboard.press("Escape");

  // 6. Changer son mot de passe.
  await page.goto("/mon-compte/mot-de-passe");
  await expect(page.getByLabel("Mot de passe actuel")).toBeVisible();
  await shot(page, "01-changer-mot-de-passe");

  // 7. Affichage sur téléphone : menu replié derrière le bouton « Ouvrir le menu ».
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/tableau-de-bord");
  await expect(page.getByText("Chiffre d'affaires").first()).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  await expect(page.getByRole("navigation", { name: "Menu principal" }).last()).toBeVisible();
  await shot(page, "01-menu-telephone");
});
