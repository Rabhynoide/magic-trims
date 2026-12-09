import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { copySpellOnStack } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { kickerInfo } from "../src/statics.js";
import { abilitiesOfCard } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

// 702.33b / 702.33f : « Kicker [A] and/or [B] » : deux kickers distincts, chacun payé au plus une fois ; « if it was kicked with its [A] kicker ».

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return keepTriggerOrder(g);
}
/** Les capacités déclenchées qui attendent une cible visent p2. */
function targetP2(g: GameState): GameState {
  for (const id of [...g.stack]) if (g.cards[id]!.ability?.needsTargets) g = act(g, g.cards[id]!.controllerId, { type: "chooseTargets", cardId: id, targets: [{ kind: "player", id: "p2" }] });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const pool = (g: GameState, p = "p1") => Object.values(g.players[p]!.manaPool).reduce((a, b) => a + b, 0);

const sunscape = fakeCard("Sunscape Battlemage", {
  typeLine: "Creature — Human Wizard",
  manaCost: "{2}{W}",
  manaValue: 3,
  colors: ["W"],
  power: "2",
  toughness: "2",
  oracleText:
    "Kicker {1}{G} and/or {2}{U} (You may pay an additional {1}{G} and/or {2}{U} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {1}{G} kicker, destroy target creature with flying.\nWhen this creature enters, if it was kicked with its {2}{U} kicker, draw two cards.",
});
const anavolver = fakeCard("Anavolver", {
  typeLine: "Creature — Volver",
  manaCost: "{3}{G}",
  manaValue: 4,
  colors: ["G"],
  power: "3",
  toughness: "3",
  oracleText:
    'Kicker {1}{U} and/or {B} (You may pay an additional {1}{U} and/or {B} as you cast this spell.)\nIf this creature was kicked with its {1}{U} kicker, it enters with two +1/+1 counters on it and with flying.\nIf this creature was kicked with its {B} kicker, it enters with a +1/+1 counter on it and with "Pay 3 life: Regenerate this creature."',
});
const archangel = fakeCard("Archangel of Wrath", {
  typeLine: "Creature — Angel",
  manaCost: "{2}{W}{W}",
  manaValue: 4,
  colors: ["W"],
  power: "3",
  toughness: "4",
  oracleText:
    "Kicker {B} and/or {R} (You may pay an additional {B} and/or {R} as you cast this spell.)\nFlying, lifelink\nWhen this creature enters, if it was kicked, it deals 2 damage to any target.\nWhen this creature enters, if it was kicked twice, it deals 2 damage to any target.",
});
const illuminate = fakeCard("Illuminate", {
  typeLine: "Sorcery",
  manaCost: "{X}{R}",
  manaValue: 1,
  colors: ["R"],
  oracleText:
    "Kicker {2}{R} and/or {3}{U} (You may pay an additional {2}{R} and/or {3}{U} as you cast this spell.)\nIlluminate deals X damage to target creature. If this spell was kicked with its {2}{R} kicker, it deals X damage to that creature's controller. If this spell was kicked with its {3}{U} kicker, you draw X cards.",
});
const mindsinger = fakeCard("Mindsinger Test", {
  typeLine: "Creature — Merfolk Wizard",
  manaCost: "{4}{U}{U}",
  manaValue: 6,
  colors: ["U"],
  power: "2",
  toughness: "2",
  oracleText: "Kicker {1}{R} and/or {1}{G}\nThis creature enters with two +1/+1 counters on it for each time it was kicked.",
});
const verdeloth = fakeCard("Verdeloth the Ancient", {
  typeLine: "Legendary Creature — Treefolk",
  manaCost: "{4}{G}{G}",
  manaValue: 6,
  colors: ["G"],
  power: "4",
  toughness: "7",
  oracleText: "Kicker {X} (You may pay an additional {X} as you cast this spell.)\nWhen Verdeloth enters, if it was kicked, create X 1/1 green Saproling creature tokens.",
});
const wastescape = fakeCard("Wastescape Battlemage", {
  typeLine: "Creature — Eldrazi Wizard",
  manaCost: "{2}{C}",
  manaValue: 3,
  power: "2",
  toughness: "3",
  oracleText:
    "Kicker {G} and/or {1}{U}\nWhen you cast this spell, if it was kicked with its {G} kicker, exile target artifact or enchantment an opponent controls.\nWhen you cast this spell, if it was kicked with its {1}{U} kicker, return target creature an opponent controls to its owner's hand.",
});
const bird = fakeCard("Their Bird", { typeLine: "Creature — Bird", power: "1", toughness: "1", keywords: ["Flying"], oracleText: "Flying" });
const bear = fakeCard("Their Bear", { typeLine: "Creature — Bear", power: "5", toughness: "5" });

describe("702.33b : plusieurs kickers distincts", () => {
  it("les cartes de test sont gérées et les deux coûts sont lus", () => {
    for (const c of [sunscape, anavolver, archangel, illuminate, mindsinger]) expect(cardSupport(c).unknown).toEqual([]);
    expect(kickerInfo(sunscape)).toEqual({ options: ["{1}{G}", "{2}{U}"] });
  });

  it("un seul kicker payé : seul le déclencheur lié à ce coût se déclenche (702.33f), et seul ce coût est payé", () => {
    let g = toMain(newTestGame(2));
    let card: string;
    const hand = g.players.p1!.zones.hand.length;
    [g, card] = inHand(g, "p1", sunscape, 0);
    g = mana(g, "p1", "WCCCCU");
    g = act(g, "p1", { type: "castSpell", cardId: card, kickers: [1] });
    expect(pool(g)).toBe(0);
    expect(g.cards[card]!.kickedWith).toEqual(["{2}{U}"]);
    g = resolveAll(g);
    expect(g.cards[card]!.zone).toBe("battlefield");
    // Sorti de la main (−1), puis deux cartes piochées.
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("les deux kickers : les deux déclencheurs ; le kicker {1}{G} demande sa cible", () => {
    let g = toMain(newTestGame(2));
    let card: string, flyer: string;
    [g, flyer] = put(g, "p2", bird);
    const hand = g.players.p1!.zones.hand.length;
    [g, card] = inHand(g, "p1", sunscape, 0);
    g = mana(g, "p1", "WCCCGCCU");
    g = act(g, "p1", { type: "castSpell", cardId: card, kickers: [0, 1] });
    expect(pool(g)).toBe(0);
    expect(g.log.some((l) => /kicker \{1\}\{G\} et \{2\}\{U\}/.test(l.message))).toBe(true);
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    g = keepTriggerOrder(g);
    for (const id of [...g.stack]) {
      if (g.cards[id]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: id, targets: [{ kind: "card", id: flyer }] });
    }
    g = resolveAll(g);
    expect(g.cards[flyer]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("chaque kicker ne se paie qu'une fois, et il faut dire lequel", () => {
    let g = toMain(newTestGame(2));
    let card: string;
    [g, card] = inHand(g, "p1", sunscape, 0);
    g = mana(g, "p1", "WCCGCCGU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: card, kickers: [0, 0] })).toMatch(/une seule fois/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: card, kicked: true })).toMatch(/Choisis/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: card, kickers: [2] })).toMatch(/inconnu/);
  });

  it("Volver : marqueurs et capacités selon le kicker payé", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = inHand(g, "p1", anavolver, 0);
    g = mana(g, "p1", "GCCCUC");
    g = act(g, "p1", { type: "castSpell", cardId: a, kickers: [0] });
    g = resolveAll(g);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(2);
    expect((g.continuousEffects ?? []).some((e) => e.affected.includes(a) && e.mod.kind === "keywords" && e.mod.keywords.includes("flying"))).toBe(true);
    expect(abilitiesOfCard(g, g.cards[a]!).activated).toHaveLength(0);
    [g, b] = inHand(g, "p1", { ...anavolver, name: "Anavolver B" }, 0);
    g = mana(g, "p1", "GCCCB");
    g = act(g, "p1", { type: "castSpell", cardId: b, kickers: [1] });
    g = resolveAll(g);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
    expect((g.continuousEffects ?? []).some((e) => e.affected.includes(b) && e.mod.kind === "keywords")).toBe(false);
    // « Pay 3 life: Regenerate this creature. » : capacité activée qu'il a en arrivant.
    expect(abilitiesOfCard(g, g.cards[b]!).activated).toHaveLength(1);
  });

  it("« for each time it was kicked » compte chaque kicker payé (deux marqueurs par paiement)", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = inHand(g, "p1", mindsinger, 0);
    g = mana(g, "p1", "UUCCCCRCGC");
    g = act(g, "p1", { type: "castSpell", cardId: c, kickers: [0, 1] });
    g = resolveAll(g);
    expect(g.cards[c]!.counters["+1/+1"]).toBe(4);
  });

  it("« if it was kicked twice » : seulement avec les deux kickers", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = inHand(g, "p1", archangel, 0);
    g = mana(g, "p1", "WWCCB");
    g = act(g, "p1", { type: "castSpell", cardId: c, kickers: [0] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    g = keepTriggerOrder(g);
    expect(g.stack.filter((id) => g.cards[id]!.ability)).toHaveLength(1);
    let d: string;
    g = targetP2(g);
    g = resolveAll(g);
    [g, d] = inHand(g, "p1", { ...archangel, name: "Archangel B" }, 0);
    g = mana(g, "p1", "WWCCBR");
    g = act(g, "p1", { type: "castSpell", cardId: d, kickers: [0, 1] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    g = keepTriggerOrder(g);
    expect(g.stack.filter((id) => g.cards[id]!.ability)).toHaveLength(2);
  });

  it("sort : « If this spell was kicked with its {2}{R} kicker » (Illuminate), sans l'autre partie", () => {
    let g = toMain(newTestGame(2));
    let spell: string, target: string;
    [g, target] = put(g, "p2", bear);
    const hand = g.players.p1!.zones.hand.length;
    [g, spell] = inHand(g, "p1", illuminate, 0);
    g = mana(g, "p1", "RCCCCR");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, kickers: [0], targets: [{ kind: "card", id: target }] });
    g = resolveAll(g);
    expect(g.cards[target]!.damage).toBe(2);
    expect(g.players.p2!.life).toBe(life - 2);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
  });

  it("707.10 : une copie du sort reprend les kickers payés", () => {
    let g = toMain(newTestGame(2));
    let spell: string, target: string;
    [g, target] = put(g, "p2", bear);
    [g, spell] = inHand(g, "p1", illuminate, 0);
    g = mana(g, "p1", "RCCCCCUR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 1, kickers: [1], targets: [{ kind: "card", id: target }] });
    g = structuredClone(g);
    const copy = copySpellOnStack(g, g.cards[spell]!, "p1");
    expect(copy.kicked).toBe(true);
    expect(copy.kickedWith).toEqual(["{3}{U}"]);
  });

  it("kicker {X} : la capacité d'arrivée reprend le X payé pour le sort (107.3m)", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = inHand(g, "p1", verdeloth, 0);
    g = mana(g, "p1", "GGCCCCCC");
    const before = g.players.p1!.zones.battlefield.length;
    g = act(g, "p1", { type: "castSpell", cardId: c, kicked: true, x: 2 });
    expect(pool(g)).toBe(0);
    g = resolveAll(g);
    expect(g.cards[c]!.xValue).toBeUndefined();
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 3);
  });

  it("« When you cast this spell, if it was kicked with its {1}{U} kicker » : seul ce déclencheur de lancement", () => {
    let g = toMain(newTestGame(2));
    let c: string, b: string;
    [g, b] = put(g, "p2", bear);
    [g, c] = inHand(g, "p1", wastescape, 0);
    g = mana(g, "p1", "CCCCU");
    g = act(g, "p1", { type: "castSpell", cardId: c, kickers: [1] });
    g = keepTriggerOrder(g);
    const triggers = g.stack.filter((id) => g.cards[id]!.ability);
    expect(triggers).toHaveLength(1);
    // Une seule cible possible : elle est prise d'office.
    if (g.cards[triggers[0]!]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: triggers[0]!, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.cards[c]!.zone).toBe("battlefield");
  });
});
