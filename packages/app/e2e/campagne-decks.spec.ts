import { expect, test, type ElectronApplication } from "@playwright/test";
import type { CardData } from "../../core/src/types.js";
import { fakeCard } from "../../core/test/helpers.js";
import { lancerAccueil, type AppliLancee } from "./lancer-appli.js";

let appli: AppliLancee | null = null;
test.afterEach(async () => {
  await appli?.fermer();
  appli = null;
});

const CARTES: CardData[] = [
  fakeCard("Marwyn, the Nurturer", { typeLine: "Legendary Creature — Elf Druid", oracleText: "{T}: Add an amount of {G} equal to Marwyn's power.", power: "1", toughness: "1", colors: ["G"], colorIdentity: ["G"], manaCost: "{2}{G}", manaValue: 3 }),
  fakeCard("Llanowar Elves", { typeLine: "Creature — Elf Druid", oracleText: "{T}: Add {G}.", power: "1", toughness: "1", colors: ["G"], colorIdentity: ["G"], manaCost: "{G}" }),
  fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0, colorIdentity: ["G"] }),
  fakeCard("Elvish Mystic", { typeLine: "Creature — Elf Druid", oracleText: "{T}: Add {G}.", power: "1", toughness: "1", colors: ["G"], colorIdentity: ["G"], manaCost: "{G}" }),
];
/** Possédées : Marwyn et Llanowar Elves (une édition quelconque) ; pas Elvish Mystic. */
const COLLECTION = [
  { nom: "Marwyn, the Nurturer", edition: "mkc", numero: "1", depuis: 1 },
  { nom: "Llanowar Elves", edition: "dom", numero: "168", depuis: 2 },
];

/** Serveur du groupe et Scryfall remplacés côté processus principal ; garde les decks de Campagne enregistrés. */
async function fauxServeur(app: ElectronApplication): Promise<() => Promise<{ name: string; cards: number }[]>> {
  await app.evaluate(({ ipcMain }, { cartes, collection }) => {
    const g = globalThis as unknown as { decksCampagne: Record<string, { id: string; name: string; text: string; deck: { cards: { quantity: number }[] }; updatedAt: number }> };
    g.decksCampagne = {};
    const ok = (value: unknown) => ({ ok: true, value });
    const remplacer = (nom: string, f: (...a: never[]) => unknown) => {
      ipcMain.removeHandler(nom);
      ipcMain.handle(nom, (_e, ...a) => (f as (...x: unknown[]) => unknown)(...a));
    };
    remplacer("central:listDecks", () => ok([]));
    remplacer("central:campagne", (_c: unknown, appel: { type: string }) => ok(appel.type === "collection" ? collection : null));
    remplacer("central:campagneListDecks", () => ok(Object.values(g.decksCampagne).map((d) => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, deleted: false }))));
    remplacer("central:campagneGetDeck", (_c: unknown, id: string) => ok({ ...g.decksCampagne[id]!, deleted: false }));
    remplacer("central:campagnePutDeck", (_c: unknown, deck: { id: string; name: string; text: string; deck: { cards: { quantity: number }[] }; updatedAt: number }) => {
      g.decksCampagne[deck.id] = deck;
      return ok({ applied: true, updatedAt: deck.updatedAt });
    });
    ipcMain.removeHandler("cards:searchPage");
    ipcMain.handle("cards:searchPage", async (_e, r: { query: string }) => {
      // Comme Scryfall : seulement les cartes dont le nom contient les mots cherchés.
      const mots = [...r.query.toLowerCase().matchAll(/name:"?([^"\s]+)/g)].map((m) => m[1]!);
      const cards = cartes.filter((c, i) => (i === 0 || !r.query.includes("is:commander")) && mots.every((m) => c.name.toLowerCase().includes(m)));
      // Réponse lente : l'écran ne doit pas garder les cartes de la recherche précédente en attendant.
      if (mots.includes("elv")) await new Promise((fini) => setTimeout(fini, 2000));
      return { cards, total: cards.length, more: false };
    });
    // Cartes de la collection de l'éditeur (face avant en minuscules, sans édition).
    ipcMain.removeHandler("cards:resolve");
    ipcMain.handle("cards:resolve", (_e, lignes: string[]) => lignes.map((l) => cartes.find((c) => `1 ${c.name}`.toLowerCase() === l.toLowerCase()) ?? null));
    ipcMain.removeHandler("cards:localize");
    ipcMain.handle("cards:localize", (_e, demandees: { id: string }[]) => Object.fromEntries(demandees.map((c) => [c.id, null])));
  }, { cartes: CARTES, collection: COLLECTION });
  return () => app.evaluate(() => Object.values((globalThis as unknown as { decksCampagne: Record<string, { name: string; deck: { cards: { quantity: number }[] } }> }).decksCampagne).map((d) => ({ name: d.name, cards: d.deck.cards.reduce((n, c) => n + c.quantity, 0) })));
}

