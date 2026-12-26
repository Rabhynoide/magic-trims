import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import { modifyDamage, parseStaticLine } from "../src/statics.js";
import { parseActivatedLine } from "../src/activated.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("Marqueurs spéciaux : lecture", () => {
  it("« enters with N <marqueur> counters » : n'importe quel nom de marqueur", () => {
    expect(parseStaticLine("~ enters with three film counters on it")).toEqual({ kind: "entersWithCounters", counter: "film", count: 3 });
    expect(parseStaticLine("~ enters with X gem counters on it")).toEqual({ kind: "entersWithCounters", counter: "gem", count: "X" });
    expect(parseStaticLine("~ enters tapped with nine stun counters on it")).toEqual({ kind: "entersWithCounters", tapped: true, counter: "stun", count: 9 });
    expect(parseStaticLine("~ enters with four +1/+0 counters on it")).toEqual({ kind: "entersWithCounters", counter: "+1/+0", count: 4 });
  });

  it("« Exile ~ with three time counters on it » (Inspiring Refrain) : le sort s'exile suspendu", () => {
    const r = parseSpellEffects("Draw two cards. Exile Inspiring Refrain with three time counters on it.\nSuspend 3—{2}{U}", "Inspiring Refrain");
    expect(r.unknown).toEqual([]);
    expect(r.exileSelf).toBe(true);
    expect(r.exileSelfCounters).toEqual({ kind: "time", n: 3 });
  });

  it("« Put a flying counter on it » après un bonus (Spontaneous Flight) et « on each of them » (Succumb to the Cold)", () => {
    const a = parseSpellEffects("Target creature gets +2/+2 until end of turn. Put a flying counter on it.", "Spontaneous Flight");
    expect(a.unknown).toEqual([]);
    expect(a.effects.at(-1)).toEqual({ type: "counterTarget", target: 0, kind: "flying", count: 1 });
    const b = parseSpellEffects("Tap one or two target creatures an opponent controls. Put a stun counter on each of them.", "Succumb to the Cold");
    expect(b.unknown).toEqual([]);
    expect(b.effects.filter((e) => e.type === "counterTarget")).toEqual([
      { type: "counterTarget", target: 0, kind: "stun", count: 1 },
      { type: "counterTarget", target: 1, kind: "stun", count: 1 },
    ]);
    const c = parseSpellEffects("Target creature gets +2/+2 until end of turn. Put two oil counters on it.", "Free from Flesh");
    expect(c.effects.at(-1)).toEqual({ type: "counterTarget", target: 0, kind: "oil", count: 2 });
  });

  it("coût « Remove any number of storage counters » (Fountain of Cho) : X = nombre retiré", () => {
    const a = parseActivatedLine("{T}, Remove any number of storage counters from ~: Add {W} for each storage counter removed this way.", false)!;
    expect(a.cost.removeCounter).toEqual({ kind: "storage", count: 0, any: true });
    expect(a.effects.unknown).toEqual([]);
    expect(a.effects.effects).toEqual([{ type: "manaPer", mana: "W", amount: { q: { countersRemoved: true } } }]);
    const b = parseActivatedLine("{T}, Remove any number of charge counters from ~: Add {U}, then add an additional {U} for each charge counter removed this way.", false)!;
    expect(b.effects.unknown).toEqual([]);
    expect(b.effects.effects).toEqual([{ type: "mana", mana: ["U"] }, { type: "manaPer", mana: "U", amount: "X" }]);
    const c = parseActivatedLine("{1}, Remove X storage counters from ~: Add X mana in any combination of {G} and/or {W}.", false)!;
    expect(c.effects.effects).toEqual([{ type: "manaCombo", count: "X", allowed: ["G", "W"] }]);
  });

  it("capacité de mana à coût de marqueur (Vivid Marsh, Hickory Woodlot) : lue, plus ignorée", () => {
    const marsh = parsePermanentAbilities("This land enters tapped with two charge counters on it.\n{T}, Remove a charge counter from this land: Add one mana of any color.", "Vivid Marsh", "Land");
    expect(marsh.unknown).toEqual([]);
    expect(marsh.activated).toHaveLength(1);
    expect(marsh.activated[0]!.cost.removeCounter).toEqual({ kind: "charge", count: 1 });
    const wood = parsePermanentAbilities("{T}, Remove a depletion counter from this land: Add {G}{G}. If there are no depletion counters on this land, sacrifice it.", "Hickory Woodlot", "Land");
    expect(wood.unknown).toEqual([]);
    expect(wood.activated[0]!.effects.effects.at(-1)).toMatchObject({ type: "sacrificeSelf", ifSelfNoCounters: "depletion" });
  });

  it("déclencheur « remove a depletion counter from ~ » (Veldt) et « gets +1/+1 for each oil counter on it » (Necrosquito)", () => {
    const veldt = parsePermanentAbilities("This land doesn't untap during your untap step if it has a depletion counter on it.\nAt the beginning of your upkeep, remove a depletion counter from this land.", "Veldt", "Land");
    expect(veldt.unknown).toEqual([]);
    expect(veldt.triggers[0]!.effects.effects).toEqual([{ type: "counterSelf", kind: "depletion", count: -1 }]);
    expect(cardSupport(fakeCard("Necrosquito", { typeLine: "Creature — Insect", oracleText: "This creature gets +1/+1 for each oil counter on it." })).unknown).toEqual([]);
  });
});

