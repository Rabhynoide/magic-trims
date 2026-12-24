/**
 * Petits écarts de remplacement (ecarts.md §1) : « destroyed / drawn this way », « the exiled card » au pluriel,
 * jetons de l'Encore et de la Myriade, Library of Leng avec plusieurs cartes.
 */
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import type { Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import etat from "./decomptes-etat-oracle.json" with { type: "json" };
import objets from "./objets-resolution-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const real = (name: string): CardData => {
  const c = ([...etat, ...objets] as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, manaCost: c.manaCost ?? "" });
};
const creature = (name: string, power: number, oracleText = "", keywords: string[] = []) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(power), manaCost: "{1}", manaValue: 1, colors: ["G"], oracleText, keywords });
const enchantment = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Enchantment", oracleText, manaCost: "{1}", manaValue: 1 });
const sorcery = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Sorcery", oracleText, manaCost: "{1}", manaValue: 1, colors: ["B"] });

type Zone = "battlefield" | "graveyard" | "hand" | "library" | "exile";
let serial = 0;
function put(g: GameState, playerId: string, data: CardData, to: Zone = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.at(-1)!;
  const cardId = `pe-${serial++}`;
  g.cardData[cardId] = { ...data, id: cardId };
  g.cards[id]!.cardId = cardId;
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true } as GameAction);
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mana = (g: GameState, pool: string) => [...pool].reduce((h, m) => act(h, "p1", { type: "adjustMana", mana: m as "B", delta: 1 }), g);
function resolve(g: GameState, option: (options: { id: string; label: string }[]) => string = (o) => o[0]!.id): GameState {
  for (let i = 0; i < 60; i++) {
    if (!g.replacementChoice) g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const { playerId, options } = g.replacementChoice;
      g = act(g, playerId, { type: "chooseReplacement", optionId: option(options) });
      continue;
    }
    const attend = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (attend) g = act(g, attend.cardChoice!.playerId ?? attend.controllerId, { type: "chooseCards", cardId: attend.instanceId, cardIds: attend.cardChoice!.options.slice(0, attend.cardChoice!.max) });
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}
const main = () => act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
function cast(g: GameState, data: CardData, pool: string, targets?: Target[]): GameState {
  let id: string;
  [g, id] = put(g, "p1", data, "hand");
  return resolve(act(mana(g, pool), "p1", { type: "castSpell", cardId: id, ...(targets ? { targets } : {}) } as GameAction));
}
const tokens = (g: GameState) => g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
const PROCESSION = enchantment("Procession", "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.");

describe("« this way » avec un remplacement", () => {
  it("701.8 : une créature détruite mais exilée à la place (Rest in Peace) a bien été détruite", () => {
    let g = main();
    [g] = put(g, "p1", creature("A", 1));
    [g] = put(g, "p2", enchantment("Repos", "If a card or token would be put into a graveyard from anywhere, exile it instead."));
    const before = g.players.p1!.life;
    g = cast(g, real("Kaya's Wrath"), "WWBB");
    expect(g.players.p1!.life).toBe(before + 1);
  });

  it("608.2c : « discard a card for each card drawn this way » compte les cartes vraiment piochées", () => {
    let g = main();
    [g] = put(g, "p2", enchantment("Narset", "Each opponent can't draw more than one card each turn."));
    const hand = g.players.p1!.zones.hand.length;
    expect(hand).toBeGreaterThan(1);
    g = cast(g, real("Ancient Excavation"), "UBBB");
    // La limite est déjà atteinte par la pioche du tour : rien de pioché, donc rien à défausser.
    expect(g.players.p1!.zones.hand).toHaveLength(hand);
    expect(g.players.p1!.zones.graveyard).toHaveLength(1);
  });

  it("607.3 : « the exiled card » quand la source en a exilé deux : la somme des forces", () => {
    let g = main();
    let eveque: string, a: string, b: string, vampire: string;
    [g, eveque] = put(g, "p1", real("Bishop of Binding"));
    [g, a] = put(g, "p2", creature("Gros", 4), "exile");
    [g, b] = put(g, "p2", creature("Petit", 2), "exile");
    [g, vampire] = put(g, "p1", fakeCard("Vampire", { typeLine: "Creature — Vampire", power: "1", toughness: "1" }));
    g.cards[a]!.exiledWith = eveque;
    g.cards[b]!.exiledWith = eveque;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: eveque, defender: "p2" }] });
    const trigger = g.stack.at(-1)!;
    if (g.cards[trigger]!.ability!.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "card", id: vampire }] });
    g = resolve(g);
    expect(creatureStats(g, g.cards[vampire]!).power).toBe(7);
  });
});

describe("Encore et Myriade : les jetons passent par les remplacements (614.1a)", () => {
  it("Myriade avec un doublement : deux jetons par autre adversaire", () => {
    let g = main();
    let a: string;
    [g] = put(g, "p1", PROCESSION);
    [g, a] = put(g, "p1", creature("Myriade", 2, "Myriad", ["Myriad"]));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] }));
    expect(tokens(g)).toHaveLength(2);
    expect(tokens(g).map((t) => g.combat!.attackers[t.instanceId])).toEqual(["p3", "p3"]);
  });

  it("Encore avec un doublement : deux jetons par adversaire, chacun obligé de l'attaquer (702.141a)", () => {
    let g = main();
    let a: string;
    [g] = put(g, "p1", PROCESSION);
    [g, a] = put(g, "p1", creature("Revenant", 2, "Encore {1}", ["Encore"]), "graveyard");
    g = resolve(act(mana(g, "C"), "p1", { type: "activateAbility", cardId: a, index: 0 }));
    expect(tokens(g)).toHaveLength(4);
    expect(g.forcedPlayerAttacks?.map((f) => f.defender).sort()).toEqual(["p2", "p2", "p3", "p3"]);
  });
});

describe("Library of Leng : plusieurs cartes défaussées à la fois (401.4)", () => {
  it("le joueur choisit l'ordre des cartes mises sur sa bibliothèque", () => {
    let g = main();
    [g] = put(g, "p1", fakeCard("Library of Leng", { typeLine: "Artifact", oracleText: "You have no maximum hand size.\nIf an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard." }));
    for (const id of [...g.players.p1!.zones.hand]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "library", force: true } as GameAction);
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("Alpha", 1), "hand");
    [g, b] = put(g, "p1", creature("Bravo", 1), "hand");
    // « library » pour chaque carte, puis Alpha au-dessus.
    let spell: string;
    [g, spell] = put(g, "p1", sorcery("Vide", "Discard your hand."), "hand");
    g = resolve(act(mana(g, "C"), "p1", { type: "castSpell", cardId: spell } as GameAction), (o) => (o.find((x) => x.id === "library") ?? o.find((x) => x.label.startsWith("Alpha")) ?? o[0]!).id);
    expect(g.players.p1!.zones.library.slice(0, 2).map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toEqual(["Alpha", "Bravo"]);
  });
});
