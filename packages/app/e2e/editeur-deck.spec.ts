import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import type { CardData } from "../../core/src/types.js";
import { fakeCard, fakeDeck } from "../../core/test/helpers.js";
import { lancerAccueil, nouvellePartie, ouvrirDecks, type AppliLancee } from "./lancer-appli.js";

let appli: AppliLancee | null = null;
test.afterEach(async () => {
  await appli?.fermer();
  appli = null;
});

const CARTES: CardData[] = [
  fakeCard("Marwyn, the Nurturer", { typeLine: "Legendary Creature — Elf Druid", oracleText: "{T}: Add an amount of {G} equal to Marwyn's power.", power: "1", toughness: "1", colors: ["G"], colorIdentity: ["G"], manaCost: "{2}{G}", manaValue: 3 }),
  fakeCard("Llanowar Elves", { typeLine: "Creature — Elf Druid", oracleText: "{T}: Add {G}.", power: "1", toughness: "1", colors: ["G"], colorIdentity: ["G"], manaCost: "{G}" }),
  fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0, colorIdentity: ["G"] }),
  fakeCard("Counterspell", { typeLine: "Instant", oracleText: "Counter target spell.", colors: ["U"], colorIdentity: ["U"], manaCost: "{U}{U}", manaValue: 2 }),
  fakeCard("Rings of Brighthearth", { typeLine: "Artifact", oracleText: "Whenever you activate an ability, if it isn't a mana ability, you may pay {2}. If you do, copy that ability. You may choose new targets for the copy." }),
  fakeCard("Carte étrange", { typeLine: "Sorcery", oracleText: "Blorgle the frobnicator until it zibbles.", colors: ["G"], colorIdentity: ["G"] }),
];

/** Scryfall remplacé côté processus principal : la recherche rend les cartes ci-dessus et garde les requêtes reçues. */
async function faussesCartes(app: ElectronApplication): Promise<() => Promise<string[]>> {
  await app.evaluate(({ ipcMain }, cartes) => {
    const g = globalThis as unknown as { requetes: string[] };
    g.requetes = [];
    ipcMain.removeHandler("cards:searchPage");
    ipcMain.handle("cards:searchPage", (_e, r: { query: string }) => {
      g.requetes.push(r.query);
      const cards = r.query.includes("is:commander") ? cartes.slice(0, 1) : cartes;
      return { cards, total: cards.length, more: false };
    });
    ipcMain.removeHandler("cards:localize");
    ipcMain.handle("cards:localize", (_e, demandees: { id: string }[]) => Object.fromEntries(demandees.map((c) => [c.id, null])));
    ipcMain.removeHandler("cards:prints");
    ipcMain.handle("cards:prints", (_e, oracleId: string) => {
      const carte = cartes.find((c) => c.oracleId === oracleId)!;
      return [carte, { ...carte, id: `${carte.id}-alt`, set: "alt", collectorNumber: "42" }];
    });
    ipcMain.removeHandler("cards:resolve");
    ipcMain.handle("cards:resolve", (_e, lignes: string[]) => lignes.map((l) => cartes.find((c) => l.includes(c.name)) ?? null));
  }, CARTES);
  return () => app.evaluate(() => (globalThis as unknown as { requetes: string[] }).requetes);
}

const resultat = (page: Page, nom: string) => page.locator(`[data-testid="resultat"][data-card-name="${nom}"]`);
const carteDeck = (page: Page, nom: string) => page.locator(`[data-testid="carte-deck"][data-card-name="${nom}"]`);
const entree = (page: Page, texte: string | RegExp) => page.getByTestId("menu-entree").filter({ hasText: texte }).click();
const decksEnregistres = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("magic-trims.decks") ?? "[]"));

