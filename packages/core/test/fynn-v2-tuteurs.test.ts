import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./fynn-v2-oracle.json" with { type: "json" };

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

/** Une carte du deck Fynn v2, avec son texte Oracle exact. */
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

describe("Fynn v2 : tuteurs", () => {
  it("les six cartes sont entièrement lues", () => {
    for (const name of ["Worldly Tutor", "Green Sun's Zenith", "Natural Order", "Eldritch Evolution", "Finale of Devastation", "Triumph of the Hordes"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Green Sun's Zenith : créature verte de valeur de mana X ou moins, puis le sort est mélangé dans la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let gsz: string;
    [g, gsz] = inHand(g, "p1", real("Green Sun's Zenith"));
    const gszData = g.cards[gsz]!.cardId;
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Ours vert", 3), creature("Gros vert", 4), creature("Ours rouge", 2, ["R"]), fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] })]);
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: gsz, x: 3 }));
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    const gszCard = gszData;
    expect(g.players.p1!.zones.library.some((id) => g.cards[id]!.cardId === gszCard)).toBe(true);
    expect(g.players.p1!.zones.graveyard.some((id) => g.cards[id]!.cardId === gszCard)).toBe(false);
    expect(g.log.some((l) => /Green Sun's Zenith est mélangé\(e\) dans la bibliothèque/.test(l.message))).toBe(true);
  });

  it("Natural Order : sacrifier une créature verte (pas une autre), puis une créature verte sans limite de valeur de mana", () => {
    let g = toMain(newTestGame(2));
    let red: string, green: string, order: string;
    [g, red] = put(g, "p1", creature("Gobelin", 1, ["R"]));
    [g, green] = put(g, "p1", creature("Elfe", 1));
    [g, order] = inHand(g, "p1", real("Natural Order"));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Titan vert", 10), creature("Titan noir", 10, ["B"])]);
    g = mana(g, "p1", "GGGG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: order, sacrifice: red })).toMatch(/créature verte/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: order })).toMatch(/créature verte/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: order, sacrifice: green }));
    expect(g.cards[green]!.zone).toBe("graveyard");
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[order]!.zone).toBe("graveyard");
  });

  it("Eldritch Evolution : valeur de mana jusqu'à 2 de plus que la créature sacrifiée, puis le sort est exilé", () => {
    let g = toMain(newTestGame(2));
    let fodder: string, evo: string;
    [g, fodder] = put(g, "p1", creature("Trois", 3, ["B"]));
    [g, evo] = inHand(g, "p1", real("Eldritch Evolution"));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Cinq", 5, ["U"]), creature("Six", 6), fakeCard("Rituel", { typeLine: "Sorcery", manaValue: 1 })]);
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: evo, sacrifice: fodder }));
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    expect(top.cardChoice?.label).toMatch(/au plus 5/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[evo]!.zone).toBe("exile");
    expect(g.log.some((l) => /mélange sa bibliothèque/.test(l.message))).toBe(true);
  });

  it("Worldly Tutor : une créature révélée, puis mise sur le dessus après le mélange", () => {
    let g = toMain(newTestGame(2));
    let tutor: string;
    [g, tutor] = inHand(g, "p1", real("Worldly Tutor"));
    let ids: string[];
    [g, ids] = library(g, "p1", [fakeCard("Rituel", { typeLine: "Sorcery" }), creature("Cible", 7)]);
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: tutor }));
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[1]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[1]!] }));
    expect(g.players.p1!.zones.library[0]).toBe(ids[1]);
  });

  it("Finale of Devastation : depuis le cimetière, pas de mélange ; X ≥ 10 donne +X/+X et la célérité", () => {
    let g = toMain(newTestGame(2));
    let finale: string, dead: string, other: string;
    [g, other] = put(g, "p1", creature("Témoin", 2));
    [g, dead] = put(g, "p1", creature("Mort", 4, ["B"]));
    [g, finale] = inHand(g, "p1", real("Finale of Devastation"));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Dans la bibliothèque", 10)]);
    const before = [...g.players.p1!.zones.library];
    g = mana(g, "p1", "GGGGGGGGGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: finale, x: 10 }));
    // « library and/or graveyard » : le joueur dit d'abord où il cherche ; le cimetière seul ne mélange pas la bibliothèque.
    const zone = g.cards[pending(g)!]!;
    expect(zone.cardChoice?.options).toEqual(["choix:Bibliothèque", "choix:Cimetière", "choix:Les deux"]);
    g = act(g, "p1", { type: "chooseCards", cardId: zone.instanceId, cardIds: ["choix:Cimetière"] });
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([dead]);
    expect(top.cardChoice?.label).toMatch(/de ton cimetière/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [dead] }));
    expect(g.cards[dead]!.zone).toBe("battlefield");
    expect(g.players.p1!.zones.library).toEqual(before);
    expect(creatureStats(g, g.cards[other]!)).toMatchObject({ power: 12, toughness: 12 });
    expect(hasKeyword(g, g.cards[dead]!, "Haste")).toBe(true);
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[other]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Finale of Devastation : X < 10, pas de bonus ; carte de la bibliothèque, on mélange", () => {
    let g = toMain(newTestGame(2));
    let finale: string;
    [g, finale] = inHand(g, "p1", real("Finale of Devastation"));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Deux", 2), creature("Trois", 3)]);
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: finale, x: 2 }));
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Bibliothèque"] });
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(creatureStats(g, g.cards[ids[0]!]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(g.log.some((l) => /mélange sa bibliothèque/.test(l.message))).toBe(true);
  });

  it("Finale of Devastation : les deux zones fouillées, rien de pris : la bibliothèque est mélangée quand même (701.19)", () => {
    let g = toMain(newTestGame(2));
    let finale: string, dead: string;
    [g, dead] = put(g, "p1", creature("Mort", 1));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    [g, finale] = inHand(g, "p1", real("Finale of Devastation"));
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: finale, x: 1 }));
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Les deux"] });
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toContain(dead);
    expect(top.cardChoice?.label).toMatch(/ta bibliothèque ou ton cimetière/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [] }));
    expect(g.cards[dead]!.zone).toBe("graveyard");
    expect(g.log.some((l) => /mélange sa bibliothèque/.test(l.message))).toBe(true);
  });

  it("Triumph of the Hordes : +1/+1, piétinement et infection jusqu'à la fin du tour", () => {
    const fx = parseSpellEffects(real("Triumph of the Hordes").oracleText, "Triumph of the Hordes");
    expect(fx.effects).toEqual([{ type: "grantAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, keywords: ["trample", "infect"], power: 1, toughness: 1 }]);
    let g = toMain(newTestGame(2));
    let bear: string, triumph: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g, triumph] = inHand(g, "p1", real("Triumph of the Hordes"));
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: triumph }));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[bear]!, "Infect")).toBe(true);
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
  });
});
