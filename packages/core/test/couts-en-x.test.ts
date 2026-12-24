import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const rituel = (name: string, oracleText: string, manaCost: string): CardData => fakeCard(name, { typeLine: "Sorcery", oracleText, manaCost, manaValue: 1, colors: ["B"] });
const foret = fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] });
const marqueurs = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
/** Met des cartes de la main au cimetière. */
function auCimetiere(g: GameState, playerId: string, n: number): [GameState, string[]] {
  const ids = g.players[playerId]!.zones.hand.slice(0, n);
  for (const cardId of ids) g = act(g, playerId, { type: "moveCard", cardId, to: "graveyard", force: true });
  return [g, ids];
}

describe("Coûts en X (107.3a, 601.2b, 602.2b)", () => {
  it("Skeletal Scrying : X cartes du cimetière exilées, ni plus ni moins", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = auCimetiere(g, "p1", 3);
    let sort: string;
    [g, sort] = inHand(g, "p1", rituel("Skeletal Scrying", "As an additional cost to cast this spell, exile X cards from your graveyard.\nYou draw X cards and you lose X life.", "{1}{B}"));
    g = mana(g, "p1", "BB");
    refuse(g, "p1", { type: "castSpell", cardId: sort, x: 2, extraCosts: [{ cards: [ids[0]!] }] });
    const main = g.players.p1!.zones.hand.length;
    const pv = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, x: 2, extraCosts: [{ cards: ids.slice(0, 2) }] }));
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile", "graveyard"]);
    expect(g.players.p1!.zones.hand.length).toBe(main - 1 + 2);
    expect(g.players.p1!.life).toBe(pv - 2);
  });

  it("Taigam : {B}, {T}, exiler X cartes du cimetière", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = auCimetiere(g, "p1", 2);
    let taigam: string, ours: string;
    [g, taigam] = put(g, "p1", creature("Taigam", 3, 4, { oracleText: "{B}, {T}, Exile X cards from your graveyard: Target creature gets -X/-X until end of turn." }));
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: taigam, index: 0, exile: ids, targets: [{ kind: "card", id: ours }] }));
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(ids.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
  });

  it("sacrifier X terrains : autant de marqueurs", () => {
    let g = toMain(newTestGame(2));
    let ange: string, a: string, b: string;
    [g, ange] = put(g, "p1", creature("Ange", 2, 2, { oracleText: "Flying\n{T}, Sacrifice X lands: Put X +1/+1 counters on this creature." }));
    [g, a] = put(g, "p1", foret);
    [g, b] = put(g, "p1", foret);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ange, index: 0, sacrifice: a, sacrifices: [b] }));
    expect(marqueurs(g, ange)).toBe(2);
    expect([a, b].map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard"]);
  });

  it("une carte défaussée pour une capacité de mana quitte bien la main (Skirge Familiar)", () => {
    let g = toMain(newTestGame(2));
    let skirge: string;
    [g, skirge] = put(g, "p1", creature("Skirge Familiar", 3, 2, { oracleText: "Flying\nDiscard a card: Add {B}." }));
    const carte = g.players.p1!.zones.hand[0]!;
    refuse(g, "p1", { type: "activateAbility", cardId: skirge, index: 0 });
    g = act(g, "p1", { type: "activateAbility", cardId: skirge, index: 0, discard: [carte] });
    expect(g.cards[carte]!.zone).toBe("graveyard");
    expect(g.players.p1!.manaPool.B).toBe(1);
  });

  it("renvoyer la source en main est un coût : elle part avant la résolution", () => {
    let g = toMain(newTestGame(2));
    let ench: string;
    [g, ench] = put(g, "p1", fakeCard("Attunement", { typeLine: "Enchantment", oracleText: "Return this enchantment to its owner's hand: Draw three cards, then discard four cards." }));
    g = act(g, "p1", { type: "activateAbility", cardId: ench, index: 0 });
    expect(g.cards[ench]!.zone).toBe("hand");
    expect(g.stack).toHaveLength(1);
  });
});

