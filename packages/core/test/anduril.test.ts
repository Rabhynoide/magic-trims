import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";

// Andúril, Flame of the West (deck Rograkh & Ardenn) : jetons engagés, ou engagés et attaquants si la créature équipée est légendaire.
const ANDURIL = fakeCard("Andúril, Flame of the West", {
  typeLine: "Legendary Artifact — Equipment",
  manaCost: "{3}",
  manaValue: 3,
  oracleText:
    "Equipped creature gets +3/+1.\nWhenever equipped creature attacks, create two tapped 1/1 white Spirit creature tokens with flying. If that creature is legendary, instead create two of those tokens that are tapped and attacking.\nEquip {2}",
});

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function settle(g: GameState, max = 60): GameState {
  for (let i = 0; i < max; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const spirits = (g: GameState) => Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && g.cardData[c.cardId]?.typeLine?.includes("Spirit"));

function attackWith(creature: CardData, beforeResolve?: (g: GameState, host: string) => GameState): GameState {
  let g = newTestGame(2, 7);
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  let host: string, anduril: string;
  [g, host] = put(g, "p1", creature);
  [g, anduril] = put(g, "p1", ANDURIL);
  g = act(g, "p1", { type: "attach", cardId: anduril, targetId: host });
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: host, defender: "p2" }] });
  g = advanceUntil(g, (s) => s.stack.length > 0 || s.turn.step !== "declareAttackers", 10);
  if (beforeResolve) g = beforeResolve(g, host);
  return settle(g);
}

describe("Andúril, Flame of the West", () => {
  it("est entièrement gérée", () => {
    expect(cardSupport(ANDURIL)).toEqual({ level: "full", unknown: [] });
  });

  it("créature non légendaire : deux Esprits 1/1 volants engagés, qui n'attaquent pas", () => {
    const g = attackWith(fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    const t = spirits(g);
    expect(t).toHaveLength(2);
    for (const c of t) {
      expect(c.tapped).toBe(true);
      expect(!!g.combat?.attackers[c.instanceId]).toBe(false);
    }
  });

  it("créature légendaire : à la place, deux Esprits engagés et attaquants (et pas deux de plus)", () => {
    const g = attackWith(fakeCard("Héros", { typeLine: "Legendary Creature — Human Warrior", power: "2", toughness: "2" }));
    const t = spirits(g);
    expect(t).toHaveLength(2);
    for (const c of t) {
      expect(c.tapped).toBe(true);
      expect(g.combat?.attackers[c.instanceId]).toBe("p2");
    }
  });

  it("608.2h : la créature légendaire partie avant la résolution compte encore comme légendaire (dernière information connue)", () => {
    const g = attackWith(fakeCard("Héros", { typeLine: "Legendary Creature — Human Warrior", power: "2", toughness: "2" }), (s, host) => {
      expect(s.stack.length).toBeGreaterThan(0);
      return act(s, "p1", { type: "moveCard", cardId: host, to: "graveyard", force: true });
    });
    const t = spirits(g);
    expect(t).toHaveLength(2);
    for (const c of t) expect(g.combat?.attackers[c.instanceId]).toBe("p2");
  });

  it("608.2h : un Clone copiant une créature légendaire, parti avant la résolution, compte comme légendaire (pas sa carte imprimée)", () => {
    const g = attackWith(fakeCard("Héros", { typeLine: "Legendary Creature — Human Warrior", power: "2", toughness: "2" }), (s, host) => {
      s = structuredClone(s);
      // Le permanent est une copie : sa carte d'origine (hors du champ de bataille) est un Clone non légendaire.
      const cloneData = fakeCard("Clone", { typeLine: "Creature — Shapeshifter", power: "0", toughness: "0" });
      const base = "clone-base";
      s.cardData[base] = { ...cloneData, id: base };
      s.cards[host]!.copyBaseId = base;
      s = act(s, "p1", { type: "moveCard", cardId: host, to: "graveyard", force: true });
      expect(s.cardData[s.cards[host]!.cardId]!.name).toBe("Clone");
      return s;
    });
    const t = spirits(g);
    expect(t).toHaveLength(2);
    for (const c of t) expect(g.combat?.attackers[c.instanceId]).toBe("p2");
  });
});
