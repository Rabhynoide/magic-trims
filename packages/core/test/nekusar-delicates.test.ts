import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./nekusar-delicates-oracle.json" with { type: "json" };

// Deck Nekusar, the Mindrazer (groupe « délicates ») : texte Oracle exact (`nekusar-delicates-oracle.json`, bulk Scryfall du 11/12).

type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string; faces?: CardData["faces"] };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText,
    manaCost: c.manaCost ?? "",
    ...(c.power !== undefined ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.faces ? { faces: c.faces.map((f, i) => ({ ...f, manaCost: i === 0 ? (c.manaCost ?? "") : "" })) } : {}),
    ...extra,
  });
}
const NAMES = ["Kess, Dissident Mage", "Library of Leng", "Ojer Axonil, Deepest Might // Temple of Power"];
const sorcery = (name: string, text: string, colors = ["U"]) => fakeCard(name, { typeLine: "Sorcery", oracleText: text, manaCost: "{1}", manaValue: 1, colors });
const instant = (name: string, text: string, colors = ["R"]) => fakeCard(name, { typeLine: "Instant", oracleText: text, manaCost: "{R}", manaValue: 1, colors });

/** Met une carte de la main (rang `n`) au cimetière avec les données voulues. */
function inGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  return [act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
}

describe("Nekusar, cartes délicates", () => {
  it("les trois cartes sont gérées", () => {
    for (const name of NAMES) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Kess : un éphémère ou rituel du cimetière, une fois pendant chacun de ses tours, exilé au lieu de retourner au cimetière", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Kess, Dissident Mage", { colors: ["U", "B", "R"] }));
    let a: string, b: string, bear: string;
    [g, a] = inGraveyard(g, "p1", sorcery("Réflexion", "Draw a card."));
    [g, b] = inGraveyard(g, "p1", sorcery("Autre réflexion", "Draw a card."));
    [g, bear] = inGraveyard(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", manaValue: 1, power: "2", toughness: "2" }));
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: bear })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: a }));
    expect(g.cards[a]!.zone).toBe("exile");
    // Une seule fois par tour.
    expect(refuse(g, "p1", { type: "castSpell", cardId: b })).toBeTruthy();
    // Pas pendant le tour d'un adversaire.
    g = endTurn(g, "p1");
    g = toMain(g);
    g = mana(g, "p1", "C");
    expect(refuse(g, "p1", { type: "castSpell", cardId: b })).toBeTruthy();
    // De nouveau à son tour suivant.
    g = endTurn(g, "p2");
    g = toMain(g);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: b }));
    expect(g.cards[b]!.zone).toBe("exile");
  });

  it("Library of Leng : une défausse causée par un effet peut aller sur le dessus de la bibliothèque ; une défausse payée en coût va au cimetière", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Library of Leng"));
    let spell: string, victim: string;
    [g, spell] = inHand(g, "p1", sorcery("Défausse", "Target player discards a card.", ["B"]));
    [g, victim] = inHand(g, "p1", fakeCard("Défaussée", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{1}" }), 1);
    // On ne garde en main que la carte à défausser (choix forcé).
    const keep = new Set([spell, victim]);
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.hand.filter((x) => !keep.has(x))) g = act(g, "p1", { type: "moveCard", cardId: id, to: "library", force: true });
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["graveyard", "library"]);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "library" }));
    const top = g.players.p1!.zones.library[0]!;
    expect(g.cardData[g.cards[top]!.cardId]!.name).toBe("Défaussée");
    expect(g.players.p1!.zones.graveyard.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Défaussée")).toBe(false);

    // Défausse en coût (« Discard a card: … ») : pas d'effet, pas de question.
    let h = toMain(newTestGame(2));
    [h] = put(h, "p1", real("Library of Leng"));
    let rummager: string;
    [h, rummager] = put(h, "p1", fakeCard("Fouilleur", { typeLine: "Artifact", oracleText: "Discard a card: Draw a card." }));
    const hand = h.players.p1!.zones.hand[0]!;
    h = act(h, "p1", { type: "activateAbility", cardId: rummager, index: 0, discard: [hand] });
    expect(h.replacementChoice).toBeFalsy();
    expect(h.cards[hand]!.zone).toBe("graveyard");
  });

  it("Ojer Axonil : une source rouge qui inflige moins que sa force à un adversaire inflige autant que sa force ; pas aux créatures ni pour une source non rouge", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Ojer Axonil, Deepest Might", { colors: ["R"] }));
    let shock: string, blue: string, bolt: string;
    [g, shock] = inHand(g, "p1", instant("Choc", "This spell deals 2 damage to any target."));
    [g, blue] = inHand(g, "p1", instant("Éclair bleu", "This spell deals 2 damage to any target.", ["U"]), 1);
    [g, bolt] = inHand(g, "p1", instant("Grosse foudre", "This spell deals 5 damage to any target."), 2);
    const life = g.players.p2!.life;
    g = mana(g, "p1", "RRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(life - 4);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: blue, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(life - 6);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(life - 11);

    let h = toMain(newTestGame(2));
    [h] = put(h, "p1", real("Ojer Axonil, Deepest Might", { colors: ["R"] }));
    let bear: string;
    [h, bear] = put(h, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "5" }));
    [h, shock] = inHand(h, "p1", instant("Choc", "This spell deals 2 damage to any target."));
    h = mana(h, "p1", "R");
    h = resolveAll(act(h, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "card", id: bear }] }));
    expect(h.cards[bear]!.damage).toBe(2);
  });

  it("Temple of Power : se transforme seulement si des sources rouges ont infligé 4 blessures hors combat ce tour, et en rituel", () => {
    let g = toMain(newTestGame(2));
    let temple: string, shock: string, shock2: string;
    [g, temple] = put(g, "p1", real("Ojer Axonil, Deepest Might", { colors: ["R"] }));
    g = structuredClone(g);
    g.cards[temple]!.faceIndex = 1;
    [g, shock] = inHand(g, "p1", instant("Choc", "This spell deals 2 damage to any target."));
    [g, shock2] = inHand(g, "p1", instant("Choc bis", "This spell deals 2 damage to any target."), 1);
    const index = abilityIndex(g, temple, "Transform");
    g = mana(g, "p1", "RRCCR");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: temple, index })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p1!.noncombatDamageByColor?.byColor.R).toBe(2);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: temple, index })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock2, targets: [{ kind: "player", id: "p2" }] }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: temple, index }));
    expect(g.cards[temple]!.faceIndex).toBe(0);
  });
});
