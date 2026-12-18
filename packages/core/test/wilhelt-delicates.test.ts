import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { characteristics } from "../src/layers.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";

// Deck Wilhelt, the Rotcleaver : les trois cartes délicates (copies, X compté à la résolution, deux cibles au cimetière).
// Oracle exact (precon-oracle.json).
const ORACLE = {
  "Cleaver Skaab": { t: "Creature — Zombie Horror", o: "{3}, {T}, Sacrifice another Zombie: Create two tokens that are copies of the sacrificed creature.", p: "2", d: "4" },
  "The Scarab God": {
    t: "Legendary Creature — God",
    o: "At the beginning of your upkeep, each opponent loses X life and you scry X, where X is the number of Zombies you control.\n{2}{U}{B}: Exile target creature card from a graveyard. Create a token that's a copy of it, except it's a 4/4 black Zombie.\nWhen The Scarab God dies, return it to its owner's hand at the beginning of the next end step.",
    p: "5",
    d: "5",
  },
  Victimize: { t: "Sorcery", o: "Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped." },
} as const;

function real(name: keyof typeof ORACLE, extra: Partial<CardData> = {}): CardData {
  const c = ORACLE[name] as { t: string; o: string; p?: string; d?: string };
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "", manaValue: 0, ...(c.p ? { power: c.p, toughness: c.d } : {}), ...extra });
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

const zombie = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "", manaValue: 0, ...extra });
const tokens = (g: GameState, p = "p1") => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

