import { expect, test } from "@playwright/test";
import { lancerAccueil, type AppliLancee } from "./lancer-appli.js";
import { fakeDeck } from "../../core/test/helpers.js";

let appli: AppliLancee | null = null;
test.afterEach(async () => {
  await appli?.fermer();
  appli = null;
});

test("decks en vignettes : choix, recherche, cartes, liste en option et « Jouer ce deck »", async () => {
  appli = await lancerAccueil({
    "magic-trims.decks": [
      { id: "d-un", name: "Premier deck", text: "", deck: fakeDeck("Un"), importedAt: 0 },
      { id: "d-deux", name: "Second deck", text: "", deck: fakeDeck("Deux"), importedAt: 1 },
    ],
  });
  const { page } = appli;
  await page.getByTestId("onglet-decks").click();
  const tuiles = page.getByTestId("vignette-deck");
  await expect(tuiles).toHaveCount(2);
  await expect(page.getByTestId("creer-deck")).toHaveCount(1);
  await tuiles.filter({ hasText: "Second deck" }).click();
  const barre = page.getByTestId("barre-deck");
  await expect(barre).toContainText("Second deck");
  await expect(barre.getByRole("button", { name: "Modifier" })).toBeVisible();
  await expect(barre.getByRole("button", { name: "Supprimer" })).toBeVisible();
  await barre.getByTestId("voir-cartes").click();
  await expect(page.locator(".modal")).toContainText("Second deck");
  await page.keyboard.press("Escape");
  await page.getByTestId("recherche-decks").fill("premier");
  await expect(tuiles).toHaveCount(1);
  await page.getByTestId("recherche-decks").fill("");
  await page.screenshot({ path: "e2e-captures/decks-vignettes.png" });

  // La liste reste disponible, et ce choix est gardé.
  await page.getByTestId("vue-liste").click();
  await expect(page.getByTestId("ligne-deck")).toHaveCount(2);
  await expect(barre).toHaveCount(0);
  await page.getByTestId("onglet-accueil").click();
  await page.getByTestId("onglet-decks").click();
  await expect(page.getByTestId("ligne-deck")).toHaveCount(2);
  await page.getByTestId("vue-vignettes").click();

  await page.getByRole("tab", { name: /Préconstruits officiels/ }).click();
  await expect.poll(() => tuiles.count()).toBeGreaterThan(150);
  await page.getByTestId("recherche-decks").fill("elven empire");
  await expect(tuiles.first()).toContainText("Elven Empire");
  await expect(barre).toContainText("Elven Empire");
  await page.getByTestId("recherche-decks").fill("");
  await page.waitForTimeout(8000);
  await page.screenshot({ path: "e2e-captures/preconstruits-vignettes.png" });

  await page.getByRole("tab", { name: /Mes decks importés/ }).click();
  await tuiles.filter({ hasText: "Second deck" }).click();
  await barre.getByTestId("jouer-deck").click();
  await expect(page.getByTestId("panneau-jouer")).toContainText("Second deck");
});

test("page Decks à 1024 px de large : les onglets restent sur une ligne", async () => {
  appli = await lancerAccueil({});
  const { page } = appli;
  await page.setViewportSize({ width: 1024, height: 680 });
  await page.getByTestId("onglet-decks").click();
  const hauts = await page.locator(".deck-tab").evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().top)));
  expect(hauts).toHaveLength(3);
  expect(new Set(hauts).size).toBe(1);
});
