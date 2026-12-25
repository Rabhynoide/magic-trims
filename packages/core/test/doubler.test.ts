import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";
import { parseDamageModify } from "../src/damage-modify.js";

/** Lecture des phrases « double » (701.10) : briques communes, jamais par le nom d'une carte. */
const lire = (t: string) => parseSpellEffects(t, "Carte");

describe("doubler : force et endurance", () => {
  it("la source, l'événement, la créature équipée et un groupe", () => {
    expect(lire("Double this creature's power and toughness until end of turn.").effects).toEqual([{ type: "doublePt", self: true }]);
    expect(lire("Double its toughness until end of turn.").effects).toEqual([{ type: "doublePt", event: true, stat: "toughness" }]);
    expect(lire("Double equipped creature's power until end of turn.").effects).toEqual([{ type: "doublePt", attached: true, stat: "power" }]);
    const groupe = lire("Double the power of each other creature you control until end of turn.").effects[0];
    expect(groupe).toMatchObject({ type: "doublePt", stat: "power", other: true });
  });
  it("une cible, avec un mot-clé gagné ensuite, et X fois", () => {
    const r = lire("Until end of turn, double target creature's power and it gains first strike.");
    expect(r.effects.map((e) => e.type)).toEqual(["doublePt", "pumpTarget"]);
    expect(lire("Until end of turn, double target creature's power X times.").effects[0]).toMatchObject({ type: "doublePt", stat: "power", timesX: true });
  });
  it("« its » reprend la cible d'une phrase précédente", () => {
    const r = lire("Choose target creature you control. Until end of turn, double its power and toughness and it gains trample.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "doublePt", target: 0 });
  });
});

describe("doubler : points de vie, marqueurs, mana", () => {
  it("le total de points de vie", () => {
    expect(lire("Double your life total.").effects[0]).toMatchObject({ type: "life", who: "you" });
    expect(lire("Double target player's life total.").unknown).toEqual([]);
    expect(lire("Double its controller's life total.").effects[0]).toMatchObject({ type: "life", who: "eventController" });
  });
  it("les marqueurs sur « each of them » après un choix de cibles", () => {
    const r = lire("Choose any number of target creatures.\nDouble the number of +1/+1 counters on each of them.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "doubleCounters", target: 0, kind: "+1/+1" });
  });
  it("le mana non dépensé", () => {
    expect(lire("Double the amount of each type of unspent mana you have.").effects).toEqual([{ type: "doubleMana" }]);
  });
});

describe("doubler : blessures (614.1a)", () => {
  it("« Double all damage … would deal » = « it deals double that damage instead »", () => {
    expect(parseDamageModify("Double all damage that creature sources you control would deal.")?.mod).toMatchObject({ source: { controller: "you" }, op: { kind: "multiply", factor: 2 } });
    expect(parseDamageModify("Double all damage that creatures you control with counters on them would deal.")?.mod.source).toMatchObject({ controller: "you", withCounter: "any" });
    expect(parseDamageModify("Double all damage equipped creature would deal.")?.mod.source).toEqual({ attached: true });
    expect(parseDamageModify("Double all damage that sources you control of the chosen type would deal.")?.mod.source).toMatchObject({ controller: "you", chosenType: true });
    expect(parseDamageModify("If a source you control with an odd mana value would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.")?.mod.source).toMatchObject({ controller: "you", oddManaValue: true });
  });
});
