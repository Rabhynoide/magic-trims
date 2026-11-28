import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport, isLegalTarget } from "../src/effects.js";
import { abilitiesOf } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, fails, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const KOTORI = real("Kotori, Pilot Prodigy");
const SHIP = real("Surgehacker Mech"); // Crew 4
const GOLEM = fakeCard("Golem", { typeLine: "Artifact Creature — Golem", power: "2", toughness: "2" });
const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, colors: [], oracleText: "" });
const PILOT = (g: ReturnType<typeof newTestGame>) => Object.values(g.cards).filter((c) => g.cardData[c.cardId]?.name === "Pilot");

function crew(g: ReturnType<typeof newTestGame>, cardId: string, ids: string[]) {
  const index = abilitiesOf(g.cardData[g.cards[cardId]!.cardId]).activated.findIndex((a) => a.cost.crew !== undefined);
  return { type: "activateAbility" as const, cardId, index, crew: ids };
}

describe("Kotori : statiques (#55)", () => {
  it("Kotori est entièrement gérée", () => {
    expect(cardSupport(KOTORI).unknown).toEqual([]);
    expect(cardSupport(real("Indomitable Archangel")).unknown).toEqual([]);
  });

  it("Vehicles you control have crew 2 : un Véhicule Crew 4 se pilote avec une force totale de 2", () => {
    let g = toMain(newTestGame(2));
    let ship: string, golem: string, kotori: string;
    [g, ship] = place(g, SHIP, "battlefield");
    [g, golem] = place(g, GOLEM, "battlefield");
    expect(fails(g, "p1", crew(g, ship, [golem]))).toMatch(/Équipage 4/);
    [g, kotori] = place(g, KOTORI, "battlefield", "p1", 0, true);
    g = resolveAll(act(g, "p1", crew(g, ship, [golem])));
    expect(isCreature(g, g.cards[ship]!)).toBe(true);
    // Kotori renvoyée au cimetière : le coût d'origine revient.
    g = act(g, "p1", { type: "moveCard", cardId: kotori, to: "graveyard", force: true });
    g.cards[golem]!.tapped = false;
    delete g.cards[ship]!.crewed;
    expect(fails(g, "p1", crew(g, ship, [golem]))).toMatch(/Équipage 4/);
  });

  it("Métal : trois artefacts ou plus donnent le linceul à tous les artefacts", () => {
    let g = toMain(newTestGame(2));
    let archangel: string, a: string, b: string, c: string;
    [g, archangel] = place(g, real("Indomitable Archangel"), "battlefield");
    [g, a] = place(g, ROCK, "battlefield");
    [g, b] = place(g, ROCK, "battlefield");
    expect(hasKeyword(g, g.cards[a]!, "Shroud")).toBe(false);
    [g, c] = place(g, ROCK, "battlefield");
    for (const id of [a, b, c]) expect(hasKeyword(g, g.cards[id]!, "Shroud")).toBe(true);
    // L'Archange n'est pas un artefact : pas de linceul pour lui.
    expect(hasKeyword(g, g.cards[archangel]!, "Shroud")).toBe(false);
    expect(isLegalTarget(g, { label: "artefact", permanent: { types: ["artifact"], notTypes: [] } }, { kind: "card", id: a }, "p2", "x")).toBe(false);
    g = act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard", force: true });
    expect(hasKeyword(g, g.cards[a]!, "Shroud")).toBe(false);
  });

  it("Kotori : au début du combat, un artefact-créature gagne le lien de vie et la vigilance", () => {
    let g = toMain(newTestGame(2));
    let golem: string;
    [g] = place(g, KOTORI, "battlefield");
    [g, golem] = place(g, GOLEM, "battlefield");
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[golem]!, "Lifelink")).toBe(true);
    expect(hasKeyword(g, g.cards[golem]!, "Vigilance")).toBe(true);
  });

  it("Prodigy's Prototype : le jeton Pilote pilote comme s'il avait 2 de force de plus", () => {
    let g = toMain(newTestGame(2));
    let proto: string, ship: string;
    [g, proto] = place(g, real("Prodigy's Prototype"), "battlefield");
    [g, ship] = place(g, SHIP, "battlefield");
    // Un Véhicule piloté par le jeton seul : on le fait attaquer pour obtenir un Pilote.
    g.cards[proto]!.crewed = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: proto, defender: "p2" }] });
    g = resolveAll(g);
    const pilots = PILOT(g);
    expect(pilots.length).toBe(1);
    const pilot = pilots[0]!;
    expect(creatureStats(g, pilot)).toEqual({ power: 1, toughness: 1 });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    // Le jeton (force 1 + 2 = 3) ne suffit pas pour Crew 4 (sans Kotori), mais pilote un Crew 3.
    expect(fails(g, "p1", crew(g, ship, [pilot.instanceId]))).toMatch(/Équipage 4/);
    const crew3 = real("Reckoner Bankbuster");
    let bank: string;
    [g, bank] = place(g, crew3, "battlefield");
    g = resolveAll(act(g, "p1", crew(g, bank, [pilot.instanceId])));
    expect(isCreature(g, g.cards[bank]!)).toBe(true);
  });
});
