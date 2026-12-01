import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { parseTriggerCondition } from "../src/triggers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Conditions de blessures : « ~ deals damage », « enchanted creature deals damage », « deals combat damage to a creature »,
// « to a player or planeswalker », « is dealt combat damage », « an opponent is dealt noncombat damage »,
// « a noncreature source you control deals damage ». Une seule fois pour des blessures simultanées (603.2c). Texte Oracle exact.

const THRULL = fakeCard("Mourning Thrull", { typeLine: "Creature — Thrull", manaCost: "{1}{W/B}", manaValue: 2, colors: ["B", "W"], power: "1", toughness: "1", oracleText: "({W/B} can be paid with either {W} or {B}.)\nFlying\nWhenever this creature deals damage, you gain that much life." });
const COBRA = fakeCard("Voracious Cobra", { typeLine: "Creature — Snake", manaCost: "{2}{R}{G}", manaValue: 4, colors: ["G", "R"], power: "2", toughness: "2", oracleText: "First strike\nWhenever this creature deals combat damage to a creature, destroy that creature." });
const INFORMANT = fakeCard("Guildpact Informant", { typeLine: "Creature — Faerie Rogue", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], power: "1", toughness: "1", oracleText: "Flying\nWhenever this creature deals combat damage to a player or planeswalker, proliferate. (Choose any number of permanents and/or players, then give each another counter of each kind already there.)" });
const CLOAK = fakeCard("Armadillo Cloak", { typeLine: "Enchantment — Aura", manaCost: "{1}{G}{W}", manaValue: 3, colors: ["G", "W"], oracleText: "Enchant creature\nEnchanted creature gets +2/+2 and has trample.\nWhenever enchanted creature deals damage, you gain that much life." });
const WALL = fakeCard("Wall of Essence", { typeLine: "Creature — Wall", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], power: "0", toughness: "4", oracleText: "Defender (This creature can't attack.)\nWhenever this creature is dealt combat damage, you gain that much life." });
const SPITFIRE = fakeCard("Chandra's Spitfire", { typeLine: "Creature — Elemental", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], power: "1", toughness: "3", oracleText: "Flying\nWhenever an opponent is dealt noncombat damage, this creature gets +3/+0 until end of turn." });
const TAMANOA = fakeCard("Tamanoa", { typeLine: "Creature — Spirit", manaCost: "{R}{G}{W}", manaValue: 3, colors: ["G", "R", "W"], power: "2", toughness: "4", oracleText: "Whenever a noncreature source you control deals damage, you gain that much life." });
const FROZEN = fakeCard("Frozen Solid", { typeLine: "Enchantment — Aura", manaCost: "{1}{U}{U}", manaValue: 3, colors: ["U"], oracleText: "Enchant creature\nEnchanted creature doesn't untap during its controller's untap step.\nWhen enchanted creature is dealt damage, destroy it." });
// Sorts d'appoint (pas des cartes testées).
const PYROCLASM = fakeCard("Pyroclasm", { typeLine: "Sorcery", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "Pyroclasm deals 2 damage to each creature." });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });

const triggersOf = (g: ReturnType<typeof newTestGame>, sourceId: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceId === sourceId).length;

