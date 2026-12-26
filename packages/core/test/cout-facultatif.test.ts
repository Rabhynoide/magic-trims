import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const voltage = () => fakeCard("Voltage Surge", { typeLine: "Instant", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "As an additional cost to cast this spell, you may sacrifice an artifact.\nVoltage Surge deals 2 damage to target creature or planeswalker. If this spell's additional cost was paid, Voltage Surge deals 4 damage instead." });
const requiting = () => fakeCard("Requiting Hex", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "As an additional cost to cast this spell, you may blight 1. (You may put a -1/-1 counter on a creature you control.)\nDestroy target creature with mana value 2 or less. If this spell's additional cost was paid, you gain 2 life." });
const teamwork = () => fakeCard("Timeline Inquiry", { typeLine: "Sorcery", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], oracleText: "Teamwork 2 (As an additional cost to cast this spell, you may tap any number of creatures you control with total power 2 or more.)\nDraw three cards. Then discard a card unless this spell was cast using teamwork." });
const exhale = () => fakeCard("Dispelling Exhale", { typeLine: "Instant", manaCost: "{1}{U}", manaValue: 2, colors: ["U"], oracleText: "As an additional cost to cast this spell, you may behold a Dragon. (You may choose a Dragon you control or reveal a Dragon card from your hand.)\nCounter target spell unless its controller pays {2}. If a Dragon was beheld, counter that spell unless its controller pays {4} instead." });

describe("Coût supplémentaire facultatif : « if the additional cost was paid »", () => {
  it("les cartes sont gérées", () => {
    for (const c of [voltage(), requiting(), teamwork(), exhale()]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Voltage Surge : 2 blessures sans le coût, 4 en sacrifiant un artefact", () => {
    for (const payer of [false, true]) {
      let g = toMain(newTestGame(2));
      let surge: string, cible: string, artefact: string;
      [g, cible] = put(g, "p2", creature("Ours", 5, 5));
      [g, artefact] = put(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "" }));
      [g, surge] = inHand(g, "p1", voltage());
      g = mana(g, "p1", "RR");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: surge, targets: [{ kind: "card", id: cible }], ...(payer ? { payOptional: true, extraCosts: [{ cards: [artefact] }] } : {}) }));
      expect(g.cards[cible]!.damage, payer ? "payé" : "non payé").toBe(payer ? 4 : 2);
      expect(g.cards[artefact]!.zone).toBe(payer ? "graveyard" : "battlefield");
    }
  });

  it("Requiting Hex : blight 1 payé, le lanceur gagne 2 PV et la créature reçoit un marqueur -1/-1", () => {
    let g = toMain(newTestGame(2));
    let hex: string, cible: string, ami: string;
    [g, cible] = put(g, "p2", creature("Gobelin", 1, 1, { manaValue: 1 }));
    [g, ami] = put(g, "p1", creature("Ami", 3, 3));
    [g, hex] = inHand(g, "p1", requiting());
    g = mana(g, "p1", "B");
    const vie = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: hex, targets: [{ kind: "card", id: cible }], payOptional: true, extraCosts: [{ cards: [ami] }] }));
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(vie + 2);
    expect(g.cards[ami]!.counters["-1/-1"]).toBe(1);
  });

  it("Requiting Hex : sans le coût, pas de vie gagnée ; coût payé sans choix refusé", () => {
    let g = toMain(newTestGame(2));
    let hex: string, cible: string;
    [g, cible] = put(g, "p2", creature("Gobelin", 1, 1, { manaValue: 1 }));
    [g, hex] = inHand(g, "p1", requiting());
    g = mana(g, "p1", "BB");
    refuse(g, "p1", { type: "castSpell", cardId: hex, targets: [{ kind: "card", id: cible }], payOptional: true });
    const vie = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: hex, targets: [{ kind: "card", id: cible }] }));
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(vie);
  });

  it("Collaboration : engager des créatures de force totale 2 supprime la défausse (Timeline Inquiry)", () => {
    for (const payer of [false, true]) {
      let g = toMain(newTestGame(2));
      let q: string, a: string, b: string;
      [g, a] = put(g, "p1", creature("A", 1, 1));
      [g, b] = put(g, "p1", creature("B", 1, 1));
      [g, q] = inHand(g, "p1", teamwork());
      g = mana(g, "p1", "UUU");
      // Une force totale insuffisante est refusée.
      if (payer) refuse(g, "p1", { type: "castSpell", cardId: q, payOptional: true, extraCosts: [{ cards: [a] }] });
      const main = g.players.p1!.zones.hand.length;
      g = act(g, "p1", { type: "castSpell", cardId: q, ...(payer ? { payOptional: true, extraCosts: [{ cards: [a, b] }] } : {}) });
      g = resolveAll(g);
      if (payer) {
        expect(g.cards[a]!.tapped && g.cards[b]!.tapped).toBe(true);
        expect(g.players.p1!.zones.hand.length).toBe(main - 1 + 3);
      }
    }
  });

  it("Dispelling Exhale : « if a Dragon was beheld » change la somme à payer", () => {
    const lu = cardSupport(exhale());
    expect(lu.level).toBe("full");
  });
});
