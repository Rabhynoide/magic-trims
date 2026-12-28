import { expect, test } from "@playwright/test";
import { lancerAccueil, type AppliLancee } from "./lancer-appli.js";

let appli: AppliLancee | null = null;
test.afterEach(async () => {
  await appli?.fermer();
  appli = null;
});

test("import et recherche sans Internet : message en français, sans erreur technique", async () => {
  appli = await lancerAccueil({});
  const { page, app } = appli;
  await app.evaluate(() => {
    globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));
  });
  await page.getByTestId("onglet-decks").click();
  await page.getByTestId("importer-deck").click();
  await page.locator(".deck-text").fill("Commander\n1 Sisay, Weatherlight Captain\n\nDeck\n1 Sol Ring");
  await page.getByRole("button", { name: "Vérifier le deck" }).click();
  const message = page.locator(".toast").first();
  await expect(message).toContainText("Import impossible : ");
  await expect(message).toContainText("vérifie ta connexion à Internet");
  await expect(message).not.toContainText(/fetch failed|remote method/);
});
