import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 603.12 / 608.2c : « you may <coût>. When you do, … » : le coût est payé pendant la résolution, puis la capacité réflexe choisit ses cibles.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") delete g.cards[id]!.summoningSick;
  return [g, id];
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const reflexOnStack = (g: GameState) => g.stack.find((id) => g.cards[id]!.ability?.reflexive);
/** Passe la priorité jusqu'à une question de résolution, une capacité réflexe à cibler ou une pile vide. */
function untilAsked(g: GameState, max = 20): GameState {
  for (let i = 0; i < max && !g.replacementChoice && g.stack.length > 0 && !(reflexOnStack(g) && g.cards[reflexOnStack(g)!]!.ability?.awaitingTargets); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}
function resolveAll(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const BEAR = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "" });
const KISHLA = fakeCard("Kishla Trawlers", {
  typeLine: "Creature — Human Citizen",
  manaCost: "{0}",
  manaValue: 0,
  power: "3",
  toughness: "2",
  oracleText: "When this creature enters, you may exile a creature card from your graveyard. When you do, return target instant or sorcery card from your graveyard to your hand.",
});
const GRIST_MINUS = "You may sacrifice a creature. When you do, destroy target creature or planeswalker.";

describe("Coût facultatif payé à la résolution, puis capacité réflexe (603.12)", () => {
  it("lecture : coût de résolution puis capacité réflexe qui dépend du paiement", () => {
    const r = parseSpellEffects(GRIST_MINUS, "Grist");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "mayPayCost", cost: { sacrifice: { count: 1 } } });
    expect(r.effects[1]).toMatchObject({ type: "reflexive", afterCost: true });
    for (const o of [
      KISHLA.oracleText,
      "At the beginning of combat on your turn, you may tap another untapped Merfolk you control. When you do, return target creature card with mana value 3 or less from your graveyard to the battlefield.",
      "Whenever this creature attacks, you may remove two oil counters from it. When you do, target creature can't block this turn.",
      "When this creature enters, you may pay 2 life. When you do, target creature gets -1/-1 until end of turn.",
      // Épuiser (701.43) seul : choisi en déclarant les attaquants.
      "You may exert this creature as it attacks. (It won't untap during your next untap step.)\nWhenever you exert a creature, tap target creature an opponent controls.",
    ]) expect(cardSupport(fakeCard("Test", { typeLine: "Creature — Test", oracleText: o })).level, o).toBe("full");
  });

  it("Kishla Trawlers : l'exil se décide à la résolution, puis la carte d'éphémère est ciblée et revient en main", () => {
    let g = toMain(newTestGame(2));
    let bearInGy: string;
    [g, bearInGy] = put(g, "p1", BEAR, 1, "graveyard");
    let bolt: string;
    [g, bolt] = put(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target." }), 2, "graveyard");
    g = put(g, "p1", fakeCard("Pioche", { typeLine: "Sorcery", oracleText: "Draw a card." }), 3, "graveyard")[0];
    let kishla: string;
    [g, kishla] = inHand(g, "p1", KISHLA);
    g = act(g, "p1", { type: "castSpell", cardId: kishla });
    g = untilAsked(g);
    // Une seule carte de créature au cimetière : la question porte sur le paiement, la carte est prise sans autre question.
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    expect(g.cards[bearInGy]!.zone).toBe("exile");
    const reflex = reflexOnStack(g)!;
    expect(reflex).toBeDefined();
    g = act(g, "p1", { type: "chooseTargets", cardId: reflex, targets: [{ kind: "card", id: bolt }] });
    g = resolveAll(g);
    expect(g.cards[bolt]!.zone).toBe("hand");
  });

  it("Kishla Trawlers : sans payer, aucune capacité réflexe ; sans carte de créature au cimetière, aucune question", () => {
    let g = toMain(newTestGame(2));
    let bearInGy: string;
    [g, bearInGy] = put(g, "p1", BEAR, 1, "graveyard");
    let kishla: string;
    [g, kishla] = inHand(g, "p1", KISHLA);
    g = untilAsked(act(g, "p1", { type: "castSpell", cardId: kishla }));
    g = act(g, "p1", { type: "chooseReplacement", optionId: "no" });
    g = resolveAll(g);
    expect(g.cards[bearInGy]!.zone).toBe("graveyard");
    expect(reflexOnStack(g)).toBeUndefined();

    let h = toMain(newTestGame(2));
    let k2: string;
    [h, k2] = inHand(h, "p1", KISHLA);
    h = resolveAll(act(h, "p1", { type: "castSpell", cardId: k2 }));
    expect(h.replacementChoice).toBeUndefined();
    expect(reflexOnStack(h)).toBeUndefined();
    expect(h.cards[k2]!.zone).toBe("battlefield");
  });

  it("Grist −2 : la créature sacrifiée est choisie à la résolution (pas à l'activation), puis la cible de la destruction", () => {
    let g = toMain(newTestGame(2));
    let grist: string;
    [g, grist] = put(g, "p1", fakeCard("Grist", { typeLine: "Legendary Planeswalker — Grist", loyalty: "3", oracleText: `−2: ${GRIST_MINUS}` }));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: grist, kind: "loyalty", delta: 3 });
    let a: string;
    let b: string;
    [g, a] = put(g, "p1", BEAR, 1);
    [g, b] = put(g, "p1", fakeCard("Loup", { typeLine: "Creature — Wolf", power: "3", toughness: "3", oracleText: "", manaValue: 3 }), 2);
    let foe: string;
    [g, foe] = put(g, "p2", fakeCard("Ennemi", { typeLine: "Creature — Giant", power: "5", toughness: "5", oracleText: "" }));
    g = act(g, "p1", { type: "activateAbility", cardId: grist, index: 0 });
    g = untilAsked(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    // Deux créatures possibles : le joueur choisit laquelle sacrifier.
    expect(g.replacementChoice?.options.map((o) => o.id).sort()).toEqual([a, b].sort());
    g = act(g, "p1", { type: "chooseReplacement", optionId: b });
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[a]!.zone).toBe("battlefield");
    const reflex = reflexOnStack(g)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: reflex, targets: [{ kind: "card", id: foe }] });
    g = resolveAll(g);
    expect(g.cards[foe]!.zone).toBe("graveyard");
  });
});