const resultat = (page: import("@playwright/test").Page, nom: string) => page.locator(`[data-testid="resultat"][data-card-name="${nom}"]`);

test("deck de Campagne : recherche limitée à la collection, carte absente refusée, enregistrement sur le serveur", async () => {
  appli = await lancerAccueil({ "magic-trims.central": { url: "http://127.0.0.1:9", token: "jeton", member: { id: "alice", name: "Alice" }, group: { id: "g", name: "Groupe" } } });
  const { page, app } = appli;
  await page.reload();
  const decks = await fauxServeur(app);
  await page.getByTestId("espace-campagne").click();
  await page.getByTestId("campagne-decks").click();
  await page.getByTestId("vue-liste").click();
  await expect(page.getByText("Aucun deck de Campagne")).toBeVisible();
  await page.getByTestId("creer-deck-campagne").click();

  // Commandant possédé.
  await page.getByTestId("recherche-texte").fill("marwyn");
  await resultat(page, "Marwyn, the Nurturer").click();
  // Autres cartes : Elvish Mystic n'est pas possédée, elle est masquée puis refusée.
  await page.getByTestId("recherche-texte").fill("elv");
  await expect(resultat(page, "Llanowar Elves")).toBeVisible();
  await expect(resultat(page, "Marwyn, the Nurturer")).toHaveCount(0, { timeout: 800 });
  await expect(resultat(page, "Elvish Mystic")).toHaveCount(0);
  await expect(page.getByTestId("recherche-etat")).toContainText("1 carte de ta collection");
  await page.getByTestId("recherche-collection").uncheck();
  await expect(resultat(page, "Elvish Mystic").getByTestId("carte-absente")).toBeVisible();
  await resultat(page, "Elvish Mystic").click();
  await expect(page.getByTestId("carte-deck").filter({ hasText: "Elvish Mystic" })).toHaveCount(0);
  await page.getByTestId("recherche-collection").check();

  await resultat(page, "Llanowar Elves").click();
  await page.getByTestId("recherche-texte").fill("forest");
  await resultat(page, "Forest").click();
  await page.getByTestId("nom-deck").fill("Elfes de campagne");
  await page.screenshot({ path: "e2e-captures/campagne-editeur.png" });
  await page.getByTestId("enregistrer-deck").click();
  await expect.poll(decks).toEqual([{ name: "Elfes de campagne", cards: 2 }]);
  await expect(page.getByTestId("decks-campagne-erreur")).toHaveCount(0);

  await page.getByTestId("quitter-editeur").click();
  await expect(page.getByTestId("espace-campagne-contenu").getByText("Elfes de campagne")).toBeVisible();
  await page.screenshot({ path: "e2e-captures/campagne-decks.png" });
  // Rien dans les decks de la Partie libre.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("magic-trims.decks") ?? "[]"))).toHaveLength(0);
});

