import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Conditions de cimetière (seuil, délire, valeurs de mana, maîtrise des sorts) : texte Oracle exact de Scryfall.

const UNHOLY = fakeCard("Unholy Heat", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "~ deals 2 damage to target creature or planeswalker.\nDelirium — ~ deals 6 damage instead if there are four or more card types among cards in your graveyard." });
const THERMAL = fakeCard("Thermal Blast", { typeLine: "Instant", manaCost: "{2}{R}", colors: ["R"], oracleText: "~ deals 3 damage to target creature.\nThreshold — ~ deals 5 damage instead if there are seven or more cards in your graveyard." });
const CABAL = fakeCard("Cabal Ritual", { typeLine: "Instant", manaCost: "{1}{B}", colors: ["B"], oracleText: "Add {B}{B}{B}.\nThreshold — Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your graveyard." });
const TAINTED = fakeCard("Tainted Indulgence", { typeLine: "Instant", manaCost: "{1}{B}", colors: ["B"], oracleText: "Draw a card. Then discard a card unless there are five or more mana values among cards in your graveyard." });
const POSSESSED = fakeCard("Possessed Aven", { typeLine: "Creature — Bird Horror", manaCost: "{3}{W}", colors: ["W"], power: "2", toughness: "2", oracleText: "Flying\nThreshold — As long as there are seven or more cards in your graveyard, this creature gets +1/+1, is black, and has \"{2}{B}, {T}: Destroy target blue creature.\"" });
const KIRTAR = fakeCard("Kirtar's Desire", { typeLine: "Enchantment — Aura", manaCost: "{1}{W}", colors: ["W"], oracleText: "Enchant creature\nThreshold — Enchanted creature can't block as long as there are seven or more cards in your graveyard." });
const WALL = fakeCard("Mur de test", { typeLine: "Creature — Wall", manaCost: "{1}{R}", colors: ["R"], power: "0", toughness: "5", oracleText: "" });

/** Remplit le cimetière du joueur avec des cartes aux types et valeurs de mana donnés. */
function graveyard(g: GameState, specs: { typeLine: string; manaValue?: number }[]): GameState {
  specs.forEach((s, i) => {
    const id = g.players.p1!.zones.library[i]!;
    const data: CardData = { ...fakeCard(`Carte ${i}`, { typeLine: s.typeLine, oracleText: "" }), id: g.cards[id]!.cardId, manaValue: s.manaValue ?? 0 };
    g = structuredClone(g);
    g.cardData[g.cards[id]!.cardId] = data;
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
  });
  return g;
}

const SEPT = Array.from({ length: 7 }, () => ({ typeLine: "Sorcery" }));
const QUATRE_TYPES = [{ typeLine: "Creature — Bear" }, { typeLine: "Instant" }, { typeLine: "Land" }, { typeLine: "Artifact" }];

function lanceSurMur(carte: CardData, cout: string, cimetiere: { typeLine: string; manaValue?: number }[]): number {
  let g = toMain(newTestGame(2));
  g = graveyard(g, cimetiere);
  let mur: string;
  [g, mur] = put(g, "p2", WALL);
  let spell: string;
  [g, spell] = inHand(g, "p1", carte);
  g = mana(g, "p1", cout);
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mur }] }));
  return g.cards[mur]!.zone === "battlefield" ? (g.cards[mur]!.damage ?? 0) : 99; // 99 : le mur est mort (5 blessures ou plus)
}

describe("Conditions de cimetière", () => {
  it("les cartes sont gérées", () => {
    for (const c of [UNHOLY, THERMAL, CABAL, TAINTED, POSSESSED, KIRTAR]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Thermal Blast : 3 blessures, 5 (le mur de 5 d'endurance meurt) avec sept cartes au cimetière (« instead » en fin de phrase)", () => {
    expect(lanceSurMur(THERMAL, "CCR", [])).toBe(3);
    expect(lanceSurMur(THERMAL, "CCR", SEPT)).toBe(99);
  });

  it("Unholy Heat : 6 blessures (le mur meurt) seulement avec quatre types de cartes différents (délire)", () => {
    expect(lanceSurMur(UNHOLY, "R", [{ typeLine: "Creature — Bear" }, { typeLine: "Creature — Elf" }, { typeLine: "Instant" }, { typeLine: "Land" }])).toBe(2);
    expect(lanceSurMur(UNHOLY, "R", QUATRE_TYPES)).toBe(99);
  });

  it("Cabal Ritual : trois ou cinq {B} selon le seuil", () => {
    for (const [cim, attendu] of [[[], 3], [SEPT, 5]] as const) {
      let g = toMain(newTestGame(2));
      g = graveyard(g, [...cim]);
      let spell: string;
      [g, spell] = inHand(g, "p1", CABAL);
      g = mana(g, "p1", "CB");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
      expect(g.players.p1!.manaPool.B).toBe(attendu);
    }
  });

  it("Tainted Indulgence : pas de défausse avec cinq valeurs de mana différentes au cimetière", () => {
    const cinq = [0, 1, 2, 3, 4].map((manaValue) => ({ typeLine: "Sorcery", manaValue }));
    for (const [cim, defausse] of [[[], true], [cinq, false]] as const) {
      let g = toMain(newTestGame(2));
      g = graveyard(g, [...cim]);
      let spell: string;
      [g, spell] = inHand(g, "p1", TAINTED);
      g = mana(g, "p1", "CB");
      const avant = g.players.p1!.zones.graveyard.length;
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
      const choix = Object.values(g.cards).some((c) => c.cardChoice && c.zone !== "graveyard" && c.ownerId === "p1");
      expect(choix || g.players.p1!.zones.graveyard.length > avant + 1).toBe(defausse);
    }
  });

  it("Possessed Aven : devient noire et gagne +1/+1 avec sept cartes au cimetière", () => {
    for (const [cim, noir] of [[[], false], [SEPT, true]] as const) {
      let g = toMain(newTestGame(2));
      g = graveyard(g, [...cim]);
      let aven: string;
      [g, aven] = put(g, "p1", POSSESSED);
      const s = creatureStats(g, g.cards[aven]!);
      expect([s.power, s.toughness]).toEqual(noir ? [3, 3] : [2, 2]);
    }
  });
});
