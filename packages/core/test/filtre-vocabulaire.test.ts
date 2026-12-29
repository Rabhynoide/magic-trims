import { describe, expect, it } from "vitest";
import { parseGraveyardTarget } from "../src/effects-types.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { cardSupport } from "../src/effects.js";
import { type PermanentFacts, permanentMatches } from "../src/effects-match.js";
import { parseTriggerCondition } from "../src/triggers.js";
import { fakeCard } from "./helpers.js";

const facts = (extra: Partial<PermanentFacts>): PermanentFacts => ({ typeLine: "Creature — Elf", controllerId: "p1", tapped: false, attacking: false, blocking: false, colors: ["G"], ...extra });
const match = (text: string, f: Partial<PermanentFacts>) => permanentMatches(facts(f), parsePermanentFilter(text)!, "p1");

describe("vocabulaire du filtre de permanents", () => {
  it("lit nontoken avec un contrôleur (Bhaal : « another nontoken creature you control »)", () => {
    expect(parsePermanentFilter("nontoken creature you control")).toMatchObject({ types: ["creature"], controller: "you", nontoken: true });
    expect(match("nontoken creature you control", { isToken: true })).toBe(false);
    expect(match("nontoken creature you control", { isToken: false })).toBe(true);
  });

  it("lit multicolored, monocolored et colorless sur les couleurs du permanent (700.6)", () => {
    expect(match("multicolored permanent", { colors: ["G", "W"] })).toBe(true);
    expect(match("multicolored permanent", { colors: ["G"] })).toBe(false);
    expect(match("monocolored creature", { colors: ["G"] })).toBe(true);
    expect(match("monocolored creature", { colors: [] })).toBe(false);
    expect(match("colorless creature", { colors: [] })).toBe(true);
    expect(match("colorless creature", { colors: ["R"] })).toBe(false);
  });

  it("lit historic : artefact, légendaire ou Saga (700.6)", () => {
    expect(match("historic permanent", { typeLine: "Artifact — Equipment" })).toBe(true);
    expect(match("historic permanent", { typeLine: "Legendary Creature — Elf" })).toBe(true);
    expect(match("historic permanent", { typeLine: "Enchantment — Saga" })).toBe(true);
    expect(match("historic permanent", { typeLine: "Creature — Elf" })).toBe(false);
  });

  it("lit basic land", () => {
    expect(parsePermanentFilter("basic land you control")).toMatchObject({ types: ["land"], controller: "you", basic: true });
    expect(match("basic land", { typeLine: "Basic Land — Forest" })).toBe(true);
    expect(match("basic land", { typeLine: "Land" })).toBe(false);
  });

  it("lit les mots-clés défenseur, ombre…, et les listes « with X or Y » / « with X and Y »", () => {
    expect(parsePermanentFilter("creature with defender")).toMatchObject({ withKeyword: "defender" });
    expect(parsePermanentFilter("creature with shadow")).toMatchObject({ withKeyword: "shadow" });
    expect(parsePermanentFilter("creatures you control with flying or reach")).toMatchObject({ controller: "you", withAnyKeyword: ["flying", "reach"] });
    expect(parsePermanentFilter("creature with flying and haste")).toMatchObject({ withAllKeywords: ["flying", "haste"] });
  });

  it("lit un type de créature suivi de « with … » et un jeton en fin de phrase", () => {
    expect(parsePermanentFilter("Elf with flying")).toMatchObject({ subtype: "Elf", withKeyword: "flying" });
    expect(parsePermanentFilter("creature token you control")).toMatchObject({ types: ["creature"], controller: "you", token: true });
  });

  it("ne prend pas un jeton Sang ou Trésor pour une créature", () => {
    expect(parsePermanentFilter("Blood token")).toBeNull();
    // Un jeton d'un sous-type d'artefact : lu comme un artefact, jamais comme une créature.
    expect(parsePermanentFilter("Treasure tokens you control")).toMatchObject({ types: ["artifact"], subtype: "Treasure", token: true });
  });

  it("ne change pas les lectures existantes", () => {
    expect(parsePermanentFilter("nontoken Elf")).toMatchObject({ subtype: "Elf", nontoken: true });
    expect(parsePermanentFilter("creature with flying")).toEqual({ types: ["creature"], notTypes: [], withKeyword: "flying" });
  });
});

describe("vocabulaire des sorts lancés et du cimetière", () => {
  it("lit nonlegendary et la valeur de mana « or less » dans « you cast … »", () => {
    expect(parseTriggerCondition("you cast a nonlegendary creature spell")).toMatchObject({ on: "cast", notLegendary: true, types: ["creature"] });
    expect(parseTriggerCondition("you cast a creature spell with mana value 3 or less")).toMatchObject({ on: "cast", maxManaValue: 3 });
    expect(parseTriggerCondition("you cast a monocolored spell")).toMatchObject({ on: "cast", monocolored: true });
  });

  it("lit les cibles du cimetière : nonlegendary, multicolored, force", () => {
    expect(parseGraveyardTarget("target nonlegendary creature card from your graveyard")).toMatchObject({ types: ["creature"], notLegendary: true, whose: "you" });
    expect(parseGraveyardTarget("target multicolored card from your graveyard")).toMatchObject({ multicolored: true });
    expect(parseGraveyardTarget("target creature card with power 4 or greater from your graveyard")).toMatchObject({ types: ["creature"], minPower: 4 });
    // Les formes d'avant restent lues pareil.
    expect(parseGraveyardTarget("target legendary creature card in your graveyard")).toMatchObject({ legendary: true, whose: "you" });
    expect(parseGraveyardTarget("target creature card with mana value 3 or less from a graveyard")).toMatchObject({ maxManaValue: 3, whose: "any" });
  });
});

describe("cartes devenues gérées (texte Oracle exact)", () => {
  const level = (name: string, typeLine: string, oracleText: string) => cardSupport(fakeCard(name, { typeLine, oracleText })).level;
  it("Ravnica at War, Clear a Path, Perimeter Captain", () => {
    expect(level("Ravnica at War", "Sorcery", "Exile all multicolored permanents.")).toBe("full");
    expect(level("Clear a Path", "Sorcery", "Destroy target creature with defender.")).toBe("full");
    expect(level("Perimeter Captain", "Creature — Human Soldier", "Defender\nWhenever a creature you control with defender blocks, you may gain 2 life.")).toBe("full");
  });
});
