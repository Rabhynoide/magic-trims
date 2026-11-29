import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { applyAction } from "../src/reducer.js";
import { addContinuousEffect } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./zedruu-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

/** Une carte du deck Sheoldred, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...extra,
  });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });

const OBJ = (name: string) => (deck as { name: string; typeLine: string; oracleText?: string; manaCost?: string }[]).find((d) => d.name === name)!;
const mutationCard = () => fakeCard("Darksteel Mutation", { typeLine: OBJ("Darksteel Mutation").typeLine, oracleText: OBJ("Darksteel Mutation").oracleText!, manaCost: "{1}{W}" });
const lord = () => fakeCard("Seigneur", { typeLine: "Creature — Elf", power: "1", toughness: "1", oracleText: "Other creatures you control have flying." });

describe("Horodatage et capacités perdues (613.7, couche 6)", () => {
  it("l'aura qui retire toutes les capacités ne retire que ce qui est plus ancien", () => {
    let g = toMain(newTestGame(2));
    let big: string, mutation: string;
    [g, big] = put(g, "p2", bear("Ours"), 0);
    g = structuredClone(g);
    addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [big], mod: { kind: "keywords", keywords: ["haste"] } });
    [g, mutation] = inHand(g, "p1", mutationCard());
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "castSpell", cardId: mutation, targets: [{ kind: "card", id: big }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[big]!, "Haste")).toBe(false);
    // Un mot-clé donné après l'aura reste.
    g = structuredClone(g);
    addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [big], mod: { kind: "keywords", keywords: ["trample"] } });
    expect(hasKeyword(g, g.cards[big]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[big]!, "Indestructible")).toBe(true);
  });

  it("un seigneur arrivé avant l'aura ne donne plus son mot-clé, un seigneur arrivé après le donne", () => {
    let g = toMain(newTestGame(2));
    let victim: string, mutation: string;
    [g] = put(g, "p2", lord(), 0);
    [g, victim] = put(g, "p2", bear("Ours"), 0);
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(true);
    [g, mutation] = inHand(g, "p1", mutationCard());
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "castSpell", cardId: mutation, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(false);
    [g] = put(g, "p2", lord(), 0);
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(true);
  });

  it("un « devient 3/3 » plus ancien que l'aura est écrasé par elle (7b)", () => {
    let g = toMain(newTestGame(2));
    let rock: string, mutation: string;
    [g, rock] = put(g, "p2", fakeCard("Caillou", { typeLine: "Artifact", power: "", toughness: "" }), 0);
    g = structuredClone(g);
    g.cards[rock]!.animated = { power: 3, toughness: 3, forever: true, timestamp: 1 };
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 3, toughness: 3 });
    // L'aura impose un insecte artefact créature : c'est la créature de l'aura qui compte, le « devient 3/3 » plus ancien est écrasé (7b).
    [g, mutation] = inHand(g, "p1", mutationCard());
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "castSpell", cardId: mutation, targets: [{ kind: "card", id: rock }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 0, toughness: 1 });
  });
});