test("créer un deck : commandant, recherche, quantités, réserve, catégories, annuler, enregistrer", async () => {
  appli = await lancerAccueil({});
  const { page, app } = appli;
  const requetes = await faussesCartes(app);
  await ouvrirDecks(page);
  await page.getByTestId("creer-deck").click();
  // Sans commandant, la recherche propose d'abord les commandants.
  await page.getByTestId("recherche-texte").fill("marwyn");
  // Avant le clic : une fois le commandant choisi, la recherche repart d'elle-même, limitée à ses couleurs.
  await expect.poll(async () => (await requetes()).at(-1)).toBe('name:"marwyn" is:commander legal:commander');
  await resultat(page, "Marwyn, the Nurturer").click();
  await expect(carteDeck(page, "Marwyn, the Nurturer")).toHaveAttribute("data-zone", "commander");

  // Puis les autres cartes, limitées à ses couleurs ; les cartes non gérées sont masquées, et on peut les montrer.
  await page.getByTestId("recherche-texte").fill("elves");
  await expect(resultat(page, "Llanowar Elves")).toBeVisible();
  await expect.poll(async () => (await requetes()).at(-1)).toBe('name:"elves" id<=g legal:commander');
  await expect(resultat(page, "Carte étrange")).toHaveCount(0);
  await expect(page.getByTestId("recherche-etat")).toContainText("1 masquée");
  await page.getByTestId("plus-de-filtres").click();
  await page.getByTestId("recherche-gerees").uncheck();
  await page.getByTestId("plus-de-filtres").click();
  await expect(resultat(page, "Carte étrange").getByTestId("support-carte")).toHaveAttribute("data-level", "manual");

  await resultat(page, "Llanowar Elves").click();
  await resultat(page, "Forest").click();
  await resultat(page, "Forest").click();
  await resultat(page, "Counterspell").click();
  await expect(carteDeck(page, "Forest")).toHaveAttribute("data-quantity", "2");
  await expect(page.getByTestId("nombre-cartes")).toHaveText("5 / 100");
  await expect(carteDeck(page, "Counterspell").getByTestId("probleme-carte")).toBeVisible();

  // Quantité, réserve et catégories par le menu de la carte.
  await carteDeck(page, "Forest").click();
  await entree(page, "Nombre d'exemplaires");
  await page.locator(".modal input").fill("30");
  await page.locator(".modal button.primary").click();
  await expect(page.getByTestId("nombre-cartes")).toHaveText("33 / 100");
  await carteDeck(page, "Counterspell").click();
  await entree(page, "Mettre dans la réserve");
  await expect(carteDeck(page, "Counterspell")).toHaveAttribute("data-zone", "maybe");
  await expect(page.getByTestId("nombre-cartes")).toHaveText("32 / 100");
  await carteDeck(page, "Llanowar Elves").click({ button: "right" });
  await entree(page, "Nouvelle catégorie");
  await page.locator(".modal input").fill("Ramp");
  await page.locator(".modal button.primary").click();
  await page.getByTestId("grouper").selectOption("category");
  await expect(page.getByTestId("groupe-c:Ramp")).toContainText("Ramp 1");

  // Glisser une carte de la recherche dans une catégorie, puis annuler et rétablir.
  await resultat(page, "Carte étrange").dragTo(page.getByTestId("groupe-c:Ramp"));
  await expect(page.getByTestId("groupe-c:Ramp").getByTestId("carte-deck")).toHaveCount(2);
  await page.getByTestId("annuler").click();
  await expect(carteDeck(page, "Carte étrange")).toHaveCount(0);
  await page.getByTestId("retablir").click();
  await expect(carteDeck(page, "Carte étrange")).toHaveCount(1);

  // La courbe de la colonne du deck filtre la liste (les terrains n'y sont pas).
  await page.getByTestId("courbe-deck-1").click();
  await expect(carteDeck(page, "Forest")).toHaveCount(0);
  await expect(carteDeck(page, "Llanowar Elves")).toBeVisible();
  await page.getByTestId("courbe-deck-1").click();
  await expect(carteDeck(page, "Forest")).toBeVisible();

  // Affichages, statistiques et problèmes.
  await page.screenshot({ path: "e2e-captures/editeur-deck.png" });
  await page.getByTestId("onglet-editeur-deck").click();
  await page.getByTestId("vue-list").click();
  await expect(carteDeck(page, "Llanowar Elves")).toContainText("Ramp");
  await page.getByTestId("vue-stacks").click();
  await expect(carteDeck(page, "Llanowar Elves")).toBeVisible();
  await page.getByTestId("onglet-editeur-stats").click();
  await expect(page.getByTestId("stats-resume")).toContainText("33 cartes · 30 terrains");
  await expect(page.getByTestId("role-ramp")).toHaveAttribute("data-count", "2");
  await page.getByTestId("onglet-editeur-check").click();
  await expect(page.getByTestId("liste-problemes")).toContainText("33 cartes au lieu de 100");
  await expect(page.getByTestId("liste-problemes")).toContainText("Carte étrange");
  await page.getByTestId("onglet-editeur-notes").click();
  await page.getByTestId("notes-deck").fill("Plan : beaucoup d'elfes");

  await page.getByTestId("nom-deck").fill("Mes elfes");
  await page.getByTestId("enregistrer-deck").click();
  await expect(page.getByTestId("enregistrer-deck")).toBeDisabled();
  const [deck] = await decksEnregistres(page);
  expect(deck.name).toBe("Mes elfes");
  expect(deck.deck.commanders.map((c: CardData) => c.name)).toEqual(["Marwyn, the Nurturer"]);
  expect(deck.text).toContain("1 Llanowar Elves (TST) 1 [Ramp]");
  expect(deck.text).toContain("//Maybeboard\n1 Counterspell");

  // Rouvert : réserve, catégories et notes sont là.
  await page.getByTestId("quitter-editeur").click();
  await page.getByRole("row", { name: /Mes elfes/ }).getByRole("button", { name: "Modifier" }).click();
  await expect(carteDeck(page, "Counterspell")).toHaveAttribute("data-zone", "maybe");
  await expect(page.getByTestId("groupe-c:Ramp")).toBeVisible();
  await page.getByTestId("onglet-editeur-notes").click();
  await expect(page.getByTestId("notes-deck")).toHaveValue("Plan : beaucoup d'elfes");
});

