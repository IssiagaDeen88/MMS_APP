import { expect, test } from "@playwright/test";
import { addToCart, gnf, login, openCash } from "./helpers";

/** Vente au comptoir (section 4.2) : article + prestation, espèces avec monnaie rendue, fiche de prestation créée. */

test("caissier : vente mixte payée en espèces, monnaie rendue, facture et prestation créées", async ({ page }) => {
  await login(page, "cashier");
  await openCash(page, "Caisse 1");

  await addToCart(page, "savon", /Savon Lux/);
  await page.getByRole("textbox", { name: "Quantité : Savon Lux" }).fill("2");
  await page.getByRole("textbox", { name: "Quantité : Savon Lux" }).press("Enter");
  await addToCart(page, "répar", /Réparation écran/);
  await expect(page.getByText(/Sous-total \(3 articles\)/)).toBeVisible();

  // 2 × 2 500 + 150 000
  await page.getByRole("button", { name: /^Encaisser/ }).click();
  const pay = page.getByRole("dialog", { name: "Encaissement" });
  await expect(pay.getByText(gnf(155_000)).first()).toBeVisible();
  await pay.getByRole("button", { name: "200 000 GNF" }).click();
  await pay.getByRole("button", { name: "Valider la vente" }).click();

  const done = page.getByRole("dialog", { name: "Vente enregistrée" });
  await expect(done.getByText(/FAC-\d{4}-\d{6}/)).toBeVisible();
  await expect(done.getByText(gnf(45_000))).toBeVisible(); // monnaie à rendre
  const order = done.getByRole("link", { name: /PRE-\d{4}-\d{6}/ });
  await expect(order).toBeVisible();
  const invoice = (await done.getByText(/FAC-\d{4}-\d{6}/).textContent())!.trim();
  await done.getByRole("button", { name: "Nouvelle vente" }).click();
  await expect(page.getByText("Panier vide")).toBeVisible();

  // Historique : la vente est là, avec le lien vers la prestation.
  await page.goto("/ventes/historique");
  await page.getByRole("link", { name: invoice }).click();
  await expect(page.getByRole("link", { name: /Prestation PRE-/ })).toBeVisible();

  // Stock : 50 − 2.
  await page.goto("/produits");
  await expect(page.getByRole("row", { name: /Savon Lux/ })).toContainText("48");
});
