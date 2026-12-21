import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { createGame } from "../src/setup.js";
import { landPlaysAllowed } from "../src/statics-restrictions.js";
import { grantedAbilityTexts } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, fakeDeck, keepAllHands } from "./helpers.js";
import schemes from "./archenemy-oracle.json" with { type: "json" };

/** Machinations lues par familles de phrases (lot 2 d'Archenemy) : chaque test joue l'Oracle exact de Scryfall. */

type OracleCard = { name: string; typeLine: string; oracleText: string };

function real(name: string): CardData {
  const c = (schemes as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Machination absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: "", manaValue: 0, colors: [], colorIdentity: [] });
}

const FILLER = ["Roots of All Evil", "The Iron Guardian Stirs", "Delight in the Hunt", "Realms Befitting My Majesty", "Every Dream a Nightmare", "I Delight in Your Convulsions", "Know Naught but Fire", "Tooth, Claw, and Tail", "There Is No Refuge", "Make Yourself Useful"];
const NAMES = ["Alice", "Bruno", "Chloé", "David"];

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Partie Archenemy à 4 (p1 archenemy) ; `top` : les machinations du dessus de sa pioche, dans l'ordre. */
function archenemyGame(top: string[]): GameState {
  const deck = [...top, ...FILLER.filter((n) => !top.includes(n))].map(real);
  const g = keepAllHands(createGame({
    id: "t",
    seed: 3,
    mode: "archenemy",
    archenemyId: "p1",
    randomTurnOrder: false,
    players: NAMES.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [], ...(i === 0 ? { schemes: deck } : {}) })),
  }));
  const p = g.players.p1!;
  const byName = (name: string) => p.zones.schemes.find((id) => g.cardData[g.cards[id]!.cardId]!.name === name)!;
  const ordered = top.map(byName);
  p.zones.schemes = [...ordered, ...p.zones.schemes.filter((id) => !ordered.includes(id))];
  return g;
}

/** Met sur le champ de bataille de `playerId` la carte `n` de sa main, devenue `card`. */
function put(g: GameState, playerId: string, card: CardData, n = 0): GameState {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return g;
}

const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);

/** Avance jusqu'à la première phase principale de p1, puis résout la pile ; `targets` répond au choix des cibles, `option` au choix « self or others ». */
function setInMotion(g: GameState, targets: { kind: "card" | "player"; id: string }[] = [], option?: 1 | 2): GameState {
  for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
  return settle(g, targets, option);
}

function settle(g: GameState, targets: { kind: "card" | "player"; id: string }[] = [], option?: 1 | 2): GameState {
  for (let i = 0; i < 80; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets });
      continue;
    }
    const p = pending(g);
    if (p) {
      const options = p.cardChoice!.options;
      const pick = option && options.includes(`choix:Option ${option}`) ? [`choix:Option ${option}`] : options.slice(0, p.cardChoice!.min);
      g = act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: pick });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const creature = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const land = (name: string) => fakeCard(name, { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
const creaturesOf = (g: GameState, id: string) => g.players[id]!.zones.battlefield.filter((c) => /Creature/.test(g.cardData[g.cards[c]!.cardId]!.typeLine));

describe("Archenemy, lot 2 : support", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["This World Belongs to Me", "I Will Savor Your Agony", "Time Bends to My Will", "All in Good Time", "Feed the Machine", "May Civilization Collapse", "Surrender Your Thoughts", "The Fate of the Flammable", "Pay Tribute to Me", "Behold My Grandeur"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });
});

