import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./sheoldred-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}
function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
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
const waiting = (g: GameState) => g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const pendingModes = (g: GameState) => g.stack.some((id) => g.cards[id]!.modes && !g.cards[id]!.modes!.chosen);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const GIX = () => real("Gix, Yawgmoth Praetor");

describe("Gix, Yawgmoth Praetor", () => {
  it("est entièrement gérée", () => {
    expect(cardSupport(GIX()).level).toBe("full");
  });

  it("« Discard X cards » : exile X cartes de l'adversaire, qu'on joue sans payer", () => {
    let g = toMain(newTestGame(2));
    let gix: string;
    [g, gix] = put(g, "p1", GIX());
    const hand = [...g.players.p1!.zones.hand];
    const top = g.players.p2!.zones.library.slice(0, 2);
    setData(g, top[0]!, fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    setData(g, top[1]!, fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" }));
    g = mana(g, "p1", "CCCCBBB");
    const target = { kind: "player" as const, id: "p2" };
    // X doit correspondre aux cartes choisies : ici deux cartes.
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: gix, index: 0, targets: [target], discard: hand.slice(0, 2) }));
    expect(hand.slice(0, 2).every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
    expect(top.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
    expect(g.cards[top[0]!]!.castPermission?.lasting).toBe(true);
    // Le terrain se joue de l'exil, sous le contrôle de Gix ; le sort se lance gratuitement.
    g = act(g, "p1", { type: "playLand", cardId: top[0]! });
    expect(g.cards[top[0]!]!.zone).toBe("battlefield");
    expect(g.cards[top[0]!]!.controllerId).toBe("p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: top[1]! }));
    expect(g.cards[top[1]!]!.zone).toBe("battlefield");
    expect(g.cards[top[1]!]!.controllerId).toBe("p1");
    // L'adversaire ne peut pas s'en servir.
    expect(g.cards[top[1]!]!.castPermission).toBeUndefined();
  });

  it("X = 0 : rien n'est exilé", () => {
    let g = toMain(newTestGame(2));
    let gix: string;
    [g, gix] = put(g, "p1", GIX());
    const lib = g.players.p2!.zones.library.length;
    g = mana(g, "p1", "CCCCBBB");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: gix, index: 0, targets: [{ kind: "player", id: "p2" }], discard: [] }));
    expect(g.players.p2!.zones.library.length).toBe(lib);
  });

  it("les cartes exilées restent hors de portée de l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let gix: string;
    [g, gix] = put(g, "p1", GIX());
    const [card] = g.players.p1!.zones.hand;
    const top = g.players.p2!.zones.library[0]!;
    setData(g, top, fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" }));
    g = mana(g, "p1", "CCCCBBB");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: gix, index: 0, targets: [{ kind: "player", id: "p2" }], discard: [card!] }));
    expect(refuse(g, "p2", { type: "castSpell", cardId: top })).toBeTruthy();
  });
});
