import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { snapshotOf, type Scenario } from "./scenarios.js";

export interface AppliLancee {
  app: ElectronApplication;
  page: Page;
  ids: Scenario["ids"];
  fermer: () => Promise<void>;
}

/**
 * Lance l'appli construite (`npm run build -w @magic-trims/app`) avec un
 * dossier de données vide contenant la sauvegarde du scénario, puis reprend
 * la partie : la page retournée affiche la table.
 */
export async function lancer(scenario: Scenario, surAccueil?: (page: Page) => Promise<void>): Promise<AppliLancee> {
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-"));
  await mkdir(dossier, { recursive: true });
  await writeFile(join(dossier, "partie-en-cours.json"), JSON.stringify(snapshotOf(scenario)));
  const app = await electron.launch({
    args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${dossier}`, "--no-sandbox"],
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
  });
  const page = await app.firstWindow();
  await page.getByTestId("reglages").click();
  await page.getByTestId("nom-joueur").fill("Alice");
  await surAccueil?.(page);
  await page.getByTestId("fermer-panneau").click();
  await page.getByTestId("reprendre-partie").click();
  await expect(page.getByTestId("table")).toBeVisible({ timeout: 20_000 });
  return {
    app,
    page,
    ids: scenario.ids,
    fermer: async () => {
      await app.close();
      await rm(dossier, { recursive: true, force: true });
    },
  };
}

/** Clic droit sur une carte (par son identifiant d'instance) et lecture des entrées du menu. */
export async function menuDeCarte(page: Page, instanceId: string): Promise<string[]> {
  await page.locator(`[data-instance-id="${instanceId}"]`).first().click({ button: "right" });
  const menu = page.getByTestId("menu-contextuel");
  await expect(menu).toBeVisible();
  return menu.getByTestId("menu-entree").allTextContents();
}

/**
 * Lance l'appli construite sur l'accueil, avec un dossier de données vide (sauf `fichiers`) et `localStorage` déjà rempli
 * (decks enregistrés, deck choisi…) : pour tester le salon d'une nouvelle partie.
 */
export async function lancerAccueil(stockage: Record<string, unknown>, fichiers: Record<string, string> = {}): Promise<AppliLancee> {
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-"));
  // Fichiers déjà présents dans le dossier de données (chemin relatif → contenu), comme les journaux des parties contre des bots.
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    await mkdir(dirname(join(dossier, chemin)), { recursive: true });
    await writeFile(join(dossier, chemin), contenu);
  }
  const app = await electron.launch({
    args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${dossier}`, "--no-sandbox"],
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
  });
  const page = await app.firstWindow();
  await page.evaluate((entrees) => {
    for (const [cle, valeur] of Object.entries(entrees)) localStorage.setItem(cle, JSON.stringify(valeur));
  }, stockage);
  await page.reload();
  // Connecté à un groupe Discord, le pseudo vient du compte et n'est plus modifiable.
  await page.getByTestId("reglages").click();
  const pseudo = page.getByTestId("nom-joueur");
  await expect(pseudo).toBeVisible();
  if (!("magic-trims.central" in stockage)) await pseudo.fill("Alice");
  await page.getByTestId("fermer-panneau").click();
  return {
    app,
    page,
    ids: {},
    fermer: async () => {
      await app.close();
      await rm(dossier, { recursive: true, force: true });
    },
  };
}

/** Accueil → « Jouer » → « Contre des bots » → « Nouvelle partie » : arrive au salon. */
export async function nouvellePartie(page: Page): Promise<void> {
  await page.getByTestId("jouer").click();
  await page.getByTestId("mode-bots").click();
  await page.getByTestId("nouvelle-partie").click();
}

/** Page « Decks » de la Partie libre, en liste (l'affichage par défaut est en vignettes). */
export async function ouvrirDecks(page: Page): Promise<void> {
  await page.getByTestId("onglet-decks").click();
  await page.getByTestId("vue-liste").click();
}
