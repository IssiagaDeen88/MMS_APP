import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** Dépense (section 4.8) : au-delà du seuil (100 000 GNF), le caissier la saisit, un responsable la valide. */

test("caissier saisit une dépense au-delà du seuil, l'administrateur la valide", async ({ page }) => {
  await login(page, "cashier");
  await page.goto("/finances/depenses");
  await page.getByRole("button", { name: "Nouvelle dépense" }).click();
  const form = page.getByRole("dialog", { name: "Nouvelle dépense" });
  await form.getByLabel("Catégorie").selectOption({ label: "Carburant" });
  await form.getByLabel("Description").fill("Gasoil groupe électrogène");
  await form.getByLabel("Montant").fill("150000");
  await form.getByLabel("Payée par").selectOption({ label: "Orange Money" });
  await form.getByLabel("Référence de la transaction").fill("OM-778899");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  // La fiche de la dépense s'ouvre : en attente de validation (seuil dépassé), le caissier ne peut pas la valider.
  const detail = page.getByRole("dialog", { name: /Dépense DEP-\d{4}-\d{6}/ });
  await expect(detail.getByText("À valider")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Valider et payer" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("row", { name: /Gasoil groupe électrogène/ })).toContainText("À valider");

  await page.getByRole("button", { name: /Utilisateur caissier/ }).click();
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click();

  await login(page, "admin");
  await page.goto("/finances/depenses");
  await page.getByRole("row", { name: /Gasoil groupe électrogène/ }).click();
  const toApprove = page.getByRole("dialog", { name: /Dépense DEP-\d{4}-\d{6}/ });
  await toApprove.getByRole("button", { name: "Valider et payer" }).click();
  await expect(page.getByText(/validée et payée/)).toBeVisible();
  await expect(toApprove.getByText("Payée", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("row", { name: /Gasoil groupe électrogène/ })).toContainText("Payée");
});
