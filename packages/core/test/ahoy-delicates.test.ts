import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Ahoy Mateys (Admiral Brass, Unsinkable) : les cartes délicates côté règles, texte Oracle exact (`precon-oracle.json`).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours", type = "Creature — Bear", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: type, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, ...extra });
const pt = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};

const DELICATES = ["Admiral Brass, Unsinkable", "Coercive Recruiter", "Don Andres, the Renegade", "Warkite Marauder"];

describe("Ahoy Mateys : cartes délicates", () => {
  it("les cartes traitées sont entièrement gérées", () => {
    for (const name of DELICATES) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Warkite Marauder : la créature ciblée du joueur attaqué perd ses capacités et devient 0/1 jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let kite: string, flyer: string;
    [g, kite] = put(g, "p1", real("Warkite Marauder", { power: "2", toughness: "1" }));
    [g, flyer] = put(g, "p2", bear("Drake", "Creature — Drake", { oracleText: "Flying", keywords: ["Flying"], power: "3", toughness: "3" }));
    expect(hasKeyword(g, g.cards[flyer]!, "Flying")).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kite, defender: "p2" }] });
    g = settle(g, 60, () => [card(flyer)]);
    expect(pt(g, flyer)).toBe("0/1");
    expect(hasKeyword(g, g.cards[flyer]!, "Flying")).toBe(false);
    g = endTurn(settle(g), "p1");
    expect(pt(g, flyer)).toBe("3/3");
    expect(hasKeyword(g, g.cards[flyer]!, "Flying")).toBe(true);
  });

  it("Admiral Brass : au début du combat, une carte de créature Pirate revient avec un marqueur finalité, 4/4 pour toujours et la célérité ce tour", () => {
    let g = toMain(newTestGame(2));
    let pirate: string, other: string;
    [g] = put(g, "p1", real("Admiral Brass, Unsinkable", { power: "2", toughness: "2" }));
    g = settle(g);
    [g, pirate] = put(g, "p1", bear("Matelot", "Creature — Human Pirate", { power: "1", toughness: "1" }), 0);
    [g, other] = put(g, "p1", bear("Ours"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: pirate, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: other, to: "graveyard", force: true });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    // Cible : seule la carte de créature Pirate convient (pas l'Ours).
    g = settle(g, 60, () => [card(pirate)]);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (trigger) g = settle(act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true }));
    expect(g.cards[pirate]!.zone).toBe("battlefield");
    expect(g.cards[pirate]!.counters.finality).toBe(1);
    expect(pt(g, pirate)).toBe("4/4");
    expect(hasKeyword(g, g.cards[pirate]!, "Haste")).toBe(true);
    g = endTurn(settle(g), "p1");
    expect(pt(g, pirate)).toBe("4/4");
    expect(hasKeyword(g, g.cards[pirate]!, "Haste")).toBe(false);
  });

  it("Admiral Brass : une carte de créature non Pirate n'est pas une cible légale", () => {
    let g = toMain(newTestGame(2));
    let other: string;
    [g] = put(g, "p1", real("Admiral Brass, Unsinkable", { power: "2", toughness: "2" }));
    g = settle(g);
    [g, other] = put(g, "p1", bear("Ours"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: other, to: "graveyard", force: true });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    // Aucune cible légale : la capacité n'est pas mise sur la pile, ou la carte non Pirate est refusée comme cible.
    for (let i = 0; i < 10 && g.triggerOrder?.length; i++) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: waiting.instanceId, targets: [card(other)] } }).ok).toBe(false);
    g = settle(g, 60, () => []);
    expect(g.cards[other]!.zone).toBe("graveyard");
  });

  it("Coercive Recruiter : prise de contrôle jusqu'à la fin du tour, dégagée, célérité et Pirate en plus de ses types", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, recruiter: string;
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p2", { type: "setTapped", cardIds: [theirs], tapped: true });
    [g, recruiter] = inHand(g, "p1", real("Coercive Recruiter", { manaCost: "{3}{R}", manaValue: 4, power: "3", toughness: "3" }));
    g = mana(g, "p1", "RCCC");
    g = act(g, "p1", { type: "castSpell", cardId: recruiter, targets: [] });
    g = settle(g, 60, () => [card(theirs)]);
    expect(g.cards[theirs]!.controllerId).toBe("p1");
    expect(g.cards[theirs]!.tapped).toBe(false);
    expect(hasKeyword(g, g.cards[theirs]!, "Haste")).toBe(true);
    expect(characteristics(g, g.cards[theirs]!).subtypes).toEqual(expect.arrayContaining(["Bear", "Pirate"]));
    g = endTurn(settle(g), "p1");
    expect(g.cards[theirs]!.controllerId).toBe("p2");
    expect(characteristics(g, g.cards[theirs]!).subtypes).not.toContain("Pirate");
  });

  it("Don Andres : les créatures contrôlées mais pas possédées ont +2/+2, menace, contact mortel et sont des Pirates ; Trésors pour un sort non-créature d'autrui", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, mine: string, spell: string;
    [g] = put(g, "p1", real("Don Andres, the Renegade", { power: "3", toughness: "3" }));
    [g, mine] = put(g, "p1", bear("Mon ours"), 0);
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    expect(pt(g, theirs)).toBe("2/2");
    // Montage : p1 contrôle la créature de p2 (comme après Coercive Recruiter).
    g = structuredClone(g);
    g.cards[theirs]!.controllerId = "p1";
    g.players.p2!.zones.battlefield = g.players.p2!.zones.battlefield.filter((id) => id !== theirs);
    g.players.p1!.zones.battlefield.push(theirs);
    expect(pt(g, theirs)).toBe("4/4");
    expect(pt(g, mine)).toBe("2/2");
    expect(hasKeyword(g, g.cards[theirs]!, "Menace")).toBe(true);
    expect(hasKeyword(g, g.cards[theirs]!, "Deathtouch")).toBe(true);
    expect(characteristics(g, g.cards[theirs]!).subtypes).toContain("Pirate");
    // Un sort non-créature dont p1 n'est pas le propriétaire : deux Trésors engagés.
    [g, spell] = inHand(g, "p2", fakeCard("Divination", { typeLine: "Sorcery", oracleText: "Draw two cards.", manaCost: "{2}{U}", manaValue: 3 }));
    g = structuredClone(g);
    g.players.p2!.zones.hand = g.players.p2!.zones.hand.filter((id) => id !== spell);
    g.cards[spell]!.zone = "exile";
    g.players.p2!.zones.exile.push(spell);
    g.cards[spell]!.castPermission = { free: true, turn: g.turn.number, reason: "test", caster: "p1" };
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g);
    const treasures = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Treasure");
    expect(treasures.length).toBe(2);
    expect(treasures.every((id) => g.cards[id]!.tapped)).toBe(true);
  });
});