function withCards(cards: { name: string; extra: Parameters<typeof fakeCard>[1] }[]) {
  let g = structuredClone(newTestGame(2, 7));
  const ids = cards.map((c, i) => {
    const id = g.players["p1"]!.zones.hand[i]!;
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = { ...fakeCard(c.name, c.extra), id: cardId };
    return id;
  });
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  return { g, ids };
}

describe("Marqueurs spéciaux : exécution", () => {
  it("un marqueur +2/+2 donne +2/+2 à la créature (122.1b)", () => {
    const s = withCards([{ name: "Ours", extra: { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" } }]);
    let g = act(s.g, "p1", { type: "moveCard", cardId: s.ids[0]!, to: "battlefield", force: true });
    g = structuredClone(g);
    g.cards[s.ids[0]!]!.counters["+2/+2"] = 2;
    g.cards[s.ids[0]!]!.counters["+1/+0"] = 1;
    expect(creatureStats(g, g.cards[s.ids[0]!]!)).toMatchObject({ power: 7, toughness: 6 });
  });

  it("Fountain of Cho : retire X marqueurs de stockage et ajoute X mana", () => {
    const s = withCards([{ name: "Fontaine", extra: { typeLine: "Land", manaCost: "", oracleText: "This land enters tapped with two storage counters on it.\n{T}, Remove any number of storage counters from this land: Add {W} for each storage counter removed this way." } }]);
    let g = act(s.g, "p1", { type: "moveCard", cardId: s.ids[0]!, to: "battlefield", force: true });
    g = structuredClone(g);
    g.cards[s.ids[0]!]!.counters["storage"] = 3;
    g.cards[s.ids[0]!]!.tapped = false;
    g.cards[s.ids[0]!]!.summoningSick = false;
    g = act(g, "p1", { type: "activateAbility", cardId: s.ids[0]!, index: 0, x: 2 });
    for (let i = 0; i < 6 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[s.ids[0]!]!.counters["storage"]).toBe(1);
    expect(g.players["p1"]!.manaPool.W).toBe(2);
  });

  it("Arc Blade : le sort s'exile avec trois marqueurs de temps et est suspendu", () => {
    const text = "Arc Blade deals 2 damage to any target. Exile Arc Blade with three time counters on it.\nSuspend 3—{2}{R}";
    const s = withCards([{ name: "Arc Blade", extra: { typeLine: "Sorcery", manaCost: "{0}", oracleText: text } }]);
    let g = act(s.g, "p1", { type: "castSpell", cardId: s.ids[0]!, targets: [{ kind: "player", id: "p2" }] });
    for (let i = 0; i < 20 && g.cards[s.ids[0]!]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const card = g.cards[s.ids[0]!]!;
    expect(card.zone).toBe("exile");
    expect(card.counters["time"]).toBe(3);
    expect(card.suspended).toBe(true);
  });
});

describe("Marqueurs spéciaux, lot 2 : lecture", () => {
  it("« put its counters on target creature you control » à la mort ou au départ (Star Pupil, Hei Bai)", () => {
    const a = parsePermanentAbilities("When this creature dies, put its counters on target creature you control.", "Star Pupil", "Creature — Human");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects).toEqual([{ type: "counterEventTo", target: 0 }]);
    const b = parsePermanentAbilities("When Hei Bai leaves the battlefield, put its counters on target creature you control.", "Hei Bai, Spirit of Balance", "Creature — Spirit");
    expect(b.unknown).toEqual([]);
    const c = parsePermanentAbilities("Whenever another creature you control dies, if it had counters on it, put its counters on this creature.", "Buzzard-Wasp Colony", "Creature — Insect");
    expect(c.unknown).toEqual([]);
    expect(c.triggers[0]!.ifHadCounters).toBe(true);
    expect(c.triggers[0]!.effects.effects).toEqual([{ type: "counterSelfEvent" }]);
  });

  it("« enters with an indestructible counter on it if you cast it from your hand » (Myojin)", () => {
    expect(parseStaticLine("~ enters with an indestructible counter on it if you cast it from your hand")).toEqual({ kind: "entersWithCounters", counter: "indestructible", count: 1, condition: "castFromHand" });
  });

  it("« enters with your choice of a reach counter or a vigilance counter » (Flycatcher Giraffid) : une option à choisir", () => {
    expect(parseStaticLine("~ enters with your choice of a reach counter or a vigilance counter on it")).toEqual({ kind: "chooseType", what: "option", options: ["reach", "vigilance"], counterOption: true });
    expect(parseStaticLine("~ enters with your choice of a +1/+1, first strike, or vigilance counter on it")).toMatchObject({ options: ["+1/+1", "first strike", "vigilance"] });
  });

  it("Phantom Nantuko : prévient les blessures et retire un marqueur +1/+1", () => {
    expect(parseStaticLine("If damage would be dealt to ~, prevent that damage. Remove a +1/+1 counter from ~")).toEqual({ kind: "preventDamage", toSelf: true, removeCounter: "+1/+1" });
  });
});

describe("Marqueurs spéciaux, lot 2 : exécution", () => {
  it("Phantom Nantuko : une blessure est prévenue et coûte un marqueur", () => {
    const s = withCards([{ name: "Fantôme", extra: { typeLine: "Creature — Spirit", power: "2", toughness: "2", manaCost: "{0}", oracleText: "This creature enters with two +1/+1 counters on it.\nIf damage would be dealt to this creature, prevent that damage. Remove a +1/+1 counter from this creature." } }]);
    let g = act(s.g, "p1", { type: "moveCard", cardId: s.ids[0]!, to: "battlefield", force: true });
    g = structuredClone(g);
    const phantom = g.cards[s.ids[0]!]!;
    phantom.counters["+1/+1"] = 2;
    const dealt = modifyDamage(g, { controllerId: "p2", spell: true, combat: false }, { card: phantom }, 3);
    expect(dealt).toBe(0);
    expect(phantom.counters["+1/+1"]).toBe(1);
  });

  it("Star Pupil : en mourant, ses marqueurs passent sur une autre créature", () => {
    const s = withCards([
      { name: "Élève", extra: { typeLine: "Creature — Human", power: "0", toughness: "1", manaCost: "{0}", oracleText: "When this creature dies, put its counters on target creature you control." } },
      { name: "Ours", extra: { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" } },
    ]);
    let g = act(s.g, "p1", { type: "moveCard", cardId: s.ids[0]!, to: "battlefield", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: s.ids[1]!, to: "battlefield", force: true });
    g = structuredClone(g);
    g.cards[s.ids[0]!]!.counters["+1/+1"] = 2;
    g.cards[s.ids[0]!]!.counters["oil"] = 1;
    g = act(g, "p1", { type: "moveCard", cardId: s.ids[0]!, to: "graveyard", force: true });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability);
    expect(trigger).toBeDefined();
    for (let i = 0; i < 6 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[s.ids[1]!]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[s.ids[1]!]!.counters["oil"]).toBe(1);
  });
});
