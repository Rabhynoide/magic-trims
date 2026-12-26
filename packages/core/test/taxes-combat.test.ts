// Taxes d'attaque et de blocage (508.1h, 509.1d) : sur la créature elle-même ou son Aura, sur les créatures d'un joueur, en mana ou en points de vie.
// Textes Oracle exacts de Scryfall.
import { describe, expect, it } from "vitest";
import { canAttackFree, cantAttackPlayer, canBlockFree } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const creature = (name: string, oracleText = "", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", power: "2", toughness: "2", oracleText, colors: [], ...extra });
const QAL = creature("Qal Sisma Behemoth", "This creature can't attack or block unless you pay {2}.");
const MARAUDER = creature("Phyrexian Marauder", "This creature can't attack unless you pay {1} for each +1/+1 counter on it.");
const BRAINWASH = fakeCard("Brainwash", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't attack unless its controller pays {3}." });
const COWED = fakeCard("Cowed by Wisdom", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't attack or block unless its controller pays {1} for each card in your hand." });
const GRASS = fakeCard("Elephant Grass", { typeLine: "Enchantment", oracleText: "Black creatures can't attack you.\nNonblack creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." });
const RESTRAINT = fakeCard("Collective Restraint", { typeLine: "Enchantment", oracleText: "Domain — Creatures can't attack you unless their controller pays {X} for each creature they control that's attacking you, where X is the number of basic land types among lands you control." });
const ARCHANGEL = creature("Archangel of Tithes", "Flying, vigilance\nAs long as this creature is untapped, creatures can't attack you or planeswalkers you control unless their controller pays {1} for each of those creatures.\nAs long as this creature is attacking, creatures can't block unless their controller pays {1} for each of those creatures.", { colors: ["W"] });
const NILS = creature("Nils, Discipline Enforcer", "Each creature with one or more counters on it can't attack you or planeswalkers you control unless its controller pays {X}, where X is the number of counters on that creature.");
const HEAT = fakeCard("Heat Wave", { typeLine: "Enchantment", oracleText: "Blue creatures can't block creatures you control.\nNonblue creatures can't block creatures you control unless their controller pays 1 life for each blocking creature they control." });
const SIVITRI = fakeCard("Sivitri Test", { typeLine: "Sorcery", manaCost: "{W}", colors: ["W"], oracleText: "Until your next turn, creatures can't attack you or planeswalkers you control unless their controller pays 2 life for each of those creatures." });
const BEAR = creature("Ours", "", { colors: ["G"] });

const attack = (g: GameState, ids: string[], defender = "p2") => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return { g, action: { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) } as const };
};

describe("Taxes sur la créature elle-même ou son Aura", () => {
  it("les cartes sont lues", () => {
    for (const c of [QAL, MARAUDER, BRAINWASH, COWED, GRASS, RESTRAINT, ARCHANGEL, NILS, HEAT, SIVITRI]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Qal Sisma Behemoth : {2} pour attaquer, payés d'office", () => {
    let g = newTestGame(2);
    let q: string;
    [g, q] = put(g, "p1", QAL);
    expect(canAttackFree(g, g.cards[q]!)).toBe(false);
    let a: ReturnType<typeof attack>;
    a = attack(g, [q]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe/);
    g = mana(a.g, "p1", "CC");
    g = act(g, "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Qal Sisma Behemoth : {2} aussi pour bloquer", () => {
    let g = newTestGame(2);
    let bear: string, q: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, q] = put(g, "p2", QAL);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] }));
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    const blocks = [{ cardId: q, attackerId: bear }];
    expect(refuse(g, "p2", { type: "declareBlockers", blocks })).toMatch(/taxe/);
    g = mana(g, "p2", "CC");
    g = act(g, "p2", { type: "declareBlockers", blocks });
    expect(g.combat!.blockers[q]).toEqual([bear]);
    expect(g.players.p2!.manaPool.C).toBe(0);
  });

  it("Phyrexian Marauder : {1} par marqueur +1/+1", () => {
    let g = newTestGame(2);
    let m: string;
    [g, m] = put(g, "p1", MARAUDER);
    g.cards[m]!.counters["+1/+1"] = 3;
    const a = attack(g, [m]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe/);
    g = mana(a.g, "p1", "CC");
    expect(refuse(g, "p1", a.action)).toMatch(/taxe/);
    g = act(mana(g, "p1", "C"), "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Brainwash : l'Aura taxe la créature enchantée de {3}", () => {
    let g = newTestGame(2);
    let b: string, aura: string;
    [g, b] = put(g, "p1", BEAR);
    [g, aura] = put(g, "p1", BRAINWASH, 1);
    g.cards[aura]!.attachedTo = b;
    const a = attack(g, [b]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe/);
    g = act(mana(a.g, "p1", "CCC"), "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Cowed by Wisdom : {1} par carte dans la main du contrôleur de l'Aura", () => {
    let g = newTestGame(2);
    let b: string, aura: string;
    [g, b] = put(g, "p1", BEAR);
    [g, aura] = put(g, "p1", COWED, 1);
    g.cards[aura]!.attachedTo = b;
    const n = g.players.p1!.zones.hand.length;
    const a = attack(g, [b]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe/);
    g = act(mana(a.g, "p1", "C".repeat(n)), "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });
});

describe("Taxes sur les créatures d'un joueur", () => {
  it("Elephant Grass : les noires ne peuvent pas attaquer, les autres paient {2}", () => {
    let g = newTestGame(2);
    let black: string, bear: string;
    [g] = put(g, "p2", GRASS);
    [g, black] = put(g, "p1", creature("Ombre", "", { colors: ["B"] }));
    [g, bear] = put(g, "p1", BEAR, 1);
    expect(cantAttackPlayer(g, g.cards[black]!, "p2")).toMatch(/ne peuvent pas attaquer/);
    expect(cantAttackPlayer(g, g.cards[bear]!, "p2")).toBeNull();
    const a = attack(g, [bear]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe/);
    g = act(mana(a.g, "p1", "CC"), "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Collective Restraint : {1} par type de terrain de base contrôlé", () => {
    let g = newTestGame(2);
    let bear: string;
    [g] = put(g, "p2", RESTRAINT);
    [g] = put(g, "p2", fakeCard("Île", { typeLine: "Basic Land — Island" }), 1);
    [g] = put(g, "p2", fakeCard("Marais", { typeLine: "Basic Land — Swamp" }), 2);
    [g, bear] = put(g, "p1", BEAR);
    const a = attack(g, [bear]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe de \{2\}/);
    g = act(mana(a.g, "p1", "CC"), "p1", a.action);
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Archangel of Tithes : taxe d'attaque tant qu'elle est dégagée, taxe de blocage tant qu'elle attaque", () => {
    let g = newTestGame(2);
    let bear: string, angel: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, angel] = put(g, "p2", ARCHANGEL);
    let a = attack(g, [bear]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe de \{1\}/);
    // Engagée, elle ne taxe plus.
    g = structuredClone(a.g);
    g.cards[angel]!.tapped = true;
    g = act(g, "p1", a.action);
    expect(g.combat!.attackers[bear]).toBe("p2");
    // Au blocage : p2 attaque avec l'ange, p1 bloque en payant {1}.
    let h = newTestGame(2);
    let ange: string, ours: string;
    [h, ange] = put(h, "p1", ARCHANGEL);
    [h, ours] = put(h, "p2", creature("Ours volant", "", { colors: ["G"], keywords: ["Flying"] }));
    a = attack(h, [ange]);
    h = resolveAll(act(a.g, "p1", a.action));
    h = act(h, "p1", { type: "nextStep", to: "declareBlockers" });
    const blocks = [{ cardId: ours, attackerId: ange }];
    expect(canBlockFree(h, h.cards[ours]!, h.cards[ange]!)).toBe(false);
    expect(refuse(h, "p2", { type: "declareBlockers", blocks })).toMatch(/taxe/);
  });

  it("Nils : seules les créatures avec des marqueurs paient, autant que de marqueurs", () => {
    let g = newTestGame(2);
    let plain: string, marked: string;
    [g] = put(g, "p2", NILS);
    [g, plain] = put(g, "p1", BEAR);
    [g, marked] = put(g, "p1", BEAR, 1);
    g.cards[marked]!.counters["+1/+1"] = 2;
    let a = attack(g, [plain]);
    g = act(a.g, "p1", a.action);
    expect(g.combat!.attackers[plain]).toBe("p2");
    g = newTestGame(2);
    [g] = put(g, "p2", NILS);
    [g, marked] = put(g, "p1", BEAR, 1);
    g.cards[marked]!.counters["+1/+1"] = 2;
    a = attack(g, [marked]);
    expect(refuse(a.g, "p1", a.action)).toMatch(/taxe de \{2\}/);
  });

  it("Sivitri : 2 PV par créature jusqu'au prochain tour du lanceur", () => {
    let g = toMain(newTestGame(2));
    let spell: string, bear: string;
    [g, spell] = inHand(g, "p1", SIVITRI);
    [g, bear] = put(g, "p2", BEAR);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(endTurn(g, "p1"));
    expect(g.turn.activePlayerId).toBe("p2");
    const life = g.players.p2!.life;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p1" }] });
    expect(g.players.p2!.life).toBe(life - 2);
  });

  it("Heat Wave : les bleues ne bloquent pas, les autres paient 1 PV par bloqueur", () => {
    let g = newTestGame(2);
    let bear: string, blue: string, green: string;
    [g] = put(g, "p1", HEAT);
    [g, bear] = put(g, "p1", BEAR, 1);
    [g, blue] = put(g, "p2", creature("Bleue", "", { colors: ["U"] }));
    [g, green] = put(g, "p2", BEAR, 1);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "declareAttackers" }));
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] }));
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blue, attackerId: bear }] })).toMatch(/ne peut pas bloquer/);
    const life = g.players.p2!.life;
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: green, attackerId: bear }] });
    expect(g.players.p2!.life).toBe(life - 1);
  });
});
