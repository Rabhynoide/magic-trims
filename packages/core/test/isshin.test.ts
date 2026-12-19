import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";

// Isshin, Two Heavens as One (deck Kaalia of the Vast) : texte Oracle exact (Scryfall, 19/12).
const ISSHIN = fakeCard("Isshin, Two Heavens as One", {
  typeLine: "Legendary Creature — Human Samurai",
  manaCost: "{R}{W}{B}",
  power: "3",
  toughness: "4",
  oracleText: "If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.",
});
const bear = (name: string, oracleText = "") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText });

/** Le joueur actif attaque `defender` avec `attackers`, sans bloqueur, jusqu'à la fin du combat (pile résolue). */
function attack(g: GameState, attackers: string[], defender: string): GameState {
  g = act(g, g.turn.activePlayerId, { type: "nextStep", to: "declareAttackers" });
  g = act(g, g.turn.activePlayerId, { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender })) });
  return advanceUntil(g, (s) => s.turn.step === "main2" && s.stack.length === 0, 40);
}
const life = (g: GameState, p: string) => g.players[p]!.life;

describe("Isshin, Two Heavens as One (603.2d)", () => {
  it("est gérée", () => {
    expect(cardSupport(ISSHIN)).toEqual({ level: "full", unknown: [] });
  });

  it("« Whenever this creature attacks » se déclenche une fois de plus", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p1", ISSHIN);
    [g, a] = put(g, "p1", bear("Ours", "Whenever this creature attacks, you gain 1 life."));
    const before = life(g, "p1");
    g = attack(g, [a], "p2");
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("« Whenever you attack » d'un autre permanent se déclenche une fois de plus", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p1", ISSHIN);
    [g] = put(g, "p1", fakeCard("Bannière", { typeLine: "Enchantment", oracleText: "Whenever you attack, you gain 1 life." }));
    [g, a] = put(g, "p1", bear("Ours"));
    const before = life(g, "p1");
    g = attack(g, [a], "p2");
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("une créature adverse qui attaque déclenche aussi deux fois une capacité d'un permanent de son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p1", ISSHIN);
    [g] = put(g, "p1", fakeCard("Vigie", { typeLine: "Enchantment", oracleText: "Whenever a creature an opponent controls attacks, you gain 1 life." }));
    [g, a] = put(g, "p2", bear("Ours adverse"));
    g = toMain(endTurn(g, "p1"));
    const before = life(g, "p1");
    g = attack(g, [a], "p1");
    expect(life(g, "p1")).toBe(before + 2 - 2);
  });

  it("rien de plus pour une capacité qui ne vient pas de l'attaque, ni pour l'adversaire d'Isshin", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p2", ISSHIN);
    [g, a] = put(g, "p1", bear("Ours", "Whenever this creature attacks, you gain 1 life.\nWhenever this creature deals combat damage to a player, you gain 1 life."));
    const before = life(g, "p1");
    g = attack(g, [a], "p2");
    expect(life(g, "p1")).toBe(before + 2);
    let b: string;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    [g] = put(g, "p1", ISSHIN);
    [g, b] = put(g, "p1", bear("Ours 2", "Whenever this creature deals combat damage to a player, you gain 1 life."));
    const now = life(g, "p1");
    g = attack(g, [b], "p2");
    expect(life(g, "p1")).toBe(now + 1);
  });
  it("Windcrag Siege : le même doubleur ne compte que si Mardu a été choisi en arrivant", () => {
    const siege = fakeCard("Windcrag Siege", {
      typeLine: "Enchantment",
      oracleText: "As this enchantment enters, choose Mardu or Jeskai.\n• Mardu — If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.\n• Jeskai — At the beginning of your upkeep, create a 1/1 red Goblin creature token. It gains lifelink and haste until end of turn.",
    });
    expect(cardSupport(siege).level).toBe("full");
    for (const [option, gain] of [["Mardu", 2], ["Jeskai", 1]] as const) {
      let g = toMain(newTestGame(2));
      let s: string, a: string;
      [g, s] = put(g, "p1", siege);
      g = structuredClone(g);
      g.cards[s]!.chosenType = option;
      [g, a] = put(g, "p1", bear("Ours", "Whenever this creature attacks, you gain 1 life."));
      const before = life(g, "p1");
      g = attack(g, [a], "p2");
      expect(life(g, "p1"), option).toBe(before + gain);
    }
  });
});
