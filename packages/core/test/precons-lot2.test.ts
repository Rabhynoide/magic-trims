import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 2 : quantités, destruction, blessures (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}

function regler(g: GameState, choix: (c: NonNullable<GameState["replacementChoice"]>) => string = (c) => c.options[0]!.id): GameState {
  for (let i = 0; i < 80; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

function lancer(carte: CardData, prepare: (g: GameState) => GameState = (g) => g, targets?: { kind: "card" | "player"; id: string }[]): GameState {
  let g = prepare(toMain(newTestGame(2)));
  let id: string;
  [g, id] = inHand(g, "p1", carte);
  return act(g, "p1", { type: "castSpell", cardId: id, ...(targets ? { targets } : {}) });
}

const bete = (name: string, power: number, toughness: number) => creature(name, power, toughness);

describe("lot 2", () => {
  it("Duneblast : une créature choisie survit", () => {
    let garde = "";
    const g = regler(
      lancer(real("Duneblast", { typeLine: "Sorcery" }), (g) => {
        [g, garde] = put(g, "p1", bete("Gardée", 2, 2));
        [g] = put(g, "p2", bete("Autre", 3, 3));
        return g;
      }),
      () => garde,
    );
    expect(named(g, "p1", "Gardée")).toHaveLength(1);
    expect(named(g, "p2", "Autre")).toHaveLength(0);
  });

  it("Incite Rebellion : chaque joueur subit autant de blessures qu'il a de créatures", () => {
    const g = regler(
      lancer(real("Incite Rebellion", { typeLine: "Sorcery" }), (g) => {
        [g] = put(g, "p2", bete("Un", 1, 5));
        [g] = put(g, "p2", bete("Deux", 1, 5));
        return g;
      }),
    );
    expect(g.players["p2"]!.life).toBe(g.players["p1"]!.life - 2);
  });

  it("Mandate of Abaddon détruit seulement les créatures moins fortes que la cible", () => {
    let cible = "";
    let g = toMain(newTestGame(2));
    [g, cible] = put(g, "p1", bete("Chef", 3, 3));
    [g] = put(g, "p2", bete("Petit", 2, 2));
    [g] = put(g, "p2", bete("Égal", 3, 3));
    let id: string;
    [g, id] = inHand(g, "p1", real("Mandate of Abaddon", { typeLine: "Sorcery" }));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: cible }] }));
    expect(named(g, "p2", "Petit")).toHaveLength(0);
    expect(named(g, "p2", "Égal")).toHaveLength(1);
  });

  it("Celestial Judgment garde une créature de chaque force", () => {
    const g = regler(
      lancer(real("Celestial Judgment", { typeLine: "Sorcery" }), (g) => {
        [g] = put(g, "p1", bete("A", 2, 2));
        [g] = put(g, "p2", bete("B", 2, 2));
        [g] = put(g, "p2", bete("C", 4, 4));
        return g;
      }),
    );
    const restantes = ["p1", "p2"].flatMap((p) => g.players[p]!.zones.battlefield.map((i) => creatureStats(g, g.cards[i]!).power));
    expect(restantes.sort()).toEqual([2, 4]);
  });

  it("Tales of the Ancestors égalise les mains par la pioche", () => {
    const g = regler(
      lancer(real("Tales of the Ancestors", { typeLine: "Sorcery" }), (g) => {
        for (let i = 0; i < 3; i++) [g] = inHand(g, "p2", bete(`Carte ${i}`, 1, 1));
        return g;
      }),
    );
    expect(g.players["p1"]!.zones.hand.length).toBe(g.players["p2"]!.zones.hand.length);
  });
});
