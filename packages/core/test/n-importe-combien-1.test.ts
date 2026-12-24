import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/index.js";
import { targetSetError } from "../src/effects-match.js";
import { fakeCard, newTestGame } from "./helpers.js";

// « any number of » (115.1 : de zéro à autant de cibles qu'on veut, choisies en lançant le sort, 601.2c) : brique `anyNumber` des cibles.

describe("« any number of », lot 1 : lecture", () => {
  it("détruire, phase out, marqueurs sur chacune", () => {
    const consign = parseSpellEffects("Destroy any number of target artifacts and/or enchantments.", "Consign to Dust");
    expect(consign.effects).toEqual([{ type: "destroy", target: 0, fromIndex: true }]);
    expect(consign.targets[0]).toMatchObject({ anyNumber: true, distinct: true, permanent: { types: ["artifact", "enchantment"] } });
    const guardian = parseSpellEffects("Any number of other target creatures you control phase out.", "Guardian of Faith");
    expect(guardian.targets[0]).toMatchObject({ anyNumber: true, another: true });
    const recluse = parseSpellEffects("Put three +1/+1 counters on each of any number of target creatures that entered this turn.", "Sweet-Gum Recluse");
    expect(recluse.effects).toEqual([{ type: "counterTarget", target: 0, kind: "+1/+1", count: 3, each: true }]);
    expect(recluse.targets[0]).toMatchObject({ anyNumber: true, permanent: { enteredThisTurn: true } });
  });

  it("joueurs visés en nombre libre, une cible par adversaire", () => {
    const abzan = parseSpellEffects("Any number of target opponents each sacrifice a creature with the greatest power among creatures that player controls and lose 3 life.", "Will of the Abzan");
    expect(abzan.unknown).toEqual([]);
    expect(abzan.targets[0]).toMatchObject({ player: true, opponent: true, anyNumber: true });
    expect(abzan.effects.map((e) => e.type)).toEqual(["sacrificeMany", "life"]);
    const windgrace = parseSpellEffects("For any number of opponents, destroy target nonland permanent that player controls.", "Windgrace's Judgment");
    expect(windgrace.targets[0]).toMatchObject({ upTo: true, perOpponent: true, permanent: { controller: "opponent" } });
    expect(parseSpellEffects("Exile any number of target players' graveyards.", "Stonespeaker Crystal").effects).toEqual([{ type: "exileGraveyard", who: { targetsFrom: 0 } }]);
  });

  it("sacrifier d'autres permanents puis piocher autant", () => {
    expect(parseSpellEffects("Sacrifice any number of other permanents, then draw that many cards.", "God-Eternal Bontu").effects).toEqual([
      { type: "sacrificeAny", filter: { types: [], notTypes: [], controller: "you" }, another: true },
      { type: "draw", who: "you", count: "event" },
    ]);
  });
});

describe("« any number of », lot 1 : force totale des cibles", () => {
  it("Reunion of the House : refuse des cartes de force totale supérieure à 10", () => {
    const read = parseSpellEffects("Return any number of target creature cards with total power 10 or less from your graveyard to the battlefield.", "Reunion of the House");
    expect(read.targets[0]).toMatchObject({ anyNumber: true, maxTotalPower: 10 });
    const g = newTestGame(2);
    const [a, b] = g.players.p1!.zones.library.slice(0, 2);
    g.cardData[g.cards[a!]!.cardId] = { ...fakeCard("Grosse", { typeLine: "Creature — Giant", power: "7", toughness: "7" }), id: g.cards[a!]!.cardId };
    g.cardData[g.cards[b!]!.cardId] = { ...fakeCard("Moyenne", { typeLine: "Creature — Bear", power: "4", toughness: "4" }), id: g.cards[b!]!.cardId };
    expect(targetSetError(g, read.targets, [{ kind: "card", id: a! }, { kind: "card", id: b! }])).toMatch(/force totale/);
    expect(targetSetError(g, read.targets, [{ kind: "card", id: a! }])).toBeNull();
  });
});
