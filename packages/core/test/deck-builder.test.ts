import { describe, expect, it } from "vitest";
import {
  addCard,
  allCategories,
  builderText,
  changePrinting,
  deckCount,
  EMPTY_BUILDER,
  entryKey,
  entryProblems,
  groupEntries,
  moveCategory,
  moveEntry,
  openBuilder,
  renameCategory,
  setQuantity,
  toggleCategory,
  toResolvedDeck,
  withMaybe,
  zoneCount,
  type BuilderDeck,
} from "../src/deck/builder.js";
import { buildCardQuery, isRawQuery, NO_SEARCH } from "../src/deck/card-search.js";
import { parseDeckList } from "../src/deck/parse.js";
import { cardRoles } from "../src/deck/roles.js";
import { ScryfallClient } from "../src/deck/scryfall.js";
import { basicsProposed, basicsToFill, deckCombos, deckThemes, drawChance, splitBasics } from "../src/deck/suggestions.js";
import type { CardData } from "../src/types.js";
import { fakeCard } from "./helpers.js";

const carte = (name: string, over: Partial<CardData> = {}) => fakeCard(name, { id: `id-${name}`, oracleId: `o-${name}`, set: "c21", collectorNumber: "1", ...over });
const sol = carte("Sol Ring", { typeLine: "Artifact", oracleText: "{T}: Add {C}{C}.", manaValue: 1 });
const foret = carte("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });
const elfe = carte("Marwyn, the Nurturer", { typeLine: "Legendary Creature — Elf Druid", colorIdentity: ["G"], colors: ["G"], manaValue: 3 });
const tymna = carte("Tymna the Weaver", { typeLine: "Legendary Creature — Human Cleric", oracleText: "Partner (You can have two commanders if both have partner.)", colorIdentity: ["W", "B"] });
const thrasios = carte("Thrasios, Triton Hero", { typeLine: "Legendary Creature — Merfolk Wizard", oracleText: "Partner (You can have two commanders if both have partner.)", colorIdentity: ["G", "U"] });
const noms = (d: BuilderDeck, zone: string) => d.entries.filter((e) => e.zone === zone).map((e) => `${e.quantity} ${e.card.name}`);
const cle = (d: BuilderDeck, name: string) => entryKey(d.entries.find((e) => e.card.name === name)!);

describe("éditeur de deck", () => {
  it("ajoute, augmente et retire des cartes sans modifier l'ancien deck", () => {
    const un = addCard(EMPTY_BUILDER, foret);
    const deux = addCard(un, { ...foret, id: "autre-edition" }, "main", 3);
    expect(noms(deux, "main")).toEqual(["4 Forest"]);
    expect(noms(un, "main")).toEqual(["1 Forest"]);
    expect(noms(setQuantity(deux, cle(deux, "Forest"), 0), "main")).toEqual([]);
    expect(setQuantity(deux, cle(deux, "Forest"), 500).entries[0]!.quantity).toBe(100);
  });

  it("un commandant remplace le précédent, sauf s'ils ont « Partenaire »", () => {
    let d = addCard(addCard(EMPTY_BUILDER, elfe, "commander"), tymna, "commander");
    expect(noms(d, "commander")).toEqual(["1 Tymna the Weaver"]);
    expect(noms(d, "main")).toEqual(["1 Marwyn, the Nurturer"]);
    d = addCard(d, thrasios, "commander");
    expect(noms(d, "commander")).toEqual(["1 Tymna the Weaver", "1 Thrasios, Triton Hero"]);
    // Depuis le deck : la carte change de place, elle n'est pas en double.
    d = moveEntry(d, cle(d, "Marwyn, the Nurturer"), "commander");
    expect(noms(d, "commander")).toEqual(["1 Marwyn, the Nurturer"]);
    expect(deckCount(d)).toBe(3);
  });

  it("la réserve ne compte pas dans le deck", () => {
    const d = moveEntry(addCard(addCard(EMPTY_BUILDER, sol), foret, "main", 2), "main:id-Sol Ring", "maybe");
    expect([deckCount(d), zoneCount(d, "maybe")]).toEqual([2, 1]);
    expect(toResolvedDeck(d).cards.map((c) => c.card.name)).toEqual(["Forest"]);
  });

  it("catégories : pose, déplacement, renommage, suppression", () => {
    let d = toggleCategory(addCard(addCard(EMPTY_BUILDER, sol), foret), "main:id-Sol Ring", "Ramp, [pierres]");
    expect(allCategories(d)).toEqual(["Ramp pierres"]);
    d = moveCategory(d, "main:id-Sol Ring", "Ramp pierres", "Mana");
    expect(allCategories(renameCategory(d, "Mana", "Ramp"))).toEqual(["Ramp"]);
    expect(allCategories(renameCategory(d, "Mana", ""))).toEqual([]);
    expect(groupEntries(d.entries, "category", "name").map((g) => [g.label, g.count])).toEqual([["Mana", 1], ["Sans catégorie", 1]]);
  });

  it("la liste texte garde commandant, catégories, réserve et notes, et se relit", () => {
    let d = addCard(addCard(addCard(EMPTY_BUILDER, elfe, "commander"), sol, "main", 1, ["Ramp", "Pierres"]), foret, "main", 30);
    d = { ...addCard(d, carte("Fire // Ice", { set: "apc", collectorNumber: "128" }), "maybe"), name: "Elfes", notes: "Deck : elfes\n\nCommander en premier:" };
    const text = builderText(d);
    expect(text).toContain("1 Sol Ring (C21) 1 [Ramp,Pierres]");
    const lu = parseDeckList(text);
    expect(lu.errors).toEqual([]);
    expect(lu.commanders.map((e) => e.name)).toEqual(["Marwyn, the Nurturer"]);
    expect(lu.other.map((e) => e.name)).toEqual(["Fire // Ice"]);
    const ouvert = openBuilder("Elfes", toResolvedDeck(d), text);
    expect(withMaybe(ouvert.deck, ouvert.maybe, [d.entries.at(-1)!.card])).toEqual(d);
    // Hors ligne : la carte de la réserve n'est pas perdue.
    expect(builderText(withMaybe(ouvert.deck, ouvert.maybe, [null]))).toBe(text);
    expect(builderText(d, "simple")).not.toMatch(/C21|Ramp|note/);
    expect(builderText(d, "edition")).not.toMatch(/Ramp|note/);
  });

  it("lit les catégories d'Archidekt sans « Commander » ni « Maybeboard »", () => {
    const lu = parseDeckList("1x Marwyn, the Nurturer (dom) 172 [Commander{top}]\n1x Sol Ring (c21) 263 [Ramp,Artifact]\n1x Forest (c21) 1 [Maybeboard{noDeck}{noPrice},Land]");
    expect(lu.commanders[0]!.categories).toBeUndefined();
    expect(lu.mainboard[0]!.categories).toEqual(["Ramp", "Artifact"]);
    expect(lu.other[0]!.categories).toEqual(["Land"]);
  });

  it("change l'édition et fusionne les lignes identiques", () => {
    let d: BuilderDeck = { ...EMPTY_BUILDER, entries: [foret, { ...foret, id: "f2" }].map((card) => ({ card, quantity: 5, zone: "main" as const, categories: [] })) };
    d = changePrinting(d, "main:id-Forest", { ...foret, id: "f2" });
    expect(d.entries.map((e) => [e.card.id, e.quantity])).toEqual([["f2", 10]]);
    expect(changePrinting(d, "main:f2", sol)).toBe(d);
  });

  it("signale les problèmes sur la carte concernée", () => {
    let d = addCard(addCard(EMPTY_BUILDER, elfe, "commander"), sol, "main", 2);
    d = addCard(addCard(d, foret, "main", 30), carte("Counterspell", { colorIdentity: ["U"] }));
    d = addCard(d, carte("Black Lotus", { commanderLegality: "banned" }));
    const p = entryProblems(addCard(d, carte("Ancestral Recall", { colorIdentity: ["U"] }), "maybe"));
    expect([...p].map(([k, v]) => [k.split("-")[1], v])).toEqual([
      ["Sol Ring", ["Trop d'exemplaires"]],
      ["Counterspell", ["Hors de l'identité couleur du commandant"]],
      ["Black Lotus", ["Bannie en Commander"]],
    ]);
  });
});

describe("rôles des cartes", () => {
  it.each([
    ["Artifact", "{T}: Add {C}{C}.", ["ramp"]],
    ["Basic Land — Forest", "({T}: Add {G}.)", ["land"]],
    ["Sorcery", "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.", ["ramp"]],
    ["Sorcery", "Search your library for a card, put that card into your hand, then shuffle.", ["tutor"]],
    ["Instant", "Exile target creature. Its controller gains life equal to its power.", ["removal"]],
    ["Instant", "Exile target creature you control, then return that card to the battlefield under its owner's control.", []],
    ["Sorcery", "Destroy all creatures. They can't be regenerated.", ["wipe"]],
    ["Instant", "Counter target spell.", ["counter"]],
    ["Sorcery", "Draw two cards.", ["draw"]],
    ["Creature — Elf Shaman", "When this creature enters, you may return target card from your graveyard to your hand.", ["recursion"]],
    ["Enchantment", "Creatures you control get +1/+1.", ["anthem"]],
    ["Artifact", "Sacrifice a creature: Add {C}{C}.", ["ramp", "sacrifice"]],
  ])("%s : %s", (typeLine, oracleText, roles) => {
    expect(cardRoles({ typeLine, oracleText })).toEqual(roles);
  });
});

describe("recherche de cartes", () => {
  it("traduit les filtres en requête Scryfall", () => {
    expect(buildCardQuery(NO_SEARCH)).toBe("");
    expect(buildCardQuery({ ...NO_SEARCH, text: "sol ring", identity: [] })).toBe('name:"sol" name:"ring" id<=c legal:commander');
    expect(buildCardQuery({ ...NO_SEARCH, types: ["Creature", "Instant"], colors: ["G", "W"], mvMax: 3, role: "draw", identity: ["G", "W"] })).toBe(
      "(t:Creature or t:Instant) c=gw mv<=3 otag:draw id<=gw legal:commander",
    );
    expect(buildCardQuery({ ...NO_SEARCH, text: "t:elf mv<3" })).toBe("(t:elf mv<3) legal:commander");
    // Un nom avec guillemets, parenthèses ou ponctuation seule ne casse pas la requête.
    expect(buildCardQuery({ ...NO_SEARCH, text: 'Fire // Ice "(' })).toBe('name:"Fire" name:"Ice" legal:commander');
    expect(isRawQuery("Circle of Protection: Red")).toBe(false);
  });

  const reponse = (cards: [string, string][], extra = {}) =>
    new Response(JSON.stringify({ data: cards.map(([name, oracle_id]) => ({ id: `id-${name}`, oracle_id, name, set: "c21", collector_number: "1" })), total_cards: cards.length, has_more: false, ...extra }));

  it("ajoute en tête les cartes trouvées par leur nom français, en données anglaises", async () => {
    const urls: string[] = [];
    const client = new ScryfallClient({
      delayMs: 0,
      fetch: async (url) => {
        urls.push(decodeURIComponent(url));
        if (url.includes("/cards/collection")) return reponse([["Sol Ring", "o-sol"]]);
        return url.includes("lang") ? reponse([["Sol Ring", "o-sol"], ["Déjà là", "o-1"]]) : reponse([["Carte 1", "o-1"]], { has_more: true, total_cards: 200 });
      },
    });
    const r = await client.searchPage({ query: 'name:"anneau"', order: "edhrec", page: 1, lang: "fr" });
    expect(r.cards.map((c) => c.name)).toEqual(["Sol Ring", "Carte 1"]);
    expect([r.total, r.more]).toEqual([201, true]);
    await client.searchPage({ query: 'name:"anneau"', order: "edhrec", page: 2, lang: "fr" });
    expect(urls).toHaveLength(4);
  });

  it("aucun résultat ou requête incomprise : page vide", async () => {
    for (const status of [404, 400]) {
      const client = new ScryfallClient({ delayMs: 0, fetch: async () => new Response("{}", { status }) });
      expect(await client.searchPage({ query: "x", order: "name", page: 1 })).toEqual({ cards: [], total: 0, more: false });
    }
  });

  it("une recherche passe avant les traductions en attente", async () => {
    const ordre: string[] = [];
    const client = new ScryfallClient({
      delayMs: 0,
      fetch: async (url) => {
        ordre.push(url.includes("multilingual") ? "traduction" : "recherche");
        return new Response("{}", { status: 404 });
      },
    });
    const carteId = (i: number) => ({ id: `${i}`, oracleId: `o${i}`, set: "c21", collectorNumber: `${i}` });
    const traductions = client.localize([carteId(1)], "fr");
    const autres = client.localize([carteId(2)], "fr");
    await client.searchPage({ query: "x", order: "name", page: 1 });
    await Promise.all([traductions, autres]);
    expect(ordre.slice(0, 2)).toEqual(["traduction", "recherche"]);
  });
});

describe("aides de l'éditeur de deck", () => {
  it("propose les thèmes du commandant et ses types de créature", () => {
    const chef = carte("Chatterfang, Squirrel General", {
      typeLine: "Legendary Creature — Squirrel Warrior",
      oracleText: "Forestwalk\nIf one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.\n{B}, Sacrifice X Squirrels: Target creature gets +X/-X until end of turn.",
    });
    expect(deckThemes(addCard(EMPTY_BUILDER, chef, "commander")).map((t) => t.id)).toEqual(["tokens", "sacrifice", "type-Squirrel"]);
    expect(deckThemes(EMPTY_BUILDER)).toEqual([]);
  });

  it("trouve les combos complets et ceux à une carte près", () => {
    const combos = deckCombos([{ name: "Exquisite Blood" }, { name: "Sanguine Bond" }]);
    expect(combos[0]).toMatchObject({ missing: null });
    expect([...combos[0]!.cards].sort()).toEqual(["Exquisite Blood", "Sanguine Bond"]);
    expect(deckCombos([{ name: "Exquisite Blood" }]).some((c) => c.missing === "Sanguine Bond")).toBe(true);
    expect(deckCombos([])).toEqual([]);
  });

  it("répartit les terrains de base selon les symboles, au moins un par couleur", () => {
    const chef = carte("Chef", { typeLine: "Legendary Creature — Elf", colorIdentity: ["G", "B"], manaCost: "{B}{G}" });
    let d = addCard(EMPTY_BUILDER, chef, "commander");
    for (let i = 0; i < 9; i++) d = addCard(d, carte(`Vert ${i}`, { manaCost: "{G}{G}" }));
    const r = splitBasics(d, 30);
    expect(r).toMatchObject({ W: 0, U: 0, R: 0, C: 0 });
    expect([r.B + r.G, r.G > r.B, r.B >= 1]).toEqual([30, true, true]);
    expect(splitBasics(d, 2)).toMatchObject({ B: 1, G: 1 });
    expect(basicsToFill(addCard(d, foret, "main", 12))).toBe(90);
    // Un deck en cours : 37 terrains en tout, ceux qui ne sont pas de base déduits.
    expect(basicsProposed(addCard(d, carte("Command Tower", { typeLine: "Land" })))).toBe(36);
    expect(splitBasics(addCard(EMPTY_BUILDER, carte("Kozilek", { typeLine: "Legendary Creature — Eldrazi" }), "commander"), 5)).toMatchObject({ C: 5 });
  });

  it("calcule les chances de pioche", () => {
    expect(drawChance(99, 0, 7, 1)).toBe(0);
    expect(drawChance(99, 99, 7, 7)).toBeCloseTo(1);
    // 1 exemplaire dans 99 cartes, 7 vues : 7/99.
    expect(drawChance(99, 1, 7, 1)).toBeCloseTo(7 / 99);
    // Au moins un terrain sur 37 dans une main de 7 : 1 - C(62,7)/C(99,7).
    expect(drawChance(99, 37, 7, 1)).toBeCloseTo(0.9665, 2);
  });
});
