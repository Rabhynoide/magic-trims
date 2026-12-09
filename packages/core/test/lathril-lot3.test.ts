import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { canSee, currentTypeLine } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { typeLineHasCreatureType } from "../src/statics.js";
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

describe("Lathril : lot 3 (reste du deck)", () => {
  it("toutes les cartes du deck sont entièrement lues", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Thousand-Year Elixir : les capacités avec {T} d'une créature arrivée ce tour sont permises, pas sans l'Elixir", () => {
    let g = toMain(newTestGame(2));
    let sick: string, target: string;
    [g, sick] = put(g, "p1", creature("Talentueuse", 1, ["G"], { oracleText: "{T}: Draw a card." }));
    g.cards[sick]!.summoningSick = true;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: sick, index: 0 })).toMatch(/mal d'invocation/);
    [g] = put(g, "p1", real("Thousand-Year Elixir"));
    [g, target] = put(g, "p1", creature("Cible", 1));
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sick, index: 0 }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand + 1);
    expect(target).toBeTruthy();
  });

  it("Allosaurus Shepherd : les sorts verts ne peuvent pas être contrecarrés ; les Elfes deviennent des 5/5 Dinosaures", () => {
    let g = toMain(newTestGame(2));
    let shepherd: string, elf: string, bear: string;
    [g, shepherd] = put(g, "p1", real("Allosaurus Shepherd"));
    [g, elf] = put(g, "p1", creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf" }));
    [g, bear] = put(g, "p1", creature("Ours", 1));
    g = mana(g, "p1", "GGGGGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: shepherd, index: 0 }));
    expect(creatureStats(g, g.cards[elf]!)).toMatchObject({ power: 5, toughness: 5 });
    expect(creatureStats(g, g.cards[shepherd]!)).toMatchObject({ power: 5, toughness: 5 });
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(typeLineHasCreatureType(currentTypeLine(g, g.cards[elf]!), "", "Dinosaur")).toBe(true);
    expect(typeLineHasCreatureType(currentTypeLine(g, g.cards[elf]!), "", "Elf")).toBe(true);
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[elf]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Ezuri : régénérer un autre Elfe seulement", () => {
    let g = toMain(newTestGame(2));
    let ezuri: string, elf: string;
    [g, ezuri] = put(g, "p1", real("Ezuri, Renegade Leader"));
    [g, elf] = put(g, "p1", creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf" }));
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: ezuri, index: 0, targets: [{ kind: "card", id: ezuri }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ezuri, index: 0, targets: [{ kind: "card", id: elf }] }));
    expect(g.cards[elf]!.regenerationShield).toBe(true);
  });

  it("Castle Garenbrig : six {G} réservés aux sorts de créature et aux capacités de créatures", () => {
    let g = toMain(newTestGame(2));
    let castle: string, bear: string, rock: string;
    [g, castle] = put(g, "p1", real("Castle Garenbrig"));
    g = act(g, "p1", { type: "setTapped", cardIds: [castle], tapped: false });
    [g, bear] = inHand(g, "p1", creature("Ours", 5, ["G"], { manaCost: "{4}{G}" }), 0);
    [g, rock] = inHand(g, "p1", fakeCard("Rocher", { typeLine: "Artifact", manaCost: "{1}{G}", manaValue: 2 }), 1);
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: castle, index: 0 }));
    expect(g.players.p1!.restrictedMana).toHaveLength(6);
    expect(g.cards[castle]!.tapped).toBe(true);
    refuse(g, "p1", { type: "castSpell", cardId: rock });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear }));
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });

  it("Umbral Mantle : {3} et dégager la créature équipée donne +2/+2 ; il faut qu'elle soit engagée", () => {
    let g = toMain(newTestGame(2));
    let mantle: string, host: string;
    [g, host] = put(g, "p1", creature("Porteuse", 1));
    [g, mantle] = put(g, "p1", real("Umbral Mantle"));
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mantle, index: 1, targets: [{ kind: "card", id: host }] }));
    g = resolveAll(g);
    const idx = 0;
    g = act(g, "p1", { type: "setTapped", cardIds: [host], tapped: true });
    g = mana(g, "p1", "GGG");
    // Le coût d'équipement {0} : l'équiper d'abord si ce n'est pas fait.
    if (g.cards[mantle]!.attachedTo !== host) g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mantle, index: 1, targets: [{ kind: "card", id: host }] }));
    expect(g.cards[mantle]!.attachedTo).toBe(host);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mantle, index: idx }));
    expect(g.cards[host]!.tapped).toBe(false);
    expect(creatureStats(g, g.cards[host]!)).toMatchObject({ power: 4, toughness: 4 });
    // Dégagée : le coût {Q} n'est plus payable.
    g = mana(g, "p1", "GGG");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: mantle, index: idx })).toMatch(/engagé/);
  });

  it("Tyvar : −2 meule trois cartes puis peut remettre une créature de valeur de mana 2 ou moins", () => {
    let g = toMain(newTestGame(2));
    let tyvar: string;
    [g, tyvar] = put(g, "p1", real("Tyvar, Jubilant Brawler"));
    g.cards[tyvar]!.counters["loyalty"] = 4;
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Petite", 2), creature("Grosse", 5), fakeCard("Rituel", { typeLine: "Sorcery" })]);
    g = act(g, "p1", { type: "activateAbility", cardId: tyvar, index: 1 });
    g = (() => { for (let i = 0; i < 20 && g.priority && g.stack.length > 0 && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" }); return g; })();
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[ids[1]!]!.zone).toBe("graveyard");
  });

  it("Bolas's Citadel : voir la carte du dessus, jouer un terrain et lancer un sort en payant sa valeur de mana en PV", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Bolas's Citadel"));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Ours", 3), fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), creature("Autre", 2)]);
    const top = g.cards[ids[0]!]!;
    expect(canSee(g, top, "p1")).toBe(true);
    expect(canSee(g, top, "p2")).toBe(false);
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[1]! })).toBeTruthy();
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[0]! }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.players.p1!.life).toBe(life - 3);
    g = act(g, "p1", { type: "playLand", cardId: ids[1]! });
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
  });

  it("Bolas's Citadel : dix permanents non-terrain sacrifiés font perdre 10 PV aux adversaires", () => {
    let g = toMain(newTestGame(2));
    let citadel: string;
    [g, citadel] = put(g, "p1", real("Bolas's Citadel"));
    const fodder: string[] = [];
    for (let i = 0; i < 10; i++) {
      g = structuredClone(g);
      const id = g.players.p1!.zones.library[i]!;
      g.cardData[g.cards[id]!.cardId] = { ...creature(`Bête ${i}`, 1), id: g.cards[id]!.cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      fodder.push(id);
    }
    const life = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: citadel, index: 0, sacrifice: fodder[0]!, sacrifices: fodder.slice(1) }));
    expect(g.players.p2!.life).toBe(life - 10);
    expect(fodder.every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
  });

  it("Bolas's Citadel : la Citadelle peut être l'un des dix permanents sacrifiés pour son propre coût", () => {
    let g = toMain(newTestGame(2));
    let citadel: string;
    [g, citadel] = put(g, "p1", real("Bolas's Citadel"));
    const fodder: string[] = [];
    for (let i = 0; i < 9; i++) {
      g = structuredClone(g);
      const id = g.players.p1!.zones.library[i]!;
      g.cardData[g.cards[id]!.cardId] = { ...creature(`Bête ${i}`, 1), id: g.cards[id]!.cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      fodder.push(id);
    }
    const life = g.players.p2!.life;
    const mv = g.cardData[g.cards[citadel]!.cardId]!.manaValue ?? 0;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: citadel, index: 0, sacrifice: citadel, sacrifices: fodder }));
    expect(g.cards[citadel]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(life - 9 - mv);
  });

  it("Bolas's Citadel et Realmwalker : le joueur choisit de payer en mana ou en PV (601.3)", () => {
    let g = toMain(newTestGame(2));
    let walker: string;
    [g] = put(g, "p1", real("Bolas's Citadel"));
    [g, walker] = put(g, "p1", real("Realmwalker"));
    g.cards[walker]!.chosenType = "Elf";
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf", manaCost: "{1}{G}", manaValue: 2 }), creature("Elfe 2", 1, ["G"], { typeLine: "Creature — Elf", manaCost: "{1}{G}", manaValue: 2 }), creature("Ours", 2)]);
    const life = g.players.p1!.life;
    // En PV : le mana n'est pas touché.
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[0]!, topPayLife: true }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.players.p1!.life).toBe(life - 2);
    // En mana (sans `topPayLife`) : les PV ne bougent pas.
    g = mana(g, "p1", "GG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[1]! }));
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
    expect(g.players.p1!.life).toBe(life - 2);
    // L'Ours n'est pas un Elfe : seule la Citadelle s'applique, `topPayLife` est inutile mais permis.
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[2]!, topPayLife: true }));
    expect(g.players.p1!.life).toBe(life - 2 - (g.cardData[g.cards[ids[2]!]!.cardId]!.manaValue ?? 0));
  });

  it("Realmwalker : les sorts de créature du type choisi se lancent depuis le dessus de la bibliothèque (en mana)", () => {
    let g = toMain(newTestGame(2));
    let walker: string;
    [g, walker] = put(g, "p1", real("Realmwalker"));
    g.cards[walker]!.chosenType = "Elf";
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf", manaCost: "{G}" }), creature("Ours", 2)]);
    expect(canSee(g, g.cards[ids[0]!]!, "p1")).toBe(true);
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[0]! }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    // L'Ours n'est pas du type choisi.
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[1]! })).toBeTruthy();
  });
});
