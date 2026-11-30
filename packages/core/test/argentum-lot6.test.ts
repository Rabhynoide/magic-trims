import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import type { GameState } from "../src/types.js";
import { endTurn, newTestGame } from "./helpers.js";
import { act, inHand, mana, named, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Met une carte au cimetière (depuis le champ de bataille, sans déclencheur à résoudre). */
function toGraveyard(g: GameState, card: Parameters<typeof put>[2]): [GameState, string] {
  let id: string;
  [g, id] = put(g, "p1", card);
  g = resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
  return [g, id];
}

describe("Capacités depuis le cimetière et d'épuisement (lot 6 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Dregscape Zombie", "Sacred Cat", "Proven Combatant", "Skystreak Engineer"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Exhumation : revient avec la célérité, puis exilée à l'étape de fin (ou si elle quitte le champ de bataille)", () => {
    let g = toMain(newTestGame(2));
    let zombie: string;
    [g, zombie] = toGraveyard(g, real("Dregscape Zombie"));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: zombie, index: 0 }));
    expect(g.cards[zombie]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[zombie]!, "Haste")).toBe(true);
    // Détruite : exilée à la place.
    const killed = act(structuredClone(g), "p1", { type: "moveCard", cardId: zombie, to: "graveyard", force: true });
    expect(killed.cards[zombie]!.zone).toBe("exile");
    // Sinon, exilée au début de l'étape de fin.
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[zombie]!.zone).toBe("exile");
  });

  it("Embaumement : un jeton blanc Zombie sans coût de mana", () => {
    let g = toMain(newTestGame(2));
    let cat: string;
    [g, cat] = toGraveyard(g, real("Sacred Cat"));
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cat, index: 0 }));
    expect(g.cards[cat]!.zone).toBe("exile");
    const [token] = named(g, "p1", "Sacred Cat");
    const data = g.cardData[g.cards[token!]!.cardId]!;
    expect(data.colors).toEqual(["W"]);
    expect(data.manaCost).toBe("");
    expect(data.typeLine).toMatch(/Zombie/);
  });

  it("Éternisation : un jeton 4/4 noir Zombie", () => {
    let g = toMain(newTestGame(2));
    let combatant: string;
    [g, combatant] = toGraveyard(g, real("Proven Combatant"));
    g = mana(g, "p1", "UUUUUU");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: combatant, index: 0 }));
    const [token] = named(g, "p1", "Proven Combatant");
    const data = g.cardData[g.cards[token!]!.cardId]!;
    expect([data.power, data.toughness, data.colors]).toEqual(["4", "4", ["B"]]);
  });

  it("Épuisement : une seule activation, même aux tours suivants", () => {
    let g = toMain(newTestGame(2));
    let engineer: string;
    [g, engineer] = put(g, "p1", real("Skystreak Engineer"));
    g = mana(g, "p1", "UUUUUUUUUU");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 }));
    expect(g.cards[engineer]!.counters["+1/+1"]).toBe(2);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 })).toMatch(/une seule fois/);
    g = endTurn(endTurn(g, "p1"), "p2");
    g = mana(resolveAll(toMain(g)), "p1", "UUUUU");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 })).toMatch(/une seule fois/);
  });

  it("Rachat : payé, le sort revient en main ; sinon il va au cimetière", () => {
    expect(cardSupport(real("Searing Touch"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let touch: string;
    [g, touch] = inHand(g, "p1", real("Searing Touch"));
    g = mana(g, "p1", "RRRRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: touch, targets: [{ kind: "player", id: "p2" }], kicked: true }));
    expect(g.players.p2!.life).toBe(39);
    expect(g.cards[touch]!.zone).toBe("hand");
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: touch, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[touch]!.zone).toBe("graveyard");
  });

  it("Fouille : chaque carte exilée du cimetière paie {1} (Treasure Cruise)", () => {
    expect(cardSupport(real("Treasure Cruise"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let cruise: string;
    [g, cruise] = inHand(g, "p1", real("Treasure Cruise"));
    const dead = g.players.p1!.zones.hand.filter((id) => id !== cruise).slice(0, 5);
    for (const id of dead) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "UUU");
    // Une carte qui n'est pas dans le cimetière : refusé.
    expect(refuse(g, "p1", { type: "castSpell", cardId: cruise, delve: [...dead, g.players.p1!.zones.library[0]!] })).toMatch(/Fouille/);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cruise, delve: dead }));
    for (const id of dead) expect(g.cards[id]!.zone).toBe("exile");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 3);
  });
});
