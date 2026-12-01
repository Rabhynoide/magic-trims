import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

const elves = fakeCard("Fyndhorn Elves", { typeLine: "Creature — Elf Druid", oracleText: "{T}: Add {G}.", manaCost: "{G}", power: "1", toughness: "1" });

/** Pose une carte de la main sur le champ de bataille, avec ou sans mal d'invocation. */
function put(g: GameState, n: number, card: ReturnType<typeof fakeCard>, sick: boolean): [GameState, string] {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
  if (!sick) delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

describe("Mana : mal d'invocation des créatures (302.6)", () => {
  it("une créature qui vient d'arriver ne s'engage pas pour du mana", () => {
    let g = newTestGame(2, 1);
    let id: string;
    [g, id] = put(g, 0, elves, true);
    expect(g.cards[id]!.summoningSick).toBe(true);
    expect(refuse(g, "p1", { type: "tapForMana", cardId: id })).toMatch(/mal d'invocation/);
  });

  it("sans mal d'invocation, elle produit son mana", () => {
    let g = newTestGame(2, 1);
    let id: string;
    [g, id] = put(g, 0, elves, false);
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players.p1!.manaPool.G).toBe(1);
  });
});
