import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, resolveAll, toMain } from "./argentum-helpers.js";

const growth = () => fakeCard("Battlegrowth", { typeLine: "Instant", manaCost: "{G}", oracleText: "Put a +1/+1 counter on target creature." });
const bear = () => fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" });

describe("Doublement de jetons et de marqueurs (lot 5 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Hardened Scales", "Corpsejack Menace", "Doubling Season", "Parallel Lives", "Anointed Procession", "Branching Evolution"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Parallel Lives et Doubling Season : quatre fois plus de jetons, seulement pour leur contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Parallel Lives"));
    [g] = put(g, "p1", real("Doubling Season"));
    [g] = put(g, "p2", real("Anointed Procession"));
    let alarm: string;
    [g, alarm] = inHand(g, "p1", real("Raise the Alarm"));
    g = mana(g, "p1", "WW");
    const before = g.players.p1!.zones.battlefield.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: alarm }));
    expect(g.players.p1!.zones.battlefield.length - before).toBe(8);
  });

  it("Hardened Scales : un marqueur +1/+1 de plus, seulement sur ses créatures", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g] = put(g, "p1", real("Hardened Scales"));
    [g, mine] = put(g, "p1", bear());
    [g, theirs] = put(g, "p2", bear());
    [g, spell] = inHand(g, "p1", growth());
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }] }));
    expect(g.cards[mine]!.counters["+1/+1"]).toBe(2);
    [g, spell] = inHand(g, "p1", growth());
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }] }));
    expect(g.cards[theirs]!.counters["+1/+1"]).toBe(1);
  });

  it("Hardened Scales et Corpsejack Menace : le contrôleur choisit l'ordre (616.1)", () => {
    let g = toMain(newTestGame(2));
    let mine: string, spell: string;
    [g] = put(g, "p1", real("Hardened Scales"));
    [g] = put(g, "p1", real("Corpsejack Menace"));
    [g, mine] = put(g, "p1", bear());
    [g, spell] = inHand(g, "p1", growth());
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const choice = g.replacementChoice!;
    expect(choice.playerId).toBe("p1");
    // Doubler d'abord : (1 × 2) + 1 = 3 ; ajouter d'abord : (1 + 1) × 2 = 4.
    const scales = choice.options.find((o) => o.id.startsWith("counterModify") && /un marqueur de plus/.test(o.label))!;
    expect(choice.recommended).toBe(scales.id);
    const double = choice.options.find((o) => o !== scales)!;
    g = act(g, "p1", { type: "chooseReplacement", optionId: double.id });
    expect(g.cards[mine]!.counters["+1/+1"]).toBe(3);
  });
});
