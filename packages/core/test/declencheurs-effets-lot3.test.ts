// Déclencheurs, lot 3 : effets de déclencheurs dont l'événement était lu mais pas l'effet.
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2" });
/** Lance la carte, choisit la cible de sa capacité d'arrivée si elle en a une, puis résout la pile. */
function cast(g: GameState, id: string, target?: { kind: "card" | "player"; id: string }, accept?: boolean): GameState {
  g = act(g, "p1", { type: "castSpell", cardId: id });
  // Le sort se résout ; sa capacité d'arrivée (s'il y en a une) attend alors sur la pile.
  for (let i = 0; i < 4 && g.priority && g.stack.length > 0 && !g.cards[g.stack.at(-1)!]?.ability; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  const trigger = g.stack.at(-1);
  if (target && trigger && g.cards[trigger]?.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [target] });
  if (accept !== undefined) {
    // « You may » : le choix se fait à la résolution de la capacité.
    for (let i = 0; i < 4 && g.priority && g.stack.length > 0 && !g.cards[g.stack.at(-1)!]?.ability?.awaitingDecision; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    const top = g.stack.at(-1);
    if (top && g.cards[top]?.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top, accept });
  }
  return resolveAll(g);
}

const JOURNEY = "When this enchantment enters, exile target creature.\nWhen this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.";
const SPIES = "When this creature enters, look at target opponent's hand.";
const IGNEOUS = "When this creature enters, you may have it deal 2 damage to target creature.";
const OGRE = "Whenever another creature enters, its controller loses 1 life.";
const PLAXMANTA = "When this creature enters, sacrifice it unless {G} was spent to cast it.";
const CLOCKWORK = "This creature enters with four +1/+0 counters on it.\nThis creature can't be blocked by artifact creatures.\nAt end of combat, if this creature attacked or blocked this combat, remove a +1/+0 counter from it.\n{X}, {T}: Put up to X +1/+0 counters on this creature. This ability can't cause the total number of +1/+0 counters on this creature to be greater than four. Activate only during your upkeep.";
const RUNNER = "Whenever this creature becomes blocked, you may untap it and remove it from combat.";