test("modifier un deck : quitter sans enregistrer demande confirmation, export en texte", async () => {
  appli = await lancerAccueil({ "magic-trims.decks": [{ id: "d1", name: "Deck libre", text: "", deck: fakeDeck("Libre"), importedAt: 0 }] });
  const { page, app } = appli;
  await faussesCartes(app);
  const modifier = () => page.getByRole("row", { name: /Deck libre/ }).getByRole("button", { name: "Modifier" }).click();
  await ouvrirDecks(page);
  await modifier();
  await expect(page.getByTestId("nombre-cartes")).toHaveText("100 / 100");
  await expect(page.getByTestId("enregistrer-deck")).toBeDisabled();
  await page.getByTestId("filtre-deck").fill("card 42");
  await expect(page.locator('[data-testid="carte-deck"][data-zone="main"]')).toHaveCount(1);
  await carteDeck(page, "Libre Card 42").hover();
  await carteDeck(page, "Libre Card 42").getByTestId("moins").click();
  await expect(page.getByTestId("nombre-cartes")).toHaveText("99 / 100");
  await page.getByTestId("exporter-deck").click();
  await page.getByTestId("format-export").selectOption("simple");
  await expect(page.getByTestId("texte-export")).toHaveValue(/^\/\/Commander\n1 Libre Commander\n\n\/\/Main\n1 Libre Card 0\n/);
  await page.keyboard.press("Escape");
  await page.getByTestId("quitter-editeur").click();
  await page.getByTestId("quitter-abandonner").click();
  expect((await decksEnregistres(page))[0].deck.cards).toHaveLength(99);
  await expect(page.getByTestId("brouillon-deck")).toHaveCount(0);

  // Appli fermée en pleine édition : les modifications sont proposées au retour.
  await modifier();
  await page.getByTestId("nom-deck").fill("Deck renommé");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("magic-trims.builderDraft"))).toContain("Deck renommé");
  await page.reload();
  await ouvrirDecks(page);
  await expect(page.getByTestId("brouillon-deck")).toContainText("Deck renommé");
});

