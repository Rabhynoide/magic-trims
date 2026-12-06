import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardTypeLine } from "../src/statics.js";
import { textBoxOf } from "../src/layers.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function decide(g: GameState, accept = true): GameState {
  const card = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
  if (!card) throw new Error("Aucune décision en attente");
  return resolveAll(act(g, card.controllerId, { type: "decideOptional", cardId: card.instanceId, accept }));
}

const toMain = (g: GameState) => act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });

const bear = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2", ...extra });
const LEGEND = bear("Grizzly Legend", { typeLine: "Legendary Creature — Bear", oracleText: "Whenever Grizzly Legend attacks, you gain 1 life." });

const data = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!;
const named = (g: GameState, player: string, name: string) => g.players[player]!.zones.battlefield.filter((id) => data(g, id).name === name);



const eow = fakeCard("Exchange of Words", { typeLine: "Enchantment", manaCost: "{2}{U}", colors: ["U"], oracleText: "When this enchantment enters, choose two target creatures. For as long as this enchantment remains on the battlefield, exchange the text boxes of those creatures." });
const newBlood = fakeCard("New Blood", { typeLine: "Sorcery", manaCost: "{2}{B}", colors: ["B"], oracleText: "As an additional cost to cast this spell, tap an untapped Vampire you control.\nGain control of target creature. Change the text of that creature by replacing all instances of one creature type with Vampire." });
const flyer = bear("Faucon", { typeLine: "Creature — Bird", power: "1", toughness: "1", oracleText: "Flying" });
const lifer = bear("Moine", { typeLine: "Creature — Human Monk", oracleText: "{T}: You gain 1 life." });
const elfLord = bear("Chef elfe", { typeLine: "Creature — Elf Warrior", oracleText: "Other Elf creatures you control get +1/+1." });
const elf = bear("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" });
const vampire = bear("Vampire", { typeLine: "Creature — Vampire", power: "1", toughness: "1" });

describe("Couche 3 (613.1c, 612) : effets de texte", () => {
  it("les deux cartes sont lues par le moteur", () => {
    expect(cardSupport(eow).unknown).toEqual([]);
    expect(cardSupport(newBlood).unknown).toEqual([]);
  });

  it("Exchange of Words : les zones de texte sont échangées tant que l'enchantement reste, nom et type restent", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, e: string;
    [g, a] = put(g, "p1", flyer, 0);
    [g, b] = put(g, "p2", lifer, 0);
    [g, e] = put(g, "p1", eow, 0);
    const waitingTrigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: waitingTrigger.instanceId, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(false);
    expect(abilitiesOfCard(g, g.cards[a]!).activated.map((x) => x.text)).toEqual(["{T}: You gain 1 life."]);
    expect(abilitiesOfCard(g, g.cards[b]!).activated).toHaveLength(0);
    expect(hasKeyword(g, g.cards[b]!, "Flying")).toBe(true);
    expect(cardTypeLine(g, g.cards[a]!)).toBe("Creature — Bird");
    // L'enchantement part : les zones de texte reviennent (le contrôleur n'a rien à choisir).
    g = act(g, "p1", { type: "moveCard", cardId: e, to: "graveyard" });
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(true);
    expect(abilitiesOfCard(g, g.cards[b]!).activated).toHaveLength(1);
  });

  it("Exchange of Words (612.5) : si l'une des créatures part, l'autre garde le texte reçu tant que l'enchantement reste", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", flyer, 0);
    [g, b] = put(g, "p2", lifer, 0);
    [g] = put(g, "p1", eow, 0);
    const waitingTrigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: waitingTrigger.instanceId, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(false);
    expect(abilitiesOfCard(g, g.cards[a]!).activated.map((x) => x.text)).toEqual(["{T}: You gain 1 life."]);
  });

  it("Exchange of Words (612.5) : le texte reçu est celui que l'autre avait, effets de texte antérieurs compris", () => {
    let g = toMain(newTestGame(2));
    let lord: string, other: string, vamp: string, nb: string;
    [g, vamp] = put(g, "p1", vampire, 0);
    [g, lord] = put(g, "p2", elfLord, 0);
    [g, other] = put(g, "p1", flyer, 0);
    // New Blood change d'abord « Elf » en « Vampire » dans le texte du chef.
    [g, nb] = inHand(g, "p1", newBlood, 0);
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: nb, targets: [{ kind: "card", id: lord }], tapCost: vamp }));
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: ["type:Elf"] }));
    expect(textBoxOf(g, g.cards[lord]!)?.join("\n")).toMatch(/Vampire/);
    [g] = put(g, "p1", eow, 0);
    const waitingTrigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: waitingTrigger.instanceId, targets: [{ kind: "card", id: lord }, { kind: "card", id: other }] });
    g = resolveAll(g);
    expect(textBoxOf(g, g.cards[other]!)?.join("\n")).toMatch(/Other Vampire creatures you control get \+1\/\+1/);
  });

  it("New Blood : engager un Vampire, prendre la créature, ses Elfes deviennent des Vampires (type et texte)", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, mine: string, blood: string;
    [g, theirs] = put(g, "p2", elfLord, 0);
    [g, mine] = put(g, "p1", vampire, 0);
    [g, blood] = inHand(g, "p1", newBlood, 0);
    // Il faut engager un Vampire dégagé.
    g = mana(g, "p1", "BBB");
    expect(() => act(g, "p1", { type: "castSpell", cardId: blood, targets: [{ kind: "card", id: theirs }] })).toThrow(/Vampire/);
    g = act(g, "p1", { type: "castSpell", cardId: blood, targets: [{ kind: "card", id: theirs }], tapCost: mine });
    expect(g.cards[mine]!.tapped).toBe(true);
    g = resolveAll(g);
    // Le choix du type se fait à la résolution : parmi les types de créature de la partie.
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(pending.cardChoice!.options).toContain("type:Elf");
    g = act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: ["type:Elf"] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.controllerId).toBe("p1");
    expect(cardTypeLine(g, g.cards[theirs]!)).toBe("Creature — Vampire Warrior");
    // Son texte parle maintenant des Vampires : il donne +1/+1 à mon autre Vampire.
    expect(creatureStats(g, g.cards[mine]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("New Blood : un type que la créature n'a pas ne change rien", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, mine: string, blood: string;
    [g, theirs] = put(g, "p2", elfLord, 0);
    [g, mine] = put(g, "p1", vampire, 0);
    [g, blood] = inHand(g, "p1", newBlood, 0);
    [g] = put(g, "p2", flyer, 0);
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "castSpell", cardId: blood, targets: [{ kind: "card", id: theirs }], tapCost: mine });
    g = resolveAll(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: ["type:Bird"] });
    g = resolveAll(g);
    expect(cardTypeLine(g, g.cards[theirs]!)).toBe("Creature — Elf Warrior");
  });
});
