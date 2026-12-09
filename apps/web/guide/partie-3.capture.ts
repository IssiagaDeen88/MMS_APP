import { expect, test, type Locator, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Captures de la partie 3 du guide (Prestations). Voir playwright.guide.config.ts.
 * Jouée après la partie 2 (même base) : la Caisse 2, clôturée par la caissière, est libre.
 * L'administrateur de la base du guide enregistre, attribue, encaisse et fait avancer la prestation.
 */

const IMAGES = fileURLToPath(new URL("../../../docs/guide-utilisateur/images/", import.meta.url));

const shot = (page: Page, name: string) => page.screenshot({ path: `${IMAGES}${name}.png` });

async function dismissToasts(page: Page) {
  for (const close of await page.locator("[data-sonner-toast] [data-close-button]").all()) await close.click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
}

/** Choisit dans une liste l'option dont le texte contient `text` (le libellé peut porter un prix, un rôle…). */
async function selectByText(select: Locator, text: string) {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

/** Date au format du champ « date » (aaaa-mm-jj), dans `days` jours. */
function inDays(days: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Change le statut depuis la fiche : bouton d'action, puis confirmation dans la fenêtre. */
async function changeStatus(page: Page, action: string) {
  await page.getByRole("button", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(dialog).toBeHidden();
  await dismissToasts(page);
}

test("partie 3 – prestations", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("E-mail ou identifiant").fill("admin");
  // Administrateur de la base du guide (apps/api/src/test/guide-server.ts).
  await page.getByLabel("Mot de passe", { exact: true }).fill("AdminGuide2026");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion/);

  // Caisse ouverte pour encaisser les acomptes.
  await page.goto("/ventes");
  const open = page.getByRole("button", { name: "Ouvrir la caisse" });
  await expect(open.or(page.getByRole("button", { name: "Clôturer la caisse" }))).toBeVisible();
  if (await open.isVisible()) {
    await page.getByText("Caisse 2", { exact: true }).click();
    await page.getByLabel("Fond de caisse (espèces)").fill("100000");
    await open.click();
    await expect(page.getByRole("button", { name: "Clôturer la caisse" })).toBeVisible();
  }

  // 1. Liste des prestations.
  await page.goto("/services");
  await expect(page.locator("tbody a").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await dismissToasts(page);
  await shot(page, "03-prestations");

  // 2. Nouvelle prestation.
  await page.getByRole("button", { name: "Nouvelle prestation" }).click();
  const form = page.getByRole("dialog");
  await selectByText(form.getByLabel("Service demandé"), "Remplacement d'écran de smartphone");
  await form.getByPlaceholder("Nom ou téléphone du client (facultatif)…").pressSequentially("Kadiatou");
  await form.getByRole("button", { name: /Kadiatou Barry/ }).first().click();
  await form.getByLabel("Besoin du client (facultatif)").fill("Écran Samsung A54 cassé, le tactile ne répond plus");
  await form.getByLabel("Promise le (facultatif)").fill(inDays(3));
  await selectByText(form.getByLabel("Attribuer à (facultatif)"), "Sékou Kamano");
  await shot(page, "03-nouvelle-prestation");
  await form.getByRole("button", { name: "Enregistrer", exact: true }).click();

  // 3. Fiche de la prestation.
  await expect(page).toHaveURL(/\/services\/prestations\//);
  await expect(page.getByRole("button", { name: "Démarrer", exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await dismissToasts(page);
  await shot(page, "03-fiche");
  const id = page.url().split("/").pop()!;

  // 4. Acompte.
  await page.getByRole("button", { name: "Encaisser", exact: true }).click();
  const pay = page.getByRole("dialog");
  await pay.getByLabel("Montant payé").fill("150000");
  await pay.getByLabel("Montant remis par le client (facultatif)").fill("200000");
  await shot(page, "03-acompte");
  await pay.getByRole("button", { name: "Encaisser", exact: true }).click();
  await expect(page.getByText("Paiement enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Terminé" }).click();
  await dismissToasts(page);

  // 5. Le travail avance : démarrer, puis terminer.
  await page.getByRole("button", { name: "Démarrer", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Note (facultatif)").fill("Écran commandé chez le fournisseur");
  await shot(page, "03-changer-statut");
  await page.getByRole("dialog").getByRole("button", { name: "Démarrer", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await dismissToasts(page);
  await changeStatus(page, "Marquer terminé");

  // 6. Livraison : il reste un solde (livrer à crédit ou encaisser le solde).
  await page.getByRole("button", { name: "Livrer au client", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Encaisser le solde" })).toBeVisible();
  await shot(page, "03-livraison");
  await page.getByRole("dialog").getByRole("button", { name: "Encaisser le solde" }).click();
  const balance = page.getByRole("dialog");
  await balance.getByRole("button", { name: "Encaisser", exact: true }).click();
  await expect(page.getByText("Paiement enregistré")).toBeVisible();
  await page.getByRole("button", { name: "Terminé" }).click();
  await dismissToasts(page);
  await changeStatus(page, "Livrer au client");
  await page.waitForLoadState("networkidle");
  await shot(page, "03-fiche-livree");

  // 7. Bon de prestation (à remettre au client).
  // auto=0 : pas de fenêtre d'impression du navigateur pendant la capture.
  await page.goto(`/impression-prestation/${id}?auto=0`);
  await expect(page.getByText("BON DE PRESTATION")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "03-bon");

  // 8. Catalogue & tarifs.
  await page.goto("/services/catalogue");
  await expect(page.getByRole("button", { name: "Nouveau service" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "03-catalogue");
  await page.getByRole("button", { name: "Nouveau service" }).click();
  await page.getByRole("dialog").getByLabel("Nom").fill("Réparation de haut-parleur");
  await page.getByRole("dialog").getByLabel("Tarif").fill("60000");
  await shot(page, "03-nouveau-service");
});
