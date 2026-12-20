import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Brique commune « lancer sans payer » (`castFree`, 608.2g) : zone, filtre (types, borne de valeur de mana), choix du lanceur, « the rest », « If you don't ».

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

/** Donne ces données à une carte (par son identifiant). */
function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}

function addMana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as "R", delta: 1 });
  return g;
}

/** Passe la priorité jusqu'à une question, un lancer en attente ou une pile vide. */
function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Main de p1 sans autre sort que ceux du test : les autres cartes deviennent des terrains. */
function toMain(g: GameState): GameState {
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  for (const id of g.players.p1!.zones.hand) g = setData(g, id, fakeCard(`Terrain ${id}`, { typeLine: "Land", manaCost: "", manaValue: 0 }));
  return g;
}
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const sorcery = (name: string, mv: number) => fakeCard(name, { typeLine: "Sorcery", manaCost: `{${mv}}`, manaValue: mv, oracleText: "You gain 1 life." });
const aura = (name: string, mv: number) => fakeCard(name, { typeLine: "Enchantment — Aura", manaCost: `{${mv}}`, manaValue: mv, oracleText: "Enchant creature\nEnchanted creature gets +1/+1." });

describe("Lancer sans payer : lecture", () => {
  it("borne de valeur de mana, zone et suites", () => {
    expect(parseSpellEffects("You may cast a spell with mana value X or less from your hand without paying its mana cost.", "Electrodominance").effects).toEqual([
      { type: "castFree", from: "hand", filter: { mv: { cmp: "le", amount: "X" } } },
    ]);
    expect(parseSpellEffects("Look at the top seven cards of your library. You may cast an instant or sorcery spell with mana value less than or equal to ~'s power from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.", "Velomachus Lorehold").effects).toEqual([
      { type: "castFree", from: "libraryTop", count: 7, filter: { types: ["instant", "sorcery"], mv: { cmp: "le", amount: { q: { stat: "power", of: "self" } } } }, rest: "bottom" },
    ]);
    // Reinterpret : « equal or lesser » que le sort contré (la cible), pas le sort de l'événement.
    expect(parseSpellEffects("Counter target spell. You may cast a spell with equal or lesser mana value from your hand without paying its mana cost.", "Reinterpret").effects[1]).toEqual({
      type: "castFree",
      from: "hand",
      filter: { mv: { cmp: "le", amount: { q: { manaValueOf: 0 } } } },
    });
  });
});

