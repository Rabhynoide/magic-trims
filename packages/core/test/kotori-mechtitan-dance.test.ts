import { describe, expect, it } from "vitest";
import { isCreature, creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, colors: [], oracleText: "" });
const BIG = fakeCard("Big Rock", { typeLine: "Artifact", manaCost: "{5}", manaValue: 5, colors: [], oracleText: "" });
const GLOW = fakeCard("Glow", { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], oracleText: "" });
const AURA = fakeCard("Halo", { typeLine: "Enchantment — Aura", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], oracleText: "Enchant creature" });
const BEAR = fakeCard("Bear", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "" });
const GOLEM = fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaCost: "{3}", manaValue: 3, colors: [], power: "3", toughness: "3", oracleText: "" });

describe("Mechtitan Core", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Mechtitan Core")).unknown).toEqual([]);
    expect(cardSupport(real("Mechtitan Core")).level).toBe("full");
  });

  it("exile quatre autres artefacts-créatures ou Véhicules, crée un Mechtitan 10/10 de toutes les couleurs, qui les rend en partant", () => {
    let g = toMain(newTestGame(2));
    let core: string;
    [g, core] = place(g, real("Mechtitan Core"), "battlefield");
    const others: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = place(g, { ...GOLEM, name: `Golem ${i}` }, "battlefield");
      others.push(id);
    }
    let rock: string;
    [g, rock] = place(g, ROCK, "battlefield");
    let bear: string;
    [g, bear] = place(g, BEAR, "battlefield");
    const index = abilityIndex(g, core, "Exile");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 5 });
    // Un artefact non-créature ou une créature non-artefact ne conviennent pas.
    expect(() => act(g, "p1", { type: "activateAbility", cardId: core, index, sacrifice: others[0]!, sacrifices: [others[1]!, others[2]!, rock] })).toThrow();
    expect(() => act(g, "p1", { type: "activateAbility", cardId: core, index, sacrifice: others[0]!, sacrifices: [others[1]!, others[2]!, bear] })).toThrow();
    // Le Véhicule seul compte, sans être créature : on prend un second Véhicule.
    let veh: string;
    [g, veh] = place(g, { ...real("Mechtitan Core"), name: "Autre Véhicule" }, "battlefield");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: core, index, sacrifice: others[0]!, sacrifices: [others[1]!, others[2]!, veh] }));
    for (const id of [core, ...others, veh]) expect(g.cards[id]!.zone).toBe("exile");
    const titan = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.isToken && g.cardData[c.cardId]?.name === "Mechtitan")!;
    expect(titan).toBeDefined();
    expect(isCreature(g, titan)).toBe(true);
    expect(creatureStats(g, titan)).toMatchObject({ power: 10, toughness: 10 });
    expect(g.cardData[titan.cardId]!.colors.sort()).toEqual(["B", "G", "R", "U", "W"]);
    expect(g.cardData[titan.cardId]!.typeLine).toContain("Legendary");
    // Il part : les cartes exilées avec la Véhicule reviennent engagées, sauf la Véhicule.
    g = act(g, "p1", { type: "moveCard", cardId: titan.instanceId, to: "graveyard", force: true });
    g = resolveAll(g);
    for (const id of [...others, veh]) {
      expect(g.cards[id]!.zone).toBe("battlefield");
      expect(g.cards[id]!.tapped).toBe(true);
    }
    expect(g.cards[core]!.zone).toBe("exile");
  });
});

describe("Dance of the Manse", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Dance of the Manse")).unknown).toEqual([]);
    expect(cardSupport(real("Dance of the Manse")).level).toBe("full");
  });

  const setup = (x: number) => {
    let g = toMain(newTestGame(2));
    const ids: Record<string, string> = {};
    for (const card of [ROCK, BIG, GLOW, AURA, BEAR]) {
      let id: string;
      [g, id] = place(g, card, "hand");
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
      ids[card.name] = id;
    }
    let dance: string;
    [g, dance] = place(g, real("Dance of the Manse"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 1 });
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 1 });
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: x });
    g = act(g, "p1", { type: "castSpell", cardId: dance, x });
    return { g, ids, dance };
  };

  it("X = 2 : seuls les artefacts et enchantements non-Aura de valeur de mana 2 ou moins reviennent", () => {
    const { g: cast, ids, dance } = setup(2);
    let g = resolveAll(cast);
    const choice = g.cards[dance]!.cardChoice!;
    expect(choice.min).toBe(0);
    expect([...choice.options].sort()).toEqual([ids["Rock"]!, ids["Glow"]!].sort());
    g = act(g, "p1", { type: "chooseCards", cardId: dance, cardIds: [ids["Rock"]!] });
    g = resolveAll(g);
    expect(g.cards[ids["Rock"]!]!.zone).toBe("battlefield");
    expect(g.cards[ids["Glow"]!]!.zone).toBe("graveyard");
    expect(isCreature(g, g.cards[ids["Rock"]!]!)).toBe(false);
  });

  it("X = 6 : les permanents sont aussi des créatures 4/4", () => {
    const { g: cast, ids, dance } = setup(6);
    let g = resolveAll(cast);
    g = act(g, "p1", { type: "chooseCards", cardId: dance, cardIds: [ids["Big Rock"]!, ids["Glow"]!] });
    g = resolveAll(g);
    for (const n of ["Big Rock", "Glow"]) {
      const c = g.cards[ids[n]!]!;
      expect(c.zone).toBe("battlefield");
      expect(isCreature(g, c)).toBe(true);
      expect(creatureStats(g, c)).toMatchObject({ power: 4, toughness: 4 });
    }
    expect(g.cards[ids["Halo"]!]!.zone).toBe("graveyard");
  });
});
