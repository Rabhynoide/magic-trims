import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { GameState } from "../src/types.js";

// Âme liée (702.95a) : « if you control both … and both are unpaired » est une condition d'intervention :
// la capacité ne se déclenche pas si elle n'est pas remplie (603.4). Wingcrafter (Oracle exact).

const WINGCRAFTER = fakeCard("Wingcrafter", { typeLine: "Creature — Human Wizard", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], power: "1", toughness: "1", oracleText: "Soulbond (You may pair this creature with another unpaired creature when either enters. They remain paired for as long as you control both of them.)\nAs long as Wingcrafter is paired with another creature, both creatures have flying." });
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "" });

const soulbondTriggers = (g: GameState) => g.stack.filter((id) => g.cards[id]!.ability?.sourceName === "Wingcrafter").length;

describe("Âme liée : condition d'intervention (702.95a, 603.4)", () => {
  it("seule sur le champ de bataille, la créature à âme liée ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", WINGCRAFTER);
    expect(soulbondTriggers(g)).toBe(0);
  });

  it("une créature non appariée arrive : la capacité se déclenche et apparie", () => {
    let g = toMain(newTestGame(2));
    let wing: string, a: string;
    [g, wing] = put(g, "p1", WINGCRAFTER);
    [g, a] = put(g, "p1", bear("Ours A"));
    expect(soulbondTriggers(g)).toBe(1);
    g = resolveAll(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (pending) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: [a] }));
    expect(g.cards[wing]!.pairedWith).toBe(a);
  });

  it("déjà appariée : l'arrivée d'une autre créature ne déclenche plus rien", () => {
    let g = toMain(newTestGame(2));
    let wing: string, a: string;
    [g, wing] = put(g, "p1", WINGCRAFTER);
    [g, a] = put(g, "p1", bear("Ours A"));
    g.cards[wing]!.pairedWith = a;
    g.cards[a]!.pairedWith = wing;
    g = resolveAll(g); // revérifiée à la résolution : déjà appariées, la capacité ne fait rien
    expect(g.stack.length).toBe(0);
    [g] = put(g, "p1", bear("Ours B"));
    expect(soulbondTriggers(g)).toBe(0);
  });

  it("à son arrivée, avec une autre créature non appariée, elle se déclenche", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", bear("Ours A"));
    [g] = put(g, "p1", WINGCRAFTER);
    expect(soulbondTriggers(g)).toBe(1);
  });
});
