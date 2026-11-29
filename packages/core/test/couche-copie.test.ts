import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardTypeLine } from "../src/statics.js";
import { creatureStats } from "../src/combat.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn } from "./helpers.js";
import { abilityIndex, act as act2, place, real, resolveAll as resolve2 } from "./kotori-oracle-helpers.js";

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


const humility = fakeCard("Humility", { typeLine: "Enchantment", manaCost: "{2}{W}{W}", colors: ["W"], oracleText: "All creatures lose all abilities and have base power and toughness 1/1." });
const CLONE = () => fakeCard("Clone", { typeLine: "Creature — Shapeshifter", manaCost: "{3}{U}", colors: ["U"], power: "0", toughness: "0", oracleText: "You may have Clone enter as a copy of any creature on the battlefield." });

function cloneOf(g: GameState, target: string): [GameState, string] {
  let clone: string;
  [g, clone] = inHand(g, "p1", CLONE());
  g = mana(g, "p1", "UUUU");
  g = act(g, "p1", { type: "castSpell", cardId: clone });
  g = resolveAll(g);
  g = act(g, "p1", { type: "chooseCards", cardId: clone, cardIds: [target] });
  return [resolveAll(g), clone];
}

describe("Couche 1 (613.1a) : la copie fournit les valeurs copiables, les autres couches s'appliquent par-dessus", () => {
  it("Clone puis Humility : la copie est un Ours 1/1 sans capacités (7b par-dessus la copie)", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, clone: string;
    [g, theirs] = put(g, "p2", bear("Ours adverse", { power: "5", toughness: "5", oracleText: "Whenever Ours adverse attacks, you gain 1 life." }));
    [g, clone] = cloneOf(g, theirs);
    expect(creatureStats(g, g.cards[clone]!)).toEqual({ power: 5, toughness: 5 });
    [g] = put(g, "p1", humility, 0);
    expect(creatureStats(g, g.cards[clone]!)).toEqual({ power: 1, toughness: 1 });
    expect(cardTypeLine(g, g.cards[clone]!)).toBe("Creature — Bear");
  });

  it("une copie qui quitte le champ de bataille redevient la carte Clone (707.8 : valeurs copiables d'origine)", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, clone: string;
    [g, theirs] = put(g, "p2", bear("Ours adverse", { power: "5", toughness: "5" }));
    [g, clone] = cloneOf(g, theirs);
    expect(data(g, clone).name).toBe("Ours adverse");
    g = act(g, "p1", { type: "moveCard", cardId: clone, to: "graveyard" });
    expect(data(g, clone).name).toBe("Clone");
    expect(g.cards[clone]!.zone).toBe("graveyard");
  });
});

describe("Copie (707) : valeurs copiables", () => {
  const crewOf = (g: GameState, id: string) => abilityIndex(g, id, /^Crew/);

  it("707.2 : copier une créature face cachée donne une créature 2/2 sans nom ni capacités", () => {
    let g = toMain(newTestGame(2));
    let hidden: string, mirror: string;
    [g, hidden] = place(g, bear("Morphe", { power: "5", toughness: "5", oracleText: "Flying" }), "battlefield", "p2");
    g.cards[hidden]!.faceDown = true;
    [g, mirror] = place(g, real("Mirage Mirror"), "battlefield");
    g = act2(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    g = resolve2(act2(g, "p1", { type: "activateAbility", cardId: mirror, index: abilityIndex(g, mirror, "becomes a copy"), targets: [{ kind: "card", id: hidden }] }));
    const d = data(g, mirror);
    expect(d.name).toBe("");
    expect(creatureStats(g, g.cards[mirror]!)).toEqual({ power: 2, toughness: 2 });
    expect(d.oracleText).toBe("");
    expect(g.cards[mirror]!.faceDown).toBeFalsy();
  });

  it("707.2 : le niveau d'une Classe n'est pas une valeur copiable (le niveau n'est pas copié)", () => {
    let g = toMain(newTestGame(2));
    let cls: string, mirror: string;
    [g, cls] = place(g, real("Artificer Class"), "hand");
    g = act2(g, "p1", { type: "adjustMana", mana: "U", delta: 4 });
    g = resolve2(act2(g, "p1", { type: "castSpell", cardId: cls }));
    g = resolve2(act2(g, "p1", { type: "activateAbility", cardId: cls, index: abilityIndex(g, cls, "Level 2") }));
    expect(g.cards[cls]!.counters["niveau"]).toBe(2);
    [g, mirror] = place(g, real("Mirage Mirror"), "battlefield");
    g = act2(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    g = resolve2(act2(g, "p1", { type: "activateAbility", cardId: mirror, index: abilityIndex(g, mirror, "becomes a copy"), targets: [{ kind: "card", id: cls }] }));
    expect(data(g, mirror).id).not.toContain("#niveau");
    expect(data(g, mirror).name).toBe("Artificer Class");
  });

  it("707.9d : une exception qui fixe la force et l'endurance retire la capacité qui les définissait", () => {
    let g = toMain(newTestGame(2));
    let mech: string, beast: string;
    [g, mech] = place(g, real("Mindlink Mech"), "battlefield");
    for (let i = 0; i < 3; i++) [g] = place(g, fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [], oracleText: "" }), "battlefield");
    [g, beast] = place(g, bear("Bête", { power: "*", toughness: "*", oracleText: "Bête's power and toughness are each equal to the number of lands you control." }), "battlefield");
    g = act2(g, "p1", { type: "activateAbility", cardId: mech, index: crewOf(g, mech), crew: [beast] });
    g = resolve2(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (pending) g = act2(g, "p1", { type: "chooseTargets", cardId: pending.instanceId, targets: [{ kind: "card", id: beast }] });
    g = resolve2(g);
    expect(data(g, mech).name).toBe("Bête");
    // 4/3 (l'exception), pas « autant que de terrains » (3 force, 3 endurance).
    expect(creatureStats(g, g.cards[mech]!)).toEqual({ power: 4, toughness: 3 });
    expect(data(g, mech).oracleText).not.toContain("equal to");
  });
});
