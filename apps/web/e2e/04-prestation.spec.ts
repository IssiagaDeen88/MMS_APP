import { expect, test } from "@playwright/test";
import { gnf, login, openCash } from "./helpers";

/** Prestation (section 4.5) : demande, démarrage, fin, encaissement, livraison. */

test("administrateur : prestation de la demande à la livraison", async ({ page }) => {
  await login(page, "admin");
  await openCash(page, "Caisse 2");

  await page.goto("/services");
  await page.getByRole("button", { name: "Nouvelle prestation" }).click();
  const form = page.getByRole("dialog", { name: "Nouvelle prestation" });
  await form.getByLabel("Service demandé").selectOption({ label: "Photocopie · 500 GNF" });
  await form.getByLabel("Besoin du client (facultatif)").fill("40 pages recto-verso");
  await form.getByLabel("Prix convenu").fill("20000");
  await form.getByRole("button", { name: "Enregistrer" }).click();

  // Fiche ouverte : en attente, 20 000 à payer.
  await expect(page.getByRole("heading", { level: 1, name: /PRE-\d{4}-\d{6} · Photocopie/ })).toBeVisible();
  for (const action of ["Démarrer", "Marquer terminé"]) {
    await page.getByRole("button", { name: action }).click();
    await page.getByRole("dialog").getByRole("button", { name: action }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  // Client de passage : il paie avant la livraison.
  await page.getByRole("button", { name: "Encaisser", exact: true }).click();
  const pay = page.getByRole("dialog", { name: /Encaisser · PRE-/ });
  await expect(pay.getByLabel("Montant payé")).toHaveValue(/20\s000/);
  await pay.getByRole("button", { name: "Encaisser" }).click();
  const receipt = page.getByRole("dialog", { name: "Paiement enregistré" });
  await expect(receipt.getByText(/REC-\d{4}-\d{6}/)).toBeVisible();
  await receipt.getByRole("button", { name: "Terminé" }).click();

  await page.getByRole("button", { name: "Livrer au client" }).click();
  await page.getByRole("dialog").getByLabel("Note (facultatif)").fill("Remis en main propre");
  await page.getByRole("dialog").getByRole("button", { name: "Livrer au client" }).click();
  await expect(page.getByText("Livré").first()).toBeVisible();
  await expect(page.getByText(gnf(20_000)).first()).toBeVisible();
});