describe("Rétrospective à coût composé (702.34a)", () => {
  it("Dread Return : sacrifier trois créatures, puis le sort est exilé", () => {
    let g = toMain(newTestGame(2));
    let sort: string, mort: string;
    [g, sort] = inHand(g, "p1", rituel("Dread Return", "Return target creature card from your graveyard to the battlefield.\nFlashback—Sacrifice three creatures.", "{2}{B}{B}"));
    [g, mort] = inHand(g, "p1", creature("Géant", 6, 6), 1);
    for (const cardId of [sort, mort]) g = act(g, "p1", { type: "moveCard", cardId, to: "graveyard", force: true });
    const betes: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Bête ${i}`, 1, 1));
      betes.push(id);
    }
    refuse(g, "p1", { type: "castSpell", cardId: sort, graveyardCast: "flashback", targets: [{ kind: "card", id: mort }], extraCosts: [{ cards: betes.slice(0, 2) }] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, graveyardCast: "flashback", targets: [{ kind: "card", id: mort }], extraCosts: [{ cards: betes }] }));
    expect(betes.every((id) => g.cards[id]!.zone === "graveyard")).toBe(true);
    expect(g.cards[mort]!.zone).toBe("battlefield");
    expect(g.cards[sort]!.zone).toBe("exile");
  });

  it("Deep Analysis : {1}{U} et 3 points de vie", () => {
    let g = toMain(newTestGame(2));
    let sort: string;
    [g, sort] = inHand(g, "p1", rituel("Deep Analysis", "Target player draws two cards.\nFlashback—{1}{U}, Pay 3 life.", "{3}{U}"));
    g = mana(act(g, "p1", { type: "moveCard", cardId: sort, to: "graveyard", force: true }), "p1", "UU");
    const pv = g.players.p1!.life;
    const main = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, graveyardCast: "flashback", targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(pv - 3);
    expect(g.players.p1!.zones.hand.length).toBe(main + 2);
  });
});

describe("Conniver N (701.50d) et explorer plusieurs fois (701.44d)", () => {
  const avecConnive = (g: GameState, n: string) => put(g, "p1", creature("Espion", 1, 1, { oracleText: `When this creature enters, it connives X, where X is ${n}.` }));

  it("connive 2 : pioche deux, défausse deux, un marqueur par carte non-terrain", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", creature("Ours", 2, 2));
    let espion: string;
    [g, espion] = avecConnive(g, "the number of creatures you control");
    [g] = inHand(g, "p1", foret, 0);
    const main = g.players.p1!.zones.hand.length;
    const [terrain, autre] = g.players.p1!.zones.hand;
    g = resolveAll(g);
    expect(g.replacementChoice).toMatchObject({ playerId: "p1" });
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: terrain! }));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: autre! }));
    expect(g.replacementChoice).toBeFalsy();
    expect(g.players.p1!.zones.hand.length).toBe(main);
    expect([terrain, autre].map((id) => g.cards[id!]!.zone)).toEqual(["graveyard", "graveyard"]);
    expect(marqueurs(g, espion)).toBe(1);
  });

  it("connive 0 : rien du tout (701.50e)", () => {
    let g = toMain(newTestGame(2));
    let espion: string;
    const main = g.players.p1!.zones.hand.length;
    [g, espion] = avecConnive(g, "the number of artifacts you control");
    g = resolveAll(g);
    expect(g.replacementChoice).toBeFalsy();
    expect(g.players.p1!.zones.hand.length).toBe(main - 1);
    expect(marqueurs(g, espion)).toBe(0);
  });

  it("Hakbal : chaque Ondin explore, l'un après l'autre, dans l'ordre choisi", () => {
    let g = newTestGame(2);
    let hakbal: string, ondin: string, a: string, b: string;
    [g, hakbal] = put(g, "p1", creature("Hakbal", 3, 3, { typeLine: "Creature — Merfolk Scout", oracleText: "At the beginning of combat on your turn, each Merfolk creature you control explores." }));
    [g, ondin] = put(g, "p1", creature("Ondin", 1, 1, { typeLine: "Creature — Merfolk" }));
    [g, a] = inLibrary(g, "p1", creature("Loup", 3, 3), 1);
    g = toMain(g);
    [g, a] = inLibrary(g, "p1", creature("Loup", 3, 3), 0);
    [g, b] = inLibrary(g, "p1", foret, 1);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    // Le choix de la première créature, puis la carte non-terrain (cimetière ou dessus).
    const choix = g.replacementChoice!.options.find((o) => o.label === "Ondin")!;
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: choix.id }));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "graveyard" }));
    expect(marqueurs(g, ondin)).toBe(1);
    expect(marqueurs(g, hakbal)).toBe(0);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("hand");
  });
});

describe("« For each opponent » : une cible par adversaire", () => {
  it("Hapatra : engage et met un marqueur sonné sur chacune", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, b] = put(g, "p3", creature("Loup", 2, 2));
    [g] = put(g, "p1", creature("Hapatra", 2, 2, { oracleText: "When this creature enters, for each opponent, tap up to one target creature that player controls. Put a stun counter on each of those creatures." }));
    const cap = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: cap, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] }));
    for (const id of [a, b]) {
      expect(g.cards[id]!.tapped).toBe(true);
      expect(g.cards[id]!.counters.stun).toBe(1);
    }
  });

  it("Refurbished Familiar : une carte par adversaire à la main vide", () => {
    let g = toMain(newTestGame(3));
    for (const cardId of [...g.players.p2!.zones.hand]) g = act(g, "p2", { type: "moveCard", cardId, to: "graveyard", force: true });
    [g] = put(g, "p1", creature("Familier", 2, 1, { oracleText: "When this creature enters, each opponent discards a card. For each opponent who can't, you draw a card." }));
    const main = g.players.p1!.zones.hand.length;
    g = resolveAll(g);
    const choix = pending(g)!;
    g = resolveAll(act(g, "p3", { type: "chooseCards", cardId: choix, cardIds: [g.players.p3!.zones.hand[0]!] }));
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("Hakbal : renoncer au terrain fait piocher", () => {
    let g = toMain(newTestGame(2));
    [g] = inHand(g, "p1", foret, 1);
    [g] = put(g, "p1", creature("Hakbal", 3, 3, { oracleText: "When this creature enters, you may put a land card from your hand onto the battlefield. If you don't, draw a card." }));
    const main = g.players.p1!.zones.hand.length;
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [] }));
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("Firestorm : X blessures à chacune de X cibles", () => {
    let g = toMain(newTestGame(2));
    let sort: string, ours: string;
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    [g, sort] = inHand(g, "p1", rituel("Firestorm", "As an additional cost to cast this spell, discard X cards.\nFirestorm deals X damage to each of X targets.", "{R}"));
    g = mana(g, "p1", "R");
    const cartes = g.players.p1!.zones.hand.filter((id) => id !== sort).slice(0, 2);
    const pv = g.players.p2!.life;
    refuse(g, "p1", { type: "castSpell", cardId: sort, x: 2, extraCosts: [{ cards: cartes }], targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, x: 2, extraCosts: [{ cards: cartes }], targets: [{ kind: "player", id: "p2" }, { kind: "card", id: ours }] }));
    expect(g.players.p2!.life).toBe(pv - 2);
    expect(g.cards[ours]!.zone).toBe("graveyard");
  });
});
