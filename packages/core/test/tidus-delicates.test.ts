import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { proliferateCount } from "../src/statics.js";
import type { CardData } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./tidus-delicates-oracle.json" with { type: "json" };

// Deck Tidus, Yuna's Guardian : les cartes délicates (Oracle exact du bulk Scryfall du 11/12).

type Oracle = { name: string; typeLine: string; oracleText: string; manaCost: string; power?: string | null; toughness?: string | null };
function real(name: string): CardData {
  const c = (deck as Oracle[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}) });
}

const proliferate = () => fakeCard("Prolifération", { typeLine: "Sorcery", oracleText: "Proliferate.", manaCost: "{U}", manaValue: 1, colors: ["U"] });
const shock = () => fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
const forest = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });

describe("Deck Tidus : cartes délicates", () => {
  it("les cartes sont gérées", () => {
    for (const c of deck as Oracle[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Tekuthal, Inquiry Dominus", () => {
  it("« If you would proliferate, proliferate twice instead » : deux choix de prolifération, deux marqueurs de plus", () => {
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g] = put(g, "p1", real("Tekuthal, Inquiry Dominus"));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g.cards[bear]!.counters["+1/+1"] = 1;
    expect(proliferateCount(g, "p1", 1)).toBe(2);
    // Le remplacement ne vaut que pour son contrôleur.
    expect(proliferateCount(g, "p2", 1)).toBe(1);
    [g, spell] = inHand(g, "p1", proliferate(), 2);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    for (let round = 1; round <= 2; round++) {
      g = resolveAll(g);
      const choice = pending(g)!;
      expect(g.cards[choice]!.cardChoice!.label).toMatch(new RegExp(`Prolifération ${round} sur 2`));
      g = act(g, "p1", { type: "chooseCards", cardId: choice, cardIds: [bear] });
    }
    g = resolveAll(g);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(3);
  });

  it("deux Tekuthal : quatre proliférations (614.5, chacun s'applique une fois)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Tekuthal, Inquiry Dominus"));
    [g] = put(g, "p1", real("Tekuthal, Inquiry Dominus"), 1);
    expect(proliferateCount(g, "p1", 1)).toBe(4);
    expect(proliferateCount(g, "p1", 3)).toBe(12);
  });

  it("coût « Remove three counters from among other artifacts, creatures, and planeswalkers you control »", () => {
    let g = toMain(newTestGame(2));
    let tek: string, bear: string, rock: string, land: string;
    [g, tek] = put(g, "p1", real("Tekuthal, Inquiry Dominus"));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, rock] = put(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", oracleText: "" }), 2);
    [g, land] = put(g, "p1", forest(), 3);
    g.cards[bear]!.counters["+1/+1"] = 2;
    g.cards[rock]!.counters.charge = 1;
    g.cards[land]!.counters.charge = 5;
    g.cards[tek]!.counters["+1/+1"] = 3;
    g = mana(g, "p1", "UUC");
    const index = 0;
    // Pas assez de marqueurs sur les autres artefacts, créatures et planeswalkers (le terrain et Tekuthal ne comptent pas).
    g.cards[bear]!.counters["+1/+1"] = 1;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tek, index })).toMatch(/Pas assez de marqueurs/);
    g.cards[bear]!.counters["+1/+1"] = 2;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tek, index })).toMatch(/^Choisis 3 marqueurs/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tek, index, counters: [{ id: bear, kind: "+1/+1" }, { id: rock, kind: "charge" }, { id: tek, kind: "+1/+1" }] })).toMatch(/autres que la source/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tek, index, counters: [{ id: bear, kind: "+1/+1" }, { id: rock, kind: "charge" }, { id: land, kind: "charge" }] })).toMatch(/Il faut retirer/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: tek, index, counters: [{ id: rock, kind: "charge" }, { id: rock, kind: "charge" }, { id: bear, kind: "+1/+1" }] })).toMatch(/pas assez de marqueurs/);
    g = act(g, "p1", { type: "activateAbility", cardId: tek, index, counters: [{ id: bear, kind: "+1/+1" }, { id: bear, kind: "+1/+1" }, { id: rock, kind: "charge" }] });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "0" }); // {U/P} payé en mana (107.4f)
    expect(g.cards[bear]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(g.cards[rock]!.counters.charge ?? 0).toBe(0);
    expect(g.cards[land]!.counters.charge).toBe(5);
    g = resolveAll(g);
    expect(g.cards[tek]!.counters.indestructible).toBe(1);
    expect(g.cards[tek]!.counters["+1/+1"]).toBe(3);
  });
});

describe("Gatta and Luzzu (615.5)", () => {
  it("les blessures infligées à la créature choisie ce tour sont prévenues et deviennent des marqueurs +1/+1", () => {
    let g = toMain(newTestGame(2));
    let bear: string, gatta: string, bolt: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, gatta] = inHand(g, "p1", real("Gatta and Luzzu"), 1);
    g = mana(g, "p1", "WCC");
    g = act(g, "p1", { type: "castSpell", cardId: gatta, targets: [] });
    g = resolveAll(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    [g, bolt] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(2);
  });
});

describe("Incubation Druid (605.3b)", () => {
  it("un mana d'un type que produirait un terrain, trois s'il a un marqueur +1/+1", () => {
    let g = toMain(newTestGame(2));
    let druid: string;
    [g] = put(g, "p1", forest());
    [g, druid] = put(g, "p1", real("Incubation Druid"), 1);
    g = act(g, "p1", { type: "tapForMana", cardId: druid, choice: 0 });
    expect(g.players.p1!.manaPool.G).toBe(1);
    g.cards[druid]!.tapped = false;
    g.cards[druid]!.counters["+1/+1"] = 1;
    g = act(g, "p1", { type: "tapForMana", cardId: druid, choice: 0 });
    expect(g.players.p1!.manaPool.G).toBe(4);
  });
});

describe("Tidus, Yuna's Guardian (issue #882)", () => {
  const tidus = () => fakeCard("Tidus, Yuna's Guardian", {
    typeLine: "Legendary Creature — Human Warrior",
    oracleText: "At the beginning of combat on your turn, you may move a counter from target creature you control onto a second target creature you control.\nCheer — Whenever one or more creatures you control with counters on them deal combat damage to a player, you may draw a card and proliferate. Do this only once each turn.",
    manaCost: "{G}{W}{U}",
    power: "3",
    toughness: "3",
  });

  it("« draw a card and proliferate » : la pioche et la prolifération ont lieu après le choix (« Do this only once each turn »)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, source: string;
    [g, source] = put(g, "p1", tidus());
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g.cards[bear]!.counters["+1/+1"] = 1;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    // Capacité de début de combat : rien à déplacer depuis Tidus, on la décline.
    g = act(g, "p1", { type: "chooseTargets", cardId: g.stack.at(-1)!, targets: [{ kind: "card", id: source }, { kind: "card", id: bear }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: false });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    const ability = g.stack.at(-1)!;
    g = act(g, "p1", { type: "decideOptional", cardId: ability, accept: true });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [bear] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(2);
  });
});
