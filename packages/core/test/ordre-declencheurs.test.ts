import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { chooseBotAction } from "../src/bot.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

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

function permanent(name: string, oracleText: string): CardData {
  return fakeCard(name, { typeLine: "Enchantment", oracleText, manaCost: "" });
}

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

const sourceOf = (g: GameState, id: string) => g.cards[id]!.ability!.sourceName;

/** Alice contrôle deux capacités d'entretien différentes ; on passe jusqu'à son entretien. */
function twoDifferent(): GameState {
  let g = newTestGame(2);
  [g] = put(g, "p1", permanent("Source de vie", "At the beginning of your upkeep, you gain 1 life."));
  [g] = put(g, "p1", permanent("Source de cartes", "At the beginning of your upkeep, you draw a card."));
  g = endTurn(g, "p1");
  return endTurn(g, "p2");
}

describe("Ordre des capacités déclenchées simultanées (règle 603.3b)", () => {
  it("deux capacités différentes du même joueur : il choisit l'ordre, et la partie l'attend", () => {
    let g = twoDifferent();
    expect(g.turn).toMatchObject({ activePlayerId: "p1", step: "upkeep" });
    expect(g.stack).toHaveLength(2);
    expect(g.triggerOrder).toHaveLength(1);
    const order = g.triggerOrder![0]!;
    expect(order.playerId).toBe("p1");
    // L'ordre proposé : le dessus de la pile se résout en premier.
    expect(order.ids).toEqual([...g.stack].reverse());
    expect(refuse(g, "p1", { type: "passPriority" })).toMatch(/ordre des capacités/);
    expect(refuse(g, "p2", { type: "orderTriggers", ids: order.ids })).toMatch(/Aucune/);
    expect(viewFor(g, "p2").triggerOrder).toEqual(g.triggerOrder);

    const [first, second] = order.ids;
    g = act(g, "p1", { type: "orderTriggers", ids: [second!, first!] });
    expect(g.triggerOrder).toBeUndefined();
    // « second » a été placé le premier de la liste : il se résout en premier, donc au-dessus de la pile.
    expect(g.stack).toEqual([first, second]);
    expect(g.log.at(-1)!.message).toMatch(/ordonne ses capacités déclenchées/);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.stack).toHaveLength(1);
    expect(g.stack[0]).toBe(first);
  });

  it("refuse un ordre qui n'est pas exactement la liste des capacités", () => {
    const g = twoDifferent();
    const [a] = g.triggerOrder![0]!.ids;
    expect(refuse(g, "p1", { type: "orderTriggers", ids: [a!] })).toMatch(/exactement/);
    expect(refuse(g, "p1", { type: "orderTriggers", ids: [a!, a!] })).toMatch(/exactement/);
  });

  it("deux capacités identiques de la même source : aucun choix", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", permanent("Double vie", "At the beginning of your upkeep, you gain 1 life.\nAt the beginning of your upkeep, you gain 1 life."));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.stack).toHaveLength(2);
    expect(g.triggerOrder).toBeUndefined();
  });

  it("deux déclencheurs de Fynn pour deux créatures différentes : aucun choix (même effet)", () => {
    let g = newTestGame(2);
    const creature = (name: string) => fakeCard(name, { typeLine: "Creature — Snake", power: "1", toughness: "1", keywords: ["Deathtouch"], oracleText: "Deathtouch" });
    let a: string, b: string;
    [g] = put(g, "p1", permanent("Fynn, the Fangbearer", "Whenever a creature you control with deathtouch deals combat damage to a player, that player gets two poison counters."));
    [g, a] = put(g, "p1", creature("Serpent A"));
    [g, b] = put(g, "p1", creature("Serpent B"));
    delete g.cards[a]!.summoningSick;
    delete g.cards[b]!.summoningSick;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", {
      type: "declareAttackers",
      attackers: [
        { cardId: a, defender: "p2" },
        { cardId: b, defender: "p2" },
      ],
    });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.stack).toHaveLength(2);
    expect(g.triggerOrder).toBeUndefined();
  });

  it("une seule capacité par joueur : aucun choix, et l'ordre reste celui du joueur actif d'abord (APNAP)", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", permanent("Vie d'Alice", "At the beginning of each upkeep, you gain 1 life."));
    [g] = put(g, "p2", permanent("Vie de Bruno", "At the beginning of each upkeep, you gain 1 life."));
    g = endTurn(g, "p1");
    expect(g.turn).toMatchObject({ activePlayerId: "p2", step: "upkeep" });
    expect(g.triggerOrder).toBeUndefined();
    // Le joueur actif (Bruno) met la sienne en premier : elle se résout en dernier.
    expect(g.stack.map((id) => g.cards[id]!.controllerId)).toEqual(["p2", "p1"]);
  });

  it("deux joueurs ordonnent chacun les leurs, en gardant l'APNAP entre eux", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", permanent("A1", "At the beginning of each upkeep, you gain 1 life."));
    [g] = put(g, "p1", permanent("A2", "At the beginning of each upkeep, you draw a card."));
    [g] = put(g, "p2", permanent("B1", "At the beginning of each upkeep, you gain 2 life."));
    [g] = put(g, "p2", permanent("B2", "At the beginning of each upkeep, you draw two cards."));
    g = endTurn(g, "p1");
    // Entretien de Bruno : lui d'abord, puis Alice.
    expect(g.triggerOrder!.map((o) => o.playerId)).toEqual(["p2", "p1"]);
    expect(g.stack).toHaveLength(4);
    // Alice répond la première : chacun ne touche que sa part de la pile.
    const a = [...g.triggerOrder![1]!.ids];
    g = act(g, "p1", { type: "orderTriggers", ids: [a[1]!, a[0]!] });
    expect(g.triggerOrder!.map((o) => o.playerId)).toEqual(["p2"]);
    expect(refuse(g, "p1", { type: "passPriority" })).toMatch(/Bruno/);
    const b = [...g.triggerOrder![0]!.ids];
    g = act(g, "p2", { type: "orderTriggers", ids: [b[1]!, b[0]!] });
    expect(g.triggerOrder).toBeUndefined();
    expect(g.stack.map((id) => g.cards[id]!.controllerId)).toEqual(["p2", "p2", "p1", "p1"]);
    // Bruno : b[1] en premier, donc b[0] au-dessous ; Alice de même avec a.
    expect(g.stack.slice(0, 2)).toEqual([b[0], b[1]]);
    expect(g.stack.slice(2)).toEqual([a[0], a[1]]);
  });

  it("le bot garde l'ordre proposé", () => {
    let g = twoDifferent();
    const ids = [...g.triggerOrder![0]!.ids];
    const stackBefore = [...g.stack];
    const action = chooseBotAction(g, "p1");
    expect(action).toEqual({ type: "orderTriggers", ids });
    g = act(g, "p1", action!);
    expect(g.stack).toEqual(stackBefore);
  });

  it("un joueur qui abandonne n'est plus attendu", () => {
    let g = twoDifferent();
    g = act(g, "p1", { type: "concede" });
    expect(g.triggerOrder).toBeUndefined();
  });
});