test("importer une liste : cartes possédées et manquantes, éditions où les trouver, deck complet non jouable tant qu'il manque des cartes", async () => {
  appli = await lancerAccueil({ "magic-trims.central": { url: "http://127.0.0.1:9", token: "jeton", member: { id: "alice", name: "Alice" }, group: { id: "g", name: "Groupe" } } });
  const { page, app } = appli;
  await page.reload();
  const decks = await fauxServeur(app);
  const [marwyn, llanowar, forest, solRing, cultivate] = [CARTES[0]!, CARTES[1]!, CARTES[2]!, fakeCard("Sol Ring", { typeLine: "Artifact", oracleText: "{T}: Add {C}{C}." }), fakeCard("Cultivate", { typeLine: "Sorcery", oracleText: "Search your library for up to two basic land cards.", colors: ["G"] })];
  await app.evaluate(({ ipcMain }, deck) => {
    ipcMain.removeHandler("deck:import");
    ipcMain.handle("deck:import", () => ({ deck, unresolved: [], parseErrors: [], issues: [], name: "Elfes importés" }));
  }, { commanders: [marwyn], cards: [{ card: llanowar, quantity: 1 }, { card: forest, quantity: 30 }, { card: solRing, quantity: 1 }, { card: cultivate, quantity: 1 }] });
  await page.getByTestId("espace-campagne").click();
  await page.getByTestId("campagne-decks").click();
  await page.getByTestId("vue-liste").click();
  await page.getByTestId("importer-liste-campagne").click();
  await page.getByTestId("import-campagne-texte").fill("Commander\n1 Marwyn, the Nurturer\n\nDeck\n1 Llanowar Elves\n1 Sol Ring\n1 Cultivate\n30 Forest");
  await page.getByTestId("import-campagne-verifier").click();
  await expect(page.getByTestId("import-campagne-bilan")).toContainText("2 cartes possédées sur 4 différentes");
  await expect(page.getByTestId("import-campagne-total")).toContainText("Cette liste fait 34 cartes");
  await expect(page.getByTestId("carte-manquante")).toHaveCount(2);
  await expect(page.getByTestId("carte-manquante").filter({ hasText: "Sol Ring" })).toContainText("boosters :");
  await expect(page.getByTestId("import-campagne-editions").locator("li").first()).toContainText("carte");
  await page.screenshot({ path: "e2e-captures/campagne-import.png" });
  await page.getByTestId("import-campagne-enregistrer").click();
  // Toute la liste est enregistrée (33 cartes hors commandant), pas seulement les cartes possédées.
  await expect.poll(decks).toEqual([{ name: "Elfes importés", cards: 33 }]);

  // Deck grisé, non jouable ; les deux cartes manquantes sont grisées quand on le regarde.
  const ligne = page.getByTestId("ligne-deck");
  await expect(ligne).toHaveAttribute("data-jouable", "non");
  await expect(page.getByTestId("deck-manquantes")).toContainText("2");
  await ligne.locator(".deck-name").click();
  await expect(page.getByTestId("carte-non-possedee")).toHaveCount(2);
  await page.screenshot({ path: "e2e-captures/campagne-deck-incomplet.png" });
  await page.keyboard.press("Escape");

  // En vignettes : mêmes decks de Campagne, deck incomplet signalé et sans « Jouer ce deck ».
  await page.getByTestId("vue-vignettes").click();
  const tuile = page.getByTestId("vignette-deck");
  await expect(tuile).toHaveAttribute("data-jouable", "non");
  await expect(tuile).toContainText("2 cartes à obtenir");
  await expect(page.getByTestId("barre-deck").getByRole("button", { name: "Modifier" })).toBeVisible();
  await expect(page.getByTestId("jouer-deck")).toHaveCount(0);
  await page.screenshot({ path: "e2e-captures/campagne-vignettes.png" });
  await page.getByTestId("vue-liste").click();

  // Dans l'éditeur, elles restent dans le deck, grisées, et le deck s'enregistre.
  await page.getByRole("button", { name: "Modifier" }).click();
  await expect(page.locator('[data-testid="carte-deck"][data-possedee="non"]')).toHaveCount(2);
  await page.getByTestId("nom-deck").fill("Elfes à compléter");
  await page.getByTestId("enregistrer-deck").click();
  await expect.poll(decks).toEqual([{ name: "Elfes à compléter", cards: 33 }]);
  await page.screenshot({ path: "e2e-captures/campagne-editeur-incomplet.png" });
  await page.getByTestId("quitter-editeur").click();

  // Les dernières cartes obtenues : le deck devient jouable sans rien refaire.
  await app.evaluate(({ ipcMain }, collection) => {
    ipcMain.removeHandler("central:campagne");
    ipcMain.handle("central:campagne", (_e, _c, appel: { type: string }) => ({ ok: true, value: appel.type === "collection" ? collection : null }));
  }, [...COLLECTION, { nom: "Sol Ring", edition: "cmm", numero: "1", depuis: 3 }, { nom: "Cultivate", edition: "cmm", numero: "2", depuis: 4 }]);
  await page.getByTestId("campagne-boutique").click();
  await page.getByTestId("campagne-decks").click();
  await page.getByTestId("vue-liste").click();
  await expect(ligne).toHaveAttribute("data-jouable", "oui");
  await expect(page.getByTestId("deck-manquantes")).toHaveCount(0);
  await page.getByTestId("vue-vignettes").click();
  await page.getByTestId("jouer-deck").click();
  await expect(page.getByTestId("panneau-jouer")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("magic-trims.selectedCampaignDeck"))).not.toBeNull();
});