describe("Conditions de blessures : lecture", () => {
  it("lit les conditions", () => {
    expect(parseTriggerCondition("~ deals damage")).toMatchObject({ on: "dealsDamage", by: "self" });
    expect(parseTriggerCondition("enchanted creature deals damage")).toMatchObject({ on: "dealsDamage", by: "attached" });
    expect(parseTriggerCondition("equipped creature deals combat damage")).toMatchObject({ on: "dealsDamage", by: "attached", combat: true });
    expect(parseTriggerCondition("~ deals combat damage to a creature")).toMatchObject({ on: "dealsDamage", by: "self", combat: true, to: "creature" });
    expect(parseTriggerCondition("~ deals combat damage to a player or planeswalker")).toMatchObject({ on: "dealsDamage", to: "playerOrPlaneswalker" });
    expect(parseTriggerCondition("~ deals combat damage to a player or battle")).toMatchObject({ on: "dealsDamage", to: "playerOrBattle" });
    expect(parseTriggerCondition("a noncreature source you control deals damage")).toMatchObject({ on: "dealsDamage", by: "yours", noncreature: true });
    expect(parseTriggerCondition("a source you control deals noncombat damage to an opponent")).toMatchObject({ on: "dealsDamage", by: "yours", noncombat: true, to: "opponent" });
    expect(parseTriggerCondition("an opponent is dealt noncombat damage")).toMatchObject({ on: "dealsDamage", by: "any", noncombat: true, to: "opponent" });
    expect(parseTriggerCondition("~ is dealt combat damage")).toMatchObject({ on: "damaged", combat: true });
    expect(parseTriggerCondition("enchanted creature is dealt damage")).toMatchObject({ on: "damaged", attached: true });
    // Les lectures existantes ne changent pas.
    expect(parseTriggerCondition("~ deals combat damage to a player")).toMatchObject({ on: "combatDamage", self: true });
    expect(parseTriggerCondition("~ is dealt damage")).toEqual({ on: "damaged" });
  });

  it("les cartes passent en « full »", () => {
    for (const c of [THRULL, COBRA, INFORMANT, CLOAK, WALL, SPITFIRE, TAMANOA, FROZEN]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Conditions de blessures : en partie", () => {
  it("Tamanoa : un sort qui blesse plusieurs créatures en même temps déclenche une seule fois, pour le total (603.2c)", () => {
    let g = toMain(newTestGame(2));
    let tamanoa: string;
    [g, tamanoa] = put(g, "p1", TAMANOA);
    [g] = put(g, "p2", creature("Ours", 2, 2));
    [g] = put(g, "p2", creature("Ours", 2, 2), 1);
    let spell: string;
    [g, spell] = inHand(g, "p1", PYROCLASM);
    g = act(mana(g, "p1", "RR"), "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(triggersOf(g, tamanoa)).toBe(1);
    const life = g.players.p1!.life;
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 6);
  });

  it("Mourning Thrull : des blessures de combat rendent autant de PV", () => {
    let g = toMain(newTestGame(2));
    let thrull: string;
    [g, thrull] = put(g, "p1", THRULL);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: thrull, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(triggersOf(g, thrull)).toBe(1);
    const life = g.players.p1!.life;
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
  });

  it("Voracious Cobra : la créature blessée au combat est détruite, même si le Cobra meurt en même temps (603.2)", () => {
    let g = toMain(newTestGame(2));
    let cobra: string, big: string;
    [g, cobra] = put(g, "p1", COBRA);
    [g, big] = put(g, "p2", creature("Mastodonte", 4, 4));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: cobra, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: big, attackerId: cobra }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(triggersOf(g, cobra)).toBe(1);
    g = resolveAll(g);
    expect(g.cards[big]!.zone).toBe("graveyard");
  });

  it("Armadillo Cloak : la créature enchantée meurt de blessures simultanées, l'Aura rend quand même les PV (603.2)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, cloak: string, big: string;
    [g, bear] = put(g, "p1", creature("Ours", 1, 1));
    [g, cloak] = put(g, "p1", CLOAK);
    g.cards[cloak]!.attachedTo = bear;
    [g, big] = put(g, "p2", creature("Mastodonte", 4, 4));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: big, attackerId: bear }] });
    // Piétinement : le joueur attaquant répartit ses blessures (3, toutes sur le bloqueur).
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: bear, blockers: { [big]: 3 }, defender: 0 });
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(triggersOf(g, cloak)).toBe(1);
    const life = g.players.p1!.life;
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Wall of Essence : les blessures de combat reçues rendent autant de PV, pas celles d'un sort", () => {
    let g = toMain(newTestGame(2));
    let attacker: string, wall: string;
    [g, attacker] = put(g, "p2", creature("Attaquant", 3, 3));
    [g, wall] = put(g, "p1", WALL);
    let shock: string;
    [g, shock] = inHand(g, "p2", SHOCK);
    g = endTurn(g, "p1");
    g = act(mana(g, "p2", "R"), "p2", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: wall }] });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    expect(triggersOf(g, wall)).toBe(0);
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p1" }] });
    g = act(g, "p2", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: attacker }] });
    g = act(g, "p2", { type: "nextStep", to: "combatDamage" });
    expect(triggersOf(g, wall)).toBe(1);
    const life = g.players.p1!.life;
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Chandra's Spitfire : un adversaire blessé par un sort donne +3/+0", () => {
    let g = toMain(newTestGame(2));
    let spitfire: string;
    [g, spitfire] = put(g, "p1", SPITFIRE);
    let shock: string;
    [g, shock] = inHand(g, "p1", SHOCK);
    g = act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(triggersOf(g, spitfire)).toBe(1);
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[spitfire]!).power).toBe(4);
  });
});
