import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, fails, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const addMana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};

describe("Mister Fantastic : mana spéciale", () => {
  it("Baxter Building : quatre mana de couleurs au choix, répartis par le joueur", () => {
    let g = toMain(newTestGame(2));
    let baxter: string;
    [g, baxter] = place(g, real("Baxter Building"), "battlefield");
    g = addMana(g, "CCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: baxter, index: abilityIndex(g, baxter, "any combination") });
    expect(g.pendingMana).toMatchObject({ playerId: "p1", count: 4 });
    // Tant que le choix n'est pas fait, le jeu attend ; un mauvais nombre est refusé.
    expect(fails(g, "p1", { type: "passPriority" })).toMatch(/choix de mana/);
    expect(fails(g, "p1", { type: "chooseMana", mana: ["W", "W"] })).toMatch(/exactement 4/);
    expect(fails(g, "p1", { type: "chooseMana", mana: ["W", "W", "U", "C"] })).toMatch(/Couleurs permises/);
    g = act(g, "p1", { type: "chooseMana", mana: ["W", "W", "U", "R"] });
    expect(g.pendingMana).toBeUndefined();
    expect(g.players.p1!.manaPool).toMatchObject({ W: 2, U: 1, R: 1, C: 0 });
  });

  it("Vivi Ornitier : X mana U et/ou R, X égal à sa force", () => {
    let g = toMain(newTestGame(2));
    let vivi: string;
    [g, vivi] = place(g, real("Vivi Ornitier"), "battlefield");
    g.cards[vivi]!.counters["+1/+1"] = 2;
    g = act(g, "p1", { type: "activateAbility", cardId: vivi, index: abilityIndex(g, vivi, "combination") });
    expect(g.pendingMana).toMatchObject({ count: 2, allowed: ["U", "R"] });
    expect(fails(g, "p1", { type: "chooseMana", mana: ["U", "G"] })).toMatch(/Couleurs permises/);
    g = act(g, "p1", { type: "chooseMana", mana: ["U", "R"] });
    expect(g.players.p1!.manaPool).toMatchObject({ U: 1, R: 1 });
  });

  it("Cosmic Crucible : quatre mana au début de la première phase principale", () => {
    let g = newTestGame(2);
    [g] = place(g, real("Cosmic Crucible"), "battlefield");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    expect(g.pendingMana).toMatchObject({ playerId: "p1", count: 4 });
    g = act(g, "p1", { type: "chooseMana", mana: ["G", "G", "G", "G"] });
    expect(g.players.p1!.manaPool.G).toBe(4);
  });

  it("Immortus : un {U} par carte piochée ce tour, réservé aux sorts non-créature", () => {
    let g = toMain(newTestGame(2));
    let immortus: string;
    [g, immortus] = place(g, real("Immortus, Master of Eternity"), "battlefield");
    g = act(g, "p1", { type: "draw", count: 2 });
    g = act(g, "p1", { type: "activateAbility", cardId: immortus, index: abilityIndex(g, immortus, "Add {U} for each card") });
    expect(g.players.p1!.restrictedMana).toHaveLength(2);
    // Il paie un éphémère bleu, pas une créature.
    let spell: string, bear: string;
    [g, spell] = place(g, fakeCard("Éclair bleu", { typeLine: "Instant", manaCost: "{U}{U}", colors: ["U"], oracleText: "You gain 1 life." }), "hand", "p1", 0);
    [g, bear] = place(g, fakeCard("Ours bleu", { typeLine: "Creature — Bear", manaCost: "{U}{U}", colors: ["U"], power: "1", toughness: "1" }), "hand", "p1", 1);
    expect(() => act(g, "p1", { type: "castSpell", cardId: bear })).toThrow();
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(g.players.p1!.restrictedMana ?? []).toHaveLength(0);
  });

  it("Jeska's Will : {R} par carte dans la main de l'adversaire ciblé", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = place(g, { ...real("Jeska's Will"), manaCost: "" } as CardData, "hand", "p1", 0);
    const hand = g.players.p2!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [0], targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.manaPool.R).toBe(hand);
  });

  it("support : mana spéciale reconnue", () => {
    for (const n of ["Baxter Building", "Vivi Ornitier"]) expect(cardSupport(real(n)).level, n).toBe("full");
  });
});
