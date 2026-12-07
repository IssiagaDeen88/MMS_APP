import { expect, type Page } from "@playwright/test";

/** Comptes du jeu de départ (apps/api/src/test/e2e-server.ts). */
export const USERS = {
  admin: { login: "admin", password: "AdminTest2026" },
  cashier: { login: "caissier", password: "Caissier2026" },
} as const;

export async function login(page: Page, user: keyof typeof USERS) {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill(USERS[user].login);
  await page.getByLabel("Mot de passe", { exact: true }).fill(USERS[user].password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);
}

/** Ouvre la caisse demandée si l'utilisateur n'a pas encore de session ouverte. */
export async function openCash(page: Page, register: "Caisse 1" | "Caisse 2") {
  await page.goto("/ventes");
  const search = page.getByRole("searchbox", { name: "Rechercher un article" });
  const open = page.getByRole("button", { name: "Ouvrir la caisse" });
  await expect(search.or(open)).toBeVisible();
  if (await open.isVisible()) {
    await page.getByRole("radio", { name: register }).check();
    await open.click();
  }
  await expect(search).toBeVisible();
}

/** Ajoute au panier le premier résultat de la recherche de la caisse portant ce nom. */
export async function addToCart(page: Page, query: string, name: string | RegExp) {
  await page.getByRole("searchbox", { name: "Rechercher un article" }).fill(query);
  await page.getByRole("button", { name }).first().click();
}

/** Montant affiché comme à l'écran : « 152 500 GNF » (espace insécable). */
export const gnf = (amount: number) => new RegExp(`${amount.toLocaleString("fr-FR").replace(/\s/g, "\\s")}\\sGNF`);
