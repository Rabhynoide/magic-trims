import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o });
}

const effectsOf = (text: string) => parseSpellEffects(text, "Carte test");

// Normalisation du sujet joueur : un sujet (you / target player / each opponent / each player / that player…)
// × un verbe (piocher, gagner / perdre des PV, défausser, meuler, créer un jeton nommé) = un seul effet typé.
describe("Sujet joueur normalisé (effects-subject.ts)", () => {
  // Phrases qui existaient déjà : le résultat ne doit pas changer.
  it.each([
    ["Draw four cards.", { type: "draw", who: "you", count: 4 }],
    ["Each player draws four cards.", { type: "draw", who: "all", count: 4 }],
    ["Each player draws 4 cards.", { type: "draw", who: "all", count: 4 }],
    ["Each opponent draws two cards.", { type: "draw", who: "opponents", count: 2 }],
    ["You gain 3 life.", { type: "life", who: "you", amount: 3 }],
    ["Each opponent loses 2 life.", { type: "life", who: "opponents", amount: -2 }],
    ["Each player loses 2 life.", { type: "life", who: "all", amount: -2 }],
    ["Each player discards a card.", { type: "discardPlayers", who: "all", count: 1 }],
    ["Each opponent discards a card.", { type: "discardPlayers", who: "opponents", count: 1 }],
    ["Each opponent mills three cards.", { type: "mill", who: "opponents", count: 3 }],
  ])("« %s » est lue comme avant", (text, effect) => {
    const r = effectsOf(text);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([effect]);
  });

  // Combinaisons qui manquaient.
  it.each([
    ["Each player gains 3 life.", { type: "life", who: "all", amount: 3 }],
    ["Each opponent gains 3 life.", { type: "life", who: "opponents", amount: 3 }],
    ["Each player mills three cards.", { type: "mill", who: "all", count: 3 }],
    ["Each player mills X cards.", { type: "mill", who: "all", count: "X" }],
    ["Defending player mills ten cards.", { type: "mill", who: "defending", count: 10 }],
    ["That player mills two cards.", { type: "mill", who: "event", count: 2 }],
    ["Each player creates a Treasure token.", { type: "namedToken", name: "Treasure", count: 1, tapped: false, who: "all" }],
    ["Each opponent creates two tapped Food tokens.", { type: "namedToken", name: "Food", count: 2, tapped: true, who: "opponents" }],
    ["Each player loses X life.", { type: "life", who: "all", amount: "-X" }],
    ["Each opponent discards two cards at random.", { type: "discardPlayers", who: "opponents", count: 2, random: true }],
  ])("« %s » est maintenant lue", (text, effect) => {
    const r = effectsOf(text);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([effect]);
  });

  it("« target opponent draws » crée une cible adversaire", () => {
    const r = effectsOf("Target opponent draws two cards.");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toEqual([{ label: "adversaire", player: true, opponent: true }]);
    expect(r.effects).toEqual([{ type: "draw", who: { target: 0 }, count: 2 }]);
  });

  it("« its controller » reprend la dernière cible, et reste non reconnue sans cible", () => {
    expect(effectsOf("Its controller creates two Treasure tokens.").unknown).toHaveLength(1);
    const r = effectsOf("Destroy target creature. Its controller creates two Treasure tokens.");
    expect(r.unknown).toEqual([]);
    expect(r.effects.at(-1)).toEqual({ type: "namedToken", name: "Treasure", count: 2, tapped: false, who: { controllerOf: 0 } });
  });

  it("une phrase hors des verbes lus reste non reconnue", () => {
    expect(effectsOf("Each player sacrifices a creature and exiles a land.").unknown).toHaveLength(1);
    // « discards X cards » se lit désormais (quantité variable, `countAmount`).
    expect(effectsOf("Each player discards X cards.").unknown).toHaveLength(0);
    expect(effectsOf("Each player juggles X cards.").unknown).toHaveLength(1);
  });

  it("les cartes dont seule cette phrase manquait sont entièrement gérées", () => {
    for (const name of ["Mindwrack Harpy", "Nemesis of Reason", "Memory Erosion", "An Offer You Can't Refuse"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("« Each player mills three cards » : chaque joueur meule trois cartes à la résolution", () => {
    let g = newTestGame(3, 7);
    const hand = g.players.p1!.zones.hand[0]!;
    const cardId = g.cards[hand]!.cardId;
    g = structuredClone(g);
    g.cardData[cardId] = { ...fakeCard("Meule collective", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Each player mills three cards." }), id: cardId };
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const before = Object.fromEntries(Object.keys(g.players).map((id) => [id, g.players[id]!.zones.library.length]));
    g = act(g, "p1", { type: "castSpell", cardId: hand });
    for (let i = 0; i < 20 && g.cards[hand]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    for (const id of Object.keys(g.players)) expect(g.players[id]!.zones.library.length, id).toBe(before[id]! - 3);
  });
});