describe("Lancer sans payer : jeu", () => {
  it("Electrodominance : seul un sort de valeur de mana X ou moins de la main est proposé", () => {
    let g = toMain(newTestGame(2));
    const hand = g.players.p1!.zones.hand;
    g = setData(g, hand[0]!, real("Electrodominance", { manaCost: "{X}{U}{R}", manaValue: 2 }));
    g = setData(g, hand[1]!, sorcery("Petit rituel", 2));
    g = setData(g, hand[2]!, sorcery("Gros rituel", 5));
    const [electro, small] = [hand[0]!, hand[1]!];
    g = addMana(g, "p1", "URCCC");
    g = act(g, "p1", { type: "castSpell", cardId: electro, x: 3, targets: [{ kind: "player", id: "p2" }] });
    g = resolve(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.pendingCast).toMatchObject({ cardId: small, playerId: "p1" });
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: small });
    g = resolve(g);
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.cards[small]!.zone).toBe("graveyard");
  });

  it("Herald of Amity : choix entre les Auras exilées, le reste dessous, l'Aura refusée aussi", () => {
    let g = toMain(newTestGame(2));
    const p1 = g.players.p1!;
    const herald = p1.zones.hand[0]!;
    g = setData(g, herald, real("Herald of Amity", { manaCost: "{1}", manaValue: 1, power: "2", toughness: "2" }));
    const top = p1.zones.library.slice(0, 8);
    g = setData(g, top[2]!, aura("Aura A", 2));
    g = setData(g, top[5]!, aura("Aura B", 4));
    for (const id of [top[0]!, top[1]!, top[3]!, top[4]!, top[6]!, top[7]!]) g = setData(g, id, sorcery(`Rituel ${id}`, 1));
    g = addMana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: herald });
    g = resolve(g);
    g = resolve(g);
    // Deux Auras : le lanceur choisit (ou aucune) ; le bot prendrait la plus chère.
    expect(g.replacementChoice).toMatchObject({ playerId: "p1", recommended: top[5]! });
    expect(g.replacementChoice!.options.map((o) => o.id)).toEqual([top[2]!, top[5]!, "none"]);
    const names = top.map((id) => nameOf(g, id));
    g = act(g, "p1", { type: "chooseReplacement", optionId: top[2]! });
    expect(g.pendingCast).toMatchObject({ cardId: top[2]!, declined: "bottom" });
    expect(g.players.p1!.zones.library.slice(-7).map((id) => nameOf(g, id))).toContain("Aura B");
    g = act(g, "p1", { type: "declineCast", cardId: top[2]! });
    // Les huit cartes sont dessous (dans un ordre aléatoire), aucune n'est restée en exil.
    expect(new Set(g.players.p1!.zones.library.slice(-8).map((id) => nameOf(g, id)))).toEqual(new Set(names));
    expect(g.players.p1!.zones.exile).toHaveLength(0);
  });

  it("Rashmi : la carte révélée de valeur de mana plus grande va en main sans être proposée", () => {
    let g = toMain(newTestGame(2));
    const p1 = g.players.p1!;
    const [rashmi, spell] = [p1.zones.hand[0]!, p1.zones.hand[1]!];
    g = setData(g, rashmi, real("Rashmi, Eternities Crafter", { manaCost: "{1}", manaValue: 1, power: "2", toughness: "3" }));
    g = act(g, "p1", { type: "moveCard", cardId: rashmi, to: "battlefield", force: true });
    g = setData(g, spell, sorcery("Rituel à 2", 2));
    const topId = g.players.p1!.zones.library[0]!;
    g = setData(g, topId, sorcery("Rituel à 5", 5));
    g = addMana(g, "p1", "CC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolve(g);
    expect(g.pendingCast).toBeUndefined();
    expect(g.players.p1!.zones.hand.map((id) => nameOf(g, id))).toContain("Rituel à 5");
  });

  it("Rashmi : la carte révélée de valeur de mana plus petite est proposée ; refusée, elle va en main", () => {
    let g = toMain(newTestGame(2));
    const p1 = g.players.p1!;
    const [rashmi, spell] = [p1.zones.hand[0]!, p1.zones.hand[1]!];
    g = setData(g, rashmi, real("Rashmi, Eternities Crafter", { manaCost: "{1}", manaValue: 1, power: "2", toughness: "3" }));
    g = act(g, "p1", { type: "moveCard", cardId: rashmi, to: "battlefield", force: true });
    g = setData(g, spell, sorcery("Rituel à 3", 3));
    const topId = g.players.p1!.zones.library[0]!;
    g = setData(g, topId, sorcery("Rituel à 1", 1));
    g = addMana(g, "p1", "CCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolve(g);
    expect(g.pendingCast).toMatchObject({ cardId: topId, declined: "hand" });
    g = act(g, "p1", { type: "declineCast", cardId: topId });
    expect(g.players.p1!.zones.hand.map((id) => nameOf(g, id))).toContain("Rituel à 1");
  });

  it("Baral and Kari Zev : sans sort lancé, le jeton First Mate Ragavan est créé", () => {
    let g = toMain(newTestGame(2));
    const p1 = g.players.p1!;
    const [baral, spell, other] = [p1.zones.hand[0]!, p1.zones.hand[1]!, p1.zones.hand[2]!];
    g = setData(g, baral, real("Baral and Kari Zev", { manaCost: "{1}", manaValue: 1, power: "3", toughness: "3" }));
    g = act(g, "p1", { type: "moveCard", cardId: baral, to: "battlefield", force: true });
    g = setData(g, spell, sorcery("Rituel à 3", 3));
    g = setData(g, other, sorcery("Rituel à 1", 1));
    g = addMana(g, "p1", "CCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolve(g);
    expect(g.pendingCast).toMatchObject({ cardId: other });
    g = act(g, "p1", { type: "declineCast", cardId: other });
    const tokens = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && g.cardData[c.cardId]?.name === "First Mate Ragavan");
    expect(tokens).toHaveLength(1);
  });
});