describe("Archenemy : « target opponent chooses self or others »", () => {
  it("Surrender Your Thoughts : « self », l'adversaire ciblé défausse quatre cartes", () => {
    let g = archenemyGame(["Surrender Your Thoughts"]);
    const hands = () => ["p2", "p3", "p4"].map((id) => g.players[id]!.zones.hand.length);
    const [h2, h3, h4] = hands();
    g = setInMotion(g, [{ kind: "player", id: "p2" }], 1);
    expect(hands()).toEqual([h2! - 4, h3, h4]);
  });

  it("Surrender Your Thoughts : « others », chacun des autres adversaires défausse deux cartes", () => {
    let g = archenemyGame(["Surrender Your Thoughts"]);
    const hands = () => ["p2", "p3", "p4"].map((id) => g.players[id]!.zones.hand.length);
    const [h2, h3, h4] = hands();
    g = setInMotion(g, [{ kind: "player", id: "p2" }], 2);
    expect(hands()).toEqual([h2, h3! - 2, h4! - 2]);
  });

  it("le choix revient à l'adversaire ciblé", () => {
    let g = archenemyGame(["Feed the Machine"]);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p1", { type: "nextStep" });
    for (let i = 0; i < 20 && !pending(g); i++) {
      const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
      if (waiting) g = act(g, "p1", { type: "chooseTargets", cardId: waiting.instanceId, targets: [{ kind: "player", id: "p3" }] });
      else if (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    }
    expect(pending(g)!.cardChoice!.playerId).toBe("p3");
    expect(pending(g)!.cardChoice!.label).toMatch(/self/);
  });

  it("Feed the Machine : « others », chacun des autres adversaires sacrifie une créature", () => {
    let g = archenemyGame(["Feed the Machine"]);
    for (const p of ["p2", "p3", "p4"]) {
      g = put(g, p, creature(`Ours ${p}a`), 0);
      g = put(g, p, creature(`Ours ${p}b`), 0);
    }
    g = setInMotion(g, [{ kind: "player", id: "p2" }], 2);
    expect(["p2", "p3", "p4"].map((p) => creaturesOf(g, p).length)).toEqual([2, 1, 1]);
  });
});

describe("Archenemy : autres phrases", () => {
  it("Pay Tribute to Me : avec six terrains, chaque adversaire sacrifie deux créatures", () => {
    let g = archenemyGame(["Pay Tribute to Me"]);
    for (let i = 0; i < 6; i++) g = put(g, "p1", land(`Forêt ${i}`), 0);
    for (const p of ["p2", "p3"]) for (const s of ["a", "b", "c"]) g = put(g, p, creature(`Ours ${p}${s}`), 0);
    g = setInMotion(g);
    expect(["p2", "p3"].map((p) => creaturesOf(g, p).length)).toEqual([1, 1]);
  });

  it("Pay Tribute to Me : sans six terrains, une seule créature", () => {
    let g = archenemyGame(["Pay Tribute to Me"]);
    for (const s of ["a", "b", "c"]) g = put(g, "p2", creature(`Ours ${s}`), 0);
    g = setInMotion(g);
    expect(creaturesOf(g, "p2").length).toBe(2);
  });

  it("This World Belongs to Me : pioche deux cartes et un terrain de plus ce tour", () => {
    let g = archenemyGame(["This World Belongs to Me"]);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p1", { type: "nextStep" });
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    expect(landPlaysAllowed(g, "p1")).toBe(2);
  });

  it("Time Bends to My Will : un tour supplémentaire sans étape de dégagement", () => {
    let g = archenemyGame(["Time Bends to My Will"]);
    g = setInMotion(g);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.log.some((l) => /Alice passe son étape de dégagement/.test(l.message))).toBe(true);
  });

  it("All in Good Time : un tour supplémentaire, sans machination mise en marche pendant ce tour", () => {
    let g = archenemyGame(["All in Good Time", "Roots of All Evil"]);
    g = setInMotion(g);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
    const before = g.players.p1!.zones.schemes.length;
    g = setInMotion(g);
    expect(g.players.p1!.zones.schemes.length).toBe(before);
    expect(g.log.some((l) => /Aucune machination ne peut être mise en marche/.test(l.message))).toBe(true);
    // Le tour normal suivant de l'archenemy en remet une en marche.
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
  });

  it("Time Bends to My Will : le tour normal d'après redégage normalement", () => {
    let g = archenemyGame(["Time Bends to My Will"]);
    g = setInMotion(g);
    g = endTurn(g, "p1");
    g = setInMotion(g);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p1!.skipUntapSteps).toBeUndefined();
    expect(g.extraTurnRules).toBeUndefined();
  });
});

