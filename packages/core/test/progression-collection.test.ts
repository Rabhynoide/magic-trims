import { describe, expect, it } from "vitest";
import { cartesAbsentes, clesPossedees, estPossedee, estTerrainDeBase } from "../src/progression/index.js";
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
