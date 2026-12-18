import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardName } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./ulalek-oracle.json" with { type: "json" };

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

/** Une carte du deck Ulalek, avec son texte Oracle exact. */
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
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });

const SIMPLES = ["Darksteel Monolith", "Mystic Forge", "Bismuth Mindrender", "Conduit of Ruin", "It That Heralds the End", "Food Chain", "Kozilek's Unsealing", "Null Elemental Blast", "Ugin's Binding", "Eldrazi Conscription", "Kozilek's Command", "Crib Swap", "All Is Dust", "Ugin's Labyrinth", "Talon Gates of Madara", "Forsaken Monument", "Ulamog, the Defiler", "Zhulodok, Void Gorger", "Eye of Ugin", "Ugin, Eye of the Storms", "Energy Tap", "Selective Obliteration"];

describe("Deck Ulalek : cartes simples", () => {
  it("les 22 cartes simples sont gérées à 100 %", () => {
    for (const n of SIMPLES) expect(cardSupport(real(n)).level, n).toBe("full");
  });

  it("Forsaken Monument : un {C} supplémentaire quand on engendre du {C}", () => {
    let g = toMain(newTestGame(2));
    let mon: string, ring: string;
    [g, mon] = put(g, "p1", real("Forsaken Monument"));
    [g, ring] = put(g, "p1", fakeCard("Sol Ring", { typeLine: "Artifact", oracleText: "{T}: Add {C}{C}.", manaCost: "{1}" }));
    g = act(g, "p1", { type: "tapForMana", cardId: ring });
    g = resolveAll(g);
    expect(g.players.p1!.manaPool.C).toBe(3);
    expect(mon).toBeTruthy();
  });

  it("Energy Tap : du {C} égal à la valeur de mana de la créature engagée", () => {
    let g = toMain(newTestGame(2));
    let b: string, tap: string;
    [g, b] = put(g, "p1", bear());
    [g, tap] = inHand(g, "p1", real("Energy Tap"), 1);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: tap, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[b]!.tapped).toBe(true);
    expect(g.players.p1!.manaPool.C).toBe(2);
  });

  it("Food Chain : exiler une créature donne 1 + sa valeur de mana, d'une couleur", () => {
    let g = toMain(newTestGame(2));
    let fc: string, b: string;
    [g, fc] = put(g, "p1", real("Food Chain"));
    [g, b] = put(g, "p1", bear(), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: fc, index: 0, sacrifice: b, color: "G" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.exile).toContain(b);
    expect(g.pendingMana?.count).toBe(3);
    expect(g.pendingMana?.sameColor).toBe(true);
    expect(g.pendingMana?.restrict).toBe("Creature");
    g = act(g, "p1", { type: "chooseMana", mana: ["G", "G", "G"] });
    const spent = (g.players.p1!.restrictedMana ?? []).filter((m) => m.mana === "G").length;
    expect(spent).toBe(3);
  });

  it("Talon Gates of Madara : se pose depuis la main pour {4}", () => {
    let g = toMain(newTestGame(2));
    let tg: string;
    [g, tg] = inHand(g, "p1", real("Talon Gates of Madara"));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: tg, index: 1 });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(tg);
  });

  it("All Is Dust : chacun sacrifie ses permanents colorés", () => {
    let g = toMain(newTestGame(2));
    let ad: string, mine: string, theirs: string, art: string;
    [g, mine] = put(g, "p1", bear());
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    [g, art] = put(g, "p2", fakeCard("Sol Ring", { typeLine: "Artifact", oracleText: "{T}: Add {C}{C}.", manaCost: "{1}" }), 1);
    [g, ad] = inHand(g, "p1", real("All Is Dust"), 1);
    g = mana(g, "p1", "CCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: ad });
    g = resolveAll(g);
    expect(g.players.p1!.zones.graveyard).toContain(mine);
    expect(g.players.p2!.zones.graveyard).toContain(theirs);
    expect(g.players.p2!.zones.battlefield).toContain(art);
  });

  it("Null Elemental Blast : contre un sort multicolore, pas un sort monocolore", () => {
    let g = toMain(newTestGame(2));
    let blast: string, multi: string, mono: string;
    [g, multi] = inHand(g, "p1", fakeCard("Multi", { typeLine: "Sorcery", manaCost: "{R}{G}", manaValue: 2, colors: ["R", "G"], oracleText: "You gain 1 life." }));
    [g, mono] = inHand(g, "p1", fakeCard("Mono", { typeLine: "Sorcery", manaCost: "{G}", manaValue: 1, colors: ["G"], oracleText: "You gain 1 life." }), 1);
    [g, blast] = inHand(g, "p2", real("Null Elemental Blast"));
    g = mana(g, "p1", "RGG");
    g = mana(g, "p2", "CC");
    g = act(g, "p1", { type: "castSpell", cardId: mono });
    g = act(g, "p1", { type: "passPriority" });
    const bad = applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: blast, modes: [0], targets: [{ kind: "card", id: mono }] } as never });
    expect(bad.ok).toBe(false);
    g = resolveAll(g);
    g = act(g, "p1", { type: "castSpell", cardId: multi });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: blast, modes: [0], targets: [{ kind: "card", id: multi }] } as never);
    g = resolveAll(g);
    expect(g.players.p1!.zones.graveyard).toContain(multi);
  });
  it("Ugin's Labyrinth : {C}{C} au lieu de {C} quand une carte est exilée avec elle (607.2a)", () => {
    let g = toMain(newTestGame(2));
    let lab: string, big: string;
    [g, lab] = put(g, "p1", real("Ugin's Labyrinth"));
    g = act(g, "p1", { type: "tapForMana", cardId: lab });
    expect(g.players.p1!.manaPool.C).toBe(1);
    g = structuredClone(g);
    g.cards[lab]!.tapped = false;
    g.players.p1!.manaPool.C = 0;
    [g, big] = inHand(g, "p1", fakeCard("Gros", { typeLine: "Artifact", manaCost: "{9}", manaValue: 9 }));
    g = act(g, "p1", { type: "moveCard", cardId: big, to: "exile", force: true });
    g = structuredClone(g);
    g.cards[lab]!.imprinted = big;
    g = act(g, "p1", { type: "tapForMana", cardId: lab });
    expect(g.players.p1!.manaPool.C).toBe(2);
  });
});
