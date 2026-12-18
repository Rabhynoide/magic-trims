import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { characteristics } from "../src/layers.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";

// Deck Undead Unleashed (Wilhelt, the Rotcleaver) : les cartes délicates (copies, remplacement de blessures, couches).
// Oracle exact (precon-oracle.json).
const ORACLE = {
  "Liliana, Death's Majesty": {
    t: "Legendary Planeswalker — Liliana",
    o: "+1: Create a 2/2 black Zombie creature token. Mill two cards.\n−3: Return target creature card from your graveyard to the battlefield. That creature is a black Zombie in addition to its other colors and types.\n−7: Destroy all non-Zombie creatures.",
    l: "5",
  },
  "Undead Alchemist": {
    t: "Creature — Zombie",
    o: "If a Zombie you control would deal combat damage to a player, instead that player mills that many cards.\nWhenever a creature card is put into an opponent's graveyard from their library, exile that card and create a 2/2 black Zombie creature token.",
    p: "4",
    d: "2",
  },
  "Shadow Kin": {
    t: "Creature — Shapeshifter",
    o: "Flash\nAt the beginning of your upkeep, each player mills three cards. You may exile a creature card from among the cards milled this way. If you do, this creature becomes a copy of that card, except it has this ability.",
    p: "3",
    d: "2",
  },
  "Hour of Eternity": { t: "Sorcery", o: "Exile X target creature cards from your graveyard. For each card exiled this way, create a token that's a copy of that card, except it's a 4/4 black Zombie." },
} as const;

