import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Connexion, déconnexion et droits : chacun ne voit que ce que ses permissions autorisent (section 3). */

test("mauvais mot de passe : connexion refusée", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("admin");
  await page.getByLabel("Mot de passe", { exact: true }).fill("MauvaisMotDePasse1");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText(/incorrect|invalide/i)).toBeVisible();
  await expect(page).toHaveURL(/\/connexion/);
});

test("page protégée sans connexion : retour à la connexion", async ({ page }) => {
  await page.goto("/ventes");
  await expect(page).toHaveURL(/\/connexion/);
});

test("administrateur : tout le menu, puis déconnexion", async ({ page }) => {
  await login(page, "admin");
  const menu = page.getByRole("navigation", { name: "Menu principal" });
  for (const item of ["Tableau de bord", "Ventes", "Achats", "Produits & stocks", "Services", "Finances", "Rapports", "Utilisateurs & permissions", "Paramètres", "Journal d'audit"]) {
    await expect(menu.getByRole("link", { name: item })).toBeVisible();
  }
  await page.getByRole("button", { name: /Admin Test/ }).click();
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion/);
  await page.goto("/tableau-de-bord");
  await expect(page).toHaveURL(/\/connexion/);
});

test("caissier : menu limité à ses droits, accès refusé ailleurs", async ({ page }) => {
  await login(page, "cashier");
  const menu = page.getByRole("navigation", { name: "Menu principal" });
  await expect(menu.getByRole("link", { name: "Ventes" })).toBeVisible();
  for (const hidden of ["Tableau de bord", "Achats", "Rapports", "Utilisateurs & permissions", "Paramètres", "Journal d'audit"]) {
    await expect(menu.getByRole("link", { name: hidden })).toHaveCount(0);
  }
  for (const path of ["/utilisateurs", "/parametres", "/rapports", "/achats"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Accès refusé" })).toBeVisible();
  }
});
