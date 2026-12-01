import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { parseTriggerCondition } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Dépenser N (700.14) : « Whenever you expend 4 », quand le mana dépensé ce tour pour lancer des sorts atteint 4. Texte Oracle exact.

const BOXER = fakeCard("Bark-Knuckle Boxer", { typeLine: "Creature — Raccoon Berserker", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "3", toughness: "2", oracleText: "Whenever you expend 4, this creature gains indestructible until end of turn. (You expend 4 as you spend your fourth total mana to cast spells during a turn.)" });
const BRUISER = fakeCard("Junkblade Bruiser", { typeLine: "Creature — Raccoon Berserker", manaCost: "{3}{R/G}{R/G}", manaValue: 5, colors: ["G", "R"], power: "4", toughness: "5", oracleText: "Trample\nWhenever you expend 4, this creature gets +2/+1 until end of turn. (You expend 4 as you spend your fourth total mana to cast spells during a turn.)" });
// Sort d'appoint (pas une carte testée).
const GROWTH = fakeCard("Croissance", { typeLine: "Instant", manaCost: "{2}{G}", manaValue: 3, colors: ["G"], oracleText: "You gain 1 life." });

const triggersOf = (g: ReturnType<typeof newTestGame>, sourceId: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceId === sourceId).length;

describe("Dépenser N", () => {
  it("lit la condition et les cartes passent en « full »", () => {
    expect(parseTriggerCondition("you expend 4")).toEqual({ on: "expend", n: 4 });
    for (const c of [BOXER, BRUISER]) expect(cardSupport(c).level, c.name).toBe("full");
  });

  it("Bark-Knuckle Boxer : se déclenche au sort qui fait passer le total à 4, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    let boxer: string;
    [g, boxer] = put(g, "p1", BOXER);
    const cast = (state: typeof g, n: number) => {
      let spell: string;
      [state, spell] = inHand(state, "p1", GROWTH, n);
      return act(mana(state, "p1", "GGG"), "p1", { type: "castSpell", cardId: spell });
    };
    g = resolveAll(cast(g, 0));
    expect(triggersOf(g, boxer)).toBe(0);
    g = cast(g, 0);
    expect(triggersOf(g, boxer)).toBe(1);
    g = resolveAll(g);
    g = cast(g, 0);
    expect(triggersOf(g, boxer)).toBe(0);
  });
});