test("aides : suggestions, combo à une carte près, terrains de base, édition, chances de pioche, copie", async () => {
  const deck = { commanders: [CARTES[0]!], cards: [{ card: CARTES[1]!, quantity: 1 }, { card: fakeCard("Basalt Monolith", { oracleText: "{T}: Add {C}{C}{C}." }), quantity: 1 }] };
  appli = await lancerAccueil({ "magic-trims.decks": [{ id: "d1", name: "Elfes", text: "", deck, importedAt: 0 }] });
  const { page, app } = appli;
  const requetes = await faussesCartes(app);
  await ouvrirDecks(page);
  await page.getByRole("row", { name: /Elfes/ }).getByRole("button", { name: "Modifier" }).click();

  await page.getByTestId("onglet-editeur-ideas").click();
  await page.getByTestId("piste-draw").click();
  await expect.poll(async () => (await requetes()).at(-1)).toBe("otag:draw id<=g legal:commander");
  await expect(page.getByTestId("recherche-role")).toHaveValue("draw");
  // La recherche demandée s'ouvre dans « Ajouter des cartes ».
  await expect(page.getByTestId("onglet-editeur-ajout")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("onglet-editeur-ideas").click();
  await page.getByTestId("combos-proches").locator('[data-card-name="Rings of Brighthearth"]').click();
  await page.getByTestId("onglet-editeur-deck").click();
  await expect(carteDeck(page, "Rings of Brighthearth")).toBeVisible();
  await page.getByTestId("onglet-editeur-ideas").click();
  await expect(page.getByTestId("combos-complets")).toContainText("Basalt Monolith");

  // 37 terrains proposés ; pour 100 cartes : 4 déjà là, donc 96 terrains de base, tous verts.
  await page.getByTestId("terrains-base").click();
  await expect(page.getByTestId("base-G")).toHaveValue("37");
  await expect(page.getByTestId("base-U")).toHaveCount(0);
  await page.getByTestId("repartir-bases").click();
  await expect(page.getByTestId("base-G")).toHaveValue("96");
  await page.getByTestId("appliquer-bases").click();
  await expect(page.getByTestId("nombre-cartes")).toHaveText("100 / 100");
  await page.getByTestId("terrains-base").click();
  await page.getByTestId("base-G").fill("40");
  await page.getByTestId("appliquer-bases").click();
  await expect(page.getByTestId("nombre-cartes")).toHaveText("44 / 100");

  await page.getByTestId("onglet-editeur-deck").click();
  await carteDeck(page, "Llanowar Elves").click();
  await entree(page, "Changer d'édition");
  await page.locator('[data-testid="edition"][data-set="alt"]').click();
  await page.getByTestId("onglet-editeur-stats").click();
  await page.getByTestId("chances-quoi").selectOption("role:land");
  await expect(page.getByTestId("chances").locator("tbody tr").first().locator("td").nth(1)).toHaveText("100 %");

  await page.getByTestId("exporter-deck").click();
  await expect(page.getByTestId("texte-export")).toHaveValue(/1 Llanowar Elves \(ALT\) 42/);
  await page.getByTestId("dupliquer-deck").click();
  const decks = await decksEnregistres(page);
  expect(decks.map((d: { name: string }) => d.name)).toEqual(["Elfes", "Elfes (copie)"]);
  expect(decks[0].deck.cards).toHaveLength(2);
});

test("un deck sans commandant s'enregistre mais ne se joue pas", async () => {
  appli = await lancerAccueil({ "magic-trims.decks": [{ id: "d1", name: "Ébauche", text: "", deck: { ...fakeDeck("Libre"), commanders: [] }, importedAt: 0 }] });
  const { page } = appli;
  await nouvellePartie(page);
  await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
  await expect(page.locator(".deck-table tbody tr", { hasText: "Ébauche" })).toHaveAttribute("title", /sans commandant/);
});
