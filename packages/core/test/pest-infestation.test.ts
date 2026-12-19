import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

/** Texte Oracle exact (Scryfall) des cartes « X cibles » : Pest Infestation (deck Blech, Loafing Pest). */
const PEST_INFESTATION = {
  name: "Pest Infestation",
  typeLine: "Sorcery",
  manaCost: "{X}{G}{G}",
  oracleText: 'Destroy up to X target artifacts and/or enchantments.\nCreate twice X 1/1 black and green Pest creature tokens with "When this token dies, you gain 1 life."',
};

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

function put(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "G", delta: 1 });
  return g;
}

const cardT = (id: string) => ({ kind: "card" as const, id });
const pests = (g: GameState, playerId: string) =>
  g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]?.typeLine.includes("Pest"));
const relic = (name: string) => fakeCard(name, { typeLine: "Artifact", oracleText: "", manaCost: "{1}" });
const aura = (name: string) => fakeCard(name, { typeLine: "Enchantment", oracleText: "", manaCost: "{1}" });
const bear = fakeCard("Ours", { typeLine: "Creature — Bear", oracleText: "", manaCost: "{1}{G}", power: "2", toughness: "2" });

describe("Pest Infestation : « up to X target » et « twice X » jetons", () => {
  it("toutes les lignes sont lues", () => {
    expect(cardSupport(fakeCard(PEST_INFESTATION.name, PEST_INFESTATION)).level).toBe("full");
    // Immoral Bargain : « Destroy X target nonland permanents » : exactement X cibles (le coût est traité ailleurs).
    const bargain = parseSpellEffects("Destroy X target nonland permanents.", "Immoral Bargain");
    expect(bargain.unknown).toEqual([]);
    expect(bargain.targets[0]).toMatchObject({ anyNumber: true, maxX: true, exactX: true, permanent: { notTypes: ["land"] } });
  });

  it("X = 3 : détruit les deux cibles choisies (moins que X) et crée six Nuisibles 1/1", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string, e: string, other: string, spell: string;
    [g, a] = put(g, "p2", relic("Relique"), 0);
    [g, e] = put(g, "p2", aura("Charme"), 1);
    [g, other] = put(g, "p2", relic("Autre relique"), 2);
    [g, spell] = inHand(g, "p1", fakeCard(PEST_INFESTATION.name, PEST_INFESTATION), 0);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 3, targets: [cardT(a), cardT(e)] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[e]!.zone).toBe("graveyard");
    expect(g.cards[other]!.zone).toBe("battlefield");
    const tokens = pests(g, "p1");
    expect(tokens).toHaveLength(6);
    const data = g.cardData[g.cards[tokens[0]!]!.cardId]!;
    expect([data.power, data.toughness]).toEqual(["1", "1"]);
  });

  it("refuse plus de X cibles et une créature comme cible ; X = 0 : aucune cible, aucun jeton", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string, b: string, c: string, spell: string;
    [g, a] = put(g, "p2", relic("Relique"), 0);
    [g, b] = put(g, "p2", relic("Relique 2"), 1);
    [g, c] = put(g, "p2", bear, 2);
    [g, spell] = inHand(g, "p1", fakeCard(PEST_INFESTATION.name, PEST_INFESTATION), 0);
    g = mana(g, "p1", "GGG");
    refuse(g, "p1", { type: "castSpell", cardId: spell, x: 1, targets: [cardT(a), cardT(b)] });
    refuse(g, "p1", { type: "castSpell", cardId: spell, x: 1, targets: [cardT(c)] });
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 0, targets: [] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(pests(g, "p1")).toHaveLength(0);
  });

  it("une cible devenue illégale n'est pas détruite, les jetons arrivent quand même (608.2b)", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p2", relic("Relique"), 0);
    [g, b] = put(g, "p2", aura("Charme"), 1);
    [g, spell] = inHand(g, "p1", fakeCard(PEST_INFESTATION.name, PEST_INFESTATION), 0);
    g = mana(g, "p1", "GGGG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, targets: [cardT(a), cardT(b)] });
    // La relique quitte le champ de bataille avant la résolution : seule l'autre cible est détruite.
    g = act(g, "p2", { type: "moveCard", cardId: a, to: "hand", force: true });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(pests(g, "p1")).toHaveLength(4);
  });

  it("capacité activée « Destroy X target lands » : exactement X cibles, X choisi à l'activation", () => {
    const settlers = fakeCard("Orcish Settlers", { typeLine: "Creature — Orc", manaCost: "{1}{R}", power: "1", toughness: "1", oracleText: "{X}{X}{R}, {T}, Sacrifice this creature: Destroy X target lands." });
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let orc: string, l1: string, l2: string;
    [g, orc] = put(g, "p1", settlers, 0);
    delete g.cards[orc]!.summoningSick;
    [g, l1] = put(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 0);
    [g, l2] = put(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 1);
    g = mana(g, "p1", "RRR");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: orc, index: 0, x: 1, targets: [cardT(l1), cardT(l2)] })).toMatch(/1 cible/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: orc, index: 0, x: 1, targets: [] })).toMatch(/exactement 1 cible/);
    g = act(g, "p1", { type: "activateAbility", cardId: orc, index: 0, x: 1, targets: [cardT(l2)] });
    g = resolveAll(g);
    expect(g.cards[l1]!.zone).toBe("battlefield");
    expect(g.cards[l2]!.zone).toBe("graveyard");
  });

  it("« When you cycle …, destroy up to X target … » reste non géré (X du recyclage non transmis)", () => {
    const mammoth = fakeCard("Rampaging War Mammoth", { typeLine: "Creature — Elephant", manaCost: "{5}{R}", power: "9", toughness: "7", oracleText: "Trample\nCycling {X}{2}{R} ({X}{2}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, destroy up to X target artifacts." });
    expect(cardSupport(mammoth).unknown).toEqual(["When you cycle this card, destroy up to X target artifacts."]);
  });
});

