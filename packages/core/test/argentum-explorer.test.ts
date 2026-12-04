import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}
const land = fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] });

describe("Explorer (701.44)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["River Herald Scout", "Jadelight Ranger", "Enter the Unknown", "Lurking Chupacabra", "Path of Discovery"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("un terrain révélé va dans la main", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [land]);
    let scout: string;
    [g, scout] = put(g, "p1", real("River Herald Scout"));
    g = resolveAll(g);
    expect(g.cards[ids[0]!]!.zone).toBe("hand");
    expect(g.cards[scout]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("un non-terrain : marqueur, puis choix du cimetière ; Jadelight Ranger explore deux fois", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Ours", 2, 2), creature("Loup", 3, 3)]);
    let ranger: string;
    [g, ranger] = put(g, "p1", real("Jadelight Ranger"));
    g = resolveAll(g);
    let top = g.cards[pending(g)!]!;
    expect(top.cardChoice!.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("graveyard");
    // Seconde exploration : la carte suivante, que l'on garde sur le dessus.
    top = g.cards[pending(g)!]!;
    expect(top.cardChoice!.options).toEqual([ids[1]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [] }));
    expect(g.players.p1!.zones.library[0]).toBe(ids[1]);
    expect(g.cards[ranger]!.counters["+1/+1"]).toBe(2);
  });

  it("Enter the Unknown : la créature ciblée explore", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    let ids: string[];
    [g, ids] = library(g, "p1", [land]);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Enter the Unknown"));
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[ids[0]!]!.zone).toBe("hand");
  });

  it("701.44a : la créature d'un autre joueur explore : son contrôleur choisit, avec sa propre bibliothèque", () => {
    const watcher = fakeCard("Guetteur", { typeLine: "Enchantment", oracleText: "Whenever another creature enters, it explores." });
    expect(cardSupport(watcher).level).toBe("full");
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", watcher);
    let ids: string[];
    [g, ids] = library(g, "p2", [creature("Ours", 2, 2)]);
    let bear: string;
    [g, bear] = put(g, "p2", creature("Loup", 3, 3));
    g = resolveAll(g);
    const top = g.cards[pending(g)!]!;
    expect(top.controllerId).toBe("p1");
    expect(top.cardChoice).toMatchObject({ options: [ids[0]], playerId: "p2", confirm: true });
    expect(() => act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] })).toThrow();
    g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("graveyard");
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(1);
  });
});
