import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, refuse, resolveAll, SWAMP, setData, toMain } from "./sheoldred-v2-helpers.js";

const LEGATE = () =>
  fakeCard("Deepwood Legate", {
    typeLine: "Creature — Elf Advisor",
    manaCost: "{3}{G}{G}",
    manaValue: 5,
    power: "3",
    toughness: "3",
    oracleText: "If an opponent controls a Forest and you control a Swamp, you may cast this spell without paying its mana cost.",
  });
const FOREST = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });

describe("Coût alternatif gratuit sous condition (118.9) : Legates, Patrician's Scorn", () => {
  it("la carte est entièrement gérée", () => {
    expect(cardSupport(LEGATE()).unknown).toEqual([]);
  });

  it("refusé tant que la condition ne tient pas, puis lancé sans mana quand elle tient", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", LEGATE());
    const legate = g.players.p1!.zones.hand[0]!;
    setData(g, legate, LEGATE());
    expect(refuse(g, "p1", { type: "castSpell", cardId: legate, alternative: true })).toMatch(/condition/i);
    [g] = put(g, "p1", SWAMP(), 1);
    expect(refuse(g, "p1", { type: "castSpell", cardId: legate, alternative: true })).toMatch(/condition/i);
    [g] = put(g, "p2", FOREST());
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: legate, alternative: true }));
    expect(g.cards[legate]!.zone).toBe("battlefield");
  });
});
