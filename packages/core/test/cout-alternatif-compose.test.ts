import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { noteFait } from "../src/statics-conditions-tour.js";
import { act, put, refuse, resolveAll, setData, toMain } from "./sheoldred-v2-helpers.js";

const ISLAND = () => fakeCard("Island", { typeLine: "Basic Land — Island", manaCost: "", manaValue: 0, oracleText: "({T}: Add {U}.)", colors: [] });
const MOUNTAIN = () => fakeCard("Mountain", { typeLine: "Basic Land — Mountain", manaCost: "", manaValue: 0, oracleText: "({T}: Add {R}.)", colors: [] });
const FOREST = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)", colors: [] });
const GUSH = () => fakeCard("Gush", { typeLine: "Instant", manaCost: "{4}{U}", manaValue: 5, colors: ["U"], oracleText: "You may return two Islands you control to their owner's hand rather than pay this spell's mana cost.\nDraw two cards." });
const SNAG = () => fakeCard("Snag", { typeLine: "Instant", manaCost: "{1}{G}{G}", manaValue: 3, colors: ["G"], oracleText: "You may discard a Forest card rather than pay this spell's mana cost.\nPrevent all damage that would be dealt to you this turn." });
const SUNSCOUR = () => fakeCard("Sunscour", { typeLine: "Sorcery", manaCost: "{3}{W}{W}", manaValue: 5, colors: ["W"], oracleText: "You may exile two white cards from your hand rather than pay this spell's mana cost.\nSunscour deals 3 damage to each creature." });
const WHITE = (n: string) => fakeCard(n, { typeLine: "Sorcery", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "" });
const FIREBLAST = () => fakeCard("Fireblast", { typeLine: "Instant", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], oracleText: "You may sacrifice two Mountains rather than pay this spell's mana cost.\nFireblast deals 4 damage to any target." });
const SHOAL = () => fakeCard("Nourishing Shoal", { typeLine: "Instant — Arcane", manaCost: "{X}{G}{G}", manaValue: 2, colors: ["G"], oracleText: "You may exile a green card with mana value X from your hand rather than pay this spell's mana cost.\nYou gain X life." });
const GREEN = () => fakeCard("Arbre", { typeLine: "Creature — Treefolk", manaCost: "{2}{G}", manaValue: 3, colors: ["G"], power: "2", toughness: "2", oracleText: "" });
const lifeOf = (g: ReturnType<typeof newTestGame>, p: string) => g.players[p]!.life;

describe("Coût alternatif composé (118.9) : Gush, Snag, Sunscour, Fireblast, Shoals", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [GUSH(), SNAG(), SUNSCOUR(), FIREBLAST(), SHOAL()]) expect(cardSupport(c).unknown).toEqual([]);
  });

  it("Gush : renvoie deux Îles dans la main au lieu de payer, pioche deux cartes", () => {
    let g = toMain(newTestGame(2));
    let i1: string, i2: string;
    [g, i1] = put(g, "p1", ISLAND(), 0);
    [g, i2] = put(g, "p1", ISLAND(), 0);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, GUSH());
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [i1] })).toMatch(/Coût alternatif/);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [i1, i2] }));
    expect(g.cards[i1]!.zone).toBe("hand");
    expect(g.cards[i2]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2 + 2);
  });

  it("Snag : défausse un Forêt, refuse une autre carte", () => {
    let g = toMain(newTestGame(2));
    let forest: string, other: string;
    [g, forest] = inHandAt(g, FOREST(), 1);
    [g, other] = inHandAt(g, MOUNTAIN(), 2);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, SNAG());
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [other] })).toMatch(/Coût alternatif/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [forest] }));
    expect(g.cards[forest]!.zone).toBe("graveyard");
  });

  it("Sunscour : exile deux cartes blanches de la main ; une carte non blanche est refusée", () => {
    let g = toMain(newTestGame(2));
    let w1: string, w2: string, bad: string;
    [g, w1] = inHandAt(g, WHITE("Blanche 1"), 1);
    [g, w2] = inHandAt(g, WHITE("Blanche 2"), 2);
    [g, bad] = inHandAt(g, MOUNTAIN(), 3);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, SUNSCOUR());
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [w1, bad] })).toMatch(/Coût alternatif/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [w1, w1] })).toMatch(/Coût alternatif/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [w1, w2] }));
    expect(g.cards[w1]!.zone).toBe("exile");
    expect(g.cards[w2]!.zone).toBe("exile");
  });

  it("Fireblast : sacrifie deux Montagnes, quatre blessures à l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let m1: string, m2: string;
    [g, m1] = put(g, "p1", MOUNTAIN(), 0);
    [g, m2] = put(g, "p1", MOUNTAIN(), 0);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, FIREBLAST());
    const before = lifeOf(g, "p2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, altPay: [m1, m2], targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[m1]!.zone).toBe("graveyard");
    expect(g.cards[m2]!.zone).toBe("graveyard");
    expect(lifeOf(g, "p2")).toBe(before - 4);
  });

  it("Nourishing Shoal : X vaut la valeur de mana de la carte verte exilée", () => {
    let g = toMain(newTestGame(2));
    let green: string;
    [g, green] = inHandAt(g, GREEN(), 1);
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, SHOAL());
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true, evokeExile: green, x: 2 })).toMatch(/valeur de mana/);
    const before = lifeOf(g, "p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, evokeExile: green, x: 3 }));
    expect(g.cards[green]!.zone).toBe("exile");
    expect(lifeOf(g, "p1")).toBe(before + 3);
  });
});

const ARCHIVE = () => fakeCard("Archive Trap", { typeLine: "Instant — Trap", manaCost: "{3}{U}{U}", manaValue: 5, colors: ["U"], oracleText: "If an opponent searched their library this turn, you may pay {0} rather than pay this spell's mana cost.\nTarget opponent mills thirteen cards." });
const LAND_GRANT = () => fakeCard("Land Grant", { typeLine: "Sorcery", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], oracleText: "If you have no land cards in hand, you may reveal your hand rather than pay this spell's mana cost.\nSearch your library for a Forest card, reveal that card, put it into your hand, then shuffle." });

describe("Pièges et conditions du tour sur un coût alternatif", () => {
  it("Archive Trap : seulement après la recherche d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, ARCHIVE());
    expect(cardSupport(ARCHIVE()).unknown).toEqual([]);
    const cast: GameAction = { type: "castSpell", cardId: spell, alternative: true, targets: [{ kind: "player", id: "p2" }] };
    expect(refuse(g, "p1", cast)).toMatch(/condition/i);
    g = structuredClone(g);
    noteFait(g, { k: "cherche", p: "p2" });
    g = resolveAll(act(g, "p1", cast));
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("Land Grant : refusé avec un terrain en main, révèle la main sans terrain", () => {
    let g = toMain(newTestGame(2));
    const spell = g.players.p1!.zones.hand[0]!;
    setData(g, spell, LAND_GRANT());
    expect(cardSupport(LAND_GRANT()).unknown).toEqual([]);
    let land: string;
    [g, land] = inHandAt(g, FOREST(), 1);
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, alternative: true })).toMatch(/condition/i);
    setData(g, land, WHITE("Autre"));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true }));
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });
});

function inHandAt(g: ReturnType<typeof newTestGame>, card: ReturnType<typeof fakeCard>, n: number): [ReturnType<typeof newTestGame>, string] {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[n]!;
  setData(g, id, card);
  return [g, id];
}
