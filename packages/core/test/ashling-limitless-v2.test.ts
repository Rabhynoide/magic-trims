import { describe, expect, it } from "vitest";
import { costReductions } from "../src/statics-couts.js";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";
import deck from "./ashling-limitless-v2-oracle.json" with { type: "json" };

// Deck Ashling, the Limitless V2 : les quatre cartes non gérées (Oracle exact, Scryfall).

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

/** Une carte à deux faces (la face avant donne le nom et les caractéristiques). */
function dfc(front: string, back: string, extra: Partial<CardData> = {}): CardData {
  const f = (deck as OracleCard[]).find((d) => d.name === front)!;
  const b = (deck as OracleCard[]).find((d) => d.name === back)!;
  const face = (c: OracleCard) => ({ name: c.name, manaCost: c.manaCost ?? "", typeLine: c.typeLine, oracleText: c.oracleText ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
  return { ...real(front, extra), faces: [face(f), face(b)] };
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function inGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}
function onTopOfLibrary(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "library", position: "top", force: true });
  return [g, g.players[playerId]!.zones.library[0]!];
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen))) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

const creature = (name: string, mv: number, type = "Bear") => fakeCard(name, { typeLine: `Creature — ${type}`, power: "2", toughness: "2", manaCost: `{${mv}}`, manaValue: mv });
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const oui = (g: GameState, playerId: string) => act(g, playerId, { type: "decideOptional", cardId: g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!, accept: true });
const choose = (g: GameState, ids: string[]) => act(g, pending(g)!.cardChoice!.playerId ?? pending(g)!.controllerId, { type: "chooseCards", cardId: pending(g)!.instanceId, cardIds: ids });

describe("Deck Ashling V2", () => {
  it("les cartes sont « full »", () => {
    for (const name of ["Rottenmouth Viper", "Grave Sifter", "Semblance Anvil", "Birthing Ritual"]) expect(cardSupport(real(name)).level, name).toBe("full");
  });

  function rituel() {
    let g = newTestGame(2);
    let ritual: string, ours: string, petit: string, gros: string;
    [g, ritual] = put(g, "p1", real("Birthing Ritual"), 0);
    [g, ours] = put(g, "p1", creature("Ours", 2), 1);
    [g, gros] = onTopOfLibrary(g, "p1", creature("Trop gros", 4), 2);
    [g, petit] = onTopOfLibrary(g, "p1", creature("Juste", 3), 3);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    return { g, ritual, ours, petit, gros };
  }

  it("Birthing Ritual : sacrifier une créature de VM 2 met une créature de VM 3 ou moins en jeu", () => {
    let { g, ours, petit, gros } = rituel();
    expect(pending(g)!.cardChoice!.options).toEqual([ours]);
    expect(pending(g)!.cardChoice!.shown).toHaveLength(7);
    g = choose(g, [ours]);
    expect(pending(g)!.cardChoice!.options).toContain(petit);
    expect(pending(g)!.cardChoice!.options).not.toContain(gros);
    g = choose(g, [petit]);
    expect(g.cards[petit]!.zone).toBe("battlefield");
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(g.cards[gros]!.zone).toBe("library");
  });

  it("Birthing Ritual : sans sacrifice, rien n'entre", () => {
    let { g, ours, petit } = rituel();
    g = choose(g, []);
    expect(pending(g)).toBeUndefined();
    expect(g.cards[petit]!.zone).toBe("library");
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(g.stack).toHaveLength(0);
  });

  it("Grave Sifter : chaque joueur choisit un type et reprend ses cartes de ce type", () => {
    let g = newTestGame(2);
    let a: string, b: string, c: string;
    [g, a] = inGraveyard(g, "p1", creature("Elfe A", 2, "Elf"), 1);
    [g, b] = inGraveyard(g, "p1", creature("Gobelin", 2, "Goblin"), 2);
    [g, c] = inGraveyard(g, "p2", creature("Gobelin B", 2, "Goblin"), 0);
    [g] = put(g, "p1", real("Grave Sifter"), 0);
    g = resolveAll(g);
    expect(pending(g)!.cardChoice!.playerId).toBe("p1");
    g = choose(g, ["type:Elf"]);
    g = choose(g, [a]);
    expect(pending(g)!.cardChoice!.playerId).toBe("p2");
    g = choose(g, ["type:Goblin"]);
    g = choose(g, [c]);
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("hand");
  });

  it("Semblance Anvil : {2} de moins pour les sorts d'un type de la carte exilée", () => {
    let g = newTestGame(2);
    let anvil: string, exilee: string;
    [g, exilee] = inHand(g, "p1", creature("Exilée", 2), 1);
    [g, anvil] = put(g, "p1", real("Semblance Anvil"), 0);
    g = resolveAll(g);
    if (!pending(g)) g = resolveAll(oui(g, "p1"));
    g = choose(g, [exilee]);
    expect(g.cards[anvil]!.imprinted).toBe(exilee);
    const sort = (typeLine: string) => costReductions(g, "p1", { typeLine, colors: [] }).generic;
    expect(sort("Creature — Elf")).toBe(2);
    expect(sort("Artifact Creature — Golem")).toBe(2);
    expect(sort("Instant")).toBe(0);
  });

  it("Rottenmouth Viper : un passage par marqueur, choix de chaque adversaire", () => {
    let g = newTestGame(2);
    let viper: string, ours: string;
    [g, ours] = put(g, "p2", creature("Ours", 2), 0);
    [g, viper] = put(g, "p1", real("Rottenmouth Viper"), 0);
    g = resolveAll(g);
    // 1 marqueur à l'arrivée : un seul passage, l'adversaire peut perdre 4 PV (le sort) ou sacrifier.
    expect(g.cards[viper]!.counters.blight).toBe(1);
    const vie = g.players.p2!.life;
    g = choose(g, [pending(g)!.instanceId]);
    expect(g.players.p2!.life).toBe(vie - 4);
    expect(g.cards[ours]!.zone).toBe("battlefield");
  });
});
