import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { isLegalTarget, parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import { parseTriggerCondition } from "../src/triggers-lecture-conditions.js";
import { rewriteLine } from "../src/effects-synonyms.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Seuils variables (`PermanentFilter.threshold` : « with power greater than the number of cards in your hand », « toughness X or less, where X is … »)
// et « its power » d'un objet désigné (morsure vers « any other target » puis sacrifice, déclencheur à trois évènements, « enters from your graveyard »).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}

function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const creature = (name: string, power: number, mv = 2) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: `{${mv}}`, manaValue: mv, power: String(power), toughness: String(power) });

/** p1 en phase principale, sa main réduite à `hand` cartes plus le sort d'essai (terrains), ces créatures de p2 sur le champ de bataille. */
function setup(hand: number, creatures: CardData[]): [GameState, string[]] {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  for (const id of g.players.p1!.zones.hand.slice(hand + 1)) g = act(g, "p1", { type: "moveCard", cardId: id, to: "library" });
  for (const id of g.players.p1!.zones.hand) g = setData(g, id, fakeCard(`Terrain ${id}`, { typeLine: "Land", manaCost: "", manaValue: 0 }));
  const ids = g.players.p2!.zones.library.slice(0, creatures.length);
  creatures.forEach((c, i) => (g = setData(g, ids[i]!, c)));
  for (const id of ids) g = act(g, "p2", { type: "moveCard", cardId: id, to: "battlefield" });
  return [g, ids];
}

function cast(g: GameState, text: string, targets: { kind: "card" | "player"; id: string }[] = []): GameState {
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets });
  return resolve(g);
}

describe("Seuils variables : lecture", () => {
  it("comparaison à une quantité, contrôleur placé avant « with »", () => {
    expect(parseSpellEffects("Exile each creature with power greater than the number of cards in your hand.", "Nightmare Unmaking").effects).toEqual([
      { type: "exileAll", filter: { types: ["creature"], notTypes: [], threshold: { stat: "power", cmp: "gt", amount: "hand" } } },
    ]);
    const tyrant = parseSpellEffects("Return up to one target nonland permanent an opponent controls with mana value less than or equal to that spell's mana value to its owner's hand.", "Hammerhead Tyrant");
    expect(tyrant.targets[0]!.permanent).toEqual({ types: [], notTypes: ["land"], controller: "opponent", threshold: { stat: "manaValue", cmp: "le", amount: { q: { eventSpell: "manaValue" } } } });
  });

  it("« X or less, where X is … » devient un seuil", () => {
    const deluge = parseSpellEffects("Return each creature your opponents control with toughness X or less to its owner's hand, where X is the number of Islands you control.", "Spectral Deluge");
    expect(deluge.unknown).toEqual([]);
    expect(deluge.effects[0]).toMatchObject({ type: "bounceAll", filter: { controller: "opponent", threshold: { stat: "toughness", cmp: "le", amount: { perPermanent: { types: ["land"], controller: "you", subtype: "Island" } } } } });
  });
});

describe("Seuils variables : résolution et ciblage", () => {
  it("la quantité est comptée à la résolution (strictement plus grande)", () => {
    const [g0, [small, equal, big]] = setup(3, [creature("Petite", 2), creature("Égale", 3), creature("Grande", 5)]);
    // Le sort quitte la main : il reste 3 cartes en main à la résolution.
    const g = cast(g0, "Exile each creature with power greater than the number of cards in your hand.");
    expect(g.players.p1!.zones.hand.length).toBe(3);
    expect(g.cards[small!]!.zone).toBe("battlefield");
    expect(g.cards[equal!]!.zone).toBe("battlefield");
    expect(g.cards[big!]!.zone).toBe("exile");
  });

  it("une cible doit respecter le seuil au moment de la choisir", () => {
    const [g, [cheap, costly]] = setup(2, [creature("Bon marché", 1, 2), creature("Chère", 1, 4)]);
    const spec = parseSpellEffects("Destroy target creature with mana value less than or equal to the number of cards in your hand.", "Essai").targets[0]!;
    expect(isLegalTarget(g, spec, { kind: "card", id: cheap! }, "p1")).toBe(true);
    expect(isLegalTarget(g, spec, { kind: "card", id: costly! }, "p1")).toBe(false);
  });
});

describe("« its power » d'un objet désigné", () => {
  it("morsure vers « any other target » puis sacrifice de la créature", () => {
    const read = parseSpellEffects("Target creature you control deals damage equal to its power to any other target. Then sacrifice it.", "Special Move");
    expect(read.effects).toEqual([{ type: "bite", a: 0, b: 1 }, { type: "sacrificeTarget", target: 0 }]);
    expect(read.targets[1]).toMatchObject({ player: true, distinct: true, otherThanPrevious: true });
    let [g] = setup(1, []);
    const mine = g.players.p1!.zones.library[0]!;
    g = setData(g, mine, creature("Lutteur", 3));
    g = act(g, "p1", { type: "moveCard", cardId: mine, to: "battlefield" });
    g = cast(g, "Target creature you control deals damage equal to its power to any other target. Then sacrifice it.", [{ kind: "card", id: mine }, { kind: "player", id: "p2" }]);
    expect(g.players.p2!.life).toBe(40 - 3);
    expect(g.cards[mine]!.zone).toBe("graveyard");
  });

  it("trois évènements d'un déclencheur, « enters from your graveyard »", () => {
    expect(rewriteLine("Whenever this creature attacks, blocks, or becomes the target of a spell, it deals damage equal to its power to each opponent.")).toHaveLength(3);
    expect(parseTriggerCondition("~ or another creature enters from your graveyard")).toMatchObject({ on: "enters", creature: true, orSelf: true, another: true, fromGraveyard: true, fromYourGraveyard: true });
  });
});
