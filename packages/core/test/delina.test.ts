import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deckOracle from "./delina-oracle.json" with { type: "json" };
import { act, place, real, resolveAll, toMain } from "./delina-helpers.js";

const bear = (name = "Ours", extra = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "", ...extra });
const gain = "When this creature enters, you gain 1 life.";

describe("Deck Delina : tout le deck est géré", () => {
  it("chaque carte du deck est entièrement gérée", () => {
    for (const c of deckOracle as { name: string }[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });
});

describe("Delina : doubleurs de déclencheurs", () => {
  it("Panharmonicon : un artefact ou une créature qui arrive déclenche une fois de plus, pas un terrain", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Panharmonicon"), "battlefield");
    const life = g.players.p1!.life;
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 2);
    [g] = place(g, fakeCard("Terrain", { typeLine: "Land", oracleText: "When this land enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Harmonic Prodigy : un Shaman ou un autre Magicien, une seule fois de plus", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Harmonic Prodigy"), "battlefield");
    const life = g.players.p1!.life;
    [g] = place(g, bear("Chaman", { typeLine: "Creature — Elf Shaman", oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 2);
    [g] = place(g, bear("Double", { typeLine: "Creature — Elf Shaman Wizard", oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 4);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 5);
  });
});

describe("Delina : Sunspine Lynx", () => {
  it("personne ne peut gagner de points de vie, pas même son contrôleur ni ses adversaires", () => {
    let g: GameState = toMain(newTestGame(2));
    const life = g.players.p1!.life;
    [g] = place(g, real("Sunspine Lynx"), "battlefield");
    g = resolveAll(g);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p2", 0);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
  });
});
