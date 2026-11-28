import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf } from "../src/triggers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const WURM = fakeCard("Wurm", { typeLine: "Creature — Wurm", manaCost: "{4}{G}", manaValue: 5, colors: ["G"], power: "5", toughness: "5", oracleText: "Trample", keywords: ["Trample"] });
const KING = fakeCard("King", { typeLine: "Legendary Creature — Human", power: "2", toughness: "2", oracleText: "" });
const BEAR = fakeCard("Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "" });
const crewOf = (g: ReturnType<typeof newTestGame>, id: string) => abilitiesOf(g.cardData[g.cards[id]!.cardId]).activated.findIndex((a) => a.cost.crew !== undefined);

describe("Kotori : copies (#66)", () => {
  it("sont toutes gérées", () => {
    for (const n of ["Imposter Mech", "Mirage Mirror", "Mindlink Mech"]) expect(cardSupport(real(n)).unknown, n).toEqual([]);
  });

  it("Imposter Mech : arrive en copie d'une créature adverse, devenue un Véhicule Crew 3", () => {
    let g = toMain(newTestGame(2));
    let wurm: string, mech: string;
    [g, wurm] = place(g, WURM, "battlefield", "p2");
    [g, mech] = place(g, real("Imposter Mech"), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mech }));
    g = act(g, "p1", { type: "chooseCards", cardId: mech, cardIds: [wurm] });
    g = resolveAll(g);
    const data = g.cardData[g.cards[mech]!.cardId]!;
    expect(g.cards[mech]!.zone).toBe("battlefield");
    expect(data.typeLine).toBe("Artifact — Vehicle");
    expect(data.power).toBe("5");
    expect(isCreature(g, g.cards[mech]!)).toBe(false);
    expect(abilitiesOf(data).activated.some((a) => a.cost.crew === 3)).toBe(true);
    expect(hasKeyword(g, g.cards[mech]!, "Trample")).toBe(true);
  });

  it("Mirage Mirror : devient une copie jusqu'à la fin du tour, puis redevient un miroir", () => {
    let g = toMain(newTestGame(2));
    let wurm: string, mirror: string;
    [g, wurm] = place(g, WURM, "battlefield", "p2");
    [g, mirror] = place(g, real("Mirage Mirror"), "battlefield");
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mirror, index: abilityIndex(g, mirror, "becomes a copy"), targets: [{ kind: "card", id: wurm }] }));
    expect(isCreature(g, g.cards[mirror]!)).toBe(true);
    expect(creatureStats(g, g.cards[mirror]!)).toEqual({ power: 5, toughness: 5 });
    g = endTurn(g, "p1");
    expect(g.cardData[g.cards[mirror]!.cardId]!.name).toBe("Mirage Mirror");
    expect(isCreature(g, g.cards[mirror]!)).toBe(false);
  });

  it("Mindlink Mech : copie une créature non légendaire qui l'a piloté, 4/3 volante, toujours un Véhicule", () => {
    let g = toMain(newTestGame(2));
    let mech: string, bear: string, king: string;
    [g, mech] = place(g, real("Mindlink Mech"), "battlefield");
    [g, bear] = place(g, BEAR, "battlefield");
    [g, king] = place(g, KING, "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: mech, index: crewOf(g, mech), crew: [bear] });
    g = resolveAll(g);
    // La cible du déclencheur est choisie : seul l'Ours (non légendaire, ayant piloté) est légal.
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (pending) g = act(g, "p1", { type: "chooseTargets", cardId: pending.instanceId, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    const data = g.cardData[g.cards[mech]!.cardId]!;
    expect(data.name).toBe("Bear");
    expect(data.typeLine).toMatch(/Artifact/);
    expect(data.typeLine).toMatch(/Vehicle/);
    expect(creatureStats(g, g.cards[mech]!)).toEqual({ power: 4, toughness: 3 });
    expect(hasKeyword(g, g.cards[mech]!, "Flying")).toBe(true);
    void king;
    g = endTurn(g, "p1");
    expect(g.cardData[g.cards[mech]!.cardId]!.name).toBe("Mindlink Mech");
  });
});
