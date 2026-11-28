import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const BEAR = fakeCard("Bear", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "" });
const BIG = fakeCard("Giant", { typeLine: "Creature — Giant", power: "1", toughness: "7", oracleText: "" });
const SHIP = fakeCard("Cart", { typeLine: "Artifact — Vehicle", power: "3", toughness: "3", oracleText: "Crew 3" });

describe("Kotori : quantités liées aux Véhicules (#54, #50)", () => {
  it("sont gérées", () => {
    for (const n of ["Surgehacker Mech", "Unlicensed Hearse", "Born to Drive"]) {
      const unknown = cardSupport(real(n)).unknown;
      // Hearse : son exil depuis un cimetière est une autre famille.
      expect(unknown.filter((l) => !/Exile up to two target cards|Channel/.test(l)), n).toEqual([]);
    }
  });

  it("Surgehacker Mech inflige deux fois le nombre de Véhicules que tu contrôles", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, mech: string;
    [g] = place(g, SHIP, "battlefield");
    [g] = place(g, SHIP, "battlefield");
    [g, theirs] = place(g, BIG, "battlefield", "p2");
    [g, mech] = place(g, real("Surgehacker Mech"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 4 });
    g = act(g, "p1", { type: "castSpell", cardId: mech });
    g = resolveAll(g);
    // Trois Véhicules en jeu (deux + lui-même) : 6 blessures sur la cible choisie.
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (pending) g = act(g, "p1", { type: "chooseTargets", cardId: pending.instanceId, targets: [{ kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.damage ?? 0).toBe(6);
  });

  it("Unlicensed Hearse a pour force et endurance le nombre de cartes exilées avec lui", () => {
    let g = toMain(newTestGame(2));
    let hearse: string, a: string, b: string;
    [g, hearse] = place(g, real("Unlicensed Hearse"), "battlefield");
    expect(creatureStats(g, g.cards[hearse]!)).toEqual({ power: 0, toughness: 0 });
    [g, a] = place(g, BEAR, "hand");
    [g, b] = place(g, BEAR, "hand", "p1", 1);
    for (const id of [a, b]) {
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
      g.cards[id]!.exiledWith = hearse;
    }
    g.cards[hearse]!.crewed = true;
    expect(creatureStats(g, g.cards[hearse]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("Born to Drive : +1/+1 par créature ou Véhicule, seulement si le permanent enchanté est une créature", () => {
    let g = toMain(newTestGame(2));
    let bear: string, aura: string, cart: string;
    [g, bear] = place(g, BEAR, "battlefield");
    [g, cart] = place(g, SHIP, "battlefield");
    [g, aura] = place(g, real("Born to Drive"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 3 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: bear }] }));
    // Ours + Véhicule = 2 : 2/2 → 4/4.
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 4, toughness: 4 });
    // Le Véhicule piloté compte une seule fois (créature et Véhicule).
    g.cards[cart]!.crewed = true;
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 4, toughness: 4 });
  });
});
