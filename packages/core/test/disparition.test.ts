import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { put, resolveAll, toMain } from "./argentum-helpers.js";

// Disparition (702.63a-b) : la capacité d'entretien a une condition d'intervention (« if this permanent has a time counter on it ») :
// sans marqueur de temps, elle ne se déclenche pas (603.4). Cartes fictives (seul le mot-clé compte).

const NO_NUMBER = fakeCard("Fading Ward", { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], oracleText: "Vanishing (At the beginning of your upkeep, if this enchantment has a time counter on it, remove a time counter from it. When the last is removed, sacrifice it.)" });
const TWO = fakeCard("Brief Spirit", { typeLine: "Creature — Spirit", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], power: "3", toughness: "3", oracleText: "Vanishing 2 (This creature enters with two time counters on it. At the beginning of your upkeep, remove a time counter from it. When the last is removed, sacrifice it.)" });

const upkeepTriggers = (g: ReturnType<typeof newTestGame>, sourceId: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceId === sourceId).length;

describe("Disparition (702.63)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [NO_NUMBER, TWO]) expect(cardSupport(c).level, c.name).toBe("full");
  });

  it("sans marqueur de temps, la capacité d'entretien ne se déclenche pas (702.63b, 603.4)", () => {
    let g = toMain(newTestGame(2));
    let ward: string;
    [g, ward] = put(g, "p2", NO_NUMBER);
    g = endTurn(g, "p1");
    expect(upkeepTriggers(g, ward)).toBe(0);
    g = resolveAll(g);
    expect(g.cards[ward]!.zone).toBe("battlefield");
  });

  it("avec un marqueur de temps, elle se déclenche ; le dernier retiré, le permanent est sacrifié", () => {
    let g = toMain(newTestGame(2));
    let ward: string;
    [g, ward] = put(g, "p2", NO_NUMBER);
    g.cards[ward]!.counters["time"] = 1;
    g = endTurn(g, "p1");
    expect(upkeepTriggers(g, ward)).toBe(1);
    g = resolveAll(g);
    expect(g.cards[ward]!.zone).toBe("graveyard");
  });

  it("Vanishing 2 : un marqueur en moins à l'entretien", () => {
    let g = toMain(newTestGame(2));
    let spirit: string;
    [g, spirit] = put(g, "p2", TWO);
    g.cards[spirit]!.counters["time"] = 2;
    g = resolveAll(endTurn(g, "p1"));
    expect(g.cards[spirit]!.counters["time"]).toBe(1);
    expect(g.cards[spirit]!.zone).toBe("battlefield");
  });
});
