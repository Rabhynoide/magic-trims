import { describe, expect, it } from "vitest";
import type { CardData } from "../src/index.js";
import { donneesImageJeton, officialToken, tokenArtImages } from "../../app/src/renderer/src/token-images.js";

/** Données d'un jeton tel que le moteur le décrit. */
const jeton = (name: string, typeLine: string, colors: string[], power: string, toughness: string, keywords: string[] = [], oracleText = keywords.join(", ")): CardData => ({
  id: `test:${name}:${typeLine}:${colors.join("")}:${power}/${toughness}:${oracleText}`,
  oracleId: "test",
  name,
  manaCost: "",
  manaValue: 0,
  typeLine,
  oracleText,
  colors,
  colorIdentity: colors,
  keywords,
  power,
  toughness,
  commanderLegality: "legal",
  set: "tok",
  collectorNumber: "0",
});

describe("images des jetons", () => {
  it.each(["Zombie", "Goblin", "Orc", "Sliver"])("l'Armée devenue %s prend le jeton « %s Army »", (type) => {
    const armee = jeton("Army", "Token Creature — Army", ["B"], "0", "0");
    const data = donneesImageJeton(armee, `Token Creature — Army ${type}`);
    expect(officialToken(data)?.n).toBe(`${type} Army`);
  });

  it("jeton à deux couleurs, dans un ordre ou l'autre", () => {
    expect(officialToken(jeton("Inkling", "Token Creature — Inkling", ["W", "B"], "2", "1", ["Flying"]))).toBeDefined();
  });

  it("mot-clé à valeur ou de traversée des terrains", () => {
    expect(officialToken(jeton("Squid", "Token Creature — Squid", ["U"], "1", "1", ["Islandwalk"]))).toBeDefined();
    expect(officialToken(jeton("Human", "Token Creature — Human", ["W"], "1", "1", ["Ward {2}"]))).toBeDefined();
  });

  it("jeton de taille variable (« */* » sur la carte officielle)", () => {
    expect(officialToken(jeton("Shark", "Token Creature — Shark", ["U"], "0", "0", ["Flying"]))?.p).toBe("*");
  });

  it("sans jeton exact, seule l'illustration d'un jeton du même nom est reprise", () => {
    const vehicule = jeton("Vehicle", "Token Artifact — Vehicle", [], "3", "3", ["Flying", "Crew 2"], "Flying\nCrew 2");
    expect(officialToken(vehicule)).toBeUndefined();
    expect(tokenArtImages(vehicule)).not.toBeNull();
  });
});
