import { describe, expect, it } from "vitest";
import { NO_SEARCH, type CardData } from "@magic-trims/core";
import { fakeCard } from "../../core/test/helpers.js";
import { chercherCollection, rechercheLocalePossible } from "../src/renderer/src/components/builder/recherche-collection";

const CARTES: CardData[] = [
  fakeCard("Éowyn, Lady of Rohan", { typeLine: "Legendary Creature — Human Noble", oracleText: "Vigilance", power: "2", toughness: "4", colors: ["W"], colorIdentity: ["W"], manaValue: 3 }),
  fakeCard("Sol Ring", { typeLine: "Artifact", oracleText: "{T}: Add {C}{C}.", colors: [], colorIdentity: [], manaValue: 1 }),
  fakeCard("Counterspell", { typeLine: "Instant", oracleText: "Counter target spell.", colors: ["U"], colorIdentity: ["U"], manaValue: 2 }),
  fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", colors: [], colorIdentity: ["G"], manaValue: 0 }),
  fakeCard("Black Lotus", { typeLine: "Artifact", oracleText: "", colors: [], colorIdentity: [], manaValue: 0, commanderLegality: "banned" }),
];
const noms = (f: Partial<typeof NO_SEARCH>, ordre: "name" | "cmc" = "name", nom = (c: CardData) => c.name) => chercherCollection(CARTES, { ...NO_SEARCH, ...f }, ordre, nom).map((c) => c.name);

describe("recherche dans la collection (éditeur de deck de Campagne)", () => {
  it("sans critère : toutes les cartes jouables dans l'identité, sans les terrains de base ni les bannies", () => {
    expect(noms({ identity: ["U"] })).toEqual(["Counterspell", "Sol Ring"]);
    expect(noms({ identity: ["G"] })).toEqual(["Sol Ring"]);
  });
  it("nom sans accents, anglais ou traduit", () => {
    expect(noms({ text: "eowyn" })).toEqual(["Éowyn, Lady of Rohan"]);
    const francais = (c: CardData) => (c.name === "Sol Ring" ? "Anneau solaire" : c.name);
    expect(noms({ text: "solaire anneau" }, "name", francais)).toEqual(["Sol Ring"]);
    expect(noms({ text: "forest" })).toEqual(["Forest"]);
  });
  it("types, couleurs exactes, valeur de mana, rôle, commandant, texte", () => {
    expect(noms({ types: ["Instant", "Artifact"] }, "cmc")).toEqual(["Sol Ring", "Counterspell"]);
    expect(noms({ colors: ["C"], types: ["Artifact"] })).toEqual(["Sol Ring"]);
    expect(noms({ colors: ["U"] })).toEqual(["Counterspell"]);
    expect(noms({ mvMin: 2, mvMax: 2 })).toEqual(["Counterspell"]);
    expect(noms({ role: "counter" })).toEqual(["Counterspell"]);
    expect(noms({ commander: true })).toEqual(["Éowyn, Lady of Rohan"]);
    expect(noms({ oracle: "target spell" })).toEqual(["Counterspell"]);
  });
  it("syntaxe Scryfall, rareté, popularité et date passent par Scryfall", () => {
    expect(rechercheLocalePossible(NO_SEARCH, "name")).toBe(true);
    expect(rechercheLocalePossible(NO_SEARCH, "edhrec")).toBe(false);
    expect(rechercheLocalePossible({ ...NO_SEARCH, text: "t:elf" }, "name")).toBe(false);
    expect(rechercheLocalePossible({ ...NO_SEARCH, rarity: "rare" }, "name")).toBe(false);
  });
});
