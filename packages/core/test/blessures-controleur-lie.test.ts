import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Blessures au joueur ou au contrôleur lié (« that land's controller », « its controller », « the player or planeswalker it's attacking », « that much damage »). Texte Oracle exact.

const ZOZU = fakeCard("Zo-Zu the Punisher", { typeLine: "Legendary Creature — Goblin Shaman", manaCost: "{2}{R}{R}", manaValue: 4, colors: ["R"], power: "2", toughness: "2", oracleText: "Whenever a land enters, Zo-Zu deals 2 damage to that land's controller." });
const HELLRIDER = fakeCard("Hellrider", { typeLine: "Creature — Devil", manaCost: "{2}{R}{R}", manaValue: 4, colors: ["R"], power: "3", toughness: "3", oracleText: "Haste\nWhenever a creature you control attacks, Hellrider deals 1 damage to the player or planeswalker it's attacking." });
const BURN = fakeCard("Burn the Impure", { typeLine: "Instant", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "Burn the Impure deals 3 damage to target creature. If that creature has infect, Burn the Impure deals 3 damage to that creature's controller." });
const RUSH = fakeCard("Neonate's Rush", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Neonate's Rush deals 1 damage to target creature and 1 damage to its controller." });
const AGONY = fakeCard("Binding Agony", { typeLine: "Enchantment — Aura", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], oracleText: "Enchant creature\nWhenever enchanted creature is dealt damage, this Aura deals that much damage to that creature's controller." });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });
const FOREST = fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, colors: [], oracleText: "({T}: Add {G}.)" });

const life = (g: ReturnType<typeof newTestGame>, id: string) => g.players[id]!.life;

describe("Blessures au contrôleur lié : lecture", () => {
  it("les cartes passent en « full »", () => {
    for (const c of [ZOZU, HELLRIDER, BURN, RUSH, AGONY]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Blessures au contrôleur lié : exécution", () => {
  it("Zo-Zu : 2 blessures au joueur qui fait arriver un terrain", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g] = put(g, "p2", ZOZU);
    [g, land] = inHand(g, "p1", FOREST);
    const before = life(g, "p1");
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
    expect(life(g, "p1")).toBe(before - 2);
  });

  it("Burn the Impure : 3 blessures au contrôleur seulement si la créature a l'infection", () => {
    let g = toMain(newTestGame(2));
    let sain: string, infecte: string, a: string, b: string;
    [g, sain] = put(g, "p2", creature("Gobelin", 1, 5));
    [g, infecte] = put(g, "p2", fakeCard("Myr infecté", { typeLine: "Creature — Myr", manaCost: "{1}", manaValue: 1, colors: [], power: "1", toughness: "5", oracleText: "Infect" }), 1);
    [g, a] = inHand(g, "p1", BURN);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "RR"), "p1", { type: "castSpell", cardId: a, targets: [{ kind: "card", id: sain }] }));
    expect(life(g, "p2")).toBe(before);
    [g, b] = inHand(g, "p1", BURN, 1);
    g = resolveAll(act(mana(g, "p1", "RR"), "p1", { type: "castSpell", cardId: b, targets: [{ kind: "card", id: infecte }] }));
    expect(life(g, "p2")).toBe(before - 3);
  });

  it("Neonate's Rush : 1 blessure à la créature et 1 à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let cible: string, rush: string;
    [g, cible] = put(g, "p2", creature("Gobelin", 1, 4));
    [g, rush] = inHand(g, "p1", RUSH);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: rush, targets: [{ kind: "card", id: cible }] }));
    expect(g.cards[cible]!.damage).toBe(1);
    expect(life(g, "p2")).toBe(before - 1);
  });

  it("Binding Agony : autant de blessures au contrôleur de la créature enchantée", () => {
    let g = toMain(newTestGame(2));
    let cible: string, aura: string, shock: string;
    [g, cible] = put(g, "p2", creature("Gobelin", 1, 4));
    [g, aura] = inHand(g, "p1", AGONY);
    g = resolveAll(act(mana(g, "p1", "RRR"), "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: cible }] }));
    [g, shock] = inHand(g, "p1", SHOCK);
    const before = life(g, "p2");
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: cible }] }));
    expect(life(g, "p2")).toBe(before - 2);
  });

  it("Hellrider : 1 blessure au joueur attaqué par chaque créature qui attaque", () => {
    let g = toMain(newTestGame(2));
    let hr: string, ami: string;
    [g, hr] = put(g, "p1", HELLRIDER);
    [g, ami] = put(g, "p1", creature("Gobelin", 1, 1), 1);
    const before = life(g, "p2");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: hr, defender: "p2" }, { cardId: ami, defender: "p2" }] });
    for (let i = 0; i < 10 && g.triggerOrder?.length; i++) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    g = resolveAll(g);
    expect(life(g, "p2")).toBe(before - 2);
  });
});
