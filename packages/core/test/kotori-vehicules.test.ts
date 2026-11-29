import { describe, expect, it } from "vitest";
import { creatureStats, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardTypeLine } from "../src/statics.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, fails, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, colors: [], oracleText: "" });
const BEAR = fakeCard("Bear", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "" });
const names = (g: ReturnType<typeof newTestGame>, name: string) => Object.values(g.cards).filter((c) => g.cardData[c.cardId]?.name === name && c.zone === "battlefield");

describe("Reckoner Bankbuster : marqueurs de charge", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Reckoner Bankbuster")).unknown).toEqual([]);
  });

  it("arrive avec trois marqueurs ; le dernier retiré donne un Trésor et un Pilote", () => {
    let g = toMain(newTestGame(2));
    let bank: string;
    [g, bank] = place(g, real("Reckoner Bankbuster"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bank }));
    expect(g.cards[bank]!.counters["charge"]).toBe(3);
    delete g.cards[bank]!.summoningSick;
    const index = abilityIndex(g, bank, "Remove a charge counter");
    for (let i = 3; i >= 1; i--) {
      g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
      const handBefore = g.players.p1!.zones.hand.length;
      g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bank, index }));
      expect(g.players.p1!.zones.hand.length).toBe(handBefore + 1);
      expect(g.cards[bank]!.counters["charge"] ?? 0).toBe(i - 1);
      expect(names(g, "Treasure").length).toBe(i === 1 ? 1 : 0);
      expect(names(g, "Pilot").length).toBe(i === 1 ? 1 : 0);
      g.cards[bank]!.tapped = false;
    }
    // Plus de marqueurs : l'activation est refusée.
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    expect(fails(g, "p1", { type: "activateAbility", cardId: bank, index })).toMatch(/marqueurs/);
  });
});

describe("Artificer Class : réduction du premier artefact du tour", () => {
  it("le premier sort d'artefact coûte {1} de moins, pas le second", () => {
    let g = toMain(newTestGame(2));
    let cls: string, a: string, b: string;
    [g, cls] = place(g, real("Artificer Class"), "battlefield");
    [g, a] = place(g, ROCK, "hand");
    [g, b] = place(g, ROCK, "hand", "p1", 1);
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: a }));
    expect(g.cards[a]!.zone).toBe("battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    expect(fails(g, "p1", { type: "castSpell", cardId: b })).toMatch(/mana|payer|coût/i);
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: b }));
    expect(g.cards[b]!.zone).toBe("battlefield");
    void cls;
  });
});

describe("Swift Reconfiguration : un Véhicule Crew 5", () => {
  it("la créature enchantée devient un Véhicule artefact, créature seulement quand elle est pilotée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, aura: string, friend: string;
    [g, bear] = place(g, BEAR, "battlefield");
    [g, friend] = place(g, fakeCard("Giant", { typeLine: "Creature — Giant", power: "5", toughness: "5", oracleText: "" }), "battlefield");
    [g, aura] = place(g, real("Swift Reconfiguration"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "W", delta: 1 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.attachedTo).toBeUndefined();
    expect(g.cards[aura]!.attachedTo).toBe(bear);
    expect(isCreature(g, g.cards[bear]!)).toBe(false);
    expect(cardTypeLine(g, g.cards[bear]!)).toBe("Artifact — Vehicle");
    const crewIndex = abilitiesOfCard(g, g.cards[bear]!).activated.findIndex((a) => a.cost.crew === 5);
    expect(crewIndex).toBeGreaterThanOrEqual(0);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bear, index: crewIndex, crew: [friend] }));
    expect(isCreature(g, g.cards[bear]!)).toBe(true);
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Tezzeret : la première capacité d'un artefact coûte {2} de moins", () => {
  it("la première activation de chaque tour est gratuite ici, la seconde non", () => {
    let g = toMain(newTestGame(2));
    let b1: string, b2: string;
    [g] = place(g, real("Tezzeret, Betrayer of Flesh"), "battlefield");
    [g, b1] = place(g, real("Reckoner Bankbuster"), "battlefield");
    [g, b2] = place(g, real("Reckoner Bankbuster"), "battlefield");
    for (const id of [b1, b2]) g.cards[id]!.counters["charge"] = 3;
    const index = abilityIndex(g, b1, "Remove a charge counter");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: b1, index }));
    expect(g.cards[b1]!.counters["charge"]).toBe(2);
    expect(fails(g, "p1", { type: "activateAbility", cardId: b2, index })).toMatch(/mana/i);
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: b2, index }));
    expect(g.cards[b2]!.counters["charge"]).toBe(2);
  });

  it("est lue par le moteur", () => {
    expect(cardSupport(real("Tezzeret, Betrayer of Flesh")).unknown.join("\n")).not.toMatch(/first activated ability/);
  });
});