function real(name: keyof typeof ORACLE, extra: Partial<CardData> = {}): CardData {
  const c = ORACLE[name] as { t: string; o: string; p?: string; d?: string; l?: string };
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "", manaValue: 0, ...(c.p ? { power: c.p, toughness: c.d } : {}), ...(c.l ? { loyalty: c.l } : {}), ...extra });
}

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte de la main du joueur, réécrite avec `card`, déplacée dans `to`. */
function place(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" | "hand", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to !== "hand") g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") delete g.cards[id]!.summoningSick;
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 40): GameState {
  return advanceUntil(g, (s) => s.stack.length === 0 || s.stack.some((id) => s.cards[id]?.cardChoice || s.cards[id]?.scry), max);
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

describe("Undead Unleashed : cartes délicates", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const name of Object.keys(ORACLE) as (keyof typeof ORACLE)[]) expect(cardSupport(real(name)).level, name).toBe("full");
  });

  it("Liliana, Death's Majesty −3 : la créature revient, noire et Zombie en plus de ses couleurs et types", () => {
    let g = toMain(newTestGame(2));
    let lili: string, dead: string;
    [g, lili] = place(g, "p1", real("Liliana, Death's Majesty"), "battlefield", 0);
    if (!g.cards[lili]!.counters.loyalty) g = act(g, "p1", { type: "adjustCardCounter", cardId: lili, kind: "loyalty", delta: 5 });
    [g, dead] = place(g, "p1", fakeCard("Elfe archer", { typeLine: "Creature — Elf Archer", power: "1", toughness: "2", manaCost: "{G}", manaValue: 1, colors: ["G"] }), "graveyard", 0);
    g = act(g, "p1", { type: "activateAbility", cardId: lili, index: 1, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    expect(g.cards[dead]!.zone).toBe("battlefield");
    const ch = characteristics(g, g.cards[dead]!);
    expect(ch.colors).toEqual(expect.arrayContaining(["G", "B"]));
    expect(ch.subtypes).toEqual(expect.arrayContaining(["Elf", "Archer", "Zombie"]));
    expect(g.cards[lili]!.counters.loyalty).toBe(2);
  });

  it("Hour of Eternity : exactement X cibles ; chaque carte exilée donne un jeton copie 4/4 Zombie noir", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], oracleText: "Trample", keywords: ["Trample"] }), "graveyard", 0);
    [g, b] = place(g, "p1", fakeCard("Ange", { typeLine: "Legendary Creature — Angel", power: "5", toughness: "5", manaCost: "{4}{W}", manaValue: 5, colors: ["W"], oracleText: "Flying", keywords: ["Flying"] }), "graveyard", 0);
    [g, spell] = place(g, "p1", real("Hour of Eternity"), "hand", 0);
    g = mana(g, "p1", "UUCCCC");
    // 601.2c : X = 2 exige deux cibles.
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: spell, x: 2, targets: [{ kind: "card", id: a }] } as GameAction }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("exile");
    const made = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(made).toHaveLength(2);
    const names = made.map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();
    expect(names).toEqual(["Ange", "Ours"]);
    for (const id of made) {
      const t = g.cards[id]!;
      expect(creatureStats(g, t)).toMatchObject({ power: 4, toughness: 4 });
      const ch = characteristics(g, t);
      expect(ch.colors).toEqual(["B"]);
      expect(ch.subtypes).toEqual(["Zombie"]);
    }
    // L'Ange reste légendaire et volant (seuls F/E, couleur et types de créature changent).
    const angel = made.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ange")!;
    expect(g.cardData[g.cards[angel]!.cardId]!.typeLine).toMatch(/Legendary/);
    expect(g.cardData[g.cards[angel]!.cardId]!.oracleText).toMatch(/Flying/);
  });

  it("Hour of Eternity : une cible partie du cimetière ne donne pas de jeton", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), "graveyard", 0);
    [g, b] = place(g, "p1", fakeCard("Loup", { typeLine: "Creature — Wolf", power: "2", toughness: "2" }), "graveyard", 0);
    [g, spell] = place(g, "p1", real("Hour of Eternity"), "hand", 0);
    g = mana(g, "p1", "UUCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] } as GameAction);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "hand", force: true });
    g = resolveAll(g);
    const made = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(made.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toEqual(["Loup"]);
  });

  /** Les cartes du dessus de la bibliothèque de `playerId`, réécrites (la première en premier). */
  function stackLibrary(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
    g = structuredClone(g);
    const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
    ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
    return [g, ids];
  }

  function combat(g: GameState, attackers: string[], defender = "p2"): GameState {
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender })) });
    for (let i = 0; i < 40 && g.turn.step !== "main2"; i++) {
      g = resolveAll(g);
      if (g.turn.step === "main2") break;
      g = act(g, g.priority?.playerId ?? "p1", { type: "nextStep" });
    }
    return resolveAll(g);
  }

  it("Undead Alchemist : les blessures de combat d'un Zombie deviennent de la meule ; chaque carte de créature meulée est exilée et donne un Zombie", () => {
    let g = toMain(newTestGame(2));
    let alch: string, z: string, human: string;
    [g, alch] = place(g, "p1", real("Undead Alchemist"), "battlefield", 0);
    [g, z] = place(g, "p1", fakeCard("Goule", { typeLine: "Creature — Zombie", power: "2", toughness: "2", oracleText: "Lifelink", keywords: ["Lifelink"] }), "battlefield", 0);
    [g, human] = place(g, "p1", fakeCard("Soldat", { typeLine: "Creature — Human Soldier", power: "1", toughness: "1" }), "battlefield", 0);
    const bear = fakeCard("Ours meulé", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const land = fakeCard("Terrain meulé", { typeLine: "Land" });
    let lib: string[];
    [g, lib] = stackLibrary(g, "p2", [bear, land, bear, land, land, land, land]);
    const life = { p1: g.players.p1!.life, p2: g.players.p2!.life };
    const libSize = g.players.p2!.zones.library.length;
    g = combat(g, [alch, z, human]);
    // Seul le Soldat (pas un Zombie) blesse : 1 ; 4 + 2 cartes meulées ; le lien de vie ne s'applique pas (aucune blessure infligée).
    expect(g.players.p2!.life).toBe(life.p2 - 1);
    expect(g.players.p1!.life).toBe(life.p1);
    expect(g.players.p2!.zones.library.length).toBe(libSize - 6);
    // Les deux Ours (cartes de créature) sont exilés, les terrains restent au cimetière.
    expect(g.cards[lib[0]!]!.zone).toBe("exile");
    expect(g.cards[lib[2]!]!.zone).toBe("exile");
    expect(g.cards[lib[1]!]!.zone).toBe("graveyard");
    const made = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(made).toHaveLength(2);
    for (const id of made) expect(characteristics(g, g.cards[id]!).subtypes).toEqual(["Zombie"]);
  });

  it("Undead Alchemist : une carte de créature mise dans son propre cimetière ne déclenche pas ; défaussée non plus", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, "p1", real("Undead Alchemist"), "battlefield", 0);
    const bear = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    let own: string[];
    [g, own] = stackLibrary(g, "p1", [bear]);
    g = act(g, "p1", { type: "moveTopOfLibrary", count: 1, to: "graveyard" });
    g = resolveAll(g);
    expect(g.cards[own[0]!]!.zone).toBe("graveyard");
    // Une carte de créature de la main d'un adversaire mise au cimetière (pas depuis sa bibliothèque).
    let foe: string;
    [g, foe] = place(g, "p2", bear, "graveyard", 0);
    g = resolveAll(g);
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(0);
  });

  it("Shadow Kin : exile une carte de créature meulée et en devient une copie qui garde sa capacité", () => {
    let g = newTestGame(2);
    let kin: string;
    [g, kin] = place(g, "p1", real("Shadow Kin"), "battlefield", 0);
    const dragon = fakeCard("Dragon meulé", { typeLine: "Creature — Dragon", power: "5", toughness: "5", oracleText: "Flying", keywords: ["Flying"], colors: ["R"] });
    const land = fakeCard("Terrain", { typeLine: "Land" });
    // Après les deux fins de tour, chaque joueur a pioché : on prépare les bibliothèques juste avant l'entretien.
    g = endTurn(endTurn(g, "p1"), "p2");
    g = advanceUntil(g, (s) => s.turn.step === "upkeep" || s.stack.length > 0, 10);
    let p2lib: string[];
    [g, p2lib] = stackLibrary(g, "p2", [land, dragon, land]);
    [g] = stackLibrary(g, "p1", [land, land, land]);
    g = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.cardChoice), 30);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(ab.cardChoice!.options).toEqual([p2lib[1]]);
    g = act(g, "p1", { type: "chooseCards", cardId: ab.instanceId, cardIds: [p2lib[1]!] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[p2lib[1]!]!.zone).toBe("exile");
    expect(g.cards[p2lib[0]!]!.zone).toBe("graveyard");
    const k = g.cards[kin]!;
    expect(g.cardData[k.cardId]!.name).toBe("Dragon meulé");
    expect(creatureStats(g, k)).toMatchObject({ power: 5, toughness: 5 });
    // 707.9b : la copie garde la capacité d'entretien (et pas le Flash, qui n'est pas « cette capacité »).
    expect(g.cardData[k.cardId]!.oracleText).toMatch(/Flying/);
    expect(g.cardData[k.cardId]!.oracleText).toMatch(/At the beginning of your upkeep, each player mills three cards/);
    expect(cardSupport(g.cardData[k.cardId]!).level).toBe("full");
  });

  it("Shadow Kin : sans choix, il reste lui-même ; les cartes sont meulées quand même", () => {
    let g = newTestGame(2);
    let kin: string;
    [g, kin] = place(g, "p1", real("Shadow Kin"), "battlefield", 0);
    const bear = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    g = endTurn(endTurn(g, "p1"), "p2");
    g = advanceUntil(g, (s) => s.turn.step === "upkeep" || s.stack.length > 0, 10);
    let lib: string[];
    [g, lib] = stackLibrary(g, "p1", [bear, bear, bear]);
    g = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.cardChoice), 30);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: ab.instanceId, cardIds: [] } as GameAction);
    g = resolveAll(g);
    for (const id of lib) expect(g.cards[id]!.zone).toBe("graveyard");
    expect(g.cardData[g.cards[kin]!.cardId]!.name).toBe("Shadow Kin");
  });
});
