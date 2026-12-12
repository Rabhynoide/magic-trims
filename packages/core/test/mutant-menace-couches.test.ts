import { describe, expect, it } from "vitest";
import { colorsOf, creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { currentTypeLine } from "../src/reducer-mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { abilityIndex } from "./delina-helpers.js";
import deck from "./mutant-menace-delicates-oracle.json" with { type: "json" };

// Deck Mutant Menace (groupe « délicates », PR 2 : copies, couches, bonus) : texte Oracle exact (`mutant-menace-delicates-oracle.json`).

type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; colors: string[]; keywords: string[]; power: string | null; toughness: string | null };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, colors: c.colors, keywords: c.keywords, ...(c.power !== null ? { power: c.power, toughness: c.toughness ?? undefined } : {}) });
}
const beast = (name: string, p: number, t: number) => fakeCard(name, { typeLine: "Creature — Elf Warrior", manaCost: "{1}{B}", colors: ["B"], power: String(p), toughness: String(t) });
const mill = () => fakeCard("Mill Test", { typeLine: "Sorcery", manaCost: "{U}", oracleText: "Target player mills two cards." });
/** Le déclencheur d'arrivée de The Master (« target player gets two rad counters ») : on cible l'adversaire et on le résout. */
function masterEnters(g: GameState): GameState {
  const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
  if (waiting) g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: [{ kind: "player", id: "p2" }] });
  return resolveAll(g);
}
const named = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Mutant Menace, cartes délicates : copies, couches, bonus", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Watchful Radstag", "The Master, Transcendent", "Nuclear Fallout"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Nuclear Fallout : chaque créature reçoit deux fois -X/-X, chaque joueur X marqueurs rad", () => {
    let g = toMain(newTestGame(2));
    let big: string, small: string, spell: string;
    [g, big] = put(g, "p1", beast("Grand", 5, 5));
    [g, small] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Nuclear Fallout"));
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 1 }));
    expect(creatureStats(g, g.cards[big]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(g.cards[small]!.zone).toBe("graveyard");
    expect(g.players.p1!.counters.rad).toBe(1);
    expect(g.players.p2!.counters.rad).toBe(1);
  });

  it("Watchful Radstag : quand il évolue, il crée un jeton copie de lui-même (702.100d)", () => {
    let g = toMain(newTestGame(2));
    let stag: string, creature: string;
    [g, stag] = put(g, "p1", real("Watchful Radstag"));
    [g, creature] = inHand(g, "p1", beast("Gros", 3, 3), 1);
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: creature }));
    expect(g.cards[stag]!.counters["+1/+1"]).toBe(1);
    const stags = named(g, "p1", "Watchful Radstag");
    expect(stags).toHaveLength(2);
    const token = stags.find((id) => id !== stag)!;
    expect(g.cards[token]!.isToken).toBe(true);
    // La copie ne copie pas les marqueurs (707.2) : un jeton 2/2.
    expect(g.cards[token]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Watchful Radstag : une créature plus petite ne le fait pas évoluer, pas de jeton", () => {
    let g = toMain(newTestGame(2));
    let creature: string;
    [g] = put(g, "p1", real("Watchful Radstag"));
    [g, creature] = inHand(g, "p1", beast("Petit", 1, 1), 1);
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: creature }));
    expect(named(g, "p1", "Watchful Radstag")).toHaveLength(1);
  });

  it("The Master, Transcendent : met sous son contrôle une créature meulée ce tour, verte, Mutant, 3/3 de base", () => {
    let g = toMain(newTestGame(2));
    let master: string, milled: string, spell: string;
    [g, master] = put(g, "p1", real("The Master, Transcendent"));
    g = masterEnters(g);
    expect(g.players.p2!.counters.rad).toBe(2);
    [g, milled] = inLibrary(g, "p2", beast("Meulé", 5, 1));
    [g, spell] = inHand(g, "p1", mill(), 1);
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[milled]!.zone).toBe("graveyard");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: master, index: abilityIndex(g, master, "{T}"), targets: [{ kind: "card", id: milled }] }));
    const c = g.cards[milled]!;
    expect(c.zone).toBe("battlefield");
    expect(c.controllerId).toBe("p1");
    expect(colorsOf(g, c)).toEqual(["G"]);
    expect(currentTypeLine(g, c)).toMatch(/Creature — Mutant$/);
    expect(creatureStats(g, c)).toMatchObject({ power: 3, toughness: 3 });
  });

  it("The Master, Transcendent : une carte de créature mise au cimetière autrement qu'en meulant n'est pas une cible", () => {
    let g = toMain(newTestGame(2));
    let master: string, dead: string;
    [g, master] = put(g, "p1", real("The Master, Transcendent"));
    g = masterEnters(g);
    [g, dead] = put(g, "p2", beast("Mort", 2, 2));
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    expect(refuse(g, "p1", { type: "activateAbility", cardId: master, index: abilityIndex(g, master, "{T}"), targets: [{ kind: "card", id: dead }] })).toMatch(/cible/i);
  });
});
