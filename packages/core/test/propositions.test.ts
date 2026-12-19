import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { splitPropositions, splitSentence } from "../src/effects-clauses.js";
import { applyAction } from "./preparation.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const effectsOf = (text: string) => parseSpellEffects(text, "Carte test");

// Normalisation, lot 3 : une phrase est lue comme une suite de propositions (condition de tête + actions).
describe("Découpage en propositions", () => {
  it.each([
    ["Then each player draws a card", ["Each player draws a card."]],
    ["Tap target creature an opponent controls and put a stun counter on it", ["Tap target creature an opponent controls.", "Put a stun counter on it."]],
    ["You gain 2 life and scry 2", ["You gain 2 life.", "Scry 2."]],
    ["Discard a card, lose 2 life, and sacrifice a creature", ["Discard a card.", "Lose 2 life.", "Sacrifice a creature."]],
    ["Put a +1/+1 counter on ~ and it gains menace until end of turn", ["Put a +1/+1 counter on ~.", "It gains menace until end of turn."]],
    // Le X de la fin vaut pour les deux propositions : chacune reprend sa définition.
    ["You draw X cards and ~ deals X damage to each opponent, where X is the number of planeswalkers you control", ["You draw X cards, where X is the number of planeswalkers you control.", "~ deals X damage to each opponent, where X is the number of planeswalkers you control."]],
    // Root Manipulation : le bonus puis la capacité citée, même groupe et même durée.
    ["Until end of turn, creatures you control get +2/+2 and gain menace and \"Whenever ~ attacks, you gain 1 life.\"", ["Creatures you control get +2/+2 and gain menace until end of turn.", "Creatures you control gain \"Whenever ~ attacks, you gain 1 life.\" until end of turn."]],
  ])("« %s »", (text, pieces) => {
    expect(splitPropositions(text)).toEqual(pieces);
  });

  it.each([
    // Le choix porterait sur les deux verbes.
    "You may tap it and draw a card",
    // Un coût supplémentaire n'est pas un effet.
    "As an additional cost to cast this spell, discard a card and sacrifice a creature",
    // La durée commune reste attachée : « gains » sans sujet n'ouvre pas de proposition.
    "Target creature gets +2/+2 and gains flying until end of turn",
    "Until end of turn, target creature gets +1/+1 and you gain 1 life",
  ])("pas de découpage : « %s »", (text) => {
    expect(splitPropositions(text)).toBeNull();
  });

  it("la condition de tête reste sur la première proposition", () => {
    expect(splitSentence("If you control a Wizard, draw a card and you gain 2 life.")).toEqual(["If you control a Wizard, draw a card.", "You gain 2 life."]);
    expect(splitSentence("Metalcraft — If you control three or more artifacts, draw a card and scry 1.")).toEqual(["Metalcraft — If you control three or more artifacts, draw a card.", "Scry 1."]);
  });

  it("chaque proposition est lue par les motifs existants", () => {
    const r = effectsOf("Tap target creature an opponent controls and put a stun counter on it.");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toHaveLength(1);
    expect(r.effects.map((e) => e.type)).toEqual(["tap", "counterTarget"]);
  });

  it("« Then » en tête de phrase", () => {
    const r = effectsOf("Each player discards a card. Then each player draws a card.");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([
      { type: "discardPlayers", who: "all", count: 1 },
      { type: "draw", who: "all", count: 1 },
    ]);
  });

  it("la condition de tête porte sur toutes les propositions", () => {
    const r = effectsOf("If you control an Elf, draw a card and you gain 2 life.");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toHaveLength(2);
    for (const e of r.effects) expect(e.ifControls).toMatchObject({ atLeast: 1, filter: { subtype: "Elf", controller: "you" } });
  });

  it("une proposition non lue : la phrase entière reste non reconnue, sans effet ni cible partiels", () => {
    const r = effectsOf("Tap target creature and frobnicate the widget.");
    expect(r.unknown).toEqual(["Tap target creature and frobnicate the widget."]);
    expect(r.effects).toEqual([]);
    expect(r.targets).toEqual([]);
  });

  it("un échec ne modifie pas l'effet précédent (« untap it » après un vol de contrôle)", () => {
    // Une première proposition illisible (ici inventée) : « untap it » ne doit pas rester appliqué au vol de contrôle.
    // (Mark of Mutiny, « Put a +1/+1 counter on it and untap it », est désormais lue en entier : `counterTarget` puis `untapTarget`.)
    const r = effectsOf("Gain control of target creature until end of turn. Frobnicate it and untap it.");
    expect(r.unknown).toEqual(["Frobnicate it and untap it."]);
    expect(r.effects).toEqual([{ type: "takeControl", target: 0, untilEndOfTurn: true }]);
  });

  it("nombres jusqu'à vingt (« create ten tapped Treasure tokens »)", () => {
    expect(effectsOf("Each player mills thirteen cards.").effects).toEqual([{ type: "mill", who: "all", count: 13 }]);
    expect(effectsOf("Create twenty 1/1 black Zombie creature tokens.").unknown).toEqual([]);
  });

  it.each([
    ["Omen of the Sun", "Enchantment", "Flash\nWhen this enchantment enters, create two 1/1 white Human Soldier creature tokens and you gain 2 life.\n{2}{W}, Sacrifice this enchantment: Scry 2."],
    ["Favored Hoplite", "Creature — Human Soldier", "Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature and prevent all damage that would be dealt to it this turn."],
    ["Mental Agony", "Sorcery", "Target player discards two cards and loses 2 life."],
    ["Mtenda Griffin", "Creature — Griffin", "Flying\n{W}, {T}: Return this creature to its owner's hand and return target Griffin card from your graveyard to your hand. Activate only during your upkeep."],
  ])("%s : « full »", (name, typeLine, oracleText) => {
    const s = cardSupport({ name, typeLine, oracleText });
    expect(s.unknown).toEqual([]);
    expect(s.level).toBe("full");
  });

  it("résolution : « Each player mills two cards. Then each player draws a card. »", () => {
    let g = structuredClone(newTestGame(2, 11));
    const spell = g.players.p1!.zones.hand[0]!;
    const sid = g.cards[spell]!.cardId;
    g.cardData[sid] = { ...fakeCard("Propositions", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Each player mills two cards. Then each player draws a card." }), id: sid };
    const before = (pid: string) => ({ hand: g.players[pid]!.zones.hand.length, library: g.players[pid]!.zones.library.length, graveyard: g.players[pid]!.zones.graveyard.length });
    const p1 = before("p1");
    const p2 = before("p2");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.players.p1!.zones.hand.length).toBe(p1.hand);
    expect(g.players.p1!.zones.library.length).toBe(p1.library - 3);
    expect(g.players.p2!.zones.hand.length).toBe(p2.hand + 1);
    expect(g.players.p2!.zones.library.length).toBe(p2.library - 3);
    expect(g.players.p2!.zones.graveyard.length).toBe(p2.graveyard + 2);
  });
});
