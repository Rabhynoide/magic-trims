import { describe, expect, it } from "vitest";
import { analyserImport, cartesAbsentes, clesPossedees, estPossedee, estTerrainDeBase } from "../src/progression/index.js";
import { fakeCard } from "./helpers.js";

const collection = [
  { nom: "Llanowar Elves", edition: "dom", numero: "168", depuis: 1 },
  { nom: "Llanowar Elves", edition: "m19", numero: "314", depuis: 2 },
  { nom: "Fire // Ice", edition: "mh2", numero: "290", depuis: 3 },
];
const possedees = clesPossedees(collection);
const ligne = (nom: string, quantity = 1) => ({ card: fakeCard(nom), quantity });

describe("decks de Campagne : cartes possédées", () => {
  it("une carte possédée dans n'importe quelle édition compte, face avant seulement", () => {
    expect(possedees.size).toBe(2);
    expect(estPossedee("llanowar elves", possedees)).toBe(true);
    expect(estPossedee("Fire // Ice", possedees)).toBe(true);
    expect(estPossedee("Fire", possedees)).toBe(true);
    expect(estPossedee("Ice", possedees)).toBe(false);
  });

  it("les terrains de base sont gratuits, pas les terrains spéciaux", () => {
    expect(estTerrainDeBase("Snow-Covered Forest")).toBe(true);
    expect(estPossedee("Forest", possedees)).toBe(true);
    expect(estPossedee("Wastes", possedees)).toBe(true);
    expect(estPossedee("Command Tower", possedees)).toBe(false);
  });

  it("liste les cartes absentes une seule fois, commandants compris", () => {
    const deck = { commanders: [fakeCard("Marwyn, the Nurturer")], cards: [ligne("Llanowar Elves"), ligne("Forest", 30), ligne("Elvish Mystic"), ligne("Elvish Mystic")] };
    expect(cartesAbsentes(deck, possedees)).toEqual(["Marwyn, the Nurturer", "Elvish Mystic"]);
    expect(cartesAbsentes({ commanders: [], cards: [ligne("Forest")] }, possedees)).toEqual([]);
  });
});

describe("import d'une liste : où trouver les cartes manquantes", () => {
  const ou = (editions: string[], precons: string[] = []) => ({
    editions: editions.map((e) => ({ code: e, nom: `Édition ${e}`, date: e === "new" ? "2024-01-01" : "2020-01-01", rarete: "c" as const })),
    precons: precons.map((p) => ({ id: p, nom: `Précon ${p}`, edition: p })),
    exclusiveDe: [],
  });
  const recherche = {
    ouTrouver: (nom: string) => (nom === "Sol Ring" ? ou(["old", "new"], ["c21"]) : nom === "Cultivate" ? ou(["old"]) : nom === "Arcane Signet" ? ou(["new"], ["c21"]) : ou([])),
  };
  const deck = {
    commanders: [fakeCard("Marwyn, the Nurturer")],
    cards: [ligne("Llanowar Elves"), ligne("Forest", 30), ligne("Sol Ring"), ligne("Cultivate"), ligne("Arcane Signet"), ligne("Carte rarissime")],
  };

  it("sépare possédées et manquantes, terrains de base exclus", () => {
    const a = analyserImport(deck, possedees, recherche);
    expect(a.differentes).toBe(6);
    expect(a.possedees).toBe(1);
    expect(a.manquantes.map((m) => m.nom)).toEqual(["Arcane Signet", "Carte rarissime", "Cultivate", "Marwyn, the Nurturer", "Sol Ring"]);
    expect(a.introuvables).toEqual(["Marwyn, the Nurturer", "Carte rarissime"]);
  });

  it("classe les éditions par nombre de cartes manquantes, la plus récente d'abord à égalité", () => {
    const a = analyserImport(deck, possedees, recherche);
    expect(a.editions.map((e) => [e.id, e.cartes.length])).toEqual([["new", 2], ["old", 2]]);
    expect(a.precons.map((p) => [p.id, p.cartes])).toEqual([["c21", ["Sol Ring", "Arcane Signet"]]]);
  });
});