describe("Wilhelt, the Rotcleaver : cartes délicates", () => {
  it("les trois cartes sont entièrement gérées", () => {
    for (const name of Object.keys(ORACLE) as (keyof typeof ORACLE)[]) expect(cardSupport(real(name)).level, name).toBe("full");
  });

  it("The Scarab God : chaque adversaire perd X et on regarde X cartes, X = Zombies contrôlés à la résolution", () => {
    let g = newTestGame(3);
    [g] = place(g, "p1", real("The Scarab God"), "battlefield", 0);
    [g] = place(g, "p1", zombie("Zombie A"), "battlefield", 0);
    [g] = place(g, "p1", zombie("Zombie B"), "battlefield", 0);
    [g] = place(g, "p2", zombie("Zombie adverse"), "battlefield", 0);
    // Passe au prochain entretien de p1.
    g = endTurn(endTurn(endTurn(g, "p1"), "p2"), "p3");
    g = advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.ability), 20);
    const before = { p2: g.players.p2!.life, p3: g.players.p3!.life, p1: g.players.p1!.life };
    g = resolveAll(g);
    // Les Zombies de l'adversaire ne comptent pas ; The Scarab God n'est pas un Zombie.
    expect(g.players.p2!.life).toBe(before.p2 - 2);
    expect(g.players.p3!.life).toBe(before.p3 - 2);
    expect(g.players.p1!.life).toBe(before.p1);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.scry);
    expect(ab?.scry?.count).toBe(2);
    const [a, b] = g.players.p1!.zones.library.slice(0, 2);
    g = act(g, "p1", { type: "scry", cardId: ab!.instanceId, top: [b!], bottom: [a!] });
    expect(g.players.p1!.zones.library[0]).toBe(b);
    expect(g.players.p1!.zones.library.at(-1)).toBe(a);
  });

  it("The Scarab God : exile une carte de créature d'un cimetière, jeton copie 4/4 noir Zombie (types de créature remplacés)", () => {
    let g = toMain(newTestGame(2));
    let god: string, dead: string;
    [g, god] = place(g, "p1", real("The Scarab God"), "battlefield", 0);
    [g, dead] = place(g, "p2", fakeCard("Elfe archer", { typeLine: "Artifact Creature — Elf Archer Equipment", power: "1", toughness: "1", manaCost: "{G}", manaValue: 1, colors: ["G"], oracleText: "Changeling\nReach", keywords: ["Changeling", "Reach"] }), "graveyard", 0);
    g = mana(g, "p1", "UBCC");
    g = act(g, "p1", { type: "activateAbility", cardId: god, index: 0, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    expect(g.cards[dead]!.zone).toBe("exile");
    const [token] = tokens(g);
    expect(token).toBeDefined();
    const t = g.cards[token!]!;
    expect(creatureStats(g, t)).toMatchObject({ power: 4, toughness: 4 });
    const ch = characteristics(g, t);
    expect(ch.colors).toEqual(["B"]);
    expect(ch.types).toEqual(expect.arrayContaining(["Artifact", "Creature"]));
    // 205.1a : Zombie remplace Elf Archer ; l'Équipement (sous-type d'artefact) reste ; Changeling n'est pas copié (707.9d).
    expect(ch.subtypes).toEqual(expect.arrayContaining(["Zombie", "Equipment"]));
    expect(ch.subtypes).not.toContain("Elf");
    expect(ch.subtypes).not.toContain("Archer");
    expect(g.cardData[t.cardId]!.oracleText).not.toMatch(/Changeling/);
    expect(g.cardData[t.cardId]!.oracleText).toMatch(/Reach/);
  });

  it("Cleaver Skaab : deux jetons copies de la créature sacrifiée (ses valeurs copiables)", () => {
    let g = toMain(newTestGame(2));
    let skaab: string, fodder: string;
    [g, skaab] = place(g, "p1", real("Cleaver Skaab"), "battlefield", 0);
    [g, fodder] = place(g, "p1", zombie("Goule affamée", { oracleText: "Menace", keywords: ["Menace"], power: "3", toughness: "1" }), "battlefield", 0);
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "activateAbility", cardId: skaab, index: 0, sacrifice: [fodder] } as never);
    expect(g.cards[fodder]!.zone).toBe("graveyard");
    g = resolveAll(g);
    const made = tokens(g);
    expect(made).toHaveLength(2);
    for (const id of made) {
      expect(g.cardData[g.cards[id]!.cardId]!.name).toBe("Goule affamée");
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 3, toughness: 1 });
    }
  });

  it("Cleaver Skaab : un jeton Zombie qui copiait une créature donne des copies de ce qu'il copiait (707.2)", () => {
    let g = toMain(newTestGame(2));
    let god: string, skaab: string, dead: string;
    [g, god] = place(g, "p1", real("The Scarab God"), "battlefield", 0);
    [g, skaab] = place(g, "p1", real("Cleaver Skaab"), "battlefield", 0);
    [g, dead] = place(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] }), "graveyard", 0);
    g = mana(g, "p1", "UBCC");
    g = act(g, "p1", { type: "activateAbility", cardId: god, index: 0, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    const [zombieBear] = tokens(g);
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "activateAbility", cardId: skaab, index: 0, sacrifice: [zombieBear!] } as never);
    g = resolveAll(g);
    const made = tokens(g);
    expect(made).toHaveLength(2);
    for (const id of made) {
      // L'exception « 4/4 black Zombie » fait partie des valeurs copiables (707.9b).
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 4, toughness: 4 });
      expect(characteristics(g, g.cards[id]!).subtypes).toEqual(["Zombie"]);
      expect(characteristics(g, g.cards[id]!).colors).toEqual(["B"]);
    }
  });

  it("Victimize : deux cibles exactement, une créature sacrifiée, les deux cartes reviennent engagées", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, fodder: string, spell: string;
    [g, a] = place(g, "p1", zombie("Mort A"), "graveyard", 0);
    [g, b] = place(g, "p1", zombie("Mort B"), "graveyard", 0);
    [g, fodder] = place(g, "p1", zombie("Victime"), "battlefield", 0);
    [g, spell] = place(g, "p1", real("Victimize"), "hand", 0);
    g = mana(g, "p1", "BCC");
    // 115.3 : deux cibles exigées.
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[fodder]!.zone).toBe("graveyard");
    for (const id of [a, b]) {
      expect(g.cards[id]!.zone).toBe("battlefield");
      expect(g.cards[id]!.tapped).toBe(true);
    }
  });

  it("Victimize : sans créature à sacrifier, rien ne revient", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, "p1", zombie("Mort A"), "graveyard", 0);
    [g, b] = place(g, "p1", zombie("Mort B"), "graveyard", 0);
    [g, spell] = place(g, "p1", real("Victimize"), "hand", 0);
    // Aucune créature sur le champ de bataille de p1.
    for (const id of [...g.players.p1!.zones.battlefield]) if (g.cards[id]!.isToken === undefined && /Creature/.test(g.cardData[g.cards[id]!.cardId]!.typeLine)) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "BCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });

  it("Victimize : une cible devenue illégale, l'autre revient quand même", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, "p1", zombie("Mort A"), "graveyard", 0);
    [g, b] = place(g, "p1", zombie("Mort B"), "graveyard", 0);
    [g] = place(g, "p1", zombie("Victime"), "battlefield", 0);
    [g, spell] = place(g, "p1", real("Victimize"), "hand", 0);
    g = mana(g, "p1", "BCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "exile", force: true });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("battlefield");
  });
});
