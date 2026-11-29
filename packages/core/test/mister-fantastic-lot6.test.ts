import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const mana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const bear = (name = "Ours", extra = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "", ...extra });
const free = () => fakeCard("Gratuit", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life.", colors: [] });
const named = (g: GameState, name: string, player = "p1") =>
  g.players[player]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Mister Fantastic, lot 6 : copies et légendes", () => {
  it("Quantum Misalignment : un jeton copie non légendaire d'une créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let legend: string, spell: string;
    [g, legend] = place(g, bear("Légende", { typeLine: "Legendary Creature — Human" }), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Quantum Misalignment"), "hand", "p1", 0);
    g = mana(g, "UUUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: legend }] });
    g = resolveAll(g);
    const copies = named(g, "Légende");
    expect(copies.length).toBe(2);
    const token = copies.find((id) => g.cards[id]!.isToken)!;
    expect(g.cardData[g.cards[token]!.cardId]!.typeLine).not.toMatch(/Legendary/);
    // La légende d'origine reste légendaire et les deux ne déclenchent pas la règle des légendes.
    expect(g.cards[legend]!.zone).toBe("battlefield");
    expect(cardSupport(real("Quantum Misalignment")).level).toBe("full");
  });

  it("Council of Reeds : pas de règle des légendes pour mes créatures, copie au début du combat après un sort non-créature", () => {
    let g = toMain(newTestGame(2));
    let council: string, id: string;
    [g, council] = place(g, real("Council of Reeds"), "battlefield");
    [g, id] = place(g, free(), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    // Le jeton est une copie légendaire de même nom : les deux restent en jeu.
    expect(named(g, "Council of Reeds").length).toBe(2);
    expect(g.legendChoices).toBeUndefined();
    expect(g.cards[council]!.zone).toBe("battlefield");
    expect(cardSupport(real("Council of Reeds")).level).toBe("full");
  });

  it("la règle des légendes s'applique toujours aux autres permanents légendaires de mon côté (Council ne protège que les créatures)", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Council of Reeds"), "battlefield");
    [g] = place(g, fakeCard("Relique", { typeLine: "Legendary Artifact" }), "battlefield", "p1", 0);
    [g] = place(g, fakeCard("Relique", { typeLine: "Legendary Artifact" }), "battlefield", "p1", 0);
    expect(g.legendChoices?.length ?? 0).toBeGreaterThan(0);
  });

  it("Annie Joins Up : la capacité déclenchée d'une créature légendaire se déclenche une fois de plus", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Annie Joins Up"), "battlefield");
    const before = g.players.p1!.life;
    [g] = place(g, bear("Légende", { typeLine: "Legendary Creature — Human", oracleText: "When this creature enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(before + 2);
    // Une créature non légendaire ne double pas.
    [g] = place(g, bear("Ordinaire", { oracleText: "When this creature enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(before + 3);
    expect(cardSupport(real("Annie Joins Up")).level).toBe("full");
  });

  it("Tragic Arrogance : une créature-artefact peut être choisie à la fois comme artefact et comme créature", () => {
    let g = toMain(newTestGame(2));
    let both: string, other: string, spell: string;
    [g, both] = place(g, bear("Golem", { typeLine: "Artifact Creature — Golem" }), "battlefield", "p1", 0);
    [g, other] = place(g, bear("Autre"), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Tragic Arrogance"), "hand", "p1", 0);
    g = mana(g, "WWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // L'artefact est d'office le Golem ; pour la créature, le choix porte sur le Golem ou l'autre ours : on prend le Golem.
    let w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(w?.cardChoice?.options).toContain(both);
    g = act(g, "p1", { type: "chooseCards", cardId: w!.instanceId, cardIds: [both] });
    g = resolveAll(g);
    expect(g.cards[both]!.zone).toBe("battlefield");
    expect(g.cards[other]!.zone).not.toBe("battlefield");
  });
});
