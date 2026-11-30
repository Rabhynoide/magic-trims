import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./lathril-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };

/** Une carte du deck Lathril, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}

/** Met une carte de la main sur le champ de bataille (sans mal d'invocation). */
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

/** Remplace les cartes du dessus de la bibliothèque par celles voulues. */
function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const pending = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, mv: number, colors: string[] = ["G"], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaValue: mv, manaCost: `{${mv}}`, power: "2", toughness: "2", colors, ...extra });

describe("Lathril : lot 1 (déclencheurs, tuteurs, coûts, statiques)", () => {
  it("les cartes du lot sont entièrement lues", () => {
    for (const name of ["Elvish Harbinger", "Fauna Shaman", "Skemfar Avenger", "Dwynen's Elite", "Craterhoof Behemoth", "Nurturing Peatland", "Concordant Crossroads"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
    // Tyvar : seul le « +1 » est lu dans ce lot.
    expect(cardSupport(real("Tyvar, Jubilant Brawler")).unknown).not.toContain("+1: Untap up to one target creature.");
  });

  it("Dwynen's Elite : un jeton Elfe Guerrier seulement si l'on contrôle un autre Elfe", () => {
    const elf = (n: string) => creature(n, 1, ["G"], { typeLine: "Creature — Elf" });
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Dwynen's Elite"));
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toHaveLength(1);
    let g2 = toMain(newTestGame(2));
    [g2] = put(g2, "p1", elf("Autre elfe"));
    [g2] = put(g2, "p1", real("Dwynen's Elite"));
    g2 = resolveAll(g2);
    const names = g2.players.p1!.zones.battlefield.map((id) => g2.cardData[g2.cards[id]!.cardId]!.name);
    expect(names).toHaveLength(3);
    expect(names.filter((n) => /Elf/.test(n))).toHaveLength(1);
  });

  it("Craterhoof Behemoth : +X/+X et piétinement, X = nombre de créatures que l'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let ally: string, hoof: string;
    [g, ally] = put(g, "p1", creature("Allié", 2));
    [g, hoof] = put(g, "p1", real("Craterhoof Behemoth"));
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[ally]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(creatureStats(g, g.cards[hoof]!)).toMatchObject({ power: 7, toughness: 7 });
    expect(hasKeyword(g, g.cards[ally]!, "Trample")).toBe(true);
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[ally]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Skemfar Avenger : pioche et perd 1 PV quand un autre Elfe ou Berserker non-jeton meurt, pas un autre type", () => {
    let g = toMain(newTestGame(2));
    let elf: string, berserker: string, beast: string;
    [g] = put(g, "p1", real("Skemfar Avenger"));
    [g, elf] = put(g, "p1", creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf" }));
    [g, berserker] = put(g, "p1", creature("Berserker", 1, ["R"], { typeLine: "Creature — Human Berserker" }));
    [g, beast] = put(g, "p1", creature("Bête", 1));
    const hand = g.players.p1!.zones.hand.length;
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: beast, to: "graveyard", force: true }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand);
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: elf, to: "graveyard", force: true }));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: berserker, to: "graveyard", force: true }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand + 2);
    expect(g.players.p1!.life).toBe(life - 2);
  });

  it("Elvish Harbinger : un Elfe cherché et mis sur le dessus de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Ours", 2), creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf" })]);
    [g] = put(g, "p1", real("Elvish Harbinger"));
    while (g.priority && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)) g = act(g, g.priority.playerId, { type: "passPriority" });
    const opt = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: opt, accept: true }));
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[1]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[1]!] }));
    expect(g.players.p1!.zones.library[0]).toBe(ids[1]);
  });

  it("Fauna Shaman : le coût demande une carte créature de la main, puis on cherche une créature", () => {
    let g = toMain(newTestGame(2));
    let shaman: string;
    [g, shaman] = put(g, "p1", real("Fauna Shaman"), 0);
    let spell: string, bear: string;
    [g, spell] = inHand(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery" }), 0);
    [g, bear] = inHand(g, "p1", creature("Ours", 2), 1);
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Cible", 5)]);
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: shaman, index: 0, discard: [spell] })).toMatch(/créature/);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: shaman, index: 0, discard: [bear] }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    const top = g.cards[pending(g)!]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("hand");
  });

  it("Concordant Crossroads : toutes les créatures ont la célérité, y compris celles des adversaires", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string;
    [g] = put(g, "p1", real("Concordant Crossroads"));
    [g, mine] = put(g, "p1", creature("À moi", 2));
    [g, theirs] = put(g, "p2", creature("À lui", 2));
    expect(hasKeyword(g, g.cards[mine]!, "Haste")).toBe(true);
    expect(hasKeyword(g, g.cards[theirs]!, "Haste")).toBe(true);
  });

  it("Nurturing Peatland : engager et payer 1 PV donne {B} ou {G}", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = put(g, "p1", real("Nurturing Peatland"));
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "tapForMana", cardId: land, choice: 1 });
    expect(g.players.p1!.manaPool.G).toBe(1);
    expect(g.players.p1!.life).toBe(life - 1);
  });

  it("Tyvar, Jubilant Brawler : +1 dégage jusqu'à une créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let tyvar: string, c: string;
    [g, c] = put(g, "p1", creature("Engagée", 2));
    g = act(g, "p1", { type: "setTapped", cardIds: [c], tapped: true });
    [g, tyvar] = put(g, "p1", real("Tyvar, Jubilant Brawler"));
        g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tyvar, index: 0, targets: [{ kind: "card", id: c }] }));
    expect(g.cards[c]!.tapped).toBe(false);
  });
});
