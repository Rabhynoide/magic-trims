import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

// 608.2c : « that player » reprend le joueur ciblé plus tôt dans le sort ou la capacité, pas le joueur d'un événement
// (il n'y en a pas pour un sort). Avant : la perte de vie de Diplomacy of the Wastes / Scroll of Griselbrand ne touchait
// personne, Search Warrant comptait la main du lanceur. Texte Oracle exact.

const WARRANT = fakeCard("Search Warrant", { typeLine: "Sorcery", manaCost: "{W}{U}", manaValue: 2, colors: ["W", "U"], oracleText: "Target player reveals their hand. You gain life equal to the number of cards in that player's hand." });
const DIPLOMACY = fakeCard("Diplomacy of the Wastes", { typeLine: "Sorcery", manaCost: "{2}{B}", manaValue: 3, colors: ["B"], oracleText: "Target opponent reveals their hand. You choose a nonland card from it. That player discards that card. If you control a Warrior, that player loses 2 life." });
const SCROLL = fakeCard("Scroll of Griselbrand", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, oracleText: "{1}, Sacrifice this artifact: Target opponent discards a card. If you control a Demon, that player loses 3 life. Activate only as a sorcery." });
const DEMON = fakeCard("Test Demon", { typeLine: "Creature — Demon", manaCost: "{B}", manaValue: 1, colors: ["B"], power: "1", toughness: "1", oracleText: "" });

/** Répond au choix en attente avec les premières cartes proposées. */
function answer(g: GameState): GameState {
  const id = pending(g)!;
  const choice = g.cards[id]!.cardChoice!;
  return act(g, choice.playerId ?? g.cards[id]!.controllerId, { type: "chooseCards", cardId: id, cardIds: choice.options.slice(0, Math.max(1, choice.min)) });
}

describe("« that player » après un joueur ciblé : lecture", () => {
  it("relie « that player » à la cible joueur, jamais au joueur de l'événement", () => {
    expect(parseSpellEffects(DIPLOMACY.oracleText, DIPLOMACY.name).effects.at(-1)).toMatchObject({ type: "life", who: { target: 0 }, amount: -2 });
    expect(parseSpellEffects(WARRANT.oracleText, WARRANT.name).effects.at(-1)).toMatchObject({ type: "life", who: "you", amount: { q: { handOf: 0 } } });
    // Un déclencheur sans joueur ciblé garde le joueur de l'événement.
    expect(parseSpellEffects("That player loses 2 life.", "~").effects[0]).toMatchObject({ who: "event" });
  });

  it("les cartes restent « full »", () => {
    for (const c of [WARRANT, DIPLOMACY, SCROLL]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("« that player » après un joueur ciblé : en partie", () => {
  it("Search Warrant : on gagne autant de PV que de cartes dans la main du joueur ciblé", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", WARRANT);
    // La main du joueur ciblé (3 cartes) diffère de celle du lanceur.
    for (const id of g.players.p3!.zones.hand.slice(3)) g = act(g, "p3", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "WU");
    const life = g.players.p1!.life;
    const hand = g.players.p3!.zones.hand.length;
    expect(hand).toBe(3);
    expect(g.players.p1!.zones.hand.length - 1).not.toBe(3);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p3" }] }));
    expect(g.players.p1!.life).toBe(life + hand);
  });

  it("Scroll of Griselbrand : l'adversaire ciblé défausse puis perd 3 PV si on contrôle un Démon", () => {
    let g = toMain(newTestGame(3));
    let scroll: string;
    [g, scroll] = put(g, "p1", SCROLL);
    [g] = put(g, "p1", DEMON, 1);
    g = mana(g, "p1", "C");
    const lives = { p1: g.players.p1!.life, p2: g.players.p2!.life, p3: g.players.p3!.life };
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: scroll, index: 0, targets: [{ kind: "player", id: "p3" }] }));
    if (pending(g)) g = resolveAll(answer(g));
    expect(g.players.p3!.life).toBe(lives.p3 - 3);
    expect(g.players.p2!.life).toBe(lives.p2);
    expect(g.players.p1!.life).toBe(lives.p1);
  });
});
