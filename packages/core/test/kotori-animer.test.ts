import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, colors: [], oracleText: "" });
const HANGAR = real("Mech Hangar");
const SURGEHACKER = real("Surgehacker Mech");
const PEACEWALKER = real("Peacewalker Colossus");

describe("Kotori : devenir créature (#69)", () => {
  it("les cartes sont toutes gérées", () => {
    for (const n of ["Katsumasa, the Animator", "Cyberdrive Awakener", "Mobilizer Mech", "Peacewalker Colossus", "Mech Hangar"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual([]);
    }
  });

  it("Tezzeret : le −2 est lu (les autres lignes sont d'autres familles)", () => {
    expect(cardSupport(real("Tezzeret, Betrayer of Flesh")).unknown.join("\n")).not.toMatch(/becomes an artifact creature|base power/);
  });

  it("Katsumasa : un artefact devient une créature 1/1 volante, un Véhicule garde sa force et son endurance", () => {
    let g = toMain(newTestGame(2));
    let katsu: string, rock: string, ship: string;
    [g, katsu] = place(g, real("Katsumasa, the Animator"), "battlefield");
    [g, rock] = place(g, ROCK, "battlefield");
    [g, ship] = place(g, SURGEHACKER, "battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 3 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: katsu, index: abilityIndex(g, katsu, "becomes"), targets: [{ kind: "card", id: rock }] }));
    expect(isCreature(g, g.cards[rock]!)).toBe(true);
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 1, toughness: 1 });
    expect(hasKeyword(g, g.cards[rock]!, "Flying")).toBe(true);
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 3 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: katsu, index: abilityIndex(g, katsu, "becomes"), targets: [{ kind: "card", id: ship }] }));
    expect(creatureStats(g, g.cards[ship]!)).toEqual({ power: 5, toughness: 5 });
    // Fin du tour : plus créatures.
    g = endTurn(g, "p1");
    expect(isCreature(g, g.cards[rock]!)).toBe(false);
    expect(hasKeyword(g, g.cards[rock]!, "Flying")).toBe(false);
    expect(isCreature(g, g.cards[ship]!)).toBe(false);
  });

  it("Katsumasa ne peut pas viser une créature (« noncreature artifact »)", () => {
    let g = toMain(newTestGame(2));
    let katsu: string, bear: string;
    [g, katsu] = place(g, real("Katsumasa, the Animator"), "battlefield");
    [g, bear] = place(g, fakeCard("Golem", { typeLine: "Artifact Creature — Golem", power: "2", toughness: "2" }), "battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 3 });
    expect(() => act(g, "p1", { type: "activateAbility", cardId: katsu, index: abilityIndex(g, katsu, "becomes"), targets: [{ kind: "card", id: bear }] })).toThrow();
  });

  it("Mech Hangar : un Véhicule devient créature jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let hangar: string, ship: string;
    [g, hangar] = place(g, HANGAR, "battlefield");
    [g, ship] = place(g, SURGEHACKER, "battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 3 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: hangar, index: abilityIndex(g, hangar, "becomes"), targets: [{ kind: "card", id: ship }] }));
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
    expect(creatureStats(g, g.cards[ship]!)).toEqual({ power: 5, toughness: 5 });
  });

  it("Peacewalker Colossus anime un autre Véhicule, pas lui-même", () => {
    let g = toMain(newTestGame(2));
    let colossus: string, ship: string;
    [g, colossus] = place(g, PEACEWALKER, "battlefield");
    [g, ship] = place(g, SURGEHACKER, "battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 4 });
    const index = abilityIndex(g, colossus, "becomes");
    expect(() => act(g, "p1", { type: "activateAbility", cardId: colossus, index, targets: [{ kind: "card", id: colossus }] })).toThrow();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: colossus, index, targets: [{ kind: "card", id: ship }] }));
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
  });

  it("Cyberdrive Awakener : chaque artefact non-créature devient une créature-artefact 4/4", () => {
    let g = toMain(newTestGame(2));
    let rock: string, ship: string, awakener: string;
    [g, rock] = place(g, ROCK, "battlefield");
    [g, ship] = place(g, SURGEHACKER, "battlefield");
    [g, awakener] = place(g, real("Cyberdrive Awakener"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 6 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: awakener }));
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 4, toughness: 4 });
    expect(creatureStats(g, g.cards[ship]!)).toEqual({ power: 4, toughness: 4 });
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
  });

  it("Armed and Armored : les Véhicules deviennent des créatures-artefacts", () => {
    let g = toMain(newTestGame(2));
    let ship: string, spell: string;
    [g, ship] = place(g, SURGEHACKER, "battlefield");
    [g, spell] = place(g, real("Armed and Armored"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
  });

  it("Armed and Armored : un Nain choisi reçoit les Équipements", () => {
    let g = toMain(newTestGame(2));
    let dwarf: string, gear: string, spell: string;
    [g, dwarf] = place(g, fakeCard("Forgeur", { typeLine: "Creature — Dwarf", power: "1", toughness: "1", oracleText: "" }), "battlefield");
    [g, gear] = place(g, fakeCard("Hache", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +2/+0.\nEquip {2}" }), "battlefield");
    [g, spell] = place(g, real("Armed and Armored"), "hand");
    expect(cardSupport(real("Armed and Armored")).unknown).toEqual([]);
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: dwarf }] }));
    expect(g.cards[gear]!.attachedTo).toBe(dwarf);
    expect(creatureStats(g, g.cards[dwarf]!)).toEqual({ power: 3, toughness: 1 });
  });

  it("Tezzeret −2 : l'artefact reste une créature 4/4 pour toujours", () => {
    let g = toMain(newTestGame(2));
    let tez: string, rock: string;
    [g, tez] = place(g, real("Tezzeret, Betrayer of Flesh"), "battlefield");
    [g, rock] = place(g, ROCK, "battlefield");
    g.cards[tez]!.counters["loyalty"] = 4;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tez, index: abilityIndex(g, tez, "becomes"), targets: [{ kind: "card", id: rock }] }));
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 4, toughness: 4 });
    g = endTurn(g, "p1");
    expect(isCreature(g, g.cards[rock]!)).toBe(true);
    expect(creatureStats(g, g.cards[rock]!)).toEqual({ power: 4, toughness: 4 });
  });
});
