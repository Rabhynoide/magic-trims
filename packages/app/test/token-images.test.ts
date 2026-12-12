import { describe, expect, it } from "vitest";
import type { CardData } from "@magic-trims/core";
import { officialToken, tokenImages } from "../src/renderer/src/token-images";

const jeton = (over: Partial<CardData>): CardData => ({
  id: "token:x", oracleId: "token:x", name: "Soldier", manaCost: "", manaValue: 0, typeLine: "Token Creature — Soldier", oracleText: "",
  colors: ["W"], colorIdentity: ["W"], keywords: [], power: "1", toughness: "1", commanderLegality: "legal", set: "tok", collectorNumber: "0", ...over,
});

describe("vrais visuels des jetons", () => {
  it("retrouve le jeton officiel d'après ses caractéristiques", () => {
    const t = officialToken(jeton({}));
    expect(t?.n).toBe("Soldier");
    expect(t?.c).toBe("W");
    expect(tokenImages(jeton({ id: "token:y" }))?.small).toMatch(/^https:\/\/cards\.scryfall\.io\/small\/front\//);
  });
  it("distingue les mots-clés, les couleurs et la force", () => {
    expect(officialToken(jeton({ id: "a", colors: ["R"] }))?.c).toBe("R");
    expect(officialToken(jeton({ id: "b", power: "1", toughness: "2", keywords: ["Defender"], oracleText: "Defender" }))?.k).toEqual(["Defender"]);
    expect(officialToken(jeton({ id: "c", power: "9", toughness: "9" }))).toBeUndefined();
    expect(officialToken(jeton({ id: "d", keywords: ["flying"], oracleText: "flying" }))).toBeUndefined();
  });
  it("trouve les jetons d'artefact nommés (Treasure)", () => {
    const treasure = jeton({ id: "token:Treasure", name: "Treasure", typeLine: "Token Artifact — Treasure", colors: [], colorIdentity: [], power: undefined, toughness: undefined, oracleText: "{T}, Sacrifice this artifact: Add one mana of any color." });
    expect(officialToken(treasure)?.n).toBe("Treasure");
  });
  it("laisse les cartes ordinaires et les jetons inconnus sans visuel", () => {
    expect(officialToken(jeton({ id: "e", set: "m21", typeLine: "Creature — Soldier" }))).toBeUndefined();
    expect(tokenImages(jeton({ id: "f", name: "Beast", typeLine: "Token Creature — Beast", colors: ["R", "W"] }))).toBeNull();
  });
});
