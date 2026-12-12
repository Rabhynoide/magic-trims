import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";
import { parseActivatedLine } from "../src/activated.js";
import { cardSupport } from "../src/effects.js";

// #671 : « For each color among permanents you control, add one mana of that color » (106.1b, 105).
const BLOOM = "{T}: For each color among permanents you control, add one mana of that color.";
const bloom = () => fakeCard("Bloom Tender", { typeLine: "Creature — Elf Druid", manaCost: "{1}{G}", colors: ["G"], oracleText: BLOOM, power: "1", toughness: "1" });
const faeburrow = () => fakeCard("Faeburrow Elder", { typeLine: "Creature — Treefolk Druid", manaCost: "{1}{G}{W}", colors: ["G", "W"], oracleText: "Vigilance\n" + BLOOM, power: "0", toughness: "4" });

describe("mana de chaque couleur parmi les permanents (#671)", () => {
  it("Bloom Tender seul : {G}", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", bloom());
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players["p1"]!.manaPool.G).toBe(1);
    expect(g.log.some((l) => /à la main/.test(l.message))).toBe(false);
  });

  it("avec des permanents rouge et bleu : {G}{R}{U}, rien pour l'incolore", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", bloom());
    [g] = put(g, "p1", fakeCard("Rouge", { typeLine: "Creature — Elf", colors: ["R"], power: "1", toughness: "1" }));
    [g] = put(g, "p1", fakeCard("Bleu", { typeLine: "Creature — Elf", colors: ["U"], power: "1", toughness: "1" }));
    [g] = put(g, "p1", fakeCard("Relique", { typeLine: "Artifact", oracleText: "" }));
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    const p = g.players["p1"]!.manaPool;
    expect([p.G, p.R, p.U, p.C ?? 0]).toEqual([1, 1, 1, 0]);
  });

  it("Faeburrow Elder est gérée (full)", () => {
    expect(cardSupport(faeburrow()).level).toBe("full");
    expect(cardSupport(bloom()).level).toBe("full");
  });
});

describe("lecture de la capacité activée", () => {
  it("c'est une capacité de mana (605.1a)", () => {
    const a = parseActivatedLine(BLOOM, false);
    expect(a?.mana).toBe(true);
  });
});
