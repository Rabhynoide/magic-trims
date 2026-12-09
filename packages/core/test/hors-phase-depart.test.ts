import { describe, expect, it } from "vitest";
import { phaseOut } from "../src/reducer.js";
import { checkInvariants } from "../src/invariants.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, put } from "./argentum-helpers.js";

// #504 : un joueur quitte la partie (800.4a) alors qu'une de ses créatures est hors phase avec son Équipement (702.26).
// Un permanent hors phase reste sur le champ de bataille : en partant, il devient un objet neuf (400.7), donc plus attaché.
// Oracle exact (Scryfall) : Lightning Greaves.
const GREAVES = fakeCard("Lightning Greaves", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature has haste and shroud. (It can't be the target of spells or abilities.)\nWhenever a creature enters, you may attach this Equipment to it.\nEquip {0}", manaCost: "{2}", manaValue: 2 });

function setup(): { g: GameState; host: string; greaves: string } {
  let g = newTestGame(3);
  let host: string, greaves: string;
  [g, host] = put(g, "p2", creature("Hôte", 2, 2));
  [g, greaves] = put(g, "p2", GREAVES);
  g = structuredClone(g);
  g.cards[greaves]!.attachedTo = host;
  phaseOut(g, [g.cards[host]!]);
  return { g, host, greaves };
}

describe("Hors phase et départ d'un joueur (#504)", () => {
  it("l'hôte et son Équipement, hors phase, sont exilés sans rester attachés", () => {
    let { g, host, greaves } = setup();
    expect(g.cards[greaves]!.zone).toBe("phasedOut");
    expect(g.cards[greaves]!.attachedTo).toBe(host);
    expect(checkInvariants(g)).toEqual([]);
    g = act(g, "p2", { type: "concede" });
    expect(g.cards[host]!.zone).toBe("exile");
    expect(g.cards[greaves]!.zone).toBe("exile");
    expect(g.cards[greaves]!.attachedTo).toBeUndefined();
    expect(g.cards[host]!.phasedUntil).toBeUndefined();
    expect(checkInvariants(g)).toEqual([]);
  });

  it("un jeton hors phase du joueur qui part cesse d'exister", () => {
    let { g, host } = setup();
    g.cards[host]!.isToken = true;
    g = act(g, "p2", { type: "concede" });
    expect(g.cards[host]).toBeUndefined();
    expect(checkInvariants(g)).toEqual([]);
  });

  it("un Équipement d'un autre joueur, hors phase avec l'hôte qui part, s'en détache et revient seul", () => {
    let g = newTestGame(3);
    let host: string, greaves: string;
    [g, host] = put(g, "p2", creature("Hôte", 2, 2));
    [g, greaves] = put(g, "p3", GREAVES);
    g = structuredClone(g);
    g.cards[greaves]!.attachedTo = host;
    phaseOut(g, [g.cards[host]!]);
    g = act(g, "p2", { type: "concede" });
    expect(g.cards[host]!.zone).toBe("exile");
    expect(g.cards[greaves]!.zone).toBe("phasedOut");
    expect(g.cards[greaves]!.attachedTo).toBeUndefined();
    expect(g.cards[greaves]!.phasedOutIndirectly).toBeUndefined();
    expect(checkInvariants(g)).toEqual([]);
  });
});
