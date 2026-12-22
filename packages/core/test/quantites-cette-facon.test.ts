import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/index.js";
import { thisWayOf } from "../src/effects-variable.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// « … this way » : les cartes déplacées par l'effet précédent de la même résolution (608.2c).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Texte Oracle exact (Scryfall, 2026-12-01). */
const CARDS: Record<string, { typeLine: string; manaCost: string; oracleText: string }> = {
  Fumigate: { typeLine: "Sorcery", manaCost: "{3}{W}{W}", oracleText: "Destroy all creatures. You gain 1 life for each creature destroyed this way." },
  "Gerrard's Verdict": { typeLine: "Sorcery", manaCost: "{W}{B}", oracleText: "Target player discards two cards. You gain 3 life for each land card discarded this way." },
  "Syphon Mind": { typeLine: "Sorcery", manaCost: "{3}{B}", oracleText: "Each other player discards a card. You draw a card for each card discarded this way." },
  "Psychic Miasma": { typeLine: "Sorcery", manaCost: "{1}{B}", oracleText: "Target player discards a card. If a land card is discarded this way, return Psychic Miasma to its owner's hand." },
  "Waste Management": {
    typeLine: "Instant",
    manaCost: "{2}{B}",
    oracleText:
      "Kicker {3}{B} (You may pay an additional {3}{B} as you cast this spell.)\nExile up to two target cards from a single graveyard. If this spell was kicked, instead exile target player's graveyard. Create a 2/2 black Rogue creature token for each creature card exiled this way.",
  },
};
const real = (name: string): CardData => fakeCard(name, CARDS[name]!);

describe("« this way » : lecture", () => {
  for (const name of Object.keys(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }
  it("vocabulaire", () => {
    expect(thisWayOf("creature destroyed this way")).toEqual({ from: "battlefield", to: "graveyard", types: ["Creature"] });
    expect(thisWayOf("land card discarded this way")).toEqual({ from: "hand", to: "graveyard", types: ["Land"] });
    expect(thisWayOf("nonland card exiled from their hand this way")).toEqual({ to: "exile", from: "hand", notTypes: ["Land"] });
    expect(thisWayOf("card revealed this way")).toBeNull();
  });
  it("condition « If a land card is discarded this way » et « For each … this way, » en tête", () => {
    expect(parseSpellEffects(CARDS["Psychic Miasma"]!.oracleText, "Psychic Miasma").effects[1]).toMatchObject({ type: "returnSelf", ifThisWay: { from: "hand", to: "graveyard", types: ["Land"] } });
    expect(parseSpellEffects("Mill three cards. For each creature card milled this way, create a 2/2 black Zombie creature token.", "Exemple").effects[1]).toMatchObject({
      type: "token",
      count: { q: { thisWay: { from: "library", to: "graveyard", types: ["Creature"] } } },
    });
    // Après une autre phrase, « that player » renvoie à la cible d'avant : relu à la suite, pas seul (effects-referent.ts).
    const mogg = parseSpellEffects("Destroy all creatures target player controls. For each creature that died this way, that player creates two 1/1 red Goblin creature tokens.", "Mogg Infestation");
    expect(mogg.unknown).toEqual([]);
    expect(mogg.effects[1]).toMatchObject({ type: "token", who: { target: 0 }, count: { q: { thisWay: { from: "battlefield", to: "graveyard", types: ["Creature"] } }, times: 2 } });
  });
});

describe("« this way » : en jeu", () => {
  it("Fumigate : 1 PV par créature détruite, pas pour une créature indestructible", () => {
    let g = structuredClone(newTestGame(2, 7));
    const put = (pid: string, name: string, extra: Partial<CardData>) => {
      const id = g.players[pid]!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      g = act(g, pid, { type: "moveCard", cardId: id, to: "battlefield", force: true });
      return id;
    };
    put("p1", "Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    put("p2", "Géant", { typeLine: "Creature — Giant", power: "4", toughness: "4" });
    put("p2", "Golem", { typeLine: "Artifact Creature — Golem", power: "3", toughness: "3", oracleText: "Indestructible" });
    const spell = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g.cardData[g.cards[spell]!.cardId] = { ...real("Fumigate"), manaCost: "{0}", id: g.cards[spell]!.cardId };
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell } as GameAction);
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.players.p1!.life).toBe(life + 2);
  });
});
