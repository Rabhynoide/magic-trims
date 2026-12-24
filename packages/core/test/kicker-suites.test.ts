import { describe, expect, it } from "vitest";
import { act, creature, inHand, mana, named, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 702.33 : les suites « if it was kicked » qui reprennent l'objet de la phrase précédente, les kickers à coût autre que du mana
// et les sorts modaux dont le kicker ouvre tous les modes.

const spell = (name: string, typeLine: "Instant" | "Sorcery", manaCost: string, oracleText: string) =>
  fakeCard(name, { typeLine, manaCost, manaValue: (manaCost.match(/\{/g) ?? []).length, oracleText });

const rite = spell("Rite of Replication", "Sorcery", "{2}{U}{U}", "Kicker {5}\nCreate a token that's a copy of target creature. If this spell was kicked, create five of those tokens instead.");
const bogDown = spell("Bog Down", "Sorcery", "{2}{B}", "Kicker—Sacrifice two lands.\nTarget player discards two cards. If this spell was kicked, that player discards three cards instead.");
const rona = spell("Rona's Vortex", "Instant", "{U}", "Kicker {2}{B}\nReturn target creature or planeswalker you don't control to its owner's hand. If this spell was kicked, put that permanent on the bottom of its owner's library instead.");
const swamp = fakeCard("Swamp", { typeLine: "Basic Land — Swamp", manaCost: "", manaValue: 0 });
const bear = creature("Grizzly Bears", 2, 2);

describe("Kicker, suites du lot 2", () => {
  it("Rite of Replication : un jeton sans kicker, cinq avec", () => {
    for (const kicked of [false, true]) {
      let g = toMain(newTestGame(2));
      let target: string, id: string;
      [g, target] = put(g, "p2", bear);
      [g, id] = inHand(g, "p1", rite);
      g = mana(g, "p1", "UUUUCCCCC");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: target }], ...(kicked ? { kicked } : {}) }));
      expect(named(g, "p1", "Grizzly Bears")).toHaveLength(kicked ? 5 : 1);
    }
  });

  it("Bog Down : le kicker demande de sacrifier deux terrains, et fait défausser trois cartes", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, id: string;
    [g, a] = put(g, "p1", swamp, 0);
    [g, b] = put(g, "p1", swamp, 0);
    [g, id] = inHand(g, "p1", bogDown);
    g = mana(g, "p1", "BCC");
    const hand = g.players.p2!.zones.hand.length;
    const cast = { type: "castSpell" as const, cardId: id, targets: [{ kind: "player" as const, id: "p2" }], kicked: true };
    expect(refuse(g, "p1", { ...cast, extraCosts: [{ cards: [a] }] })).toMatch(/2/);
    g = resolveAll(act(g, "p1", { ...cast, extraCosts: [{ cards: [a, b] }] }));
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["graveyard", "graveyard"]);
    // La défausse se choisit par le joueur ciblé.
    const pending = g.stack.find((s) => g.cards[s]!.cardChoice);
    const count = pending ? g.cards[pending]!.cardChoice : undefined;
    if (count) g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: pending!, cardIds: g.players.p2!.zones.hand.slice(0, 3) }));
    expect(g.players.p2!.zones.hand).toHaveLength(hand - 3);
  });

  it("Rona's Vortex : en main sans kicker, sous la bibliothèque avec", () => {
    for (const kicked of [false, true]) {
      let g = toMain(newTestGame(2));
      let target: string, id: string;
      [g, target] = put(g, "p2", bear);
      [g, id] = inHand(g, "p1", rona);
      g = mana(g, "p1", "UBCC");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: target }], ...(kicked ? { kicked } : {}) }));
      // En changeant de zone cachée, la carte peut devenir un nouvel objet (400.7) : on la retrouve par son nom.
      const name = (id: string) => g.cardData[g.cards[id]!.cardId]!.name;
      expect(g.players.p2!.zones.hand.map(name).includes("Grizzly Bears")).toBe(!kicked);
      expect(name(g.players.p2!.zones.library.at(-1)!) === "Grizzly Bears").toBe(kicked);
      expect(named(g, "p2", "Grizzly Bears")).toHaveLength(0);
    }
  });
});
