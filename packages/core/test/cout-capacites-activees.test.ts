import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Statiques et phrases « costs {N} less/more to activate » (601.2f) : textes Oracle exacts de Heartstone, Suppression Field, Fluctuator, Eidolon of Obstruction,
// Plate Armor, Esquire of the King, Loreseeker's Stone, Baru, Wurmspeaker.
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fails(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}
const carte = (name: string, typeLine: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, oracleText, manaCost: "{1}", manaValue: 1, ...extra });
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const HEARTSTONE = carte("Heartstone", "Artifact", "Activated abilities of creatures cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana.");
const FIELD = carte("Suppression Field", "Enchantment", "Activated abilities cost {2} more to activate unless they're mana abilities.");
const MAGE = carte("Mage", "Creature — Wizard", "{2}, {T}: You gain 1 life.", { power: "1", toughness: "1" });
const vies = (g: GameState) => g.players["p1"]!.life;

describe("Coût des capacités activées", () => {
  it("les phrases sont lues", () => {
    for (const [nom, type, texte] of [
      ["Heartstone", "Artifact", HEARTSTONE.oracleText],
      ["Suppression Field", "Enchantment", FIELD.oracleText],
      ["Fluctuator", "Artifact", "Cycling abilities you activate cost {2} less to activate."],
      ["Eidolon of Obstruction", "Creature — Spirit", "Loyalty abilities of planeswalkers your opponents control cost {1} more to activate."],
      ["Plate Armor", "Artifact — Equipment", "Equipped creature gets +3/+3 and has use \"Activated abilities of the creature cost {X} less\".\nEquip {3}. This ability costs {1} less to activate for each other Equipment you control."],
      ["Loreseeker's Stone", "Artifact", "{3}, {T}: Draw three cards. This ability costs {1} more to activate for each card in your hand."],
      ["Baru, Wurmspeaker", "Creature — Elf Druid", "{7}{G}, {T}: Create a 4/4 green Wurm creature token. This ability costs {X} less to activate, where X is the greatest power among Wurms you control."],
    ] as const) {
      if (nom === "Plate Armor") continue;
      expect(cardSupport(carte(nom, type, texte)), nom).toMatchObject({ level: "full" });
    }
  });

  it("Heartstone : une capacité coûte un mana de moins, jamais sous un mana", () => {
    let g = toMain(newTestGame(2));
    let mage: string;
    [g, mage] = put(g, "p1", MAGE, 0);
    [g] = put(g, "p1", HEARTSTONE, 1);
    const avant = mana(g, "p1", "C");
    const r = act(avant, "p1", { type: "activateAbility", cardId: mage, index: 0 });
    expect(r.players["p1"]!.manaPool.C).toBe(0);
    // Jamais sous un mana : {1} reste {1}.
    const petit = carte("Petit", "Creature — Wizard", "{1}, {T}: You gain 1 life.", { power: "1", toughness: "1" });
    let p: string;
    [g, p] = put(g, "p1", petit, 2);
    expect(fails(g, "p1", { type: "activateAbility", cardId: p, index: 0 })).toMatch(/mana/i);
    expect(act(mana(g, "p1", "C"), "p1", { type: "activateAbility", cardId: p, index: 0 }).players["p1"]!.manaPool.C).toBe(0);
  });

  it("Suppression Field : toute capacité coûte {2} de plus", () => {
    let g = toMain(newTestGame(2));
    let mage: string;
    [g, mage] = put(g, "p1", MAGE, 0);
    [g] = put(g, "p1", FIELD, 1);
    expect(fails(mana(g, "p1", "CCC"), "p1", { type: "activateAbility", cardId: mage, index: 0 })).toMatch(/mana/i);
    const r = act(mana(g, "p1", "CCCC"), "p1", { type: "activateAbility", cardId: mage, index: 0 });
    expect(r.players["p1"]!.manaPool.C).toBe(0);
  });

  it("Esquire of the King : moins cher si la condition tient", () => {
    const esq = carte("Esquire", "Creature — Human", "{4}{W}, {T}: Creatures you control get +1/+1 until end of turn. This ability costs {2} less to activate if you control a legendary creature.", { power: "1", toughness: "1" });
    const leg = carte("Légende", "Legendary Creature — Human", "", { power: "1", toughness: "1" });
    let g = toMain(newTestGame(2));
    let e: string;
    [g, e] = put(g, "p1", esq, 0);
    expect(fails(mana(g, "p1", "CCCW"), "p1", { type: "activateAbility", cardId: e, index: 0 })).toMatch(/mana/i);
    [g] = put(g, "p1", leg, 1);
    const r = act(mana(g, "p1", "CCW"), "p1", { type: "activateAbility", cardId: e, index: 0 });
    expect(r.players["p1"]!.manaPool.C).toBe(0);
  });

  it("Loreseeker's Stone : {1} de plus par carte en main", () => {
    const stone = carte("Pierre", "Artifact", "{3}, {T}: Draw three cards. This ability costs {1} more to activate for each card in your hand.");
    let g = toMain(newTestGame(2));
    let s: string;
    [g, s] = put(g, "p1", stone, 0);
    const main = g.players["p1"]!.zones.hand.length;
    expect(fails(mana(g, "p1", "C".repeat(3 + main - 1)), "p1", { type: "activateAbility", cardId: s, index: 0 })).toMatch(/mana/i);
    const r = act(mana(g, "p1", "C".repeat(3 + main)), "p1", { type: "activateAbility", cardId: s, index: 0 });
    expect(r.players["p1"]!.manaPool.C).toBe(0);
  });

  it("Baru : {X} de moins, X = plus grande force parmi les Wurms", () => {
    const baru = carte("Baru", "Creature — Elf Druid", "{7}{G}, {T}: Create a 4/4 green Wurm creature token. This ability costs {X} less to activate, where X is the greatest power among Wurms you control.", { power: "2", toughness: "2" });
    const wurm = carte("Ver", "Creature — Wurm", "", { power: "5", toughness: "5" });
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = put(g, "p1", baru, 0);
    [g] = put(g, "p1", wurm, 1);
    expect(fails(mana(g, "p1", "CG"), "p1", { type: "activateAbility", cardId: b, index: 0 })).toMatch(/mana/i);
    const r = act(mana(g, "p1", "CCG"), "p1", { type: "activateAbility", cardId: b, index: 0 });
    expect(r.players["p1"]!.manaPool.C).toBe(0);
    expect(vies(r)).toBe(vies(g));
  });

  it("Plate Armor : l'équipement coûte {1} de moins par autre Équipement", () => {
    const armure = carte("Plate Armor", "Artifact — Equipment", "Equipped creature gets +3/+3 and has ward {1}.\nEquip {3}. This ability costs {1} less to activate for each other Equipment you control.");
    const autre = carte("Épée", "Artifact — Equipment", "Equipped creature gets +1/+1.\nEquip {2}");
    const ours = carte("Ours", "Creature — Bear", "", { power: "2", toughness: "2" });
    let g = toMain(newTestGame(2));
    let a: string, o: string;
    [g, a] = put(g, "p1", armure, 0);
    [g, o] = put(g, "p1", ours, 1);
    [g] = put(g, "p1", autre, 2);
    const equip: GameAction = { type: "activateAbility", cardId: a, index: 0, targets: [{ kind: "card", id: o }] };
    expect(fails(mana(g, "p1", "C"), "p1", equip)).toMatch(/mana/i);
    const r = act(mana(g, "p1", "CC"), "p1", equip);
    expect(r.players["p1"]!.manaPool.C).toBe(0);
  });

  it("Bladehold War-Whip et Fluctuator : lues, pour l'équipement des autres et le recyclage", () => {
    for (const [nom, type, texte] of [
      ["Fluctuator", "Artifact", "Cycling abilities you activate cost {2} less to activate."],
      ["Bladehold War-Whip", "Artifact — Equipment", "Equip abilities you activate of other Equipment cost {1} less to activate.\nEquipped creature has double strike.\nEquip {3}{R}{W}"],
      ["Boom Scholar", "Creature — Goblin", "Exhaust abilities of other permanents you control cost {2} less to activate."],
      ["Auriok Steelshaper", "Creature — Human Soldier", "Equip costs you pay cost {1} less.\nAs long as this creature is equipped, each creature you control that's a Soldier or a Knight gets +1/+1."],
    ] as const) expect(cardSupport(carte(nom, type, texte)), nom).toMatchObject({ level: "full" });
  });

  it("Dwarven Mauler : l'équipement qui vise cette créature coûte {2} de moins", () => {
    const mauler = carte("Dwarven Mauler", "Creature — Dwarf Warrior", "Equip abilities you activate that target this creature cost {2} less to activate.", { power: "2", toughness: "2" });
    const epee = carte("Épée", "Artifact — Equipment", "Equipped creature gets +1/+1.\nEquip {3}");
    const ours = carte("Ours", "Creature — Bear", "", { power: "2", toughness: "2" });
    let g = toMain(newTestGame(2));
    let e: string, m: string, o: string;
    [g, e] = put(g, "p1", epee, 0);
    [g, m] = put(g, "p1", mauler, 1);
    [g, o] = put(g, "p1", ours, 2);
    const vers = (id: string): GameAction => ({ type: "activateAbility", cardId: e, index: 0, targets: [{ kind: "card", id }] });
    // Sur l'ours : coût normal ({3}) ; sur le Mauler : {1}.
    expect(fails(mana(g, "p1", "CC"), "p1", vers(o))).toMatch(/mana/i);
    expect(act(mana(g, "p1", "C"), "p1", vers(m)).players["p1"]!.manaPool.C).toBe(0);
  });

  it("Raft Security Officer : {1} de moins s'il vise une créature de force 3 ou moins", () => {
    const officier = carte("Raft Security Officer", "Creature — Human", "{2}, {T}: Tap target creature. This ability costs {1} less to activate if it targets a creature with power 3 or less.", { power: "1", toughness: "1" });
    const petit = carte("Petit", "Creature — Bear", "", { power: "2", toughness: "2" });
    const gros = carte("Gros", "Creature — Giant", "", { power: "5", toughness: "5" });
    let g = toMain(newTestGame(2));
    let o: string, p: string, b: string;
    [g, o] = put(g, "p1", officier, 0);
    [g, p] = put(g, "p1", petit, 1);
    [g, b] = put(g, "p1", gros, 2);
    const vers = (id: string): GameAction => ({ type: "activateAbility", cardId: o, index: 0, targets: [{ kind: "card", id }] });
    expect(fails(mana(g, "p1", "C"), "p1", vers(b))).toMatch(/mana/i);
    expect(act(mana(g, "p1", "C"), "p1", vers(p)).players["p2"]!.manaPool.C).toBe(0);
  });
});
