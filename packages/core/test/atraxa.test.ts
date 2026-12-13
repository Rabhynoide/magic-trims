import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./atraxa-oracle.json" with { type: "json" };

// Deck Atraxa Plainswalker : les deux planeswalkers que le moteur ne gérait pas entièrement (Oracle exact).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; loyalty?: string };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: 4, ...(c.loyalty ? { loyalty: c.loyalty } : {}) });
}
function put(g: GameState, playerId: string, card: CardData, zone: "battlefield" | "graveyard" | "exile" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: zone, force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 60 && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const t = (id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const land = fakeCard("Forêt", { typeLine: "Basic Land — Forest" });

describe("Atraxa Plainswalker : Kaya et Tamiyo", () => {
  it("les deux cartes sont gérées entièrement", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });

  it("Kaya +1 : exile deux cartes d'un même cimetière, 2 PV si l'une est une créature", () => {
    let g = toMain(newTestGame(2));
    let pw: string, a: string, b: string;
    [g, pw] = put(g, "p1", real("Kaya, Orzhov Usurper"));
    [g, a] = put(g, "p2", bear(), "graveyard");
    [g, b] = put(g, "p2", land, "graveyard");
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "+1"), targets: [t(a), t(b)] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(life + 2);
  });

  it("Kaya +1 : sans carte de créature exilée, pas de gain de vie", () => {
    let g = toMain(newTestGame(2));
    let pw: string, b: string;
    [g, pw] = put(g, "p1", real("Kaya, Orzhov Usurper"));
    [g, b] = put(g, "p2", land, "graveyard");
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "+1"), targets: [t(b)] });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(life);
  });

  it("Kaya −5 : blessures égales aux cartes que le joueur possède en exil, et autant de PV gagnés", () => {
    let g = toMain(newTestGame(2));
    let pw: string;
    [g, pw] = put(g, "p1", real("Kaya, Orzhov Usurper"));
    g.cards[pw]!.counters.loyalty = 5;
    for (let i = 0; i < 3; i++) [g] = put(g, "p2", land, "exile");
    const mine = g.players.p1!.life;
    const theirs = g.players.p2!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "−5"), targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(theirs - 3);
    expect(g.players.p1!.life).toBe(mine + 3);
  });

  it("Tamiyo −2 : engage deux permanents non-terrain qui ne se dégagent pas à la prochaine étape de dégagement", () => {
    let g = toMain(newTestGame(2));
    let pw: string, a: string, b: string;
    [g, pw] = put(g, "p1", real("Tamiyo, Field Researcher"));
    g.cards[pw]!.counters.loyalty = 4;
    [g, a] = put(g, "p2", bear("Ours 1"));
    [g, b] = put(g, "p2", bear("Ours 2"));
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "−2"), targets: [t(a), t(b)] });
    g = resolveAll(g);
    expect(g.cards[a]!.tapped && g.cards[b]!.tapped).toBe(true);
    expect(g.cards[a]!.skipUntap?.steps).toBe(1);
    expect(g.cards[b]!.skipUntap?.steps).toBe(1);
  });

  it("Tamiyo +1 : pioche quand l'une des créatures choisies inflige des blessures de combat, seulement elles", () => {
    let g = toMain(newTestGame(2));
    let pw: string, a: string, other: string;
    [g, pw] = put(g, "p1", real("Tamiyo, Field Researcher"));
    [g, a] = put(g, "p1", bear("Ours 1"));
    [g, other] = put(g, "p1", bear("Ours 2"));
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "+1"), targets: [t(a)] });
    g = resolveAll(g);
    expect(g.delayedTriggers?.length).toBe(1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: other, defender: "p2" }] });
    const hand = g.players.p1!.zones.hand.length;
    for (let i = 0; i < 6 && g.turn.step !== "combatDamage" && g.turn.step !== "endCombat"; i++) g = nextStepNoBlocks(g);
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});