/** Machination face visible de p1, mise en marche en tête de pioche puis résolue. */
const faceUp = (g: GameState) => g.players.p1!.zones.command.map((c) => g.cardData[g.cards[c]!.cardId]!.name).filter((n) => !/Commander$/.test(n));
const abandoned = (g: GameState, name: string) => g.log.some((l) => l.message.includes(`abandonne la machination ${name}`));
/** Termine le tour du joueur actif, en résolvant ce qui se déclenche en chemin. */
function passTurn(g: GameState): GameState {
  const active = g.turn.activePlayerId;
  for (let i = 0; i < 8 && g.turn.activePlayerId === active; i++) g = settle(endTurn(g, active));
  return g;
}
/** Va jusqu'à l'étape de fin du tour en cours, et résout ce qui s'y déclenche. */
function toEndStep(g: GameState): GameState {
  for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
  return settle(g);
}

describe("Archenemy : conditions d'abandon des machinations « Ongoing »", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["Because I Have Willed It", "Dark Wings Bring Your Downfall", "Mine Is the Only Truth", "Nothing Can Stop Me Now", "You Cannot Hide from Me", "I Know All, I See All", "I Am Untouchable", "My Champion Stands Supreme"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  it("Nothing Can Stop Me Now : abandonnée à l'étape de fin si l'archenemy a subi 5 blessures ce tour, pas avant", () => {
    let g = setInMotion(archenemyGame(["Nothing Can Stop Me Now"]));
    expect(faceUp(g)).toEqual(["Nothing Can Stop Me Now"]);
    g = structuredClone(g);
    g.players.p1!.damageTakenThisTurn = { turn: g.turn.number, total: 4 };
    g = toEndStep(g);
    expect(abandoned(g, "Nothing Can Stop Me Now")).toBe(false);
    g = endTurn(g, "p1");
    g = structuredClone(g);
    g.players.p1!.damageTakenThisTurn = { turn: g.turn.number, total: 5 };
    g = toEndStep(g);
    expect(abandoned(g, "Nothing Can Stop Me Now")).toBe(true);
    expect(faceUp(g)).toEqual([]);
  });

  it("Dark Wings Bring Your Downfall : abandonnée quand deux créatures de l'archenemy sont mortes ce tour", () => {
    let g = archenemyGame(["Dark Wings Bring Your Downfall"]);
    g = put(g, "p1", creature("Ours A"), 0);
    g = put(g, "p1", creature("Ours B"), 0);
    g = setInMotion(g);
    for (const id of creaturesOf(g, "p1")) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    g = toEndStep(g);
    expect(abandoned(g, "Dark Wings Bring Your Downfall")).toBe(true);
  });

  it("You Cannot Hide from Me : abandonnée à l'étape de fin d'un adversaire sous la moitié de ses PV de départ", () => {
    let g = setInMotion(archenemyGame(["You Cannot Hide from Me"]));
    g = passTurn(g);
    expect(g.turn.activePlayerId).not.toBe("p1");
    g = toEndStep(g);
    expect(abandoned(g, "You Cannot Hide from Me")).toBe(false);
    g = passTurn(g);
    g = passTurn(setInMotion(g));
    g = act(g, "p1", { type: "adjustLife", playerId: g.turn.activePlayerId, delta: -31 });
    g = toEndStep(g);
    expect(abandoned(g, "You Cannot Hide from Me")).toBe(true);
  });

  it("I Know All, I See All : l'archenemy dégage ses permanents pendant l'étape de dégagement adverse", () => {
    let g = archenemyGame(["I Know All, I See All"]);
    g = put(g, "p1", land("Forêt"), 0);
    g = setInMotion(g);
    const forest = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Forêt")!;
    g = act(g, "p1", { type: "setTapped", cardIds: [forest], tapped: true });
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).not.toBe("p1");
    expect(g.cards[forest]!.tapped).toBeFalsy();
  });

  it("My Champion Stands Supreme : le commandant a la garde {2} ; abandonnée quand il quitte le champ de bataille", () => {
    let g = archenemyGame(["My Champion Stands Supreme"]);
    const cmd = g.players.p1!.zones.command.find((id) => g.cards[id]!.isCommander)!;
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "battlefield", force: true });
    g = setInMotion(g);
    expect(grantedAbilityTexts(g, g.cards[cmd]!)).toContain("Ward {2}");
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "exile" });
    g = act(g, "p1", { type: "commanderZone", cardId: cmd, accept: false });
    g = settle(g);
    expect(abandoned(g, "My Champion Stands Supreme")).toBe(true);
  });
});
