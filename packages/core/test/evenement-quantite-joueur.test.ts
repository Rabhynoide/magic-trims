import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Quantité d'un objet de l'événement, lot 2 : « that much / that many » avec un joueur sujet (« each opponent gains that much life »,
// « it deals that much damage to each player », « that creature's controller »), « is dealt noncombat damage », « create that many Treasure tokens ».
// Texte Oracle exact.

const GROLLUB = fakeCard("Grollub", { typeLine: "Creature — Ogre Warrior", manaCost: "{3}{B}", manaValue: 4, colors: ["B"], power: "1", toughness: "5", oracleText: "Whenever this creature is dealt damage, each opponent gains that much life." });
const SWINE = fakeCard("Coalhauler Swine", { typeLine: "Creature — Boar", manaCost: "{3}{R}", manaValue: 4, colors: ["R"], power: "3", toughness: "5", oracleText: "Whenever this creature is dealt damage, it deals that much damage to each player." });
const REPERCUSSION = fakeCard("Repercussion", { typeLine: "Enchantment", manaCost: "{3}{R}", manaValue: 4, colors: ["R"], oracleText: "Whenever a creature is dealt damage, this enchantment deals that much damage to that creature's controller." });
const SMAUG = fakeCard("Smaug the Impenetrable", { typeLine: "Legendary Creature — Dragon", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], power: "5", toughness: "6", oracleText: "Whenever Smaug is dealt noncombat damage, create that many Treasure tokens." });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });
const treasures = (g: ReturnType<typeof newTestGame>, id: string) => Object.values(g.cards).filter((c) => c.controllerId === id && c.zone === "battlefield" && /Treasure/.test(g.cardData[c.cardId]?.name ?? "")).length;

describe("Quantité d'un objet de l'événement, lot 2 : lecture", () => {
  it("les cartes passent en « full »", () => {
    for (const c of [GROLLUB, SWINE, REPERCUSSION, SMAUG]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Quantité d'un objet de l'événement, lot 2 : jeu", () => {
  it("Grollub : chaque adversaire de son contrôleur gagne autant de PV que de blessures subies", () => {
    let g = toMain(newTestGame(2));
    let grollub: string, shock: string;
    [g, grollub] = put(g, "p2", GROLLUB);
    [g, shock] = inHand(g, "p1", SHOCK);
    const avant = g.players["p1"]!.life;
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: grollub }] }));
    expect(g.players["p1"]!.life).toBe(avant + 2);
  });

  it("Coalhauler Swine : chaque joueur subit autant de blessures", () => {
    let g = toMain(newTestGame(2));
    let swine: string, shock: string;
    [g, swine] = put(g, "p2", SWINE);
    [g, shock] = inHand(g, "p1", SHOCK);
    const [a, b] = [g.players["p1"]!.life, g.players["p2"]!.life];
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: swine }] }));
    expect(g.players["p1"]!.life).toBe(a - 2);
    expect(g.players["p2"]!.life).toBe(b - 2);
  });

  it("Repercussion : le contrôleur de la créature blessée subit autant de blessures", () => {
    let g = toMain(newTestGame(2));
    let ours: string, shock: string;
    [g, ] = put(g, "p1", REPERCUSSION);
    [g, ours] = put(g, "p2", creature("Ours", 4, 4));
    [g, shock] = inHand(g, "p1", SHOCK);
    const [a, b] = [g.players["p1"]!.life, g.players["p2"]!.life];
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: ours }] }));
    expect(g.players["p2"]!.life).toBe(b - 2);
    expect(g.players["p1"]!.life).toBe(a);
  });

  it("Smaug the Impenetrable : des blessures hors combat donnent autant de Trésors", () => {
    let g = toMain(newTestGame(2));
    let smaug: string, shock: string;
    [g, smaug] = put(g, "p2", SMAUG);
    [g, shock] = inHand(g, "p1", SHOCK);
    expect(treasures(g, "p2")).toBe(0);
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: smaug }] }));
    expect(treasures(g, "p2")).toBe(2);
  });
});
