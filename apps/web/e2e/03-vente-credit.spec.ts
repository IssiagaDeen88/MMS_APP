import { expect, test } from "@playwright/test";
import { addToCart, gnf, login, openCash } from "./helpers";

/** Vente à crédit (section 4.3) : la créance du client augmente, puis il règle en partie. */

test("administrateur : vente à crédit à un client, puis règlement partiel", async ({ page }) => {
  await login(page, "admin");
  await openCash(page, "Caisse 2");

  await page.getByRole("button", { name: /Client comptoir \(choisir/ }).click();
  await page.getByPlaceholder("Nom ou téléphone du client…").fill("awa");
  await page.getByRole("button", { name: /Awa Camara/ }).click();
  await expect(page.getByText(/crédit disponible/)).toBeVisible();
  await addToCart(page, "riz", /Riz parfumé/);

  await page.getByRole("button", { name: /^Encaisser/ }).click();
  const pay = page.getByRole("dialog", { name: "Encaissement" });
  await pay.getByRole("radio", { name: "Vente à crédit" }).click();
  await expect(pay.getByText("Reste → devient créance")).toBeVisible();
  await pay.getByRole("button", { name: "Valider la vente à crédit" }).click();

  const done = page.getByRole("dialog", { name: "Vente enregistrée" });
  await expect(done.getByText(/45\s000\sGNF à crédit/)).toBeVisible();
  await done.getByRole("button", { name: "Nouvelle vente" }).click();

  // Fiche client : créance de 45 000, puis règlement de 20 000 en espèces.
  await page.goto("/clients");
  await page.getByRole("link", { name: "Awa Camara" }).click();
  await expect(page.getByText("Le client doit").locator("..")).toContainText(gnf(45_000));
  await page.getByRole("button", { name: "Encaisser un règlement" }).click();
  const reg = page.getByRole("dialog", { name: "Encaisser un règlement" });
  await reg.getByLabel("Montant réglé").fill("20000");
  await reg.getByRole("button", { name: "Encaisser" }).click();
  const receipt = page.getByRole("dialog", { name: "Règlement enregistré" });
  await expect(receipt.getByText(/REC-\d{4}-\d{6}/)).toBeVisible();
  await expect(receipt.getByText(/reste dû 25\s000\sGNF/)).toBeVisible();
  await receipt.getByRole("button", { name: "Terminé" }).click();
  await expect(page.getByText("Le client doit").locator("..")).toContainText(gnf(25_000));
});