describe("Déclencheurs, lot 3 : effets lus", () => {
  it("les cartes sont entièrement gérées", () => {
    const cartes: [string, string, string][] = [
      ["Journey to Nowhere", "Enchantment", JOURNEY],
      ["Telepathic Spies", "Creature — Human Wizard", SPIES],
      ["Igneous Elemental", "Creature — Elemental", IGNEOUS],
      ["Poisonbelly Ogre", "Creature — Ogre", OGRE],
      ["Plaxmanta", "Creature — Plant", PLAXMANTA],
      ["Gustcloak Runner", "Creature — Human Soldier", RUNNER],
      ["Clockwork Steed", "Artifact Creature — Horse", CLOCKWORK],
    ];
    for (const [name, typeLine, oracleText] of cartes) expect(cardSupport(fakeCard(name, { typeLine, oracleText })).level, name).toBe("full");
  });

  it("Journey to Nowhere : la créature exilée revient quand l'enchantement quitte le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let victim: string, journey: string;
    [g, victim] = put(g, "p2", bear("Cible"), 1);
    [g, journey] = inHand(g, "p1", fakeCard("Journey to Nowhere", { typeLine: "Enchantment", oracleText: JOURNEY, manaCost: "{1}{W}", manaValue: 2 }));
    g = mana(g, "p1", "CW");
    g = cast(g, journey, { kind: "card", id: victim });
    expect(g.cards[victim]!.zone).toBe("exile");
    g = act(g, "p1", { type: "moveCard", cardId: journey, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.cards[victim]!.controllerId).toBe("p2");
  });

  it("Telepathic Spies : regarder la main n'est pas la révéler (seul le lanceur la voit)", () => {
    let g = toMain(newTestGame(2));
    let spies: string;
    [g, spies] = inHand(g, "p1", fakeCard("Telepathic Spies", { typeLine: "Creature — Human Wizard", oracleText: SPIES, manaCost: "{2}{U}", manaValue: 3, power: "2", toughness: "3" }));
    g = mana(g, "p1", "CCU");
    g = cast(g, spies, { kind: "player", id: "p2" });
    expect(g.log.some((l) => /regarde la main de/.test(l.message))).toBe(true);
    expect(g.reveal?.playerId).toBe("p2");
    expect(g.reveal?.to).toEqual(["p1"]);
  });

  it("Igneous Elemental : « you may have it deal 2 damage » accepté inflige les blessures, refusé non", () => {
    for (const accept of [true, false]) {
      let g = toMain(newTestGame(2));
      let victim: string, elem: string;
      [g, victim] = put(g, "p2", bear("Cible"), 1);
      [g, elem] = inHand(g, "p1", fakeCard("Igneous Elemental", { typeLine: "Creature — Elemental", oracleText: IGNEOUS, manaCost: "{3}{R}", manaValue: 4, power: "3", toughness: "3" }));
      g = mana(g, "p1", "CCCR");
      g = cast(g, elem, { kind: "card", id: victim }, accept);
      expect(g.cards[victim]!.zone, `accepté : ${accept}`).toBe(accept ? "graveyard" : "battlefield");
    }
  });

  it("Poisonbelly Ogre : le contrôleur de la créature arrivée perd 1 point de vie", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", fakeCard("Poisonbelly Ogre", { typeLine: "Creature — Ogre", oracleText: OGRE, power: "2", toughness: "2" }));
    [g] = put(g, "p2", bear("Arrivante"), 1);
    const before = g.players.p2!.life;
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(before - 1);
    expect(g.players.p1!.life).toBe(40);
  });

  it("Plaxmanta : sacrifiée sauf si du mana vert a payé son lancer", () => {
    for (const [pool, cost, stays] of [["CC", "{2}", false], ["CG", "{1}{G}", true]] as const) {
      let g = toMain(newTestGame(2));
      let id: string;
      [g, id] = inHand(g, "p1", fakeCard("Plaxmanta", { typeLine: "Creature — Plant", oracleText: PLAXMANTA, manaCost: cost, manaValue: 2, power: "2", toughness: "2", colors: ["G"] }));
      g = mana(g, "p1", pool);
      g = cast(g, id);
      expect(g.cards[id]!.zone, pool).toBe(stays ? "battlefield" : "graveyard");
    }
  });

  it("Gustcloak Runner : bloquée, la créature peut se dégager du combat", () => {
    let g = toMain(newTestGame(2));
    let runner: string, wall: string;
    [g, runner] = put(g, "p1", fakeCard("Gustcloak Runner", { typeLine: "Creature — Human Soldier", oracleText: RUNNER, power: "2", toughness: "1" }));
    [g, wall] = put(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4" }), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: runner, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: runner }] });
    for (let i = 0; i < 4 && g.priority && g.stack.length > 0 && !g.cards[g.stack.at(-1)!]?.ability?.awaitingDecision; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: true });
    g = resolveAll(g);
    expect(Object.keys(g.combat?.attackers ?? {})).not.toContain(runner);
  });

  it("Clockwork Steed : perd un marqueur à la fin du combat s'il a attaqué, pas sinon", () => {
    for (const attacks of [true, false]) {
      let g = toMain(newTestGame(2));
      let id: string;
      [g, id] = put(g, "p1", fakeCard("Clockwork Steed", { typeLine: "Artifact Creature — Horse", oracleText: CLOCKWORK, power: "0", toughness: "3" }));
      g.cards[id]!.counters["+1/+0"] = 4;
      if (attacks) {
        g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
        g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
        g = resolveAll(g);
      }
      g = act(g, "p1", { type: "nextStep", to: "endCombat" });
      g = resolveAll(g);
      expect(g.cards[id]!.counters["+1/+0"], `attaque : ${attacks}`).toBe(attacks ? 3 : 4);
    }
  });

  it("Clockwork Steed : « up to X » remplit jusqu'au plafond de quatre marqueurs, pas au-delà", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    // Le jeu de test démarre après l'entretien : le texte est celui de la carte sans la restriction « Activate only during your upkeep » (le plafond est ce qu'on vérifie).
    [g, id] = put(g, "p1", fakeCard("Clockwork Steed", { typeLine: "Artifact Creature — Horse", oracleText: CLOCKWORK.replace(" Activate only during your upkeep.", ""), power: "0", toughness: "3" }));
    g.cards[id]!.counters["+1/+0"] = 2;
    g = mana(g, "p1", "CCCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0, x: 5 });
    for (let i = 0; i < 4 && !g.replacementChoice && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    // Il reste de la place pour deux marqueurs seulement : le joueur choisit de 0 à 2 (pas 5).
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["0", "1", "2"]);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "2" }));
    expect(g.cards[id]!.counters["+1/+0"]).toBe(4);
  });
});
