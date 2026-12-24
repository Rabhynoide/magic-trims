import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { combatDamageStep } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

/** 510.4 : avec l'initiative, deux étapes des blessures de combat, et la priorité des joueurs entre les deux. */

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function hand(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}

const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });
const instant = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Instant", manaCost: "", manaValue: 0, oracleText });

/** Alice attaque Bruno avec ces créatures (non bloquées) et arrive à la première étape des blessures. */
function attack(cards: CardData[], prepare: (g: GameState) => GameState = (g) => g, stops = false): { g: GameState; ids: string[] } {
  let g = newTestGame(3, 42, stops);
  if (stops) for (const p of Object.values(g.players)) p.priorityStops = p.id === "p2" ? ["declareBlockers"] : [];
  const ids: string[] = [];
  for (const c of cards) {
    let id: string;
    [g, id] = put(g, "p1", c);
    ids.push(id);
  }
  g = prepare(g);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
  if (stops) g = act(g, "p2", { type: "passPriority" });
  return { g, ids };
}

function resolve(g: GameState): GameState {
  while (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}

describe("Seconde étape des blessures de combat (510.4)", () => {
  it("seules les créatures avec l'initiative blessent à la première étape, les autres à la seconde", () => {
    let { g } = attack([bear("Vif", { keywords: ["First strike"] }), bear("Ours", { power: "3" }), bear("Duel", { power: "1", keywords: ["Double strike"] })]);
    expect(g.players.p2!.life).toBe(37);
    expect(combatDamageStep(g)).toBe(1);
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("combatDamage");
    expect(combatDamageStep(g)).toBe(2);
    expect(g.players.p2!.life).toBe(33);
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("endCombat");
  });

  it("sans initiative : une seule étape", () => {
    let { g } = attack([bear("Ours")]);
    expect(g.players.p2!.life).toBe(38);
    expect(combatDamageStep(g)).toBeNull();
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("endCombat");
  });

  it("aller directement à la seconde phase principale fait les deux étapes", () => {
    let { g } = attack([bear("Duel", { keywords: ["Double strike"] })]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
    expect(g.players.p2!.life).toBe(36);
  });

  it("un adversaire reçoit la priorité entre les deux étapes et peut tuer la créature", () => {
    let mort = "";
    let { g, ids } = attack([bear("Duel", { keywords: ["Double strike"] })], (s) => {
      [s, mort] = hand(s, "p2", instant("Mort", "Destroy target creature."));
      return s;
    }, true);
    expect(g.players.p2!.life).toBe(38);
    g = act(g, "p1", { type: "nextStep" });
    // Bruno a l'arrêt « Bloqueurs », qui vaut aussi entre les deux étapes : il répond avant les blessures normales.
    expect(g.priority?.playerId).toBe("p2");
    g = act(g, "p2", { type: "castSpell", cardId: mort, targets: [{ kind: "card", id: ids[0]! }] });
    g = resolve(g);
    expect(g.cards[ids[0]!]!.zone).toBe("graveyard");
    while (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    while (g.turn.step === "combatDamage" && !g.priority) g = act(g, "p1", { type: "nextStep" });
    while (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.players.p2!.life).toBe(38);
  });

  it("702.4d : la double initiative donnée après la première étape permet de blesser de nouveau", () => {
    let don = "";
    let { g, ids } = attack([bear("Vif", { keywords: ["First strike"] })], (s) => {
      [s, don] = hand(s, "p1", instant("Don", "Target creature gains double strike until end of turn."));
      return s;
    });
    g = resolve(act(g, "p1", { type: "castSpell", cardId: don, targets: [{ kind: "card", id: ids[0]! }] }));
    expect(g.players.p2!.life).toBe(38);
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p2!.life).toBe(36);
  });

  it("702.7c : l'initiative donnée après la première étape n'empêche pas les blessures normales", () => {
    let don = "";
    let { g, ids } = attack([bear("Vif", { keywords: ["First strike"] }), bear("Ours", { power: "3" })], (s) => {
      [s, don] = hand(s, "p1", instant("Don", "Target creature gains first strike until end of turn."));
      return s;
    });
    g = resolve(act(g, "p1", { type: "castSpell", cardId: don, targets: [{ kind: "card", id: ids[1]! }] }));
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p2!.life).toBe(35);
  });

  it("702.7c : perdre l'initiative après la première étape ne permet pas de blesser de nouveau", () => {
    let perte = "";
    let { g, ids } = attack([bear("Vif", { keywords: ["First strike"] })], (s) => {
      [s, perte] = hand(s, "p2", instant("Perte", "Target creature loses all abilities until end of turn."));
      return s;
    });
    g = structuredClone(g);
    g.priority = { playerId: "p2", passed: [] } as never;
    g = resolve(act(g, "p2", { type: "castSpell", cardId: perte, targets: [{ kind: "card", id: ids[0]! }] }));
    delete (g as { priority?: unknown }).priority;
    g = act(g, "p1", { type: "nextStep" });
    expect(combatDamageStep(g)).toBe(2);
    expect(g.players.p2!.life).toBe(38);
  });

  it("510.3a : les capacités déclenchées par l'initiative se résolvent avant les blessures normales", () => {
    let { g } = attack([
      bear("Pilleur", { keywords: ["First strike"], oracleText: "First strike\nWhenever this creature deals combat damage to a player, put a +1/+1 counter on target creature you control." }),
      bear("Ours", { power: "3" }),
    ]);
    expect(g.stack).toHaveLength(1);
    expect(g.players.p2!.life).toBe(38);
  });

  it("le mana se vide entre les deux étapes (500.5)", () => {
    let { g } = attack([bear("Vif", { keywords: ["First strike"] })]);
    g = structuredClone(g);
    g.players.p1!.manaPool.G = 2;
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p1!.manaPool.G).toBe(0);
  });

  it("le bot actif passe les deux étapes et finit le combat", () => {
    let { g } = attack([bear("Duel", { keywords: ["Double strike"] })]);
    for (let i = 0; i < 2; i++) g = act(g, "p1", chooseBotAction(g, "p1")!);
    expect(g.turn.step).toBe("endCombat");
    expect(g.players.p2!.life).toBe(36);
  });

  it("passage automatique « jusqu'à l'étape de fin » : la répartition de la seconde étape n'annule pas l'automatisme en cours de route", () => {
    let { g } = attack([bear("Duel", { keywords: ["Double strike"] })]);
    g = act(g, "p1", { type: "setAutoPass", mode: "endStep" });
    expect(g.turn.step).toBe("end");
    expect(g.players.p2!.life).toBe(36);
  });
});
