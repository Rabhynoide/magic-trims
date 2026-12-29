import { describe, expect, it } from "vitest";
import { cardSupport, type Target } from "../src/effects.js";
import { createGame } from "../src/setup.js";
import { viewFor } from "../src/view.js";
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
function archenemyGame(top: string[], settings: { sharedTeamLife?: boolean } = {}): GameState {
  const deck = [...top, ...FILLER.filter((n) => !top.includes(n))].map(real);
  const g = keepAllHands(createGame({
    id: "t",
    seed: 3,
    mode: "archenemy",
    settings,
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
function setInMotion(g: GameState, targets: Target[] = [], option?: 1 | 2): GameState {
  for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
  return settle(g, targets, option);
}

function settle(g: GameState, targets: Target[] = [], option?: 1 | 2): GameState {
  for (let i = 0; i < 80; i++) {
    if (g.replacementChoice || g.stack.some((id) => g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
      continue;
    }
    // Machination modale (My Wings Enfold All) : `option` choisit le mode (1 par défaut).
    const modal = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
    if (modal) {
      g = act(g, modal.controllerId, { type: "chooseModes", cardId: modal.instanceId, modes: [(option ?? 1) - 1] });
      continue;
    }
    // « You may choose new targets for the copy » : la copie garde ses cibles.
    const copy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copy) {
      g = act(g, copy.retargetBy ?? copy.controllerId, { type: "chooseTargets", cardId: copy.instanceId, targets: copy.targets ?? [] });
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
  for (let i = 0; i < 24 && g.turn.step !== "end"; i++) g = g.stack.length > 0 ? settle(g) : act(g, g.turn.activePlayerId, { type: "nextStep" });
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

const named = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === name);

describe("Archenemy, lot 4 : machinations à effet unique", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["Approach My Molten Realm", "All Shall Smolder in My Wake", "Rotted Ones, Lay Siege", "For Each of You, a Gift", "The Mighty Will Fall", "Mortal Flesh Is Weak"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  it("Approach My Molten Realm : les blessures sont doublées jusqu'au prochain tour de l'archenemy", () => {
    let g = archenemyGame(["Approach My Molten Realm"]);
    g = setInMotion(g);
    // Pendant le tour de l'équipe adverse (après la fin du tour de l'archenemy) : un Éclair de p2 inflige 6 blessures à l'archenemy.
    g = passTurn(g);
    expect(g.turn.activePlayerId).toBe("p2");
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p2", { type: "nextStep" });
    g = structuredClone(g);
    const spell = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[spell]!.cardId] = { ...fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] }), id: g.cards[spell]!.cardId };
    g = act(g, "p2", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] });
    const life = g.players.p1!.life;
    g = settle(g);
    expect(life - g.players.p1!.life).toBe(6);
    // Au début du tour suivant de l'archenemy, l'effet prend fin.
    for (let i = 0; i < 4 && g.turn.activePlayerId !== "p1"; i++) g = passTurn(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.damageModifiers ?? []).toEqual([]);
  });

  it("All Shall Smolder in My Wake : détruit jusqu'à un artefact, un enchantement et un terrain non de base", () => {
    let g = archenemyGame(["All Shall Smolder in My Wake"]);
    g = put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 0);
    g = put(g, "p2", fakeCard("Malédiction", { typeLine: "Enchantment", manaCost: "{1}{B}", manaValue: 2 }), 0);
    g = put(g, "p3", fakeCard("Tour", { typeLine: "Land", oracleText: "{T}: Add {C}.", manaCost: "", manaValue: 0 }), 0);
    const ids = [named(g, "p2", "Bibelot")[0]!, named(g, "p2", "Malédiction")[0]!, named(g, "p3", "Tour")[0]!];
    g = setInMotion(g, ids.map((id) => ({ kind: "card" as const, id })));
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
  });

  it("All Shall Smolder in My Wake : sans artefact en jeu, l'enchantement seul ou le terrain seul peuvent être visés", () => {
    const table = () => {
      const g = put(archenemyGame(["All Shall Smolder in My Wake"]), "p2", fakeCard("Malédiction", { typeLine: "Enchantment", manaCost: "{1}{B}", manaValue: 2 }), 0);
      return put(g, "p3", fakeCard("Tour", { typeLine: "Land", oracleText: "{T}: Add {C}.", manaCost: "", manaValue: 0 }), 0);
    };
    const zones = (slots: number[]) => {
      const g = table();
      const ids = [named(g, "p2", "Malédiction")[0]!, named(g, "p3", "Tour")[0]!];
      const end = setInMotion(g, slots.map((slot) => ({ kind: "card" as const, id: ids[slot - 1]!, slot })));
      return ids.map((id) => end.cards[id]!.zone);
    };
    expect(zones([1])).toEqual(["graveyard", "battlefield"]);
    expect(zones([2])).toEqual(["battlefield", "graveyard"]);
    expect(zones([1, 2])).toEqual(["graveyard", "graveyard"]);
    // L'enchantement ne peut pas prendre la place de l'artefact.
    const g = table();
    expect(() => setInMotion(g, [{ kind: "card", id: named(g, "p2", "Malédiction")[0]! }])).toThrow(/Cible invalide/);
  });

  it("Rotted Ones, Lay Siege : un Zombie par adversaire, obligé d'attaquer ce joueur à chaque combat", async () => {
    const { forcedPlayerAttackFor } = await import("../src/reducer-tour.js");
    let g = archenemyGame(["Rotted Ones, Lay Siege"]);
    g = setInMotion(g);
    const zombies = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(zombies.length).toBe(3);
    expect(zombies.map((id) => forcedPlayerAttackFor(g, id)).sort()).toEqual(["p2", "p3", "p4"]);
    // Toujours vrai au tour suivant de l'archenemy.
    for (let i = 0; i < 5 && (g.turn.activePlayerId === "p1" || i === 0); i++) g = passTurn(g);
    for (let i = 0; i < 4 && g.turn.activePlayerId !== "p1"; i++) g = passTurn(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(zombies.map((id) => forcedPlayerAttackFor(g, id)).sort()).toEqual(["p2", "p3", "p4"]);
  });

  it("The Mighty Will Fall : l'adversaire au plus de points de vie perd 7 points de vie", () => {
    let g = archenemyGame(["The Mighty Will Fall"], { sharedTeamLife: false });
    g = act(g, "p3", { type: "adjustLife", playerId: "p3", delta: 5 });
    const before = ["p2", "p3", "p4"].map((p) => g.players[p]!.life);
    g = setInMotion(g);
    expect(["p2", "p3", "p4"].map((p) => g.players[p]!.life)).toEqual([before[0], before[1]! - 7, before[2]]);
  });

  it("The Mighty Will Fall : à égalité, l'archenemy choisit", () => {
    let g = archenemyGame(["The Mighty Will Fall"], { sharedTeamLife: false });
    g = act(g, "p2", { type: "adjustLife", playerId: "p2", delta: 5 });
    g = act(g, "p4", { type: "adjustLife", playerId: "p4", delta: 5 });
    g = setInMotion(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p4" });
    g = settle(g);
    expect(g.players.p4!.life).toBe(g.players.p2!.life - 7);
  });

  it("Mortal Flesh Is Weak : le total de vie de chaque adversaire devient le plus bas d'entre eux", () => {
    let g = archenemyGame(["Mortal Flesh Is Weak"], { sharedTeamLife: false });
    g = act(g, "p3", { type: "adjustLife", playerId: "p3", delta: -12 });
    g = act(g, "p4", { type: "adjustLife", playerId: "p4", delta: 3 });
    g = setInMotion(g);
    const low = g.players.p3!.life;
    expect(["p2", "p3", "p4"].map((p) => g.players[p]!.life)).toEqual([low, low, low]);
    expect(g.players.p1!.life).not.toBe(low);
  });
});

/** Remplace les cartes du dessus de la bibliothèque de `playerId` (la première est celle du dessus). */
function setTop(g: GameState, playerId: string, cards: CardData[]): GameState {
  g = structuredClone(g);
  cards.forEach((card, i) => {
    const cardId = g.cards[g.players[playerId]!.zones.library[i]!]!.cardId;
    g.cardData[cardId] = { ...card, id: cardId };
  });
  return g;
}

describe("Archenemy, lot 5 : machinations à effet unique", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["Only Blood Ends Your Nightmares", "Your Fate Is Thrice Sealed", "Every Hope Shall Vanish", "The Pieces Are Coming Together", "Your Mistake Is My Triumph"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  it("Only Blood Ends Your Nightmares : qui n'a pas sacrifié de créature défausse deux cartes", () => {
    let g = archenemyGame(["Only Blood Ends Your Nightmares"]);
    g = put(g, "p2", creature("Ours"), 0);
    const hands = ["p2", "p3", "p4"].map((p) => g.players[p]!.zones.hand.length);
    g = setInMotion(g);
    expect(creaturesOf(g, "p2").length).toBe(0);
    expect(["p2", "p3", "p4"].map((p) => g.players[p]!.zones.hand.length)).toEqual([hands[0], hands[1]! - 2, hands[2]! - 2]);
  });

  it("Your Fate Is Thrice Sealed : les terrains révélés sur le champ de bataille, le reste en main", () => {
    let g = archenemyGame(["Your Fate Is Thrice Sealed"]);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p1", { type: "nextStep" });
    g = setTop(g, "p1", [land("Forêt A"), creature("Ours"), land("Forêt B")]);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(named(g, "p1", "Forêt A").length + named(g, "p1", "Forêt B").length).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ours")).toBe(true);
  });

  it("Every Hope Shall Vanish : l'archenemy choisit une carte non-terrain dans chaque main, qui est défaussée", () => {
    let g = archenemyGame(["Every Hope Shall Vanish"]);
    const hands = ["p2", "p3", "p4"].map((p) => g.players[p]!.zones.hand.length);
    g = setInMotion(g);
    expect(["p2", "p3", "p4"].map((p) => g.players[p]!.zones.hand.length)).toEqual(hands.map((n) => n - 1));
  });

  it("The Pieces Are Coming Together : les sorts d'artefact coûtent {2} de moins ce tour seulement", async () => {
    const { costReductions } = await import("../src/statics-couts.js");
    let g = archenemyGame(["The Pieces Are Coming Together"]);
    g = setInMotion(g);
    expect(costReductions(g, "p1", { typeLine: "Artifact", colors: [] }).generic).toBe(2);
    expect(costReductions(g, "p1", { typeLine: "Creature — Bear", colors: ["G"] }).generic).toBe(0);
    expect(costReductions(g, "p2", { typeLine: "Artifact", colors: [] }).generic).toBe(0);
    g = passTurn(g);
    expect(costReductions(g, "p1", { typeLine: "Artifact", colors: [] }).generic).toBe(0);
  });

  it("Your Mistake Is My Triumph : une carte de permanent meulée, de n'importe quel joueur, arrive sous le contrôle de l'archenemy", () => {
    let g = archenemyGame(["Your Mistake Is My Triumph"]);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p1", { type: "nextStep" });
    const instant = fakeCard("Sort", { typeLine: "Instant", manaCost: "{U}", manaValue: 1 });
    for (const p of ["p1", "p3", "p4"]) g = setTop(g, p, [instant, instant, instant]);
    g = setTop(g, "p2", [instant, creature("Ours de Bruno"), instant]);
    const bear = g.players.p2!.zones.library[1]!;
    g = settle(g);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.controllerId).toBe("p1");
  });
});

describe("Archenemy, lot 6 : machinations à effet unique", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["You Will Know True Suffering", "My Wealth Will Bury You", "Power Without Equal"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  it("You Will Know True Suffering : blessures égales à la valeur de mana du commandant, sauf aux commandants", () => {
    let g = archenemyGame(["You Will Know True Suffering"]);
    g = structuredClone(g);
    const mine = g.players.p1!.zones.command.find((id) => g.cards[id]!.isCommander)!;
    g.cardData[g.cards[mine]!.cardId] = { ...g.cardData[g.cards[mine]!.cardId]!, manaValue: 2 };
    g = put(g, "p2", creature("Ours"), 0);
    const theirs = g.players.p2!.zones.command.find((id) => g.cards[id]!.isCommander)!;
    g.cardData[g.cards[theirs]!.cardId] = { ...g.cardData[g.cards[theirs]!.cardId]!, typeLine: "Legendary Creature — Elf", power: "2", toughness: "2" };
    g = act(g, "p2", { type: "moveCard", cardId: theirs, to: "battlefield", force: true });
    g = setInMotion(g);
    expect(named(g, "p2", "Ours")).toEqual([]);
    expect(g.cards[theirs]!.zone).toBe("battlefield");
    expect(g.cards[theirs]!.damage ?? 0).toBe(0);
  });

  it("My Wealth Will Bury You : au moins quatre Trésors", () => {
    let g = archenemyGame(["My Wealth Will Bury You"]);
    g = put(g, "p2", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 0);
    g = setInMotion(g);
    expect(named(g, "p1", "Treasure").length).toBe(4);
  });

  it("My Wealth Will Bury You : un Trésor par artefact et enchantement adverse au-delà de quatre", () => {
    let g = archenemyGame(["My Wealth Will Bury You"]);
    for (const p of ["p2", "p3", "p4"]) for (const n of ["A", "B"]) g = put(g, p, fakeCard(`Bibelot ${n}`, { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 0);
    g = setInMotion(g);
    expect(named(g, "p1", "Treasure").length).toBe(6);
  });

  it("Power Without Equal : avec six terrains, lance jusqu'à trois sorts de sa main sans payer leur coût", () => {
    let g = archenemyGame(["Power Without Equal"]);
    for (let i = 0; i < 6; i++) g = put(g, "p1", land(`Forêt ${i}`), 0);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, "p1", { type: "nextStep" });
    for (let i = 0; i < 20 && !g.pendingCast; i++) {
      if (!g.priority || g.stack.length === 0) break;
      g = act(g, g.priority.playerId, { type: "passPriority" });
    }
    // Les sorts sont choisis l'un après l'autre, pendant la résolution (608.2g) : toute la main est proposée, trois lancers au plus.
    expect(g.pendingCast?.left).toBe(3);
    expect([g.pendingCast!.cardId, ...(g.pendingCast!.queue ?? [])].length).toBeGreaterThanOrEqual(2);
    expect(g.players.p1!.untilNextTurn?.noMaxHandSize).toBe(true);
  });
});

describe("Archenemy, lot 7 : « unless you discard a card or pay 3 life »", () => {
  /** Met Fear My Authority en marche, puis va jusqu'à l'entretien suivant de l'archenemy (déclencheur en attente de réponse). */
  function toNextUpkeep(): { g: GameState; trigger: string } {
    let g = archenemyGame(["Fear My Authority"]);
    g = setInMotion(g);
    g = passTurn(g);
    for (let i = 0; i < 6 && g.turn.activePlayerId !== "p1"; i++) g = passTurn(g);
    for (let i = 0; i < 20; i++) {
      const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      if (waiting) return { g, trigger: waiting.instanceId };
      if (g.triggerOrder?.length) {
        g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
        continue;
      }
      if (!g.priority) break;
      g = act(g, g.priority.playerId, g.stack.length > 0 ? { type: "passPriority" } : { type: "nextStep" });
    }
    throw new Error("Pas de déclencheur d'entretien en attente");
  }

  it("Fear My Authority est entièrement gérée", () => {
    expect(cardSupport(real("Fear My Authority")).level).toBe("full");
  });

  it("payer 3 PV garde la machination", () => {
    let { g, trigger } = toNextUpkeep();
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life - 3);
    expect(faceUp(g)).toContain("Fear My Authority");
  });

  it("défausser une carte garde la machination", () => {
    let { g, trigger } = toNextUpkeep();
    const hand = g.players.p1!.zones.hand.length;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true, choice: g.players.p1!.zones.hand[0]! });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
    expect(g.players.p1!.life).toBe(life);
    expect(faceUp(g)).toContain("Fear My Authority");
  });

  it("ne rien payer abandonne la machination", () => {
    let { g, trigger } = toNextUpkeep();
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: false });
    g = settle(g);
    expect(abandoned(g, "Fear My Authority")).toBe(true);
  });
});

describe("Archenemy, lot 8 : « they may sacrifice … If they do » et « If you control no creatures, instead »", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["My Forces Are Innumerable", "My Followers Ascend"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  function forcesAtTeamEndStep(): GameState {
    let g = archenemyGame(["My Forces Are Innumerable"]);
    for (const s of ["A", "B"]) g = put(g, "p3", creature(`Ours ${s}`), 0);
    g = setInMotion(g);
    g = passTurn(g);
    expect(g.turn.activePlayerId).toBe("p2");
    return toEndStep(g);
  }

  it("My Forces Are Innumerable : un adversaire de l'équipe sacrifie deux créatures, la machination est abandonnée", () => {
    let g = forcesAtTeamEndStep();
    expect(g.replacementChoice?.playerId).toBe("p3");
    const [a, b] = named(g, "p3", "Ours A").concat(named(g, "p3", "Ours B"));
    g = act(g, "p3", { type: "chooseReplacement", optionId: a! });
    g = act(g, "p3", { type: "chooseReplacement", optionId: b! });
    g = settle(g);
    expect(creaturesOf(g, "p3")).toEqual([]);
    expect(abandoned(g, "My Forces Are Innumerable")).toBe(true);
  });

  it("My Forces Are Innumerable : sans sacrifice, la machination reste", () => {
    let g = forcesAtTeamEndStep();
    g = act(g, "p3", { type: "chooseReplacement", optionId: "none" });
    g = settle(g);
    expect(creaturesOf(g, "p3").length).toBe(2);
    expect(abandoned(g, "My Forces Are Innumerable")).toBe(false);
    expect(faceUp(g)).toContain("My Forces Are Innumerable");
  });

  it("My Followers Ascend : cinq marqueurs +1/+1, vol et vigilance sur une créature de l'archenemy", async () => {
    const { hasKeyword } = await import("../src/combat.js");
    let g = archenemyGame(["My Followers Ascend"]);
    g = put(g, "p1", creature("Ours"), 0);
    g = setInMotion(g);
    const bear = g.cards[named(g, "p1", "Ours")[0]!]!;
    expect(bear.counters["+1/+1"]).toBe(5);
    expect(hasKeyword(g, bear, "Flying")).toBe(true);
    expect(named(g, "p1", "Scarecrow Token").length + g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(0);
  });

  it("My Followers Ascend : sans créature, un Épouvantail 4/4 à la place", () => {
    let g = archenemyGame(["My Followers Ascend"]);
    g = setInMotion(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(1);
  });
});

describe("Archenemy, lot 9 : lancer « If you do », adversaire au plus de vie, cimetière ciblé, copie retardée", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["I Am Duskmourn", "Your Inescapable Doom", "Into the Earthen Maw", "My Wings Enfold All"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const sorcery = (name: string) => fakeCard(name, { typeLine: "Sorcery", oracleText: "Draw two cards.", manaCost: "{5}{U}", manaValue: 6, colors: ["U"] });
  const bolt = () => fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
  /** Remplace la carte `n` de la main de `playerId` par `card` ; renvoie la partie et l'identifiant de la carte. */
  function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
    g = structuredClone(g);
    const id = g.players[playerId]!.zones.hand[n]!;
    g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
    return [g, id];
  }
  function duskmournAtEndStep(): [GameState, string] {
    let g = archenemyGame(["I Am Duskmourn"]);
    g = setInMotion(g);
    let id: string;
    [g, id] = inHand(g, "p1", sorcery("Grande Divination"));
    for (let i = 0; i < 16 && !pending(g); i++) {
      const deciding = g.stack.map((s) => g.cards[s]!).find((c) => c.ability?.awaitingDecision);
      if (deciding) g = act(g, "p1", { type: "decideOptional", cardId: deciding.instanceId, accept: true });
      else g = g.priority && g.stack.length > 0 ? act(g, g.priority.playerId, { type: "passPriority" }) : act(g, "p1", { type: "nextStep" });
    }
    expect(pending(g)?.cardChoice?.options).toContain(id);
    return [g, id];
  }

  it("I Am Duskmourn : le sort de la main est lancé gratuitement, puis la machination est abandonnée", () => {
    let [g, id] = duskmournAtEndStep();
    const p = pending(g)!;
    g = act(g, "p1", { type: "chooseCards", cardId: p.instanceId, cardIds: [id] });
    expect(g.pendingCast?.cardId).toBe(id);
    g = act(g, "p1", { type: "castSpell", cardId: id });
    expect(abandoned(g, "I Am Duskmourn")).toBe(true);
    expect(faceUp(g)).not.toContain("I Am Duskmourn");
  });

  it("I Am Duskmourn : sans lancer, la machination reste", () => {
    let [g, id] = duskmournAtEndStep();
    const p = pending(g)!;
    g = act(g, "p1", { type: "chooseCards", cardId: p.instanceId, cardIds: [id] });
    g = act(g, "p1", { type: "declineCast", cardId: id });
    g = settle(g);
    expect(abandoned(g, "I Am Duskmourn")).toBe(false);
    expect(faceUp(g)).toContain("I Am Duskmourn");
  });

  it("Your Inescapable Doom : un marqueur de plus à chaque étape de fin, autant de blessures à l'adversaire au plus de vie", () => {
    let g = archenemyGame(["Your Inescapable Doom"], { sharedTeamLife: false });
    g = act(g, "p3", { type: "adjustLife", playerId: "p3", delta: 5 });
    g = setInMotion(g);
    const before = ["p2", "p3", "p4"].map((p) => g.players[p]!.life);
    g = toEndStep(g);
    expect(["p2", "p3", "p4"].map((p) => g.players[p]!.life)).toEqual([before[0], before[1]! - 1, before[2]]);
    g = passTurn(g);
    for (let i = 0; i < 4 && g.turn.activePlayerId !== "p1"; i++) g = passTurn(g);
    // La machination suivante se met en marche à ce tour : sa capacité se résout avant d'avancer.
    for (let i = 0; i < 20 && g.turn.step !== "end"; i++) g = g.stack.length > 0 ? settle(g) : act(g, "p1", { type: "nextStep" });
    g = settle(g);
    expect(g.players.p3!.life).toBe(before[1]! - 3);
  });

  it("Into the Earthen Maw : une créature volante, une créature sans vol et le cimetière d'un adversaire exilés", () => {
    let g = archenemyGame(["Into the Earthen Maw"]);
    g = put(g, "p2", fakeCard("Oiseau", { typeLine: "Creature — Bird", power: "1", toughness: "1", manaCost: "{W}", manaValue: 1, oracleText: "Flying" }), 0);
    g = put(g, "p3", creature("Ours"), 0);
    g = act(g, "p4", { type: "moveCard", cardId: g.players.p4!.zones.hand[0]!, to: "graveyard", force: true });
    expect(g.players.p4!.zones.graveyard.length).toBe(1);
    const bird = named(g, "p2", "Oiseau")[0]!;
    const bear = named(g, "p3", "Ours")[0]!;
    g = setInMotion(g, [{ kind: "card", id: bird }, { kind: "card", id: bear }, { kind: "player", id: "p4" }]);
    expect(g.cards[bird]?.zone).toBe("exile");
    expect(g.cards[bear]?.zone).toBe("exile");
    expect(g.players.p4!.zones.graveyard).toEqual([]);
  });

  it("Into the Earthen Maw : le cimetière seul, ou la créature sans vol seule", () => {
    let g = put(archenemyGame(["Into the Earthen Maw"]), "p3", creature("Ours"), 0);
    g = act(g, "p4", { type: "moveCard", cardId: g.players.p4!.zones.hand[0]!, to: "graveyard", force: true });
    const bear = named(g, "p3", "Ours")[0]!;
    const yard = setInMotion(g, [{ kind: "player", id: "p4", slot: 2 }]);
    expect(yard.players.p4!.zones.graveyard).toEqual([]);
    expect(yard.cards[bear]?.zone).toBe("battlefield");
    const alone = setInMotion(g, [{ kind: "card", id: bear, slot: 1 }]);
    expect(alone.cards[bear]?.zone).toBe("exile");
    expect(alone.players.p4!.zones.graveyard.length).toBe(1);
  });

  it("My Wings Enfold All : ce tour, chaque éphémère lancé est copié", () => {
    let g = archenemyGame(["My Wings Enfold All"], { sharedTeamLife: false });
    g = setInMotion(g, [], 2);
    let id: string;
    [g, id] = inHand(g, "p1", bolt());
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(life - g.players.p2!.life).toBe(6);
  });

  it("My Wings Enfold All : ou piocher deux cartes", () => {
    let g = archenemyGame(["My Wings Enfold All"]);
    for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    const hand = g.players.p1!.zones.hand.length;
    g = settle(g, [], 1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });
});

describe("Archenemy, lot 10 : « you may pay {X}. If you do, … »", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["Every Last Vestige Shall Rot", "Which of You Burns Brightest?"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const deciding = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  /** Résout jusqu'à la demande de paiement, avec `mana` rouges dans la réserve de p1. */
  function askedToPay(g: GameState, mana: number, targets: { kind: "card" | "player"; id: string }[]): GameState {
    g = setInMotion(g, targets);
    expect(deciding(g)).toBeDefined();
    return act(g, "p1", { type: "adjustMana", mana: "R", delta: mana });
  }
  const answer = (g: GameState, accept: boolean, x?: number) => settle(act(g, "p1", { type: "decideOptional", cardId: deciding(g).instanceId, accept, ...(x !== undefined ? { x } : {}) }));
  const walker = () => fakeCard("Liliana", { typeLine: "Legendary Planeswalker — Liliana", manaCost: "{2}{B}", manaValue: 3, loyalty: "5" });

  it("Every Last Vestige Shall Rot : seuls les permanents non-terrain du joueur ciblé de valeur X ou moins vont sous la bibliothèque", () => {
    let g = archenemyGame(["Every Last Vestige Shall Rot"]);
    g = put(g, "p2", creature("Ours"), 0);
    g = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaCost: "{4}{G}", manaValue: 5 }), 0);
    g = put(g, "p2", land("Forêt"), 0);
    g = put(g, "p3", creature("Ours"), 0);
    const before = g.players.p2!.zones.library.length;
    g = answer(askedToPay(g, 2, [{ kind: "player", id: "p2" }]), true, 2);
    // Une carte qui rejoint une zone cachée devient un nouvel objet : on la retrouve par son nom, au-dessous.
    expect(named(g, "p2", "Ours")).toEqual([]);
    const library = g.players.p2!.zones.library.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(library.length).toBe(before + 1);
    expect(library.indexOf("Ours")).toBe(library.length - 1);
    expect(named(g, "p2", "Géant").length).toBe(1);
    expect(named(g, "p2", "Forêt").length).toBe(1);
    expect(named(g, "p3", "Ours").length).toBe(1);
    expect(g.players.p1!.manaPool.R).toBe(0);
  });

  it("Every Last Vestige Shall Rot : sans payer, rien ne bouge", () => {
    let g = archenemyGame(["Every Last Vestige Shall Rot"]);
    g = put(g, "p2", creature("Ours"), 0);
    g = answer(askedToPay(g, 2, [{ kind: "player", id: "p2" }]), false);
    expect(named(g, "p2", "Ours").length).toBe(1);
    expect(g.players.p1!.manaPool.R).toBe(2);
  });

  it("Which of You Burns Brightest? : X blessures à l'adversaire et à chacune de ses créatures", () => {
    let g = archenemyGame(["Which of You Burns Brightest?"], { sharedTeamLife: false });
    g = put(g, "p2", creature("Ours"), 0);
    g = put(g, "p3", creature("Ours"), 0);
    const life = g.players.p2!.life;
    g = answer(askedToPay(g, 3, [{ kind: "player", id: "p2" }]), true, 3);
    expect(g.players.p2!.life).toBe(life - 3);
    expect(named(g, "p2", "Ours")).toEqual([]);
    expect(named(g, "p3", "Ours").length).toBe(1);
  });

  it("Which of You Burns Brightest? : planeswalker ciblé, les créatures de son contrôleur sont touchées, pas ce joueur", () => {
    let g = archenemyGame(["Which of You Burns Brightest?"], { sharedTeamLife: false });
    g = put(g, "p2", creature("Ours"), 0);
    g = put(g, "p2", walker(), 0);
    const liliana = named(g, "p2", "Liliana")[0]!;
    g = structuredClone(g);
    g.cards[liliana]!.counters.loyalty = 5;
    const life = g.players.p2!.life;
    g = answer(askedToPay(g, 2, [{ kind: "card", id: liliana }]), true, 2);
    expect(g.cards[liliana]!.counters.loyalty).toBe(3);
    expect(named(g, "p2", "Ours")).toEqual([]);
    expect(g.players.p2!.life).toBe(life);
  });

  it("X plafonné : « X can't be greater than the amount of life you gained this turn » (Shanna)", async () => {
    const { payXMax } = await import("../src/index.js");
    const shanna = fakeCard("Shanna", { typeLine: "Creature — Human", power: "2", toughness: "3", manaCost: "{G}{W}{U}", manaValue: 3, oracleText: "Lifelink\nAt the beginning of your end step, you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn." });
    let g = archenemyGame(["Behold the Power of Destruction"]);
    g = put(g, "p1", shanna, 0);
    g = setInMotion(g, [{ kind: "player", id: "p2" }]);
    g = structuredClone(g);
    g.players.p1!.lifeGainedThisTurn = { turn: g.turn.number, amount: 2 };
    for (let i = 0; i < 20 && !deciding(g); i++) g = g.stack.length > 0 ? settle(g) : act(g, "p1", { type: "nextStep" });
    const { stackTrigger } = await import("../src/triggers.js");
    const card = deciding(g);
    expect(payXMax(g, card, stackTrigger(g.cardData[card.cardId], card.ability!)!)).toBe(2);
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 4 });
    expect(() => answer(g, true, 3)).toThrow(/entre 0 et 2/);
    const hand = g.players.p1!.zones.hand.length;
    expect(answer(g, true, 2).players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("le bot paie le plus grand X possible", async () => {
    const { stackDecision } = await import("../src/bot.js");
    let g = archenemyGame(["Which of You Burns Brightest?"], { sharedTeamLife: false });
    g = askedToPay(g, 3, [{ kind: "player", id: "p2" }]);
    expect(stackDecision(g, "p1")).toMatchObject({ type: "decideOptional", accept: true, x: 3 });
  });
});

describe("Archenemy, lot 11 : « the chosen player »", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["Bow to My Command", "Imprison This Insolent Wretch"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const scheme = (g: GameState, name: string) => g.cards[g.players.p1!.zones.command.find((id) => g.cardData[g.cards[id]!.cardId]!.name === name)!]!;
  const big = (name: string, power: string) => fakeCard(name, { typeLine: "Creature — Giant", power, toughness: "5", manaCost: "{4}{G}", manaValue: 5 });
  /** Avance jusqu'à la question du choix de l'adversaire, puis choisit `who`. */
  function chosen(name: string, who: string, prepare: (g: GameState) => GameState = (g) => g): GameState {
    let g = prepare(archenemyGame([name], { sharedTeamLife: false }));
    for (let i = 0; i < 20 && !g.replacementChoice; i++) g = g.stack.length > 0 ? settle(g) : act(g, "p1", { type: "nextStep" });
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id)).toEqual(["p2", "p3", "p4"]);
    g = settle(act(g, "p1", { type: "chooseReplacement", optionId: who }));
    expect(scheme(g, name).chosenPlayers).toEqual([who]);
    return g;
  }

  it("Bow to My Command : les créatures du joueur choisi n'attaquent ni l'archenemy ni ses planeswalkers", async () => {
    const { cantAttackPlayer } = await import("../src/combat.js");
    const g = chosen("Bow to My Command", "p3", (x) => {
      x = put(put(x, "p2", creature("Ours"), 0), "p3", creature("Ours"), 0);
      return put(x, "p1", fakeCard("Liliana", { typeLine: "Legendary Planeswalker — Liliana", manaCost: "{2}{B}", manaValue: 3, loyalty: "5" }), 0);
    });
    const [free, held] = [g.cards[named(g, "p2", "Ours")[0]!]!, g.cards[named(g, "p3", "Ours")[0]!]!];
    const pw = named(g, "p1", "Liliana")[0]!;
    expect(cantAttackPlayer(g, held, "p1")).toMatch(/ne peuvent pas attaquer/);
    expect(cantAttackPlayer(g, held, "p1", pw)).toMatch(/ne peuvent pas attaquer/);
    expect(cantAttackPlayer(g, free, "p1")).toBeNull();
  });

  /** Bow to My Command, à l'étape de fin des adversaires : p2 a une force de 5, p3 une force de 4. */
  function bowAtEnd(): GameState {
    let g = chosen("Bow to My Command", "p3", (x) => put(put(x, "p2", big("Géant", "5"), 0), "p3", big("Ogre", "4"), 0));
    g = passTurn(g);
    return settle(toEndStep(g));
  }

  it("Bow to My Command : l'équipe adverse engage ensemble une force de 8 ou plus, la machination est abandonnée", () => {
    let g = bowAtEnd();
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: named(g, "p2", "Géant")[0]! });
    expect(g.replacementChoice?.playerId).toBe("p3");
    g = act(g, "p3", { type: "chooseReplacement", optionId: named(g, "p3", "Ogre")[0]! });
    g = settle(g);
    expect(g.cards[named(g, "p2", "Géant")[0]!]!.tapped).toBe(true);
    expect(g.cards[named(g, "p3", "Ogre")[0]!]!.tapped).toBe(true);
    expect(abandoned(g, "Bow to My Command")).toBe(true);
  });

  it("Bow to My Command : si un coéquipier refuse et que la force manque, rien n'est engagé et la machination reste", () => {
    let g = bowAtEnd();
    g = settle(act(g, "p2", { type: "chooseReplacement", optionId: "none" }));
    expect(g.replacementChoice ?? null).toBeNull();
    expect(g.cards[named(g, "p2", "Géant")[0]!]!.tapped).toBeFalsy();
    expect(faceUp(g)).toContain("Bow to My Command");
  });

  it("Imprison This Insolent Wretch : seuls les permanents du joueur choisi ne se dégagent pas", () => {
    let g = chosen("Imprison This Insolent Wretch", "p2", (x) => put(put(x, "p2", creature("Ours"), 0), "p3", creature("Ours"), 0));
    const [held, free] = [named(g, "p2", "Ours")[0]!, named(g, "p3", "Ours")[0]!];
    g = structuredClone(g);
    g.cards[held]!.tapped = true;
    g.cards[free]!.tapped = true;
    g = passTurn(g);
    expect(g.cards[held]!.tapped).toBe(true);
    expect(g.cards[free]!.tapped).toBeFalsy();
  });

  const zap = () => fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
  function boltPlayer(target: string): GameState {
    let g = chosen("Imprison This Insolent Wretch", "p2");
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...zap(), id: g.cards[id]!.cardId };
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    return settle(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: target }] }));
  }

  it("Imprison This Insolent Wretch : abandonnée quand le joueur choisi devient la cible d'un sort, pas un autre joueur", () => {
    expect(faceUp(boltPlayer("p3"))).toContain("Imprison This Insolent Wretch");
    expect(faceUp(boltPlayer("p2"))).not.toContain("Imprison This Insolent Wretch");
  });

  it("Imprison This Insolent Wretch : abandonnée quand le joueur choisi est attaqué", () => {
    let g = chosen("Imprison This Insolent Wretch", "p2", (x) => put(x, "p1", creature("Ours"), 0));
    for (let i = 0; i < 6 && g.turn.step !== "declareAttackers"; i++) g = act(g, "p1", { type: "nextStep" });
    g = settle(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: named(g, "p1", "Ours")[0]!, defender: "p2" }] }));
    expect(faceUp(g)).not.toContain("Imprison This Insolent Wretch");
  });
});

describe("Tour partagé : déclencheurs d'étape (805.4d)", () => {
  /** PV gagnés par p1 pendant le tour de l'équipe adverse avec un permanent portant ce texte. */
  function gained(oracleText: string): number {
    let g = archenemyGame(["Behold the Power of Destruction"], { sharedTeamLife: false });
    g = put(g, "p1", fakeCard("Horloge", { typeLine: "Artifact", oracleText, manaCost: "{1}", manaValue: 1 }), 0);
    g = toEndStep(setInMotion(g, [{ kind: "player", id: "p2" }]));
    const life = g.players.p1!.life;
    g = settle(toEndStep(passTurn(g)));
    expect(g.turn.activePlayerId).not.toBe("p1");
    return g.players.p1!.life - life;
  }

  it("« the end step », « each combat », « each upkeep » : une seule fois pour l'équipe active", () => {
    expect(gained("At the beginning of the end step, you gain 1 life.")).toBe(1);
    expect(gained("At the beginning of each end step, you gain 1 life.")).toBe(1);
    expect(gained("At the beginning of each upkeep, you gain 1 life.")).toBe(1);
    expect(gained("At the beginning of each combat, you gain 1 life.")).toBe(1);
  });

  it("« each opponent's upkeep » : une fois, sauf si la capacité parle de « that player »", () => {
    expect(gained("At the beginning of each opponent's upkeep, you gain 1 life.")).toBe(1);
    let g = archenemyGame(["Behold the Power of Destruction"], { sharedTeamLife: false });
    g = put(g, "p1", fakeCard("Horloge", { typeLine: "Artifact", oracleText: "At the beginning of each opponent's upkeep, that player loses 1 life.", manaCost: "{1}", manaValue: 1 }), 0);
    const lives = () => ["p2", "p3", "p4"].map((id) => g.players[id]!.life);
    const before = lives();
    g = toEndStep(passTurn(setInMotion(g, [{ kind: "player", id: "p2" }])));
    expect(lives()).toEqual(before.map((n) => n - 1));
  });
});

describe("Archenemy, lot 12 : interdictions jusqu'au prochain tour de l'archenemy", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["Know Evil", "Choose Your Champion"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const player = (id: string) => ({ kind: "player" as const, id });
  /** Attaque, sorts de créature, autres sorts : ce que chaque adversaire peut encore faire. */
  async function allowed(g: GameState): Promise<Record<string, string>> {
    const { castRestriction } = await import("../src/statics-restrictions.js");
    const { cantAttack } = await import("../src/combat.js");
    return Object.fromEntries(["p1", "p2", "p3", "p4"].map((id) => [id, [
      cantAttack(g, g.cards[named(g, id, "Ours")[0]!]!) ? "" : "A",
      castRestriction(g, id, "Artifact Creature — Golem", 0) ? "" : "C",
      castRestriction(g, id, "Instant", 0) ? "" : "S",
    ].join("")]));
  }
  const table = (name: string) => ["p1", "p2", "p3", "p4"].reduce((g, id) => put(g, id, creature("Ours"), 0), archenemyGame([name], { sharedTeamLife: false }));

  it("Know Evil : une interdiction par adversaire, dans l'ordre des cibles, jusqu'au prochain tour de l'archenemy", async () => {
    let g = setInMotion(table("Know Evil"), [player("p3"), player("p2"), player("p4")]);
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "AS", p3: "CS", p4: "AC" });
    g = passTurn(g);
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "AS", p3: "CS", p4: "AC" });
    g = passTurn(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "ACS", p3: "ACS", p4: "ACS" });
  });

  it("Know Evil : le même joueur ne peut pas être ciblé deux fois", () => {
    expect(() => setInMotion(table("Know Evil"), [player("p2"), player("p2")])).toThrow(/deux fois/);
  });

  it("Know Evil : avec moins de trois cibles, l'interdiction de chacune est fixée au choix des cibles (601.2c, 603.3d)", async () => {
    // Un seul joueur visé, par la troisième interdiction : les deux premiers « up to one » sont laissés vides.
    let g = setInMotion(table("Know Evil"), [{ ...player("p2"), slot: 2 }]);
    expect(g.replacementChoice).toBeUndefined();
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "AC", p3: "ACS", p4: "ACS" });
    // Sans rien dire, la première cible reçoit la première interdiction ; ici la deuxième est sautée.
    g = setInMotion(table("Know Evil"), [player("p2"), { ...player("p4"), slot: 2 }]);
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "CS", p3: "ACS", p4: "AC" });
    // Aucune cible.
    expect(await allowed(setInMotion(table("Know Evil"), []))).toEqual({ p1: "ACS", p2: "ACS", p3: "ACS", p4: "ACS" });
  });

  it("Know Evil : des emplacements en double, à l'envers ou hors de la liste sont refusés", () => {
    for (const slots of [[1, 1], [2, 1], [0, 3], [0, 1.5]]) {
      expect(() => setInMotion(table("Know Evil"), [{ ...player("p2"), slot: slots[0] }, { ...player("p3"), slot: slots[1] }])).toThrow(/Nombre de cibles/);
    }
  });

  it("Choose Your Champion : seuls l'archenemy et le joueur choisi par l'adversaire ciblé agissent", async () => {
    let g = setInMotion(table("Choose Your Champion"), [player("p2")]);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = settle(act(g, "p2", { type: "chooseReplacement", optionId: "p4" }));
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "", p3: "", p4: "ACS" });
    g = passTurn(passTurn(g));
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "ACS", p3: "ACS", p4: "ACS" });
  });

  it("Choose Your Champion : l'adversaire peut choisir l'archenemy, plus personne d'autre n'agit", async () => {
    let g = setInMotion(table("Choose Your Champion"), [player("p2")]);
    g = settle(act(g, "p2", { type: "chooseReplacement", optionId: "p1" }));
    expect(await allowed(g)).toEqual({ p1: "ACS", p2: "", p3: "", p4: "" });
  });
});

describe("Archenemy, lot 13 : sorts lancés gratuitement depuis l'exil", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    expect(["No Secret Is Hidden from Me", "When Will You Learn?"].filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  /** Donne aux cartes du dessus de la bibliothèque de `playerId` les données `cards`, dans l'ordre. */
  function onTop(g: GameState, playerId: string, cards: CardData[]): GameState {
    g = structuredClone(g);
    cards.forEach((card, i) => {
      const cardId = `dessus-${playerId}-${i}`;
      g.cardData[cardId] = { ...card, id: cardId };
      g.cards[g.players[playerId]!.zones.library[i]!]!.cardId = cardId;
    });
    return g;
  }
  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const offered = (g: GameState) => (g.pendingCast ? nameOf(g, g.pendingCast.cardId) : undefined);
  const exiled = (g: GameState, id: string) => g.players[id]!.zones.exile.map((c) => nameOf(g, c)).sort();
  const cast = (g: GameState) => act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId });
  const decline = (g: GameState) => act(g, "p1", { type: "declineCast", cardId: g.pendingCast!.cardId });
  const schemeUp = (g: GameState, name: string) => g.players.p1!.zones.command.some((id) => nameOf(g, id) === name);

  /** Archenemy avec `lands` terrains ; dessus de sa bibliothèque : terrain, Premier, Second, Troisième. */
  function secret(lands: number): GameState {
    let g = archenemyGame(["No Secret Is Hidden from Me"]);
    for (let i = 0; i < lands; i++) g = put(g, "p1", land(`Forêt ${i}`), 0);
    // La pioche du tour prend la première carte de la bibliothèque.
    for (let i = 0; i < 10 && g.turn.step !== "draw"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    g = onTop(g, "p1", [land("Terrain exilé"), creature("Premier"), creature("Second"), creature("Troisième")]);
    return setInMotion(g);
  }

  it("No Secret Is Hidden from Me : avec six terrains, le processus recommence une fois après le lancer", () => {
    let g = secret(6);
    expect(offered(g)).toBe("Premier");
    // La résolution n'est pas finie : la machination reste face visible (704.4).
    expect(schemeUp(g, "No Secret Is Hidden from Me")).toBe(true);
    g = cast(g);
    expect(offered(g)).toBe("Second");
    g = cast(g);
    expect(g.pendingCast).toBeUndefined();
    // Le second sort lancé est au-dessus du premier.
    expect(g.stack.map((id) => nameOf(g, id))).toEqual(["Premier", "Second"]);
    g = settle(g);
    expect(creaturesOf(g, "p1").map((id) => nameOf(g, id)).sort()).toEqual(["Premier", "Second"]);
    expect(exiled(g, "p1")).toEqual(["Terrain exilé"]);
    expect(schemeUp(g, "No Secret Is Hidden from Me")).toBe(false);
  });

  it("No Secret Is Hidden from Me : renoncer au premier sort n'empêche pas de recommencer, les cartes restent exilées", () => {
    let g = decline(secret(6));
    expect(offered(g)).toBe("Second");
    g = settle(decline(g));
    expect(g.pendingCast).toBeUndefined();
    expect(exiled(g, "p1")).toEqual(["Premier", "Second", "Terrain exilé"]);
  });

  it("No Secret Is Hidden from Me : avec cinq terrains, une seule fois", () => {
    const g = settle(cast(secret(5)));
    expect(g.pendingCast).toBeUndefined();
    expect(creaturesOf(g, "p1").map((id) => nameOf(g, id))).toEqual(["Premier"]);
    expect(exiled(g, "p1")).toEqual(["Terrain exilé"]);
  });

  it("When Will You Learn? : l'archenemy lance les sorts exilés des adversaires, pas les terrains", () => {
    let g = archenemyGame(["When Will You Learn?"]);
    g = onTop(g, "p2", [creature("Ours de Bruno")]);
    g = onTop(g, "p3", [land("Terrain de Chloé")]);
    g = onTop(g, "p4", [creature("Ours de David")]);
    g = setInMotion(g);
    expect(offered(g)).toBe("Ours de Bruno");
    g = cast(g);
    expect(offered(g)).toBe("Ours de David");
    g = settle(decline(g));
    expect(creaturesOf(g, "p1").map((id) => nameOf(g, id))).toEqual(["Ours de Bruno"]);
    expect([exiled(g, "p2"), exiled(g, "p3"), exiled(g, "p4")]).toEqual([[], ["Terrain de Chloé"], ["Ours de David"]]);
  });
});

describe("Archenemy, lot 14 : choix à la résolution parmi les permanents ou les cartes révélées", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["My Will Is Irresistible", "Running Is Useless", "Nature Demands an Offering", "Dance, Pathetic Marionette", "My Wish Is Your Command"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const zone = (g: GameState, id: string, z: "battlefield" | "graveyard" | "library" | "hand") => g.players[id]!.zones[z].map((c) => nameOf(g, c));
  const sized = (name: string, manaValue: number) => ({ ...creature(name), manaCost: `{${manaValue}}`, manaValue });
  const p2 = [{ kind: "player" as const, id: "p2" }];
  /** Répond à la question en cours par le nom de la carte (« none » : aucun). */
  function pick(g: GameState, playerId: string, name: string): GameState {
    expect(g.replacementChoice?.playerId).toBe(playerId);
    const option = g.replacementChoice!.options.find((o) => o.id === name || (g.cards[o.id] && nameOf(g, o.id) === name));
    if (!option) throw new Error(`${name} n'est pas proposé : ${g.replacementChoice!.options.map((o) => o.label).join(", ")}`);
    return settle(act(g, playerId, { type: "chooseReplacement", optionId: option.id }), p2);
  }
  /** Noms proposés par la question en cours. */
  const proposed = (g: GameState) => g.replacementChoice!.options.map((o) => (g.cards[o.id] ? nameOf(g, o.id) : o.id)).sort();
  function replaceIn(g: GameState, playerId: string, z: "library" | "hand", cards: CardData[]): GameState {
    g = structuredClone(g);
    cards.forEach((card, i) => {
      const cardId = `${z}-${playerId}-${i}`;
      g.cardData[cardId] = { ...card, id: cardId };
      g.cards[g.players[playerId]!.zones[z][i]!]!.cardId = cardId;
    });
    return g;
  }

  it("My Will Is Irresistible : trois permanents choisis, l'adversaire en garde un, l'archenemy prend les autres", () => {
    let g = archenemyGame(["My Will Is Irresistible"]);
    g = put(g, "p1", creature("À moi"));
    g = put(g, "p2", creature("Ours A"));
    g = put(g, "p3", creature("Ours B"));
    g = put(g, "p4", creature("Ours C"));
    g = put(g, "p4", land("Forêt adverse"));
    g = setInMotion(g, p2);
    // Ni ses propres permanents, ni les terrains.
    expect(proposed(g)).toEqual(["Ours A", "Ours B", "Ours C", "none"]);
    g = pick(pick(pick(g, "p1", "Ours A"), "p1", "Ours B"), "p1", "Ours C");
    expect(proposed(g)).toEqual(["Ours A", "Ours B", "Ours C"]);
    g = pick(g, "p2", "Ours B");
    expect(creaturesOf(g, "p1").map((id) => nameOf(g, id)).sort()).toEqual(["Ours A", "Ours C", "À moi"]);
    expect(zone(g, "p3", "battlefield")).toEqual(["Ours B"]);
  });

  it("My Will Is Irresistible : un seul permanent choisi, l'archenemy ne gagne rien", () => {
    let g = put(put(archenemyGame(["My Will Is Irresistible"]), "p2", creature("Ours A")), "p3", creature("Ours B"));
    g = pick(pick(setInMotion(g, p2), "p1", "Ours A"), "p1", "none");
    expect(g.replacementChoice).toBeUndefined();
    expect([zone(g, "p2", "battlefield"), zone(g, "p3", "battlefield")]).toEqual([["Ours A"], ["Ours B"]]);
  });

  it("Running Is Useless : les créatures choisies ont des valeurs de mana toutes différentes", () => {
    let g = archenemyGame(["Running Is Useless"]);
    g = put(g, "p1", sized("À moi", 5));
    g = put(g, "p2", sized("Deux A", 2));
    g = put(g, "p3", sized("Deux B", 2));
    g = put(g, "p4", sized("Quatre", 4));
    g = pick(setInMotion(g), "p1", "Deux A");
    expect(proposed(g)).toEqual(["Quatre", "none", "À moi"]);
    g = pick(g, "p1", "Quatre");
    // Le choix recommandé (bot) n'est jamais sa propre créature.
    expect(g.replacementChoice!.recommended).toBe("none");
    expect(zone(g, "p2", "battlefield")).toEqual(["Deux A"]);
    g = pick(g, "p1", "none");
    expect(["p1", "p2", "p3", "p4"].flatMap((id) => zone(g, id, "battlefield")).sort()).toEqual(["Deux B", "À moi"]);
    expect([zone(g, "p2", "graveyard"), zone(g, "p4", "graveyard")]).toEqual([["Deux A"], ["Quatre"]]);
  });

  it("Nature Demands an Offering : l'adversaire ciblé choisit un permanent de chaque type, remis dans la bibliothèque", () => {
    let g = archenemyGame(["Nature Demands an Offering"]);
    g = put(g, "p1", creature("À moi"));
    g = put(g, "p2", creature("Ours A"));
    g = put(g, "p3", creature("Ours B"));
    g = put(g, "p3", fakeCard("Relique", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }));
    g = put(g, "p4", land("Forêt adverse"));
    const sizes = ["p2", "p3", "p4"].map((id) => g.players[id]!.zones.library.length);
    g = setInMotion(g, p2);
    expect(proposed(g)).toEqual(["Ours A", "Ours B"]);
    // Un seul artefact, aucun enchantement, un seul terrain : plus de question ensuite.
    g = pick(g, "p2", "Ours B");
    expect(g.replacementChoice).toBeUndefined();
    expect(zone(g, "p1", "battlefield")).toEqual(["À moi"]);
    expect([zone(g, "p2", "battlefield"), zone(g, "p3", "battlefield"), zone(g, "p4", "battlefield")]).toEqual([["Ours A"], [], []]);
    expect(["p2", "p3", "p4"].map((id) => g.players[id]!.zones.library.length)).toEqual([sizes[0], sizes[1]! + 2, sizes[2]! + 1]);
    expect(zone(g, "p3", "library")).toEqual(expect.arrayContaining(["Ours B", "Relique"]));
  });

  it("Dance, Pathetic Marionette : une créature révélée arrive sous le contrôle de l'archenemy, le reste va au cimetière", () => {
    let g = archenemyGame(["Dance, Pathetic Marionette"]);
    g = replaceIn(g, "p2", "library", [land("Terrain A"), creature("Ours A"), creature("Pas révélée")]);
    g = replaceIn(g, "p3", "library", [creature("Ours B")]);
    g = replaceIn(g, "p4", "library", [land("Terrain C"), land("Terrain D"), creature("Ours C")]);
    g = setInMotion(g);
    expect(proposed(g)).toEqual(["Ours A", "Ours B", "Ours C"]);
    g = pick(g, "p1", "Ours C");
    expect(creaturesOf(g, "p1").map((id) => [nameOf(g, id), g.cards[id]!.ownerId])).toEqual([["Ours C", "p4"]]);
    expect(["p2", "p3", "p4"].map((id) => zone(g, id, "graveyard").sort())).toEqual([["Ours A", "Terrain A"], ["Ours B"], ["Terrain C", "Terrain D"]]);
    expect(zone(g, "p2", "library")[0]).toBe("Pas révélée");
  });

  describe("My Wish Is Your Command", () => {
    const sort = (name: string) => fakeCard(name, { typeLine: "Sorcery", manaCost: "{6}", manaValue: 6, oracleText: "Draw two cards." });
    function wish(): GameState {
      let g = archenemyGame(["My Wish Is Your Command"]);
      for (const id of ["p2", "p3", "p4"]) g = replaceIn(g, id, "hand", g.players[id]!.zones.hand.map((_, i) => (i % 2 ? land("Terrain") : creature("Ours"))));
      g = replaceIn(g, "p2", "hand", [sort("Sort de Bruno")]);
      return setInMotion(replaceIn(g, "p4", "hand", [sort("Sort de David")]));
    }

    it("propose les seules cartes ni créature ni terrain des mains révélées, lancée gratuitement par l'archenemy", () => {
      let g = wish();
      expect(proposed(g)).toEqual(["Sort de Bruno", "Sort de David", "none"]);
      g = pick(g, "p1", "Sort de David");
      const hand = g.players.p1!.zones.hand.length;
      g = settle(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId }));
      expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
      // La carte va au cimetière de son propriétaire.
      expect(zone(g, "p4", "graveyard")).toEqual(["Sort de David"]);
      expect(zone(g, "p2", "hand")).toContain("Sort de Bruno");
    });

    it("l'archenemy peut ne rien lancer", () => {
      const g = pick(wish(), "p1", "none");
      expect(g.pendingCast).toBeUndefined();
      expect([zone(g, "p2", "hand"), zone(g, "p4", "hand")]).toEqual([expect.arrayContaining(["Sort de Bruno"]), expect.arrayContaining(["Sort de David"])]);
    });
  });
});

describe("Archenemy, lot 15 : mains et bibliothèques de chaque joueur", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["Your Nightmares Are Delicious", "Your Plans Mean Nothing", "A Premonition of Your Demise", "I Call on the Ancient Magics", "Only I Know What Awaits"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const ALL = ["p1", "p2", "p3", "p4"];
  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const zone = (g: GameState, id: string, z: "battlefield" | "graveyard" | "library" | "hand") => g.players[id]!.zones[z].map((c) => nameOf(g, c));
  const hands = (g: GameState) => ALL.map((id) => g.players[id]!.zones.hand.length);
  /** Main de `playerId` réduite à `n` cartes (les autres repartent dans sa bibliothèque). */
  function handOf(g: GameState, playerId: string, n: number): GameState {
    while (g.players[playerId]!.zones.hand.length > n) g = act(g, playerId, { type: "moveCard", cardId: g.players[playerId]!.zones.hand.at(-1)!, to: "library", force: true });
    return g;
  }
  function rename(g: GameState, playerId: string, z: "library" | "hand", cards: CardData[]): GameState {
    g = structuredClone(g);
    cards.forEach((card, i) => {
      const cardId = `lot15-${z}-${playerId}-${i}`;
      g.cardData[cardId] = { ...card, id: cardId };
      g.cards[g.players[playerId]!.zones[z][i]!]!.cardId = cardId;
    });
    return g;
  }
  /** La partie juste avant la première phase principale : la pioche du tour est faite. */
  function drawStep(g: GameState): GameState {
    for (let i = 0; i < 10 && g.turn.step !== "draw"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    return g;
  }
  const players = (...ids: string[]) => ids.map((id) => ({ kind: "player" as const, id }));

  it("Your Nightmares Are Delicious : défausse jusqu'à cinq cartes ; trois cartes défaussées, l'archenemy ne pioche pas", () => {
    let g = drawStep(archenemyGame(["Your Nightmares Are Delicious"]));
    g = handOf(handOf(handOf(g, "p2", 7), "p3", 6), "p4", 4);
    const before = hands(g);
    g = setInMotion(g);
    expect(hands(g)).toEqual([before[0], 5, 5, 4]);
    expect(["p2", "p3", "p4"].map((id) => zone(g, id, "graveyard").length)).toEqual([2, 1, 0]);
  });

  it("Your Nightmares Are Delicious : moins de trois cartes défaussées, l'archenemy en pioche trois", () => {
    let g = drawStep(archenemyGame(["Your Nightmares Are Delicious"]));
    g = handOf(handOf(handOf(g, "p2", 6), "p3", 6), "p4", 5);
    const before = hands(g);
    g = setInMotion(g);
    expect(hands(g)).toEqual([before[0]! + 3, 5, 5, 5]);
  });

  it("Your Plans Mean Nothing : les joueurs ciblés défaussent leur main ; l'archenemy ciblé pioche sept cartes, les autres une de moins", () => {
    let g = drawStep(archenemyGame(["Your Plans Mean Nothing"]));
    g = handOf(handOf(handOf(g, "p1", 2), "p2", 4), "p3", 1);
    const p4 = g.players.p4!.zones.hand.length;
    g = setInMotion(g, players("p1", "p2", "p3"));
    expect(hands(g)).toEqual([7, 3, 0, p4]);
    expect(zone(g, "p2", "graveyard").length).toBe(4);
  });

  it("Your Plans Mean Nothing : sans l'archenemy parmi les cibles, il ne pioche rien", () => {
    let g = drawStep(archenemyGame(["Your Plans Mean Nothing"]));
    g = handOf(handOf(g, "p1", 2), "p2", 4);
    g = setInMotion(g, players("p2"));
    expect(hands(g).slice(0, 2)).toEqual([2, 3]);
  });

  describe("A Premonition of Your Demise", () => {
    const start = (cards: CardData[]) => rename(drawStep(archenemyGame(["A Premonition of Your Demise"], { sharedTeamLife: false })), "p1", "library", cards);

    it("inflige la valeur de mana totale des cartes non-terrain révélées à la cible choisie ensuite", () => {
      let g = start([{ ...creature("Trois"), manaValue: 3 }, { ...creature("Quatre"), manaValue: 4 }]);
      const life = g.players.p3!.life;
      g = setInMotion(g, players("p3"));
      expect(g.players.p3!.life).toBe(life - 7);
      expect(zone(g, "p1", "hand")).toEqual(expect.arrayContaining(["Trois", "Quatre"]));
    });

    it("deux terrains révélés : aucune capacité réflexe", () => {
      let g = start([land("Terrain A"), land("Terrain B")]);
      const life = ALL.map((id) => g.players[id]!.life);
      g = setInMotion(g, players("p3"));
      expect(ALL.map((id) => g.players[id]!.life)).toEqual(life);
      expect(zone(g, "p1", "hand")).toEqual(expect.arrayContaining(["Terrain A", "Terrain B"]));
    });
  });

  it("I Call on the Ancient Magics : chaque adversaire cherche une carte révélée, puis l'archenemy en cherche deux", () => {
    let g = drawStep(archenemyGame(["I Call on the Ancient Magics"]));
    const before = hands(g);
    const libraries = ALL.map((id) => g.players[id]!.zones.library.length);
    g = settleUntilChoice(g);
    const asked: string[] = [];
    let revealed = 0;
    for (let c = pending(g); c; c = pending(g)) {
      const choice = c.cardChoice!;
      asked.push(`${choice.playerId}:${choice.min}-${choice.max}`);
      // Les cartes trouvées par les adversaires sont connues de l'archenemy avant sa propre recherche.
      if (choice.playerId === "p1") revealed = ["p2", "p3", "p4"].filter((id) => g.players[id]!.zones.library.some((x) => g.cards[x]!.revealedTo.includes("p1"))).length;
      g = act(g, choice.playerId!, { type: "chooseCards", cardId: c.instanceId, cardIds: choice.options.slice(-choice.min) });
    }
    expect(asked).toEqual(["p2:1-1", "p3:1-1", "p4:1-1", "p1:2-2"]);
    expect(revealed).toBe(3);
    expect(hands(g)).toEqual([before[0]! + 2, before[1]! + 1, before[2]! + 1, before[3]! + 1]);
    expect(ALL.map((id) => g.players[id]!.zones.library.length)).toEqual([libraries[0]! - 2, libraries[1]! - 1, libraries[2]! - 1, libraries[3]! - 1]);
  });

  /** Met la machination en marche et passe la priorité jusqu'au premier choix de cartes. */
  function settleUntilChoice(g: GameState): GameState {
    for (let i = 0; i < 30 && !pending(g); i++) g = g.turn.step !== "main1" ? act(g, g.turn.activePlayerId, { type: "nextStep" }) : act(g, g.priority!.playerId, { type: "passPriority" });
    return g;
  }

  it("Only I Know What Awaits : une carte de la main par type de permanent adverse, chacune une seule fois", () => {
    let g = archenemyGame(["Only I Know What Awaits"]);
    g = put(g, "p2", creature("Ours adverse"));
    g = put(g, "p3", fakeCard("Relique adverse", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }));
    g = drawStep(g);
    g = rename(g, "p1", "hand", [
      { ...creature("Golem"), typeLine: "Artifact Creature — Golem", manaValue: 5 },
      creature("Ours"),
      fakeCard("Aura", { typeLine: "Enchantment", manaCost: "{1}", manaValue: 1 }),
      land("Forêt"),
      ...Array.from({ length: g.players.p1!.zones.hand.length - 4 }, (_, i) => fakeCard(`Éphémère ${i}`, { typeLine: "Instant", manaCost: "{U}", manaValue: 1 })),
    ]);
    const choose = (name: string) => {
      const option = g.replacementChoice!.options.find((o) => o.id === name || (g.cards[o.id] && nameOf(g, o.id) === name))!;
      g = settle(act(g, "p1", { type: "chooseReplacement", optionId: option.id }));
    };
    const proposed = () => g.replacementChoice!.options.map((o) => (g.cards[o.id] ? nameOf(g, o.id) : o.id)).sort();
    g = setInMotion(g);
    // Ni enchantement ni terrain chez les adversaires : deux questions seulement, cachées aux autres joueurs.
    expect(g.replacementChoice!.secret).toBe(true);
    expect(proposed()).toEqual(["Golem", "Ours", "none"]);
    choose("Ours");
    expect(proposed()).toEqual(["Golem", "none"]);
    choose("Golem");
    expect(g.replacementChoice).toBeUndefined();
    expect(zone(g, "p1", "battlefield").sort()).toEqual(["Golem", "Ours"]);
  });
});

describe("Archenemy, lot 16 : jetons, copies et arrivées par joueur", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["Chaos Is My Plaything", "I Am Never Alone", "Your Own Face Mocks You", "The Dead Shall Serve", "You Exist Only to Amuse"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const zone = (g: GameState, id: string, z: "battlefield" | "graveyard" | "library" | "exile") => g.players[id]!.zones[z].map((c) => nameOf(g, c));
  const card = (id: string) => ({ kind: "card" as const, id });
  const tokens = (g: GameState) => g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
  function topOf(g: GameState, playerId: string, cards: CardData[]): GameState {
    g = structuredClone(g);
    cards.forEach((c, i) => {
      const cardId = `lot16-${playerId}-${i}`;
      g.cardData[cardId] = { ...c, id: cardId };
      g.cards[g.players[playerId]!.zones.library[i]!]!.cardId = cardId;
    });
    return g;
  }
  const drawStep = (g: GameState) => {
    for (let i = 0; i < 10 && g.turn.step !== "draw"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    return g;
  };

  describe("Chaos Is My Plaything", () => {
    function chaos(): GameState {
      let g = archenemyGame(["Chaos Is My Plaything"]);
      g = put(put(g, "p2", creature("Ours A")), "p3", creature("Ours B"));
      g = drawStep(g);
      const spell = (name: string) => fakeCard(name, { typeLine: "Instant", manaCost: "{U}", manaValue: 1 });
      g = topOf(g, "p1", [creature("Pour Alice")]);
      g = topOf(g, "p2", [spell("Éphémère A"), spell("Éphémère B"), land("Pour Bruno")]);
      g = topOf(g, "p3", [creature("Pour Chloé")]);
      return topOf(g, "p4", [spell("Éphémère C"), creature("Pour David")]);
    }

    it("exile un permanent par adversaire, puis chaque joueur met son premier permanent en jeu et le reste dessous", () => {
      let g = chaos();
      const [a, b] = [named(g, "p2", "Ours A")[0]!, named(g, "p3", "Ours B")[0]!];
      g = setInMotion(g, [card(a), card(b)]);
      expect(["p2", "p3"].map((id) => zone(g, id, "exile"))).toEqual([["Ours A"], ["Ours B"]]);
      expect(["p1", "p2", "p3", "p4"].map((id) => zone(g, id, "battlefield"))).toEqual([["Pour Alice"], ["Pour Bruno"], ["Pour Chloé"], ["Pour David"]]);
      expect(zone(g, "p2", "library").slice(-2).sort()).toEqual(["Éphémère A", "Éphémère B"]);
      expect(zone(g, "p4", "library").at(-1)).toBe("Éphémère C");
    });

    it("chaque adversaire qui a un permanent doit en avoir un ciblé (601.2c)", () => {
      const g = chaos();
      expect(() => setInMotion(g, [card(named(g, "p2", "Ours A")[0]!)])).toThrow(/Chloé/);
    });
  });

  it("I Am Never Alone : un jeton copie du commandant, non légendaire, même s'il est dans la zone de commandement", () => {
    let g = structuredClone(archenemyGame(["I Am Never Alone"]));
    const commander = Object.values(g.cards).find((c) => c.isCommander && c.ownerId === "p1")!;
    expect(commander.zone).toBe("command");
    g.cardData[commander.cardId] = { ...fakeCard("Grand Chef", { typeLine: "Legendary Creature — Giant", power: "6", toughness: "6", manaCost: "{6}", manaValue: 6 }), id: commander.cardId };
    g = setInMotion(g);
    expect(tokens(g).map((c) => [g.cardData[c.cardId]!.name, g.cardData[c.cardId]!.typeLine])).toEqual([["Grand Chef", "Creature — Giant"]]);
    expect(g.cards[commander.instanceId]!.zone).toBe("command");
  });

  describe("Your Own Face Mocks You", () => {
    const start = () => put(put(archenemyGame(["Your Own Face Mocks You"]), "p2", creature("Ours A")), "p3", creature("Ours B"));
    const made = (g: GameState) => tokens(g).map((c) => g.cardData[c.cardId]!.name).sort();

    it("deux cibles : deux copies, aucun Épouvantail", () => {
      let g = start();
      g = setInMotion(g, [card(named(g, "p2", "Ours A")[0]!), card(named(g, "p3", "Ours B")[0]!)]);
      expect(made(g)).toEqual(["Ours A", "Ours B"]);
    });

    it("une cible : une copie et un Épouvantail ; aucune cible : deux Épouvantails", () => {
      let g = start();
      g = setInMotion(g, [card(named(g, "p2", "Ours A")[0]!)]);
      expect(tokens(g).length).toBe(2);
      expect(made(g)).toContain("Ours A");
      g = setInMotion(start(), []);
      const list = tokens(g).map((c) => g.cardData[c.cardId]!);
      expect(list.map((d) => [d.power, d.toughness, d.typeLine])).toEqual(Array(2).fill(["4", "4", expect.stringMatching(/Artifact Creature — Scarecrow/)]));
    });

    it("la même créature ne peut pas être ciblée deux fois (115.3)", () => {
      const g = start();
      const a = card(named(g, "p2", "Ours A")[0]!);
      expect(() => setInMotion(g, [a, a])).toThrow();
    });
  });

  it("The Dead Shall Serve : une créature par cimetière adverse, qui doit attaquer son propriétaire à chaque combat", async () => {
    const { forcedPlayerAttackFor } = await import("../src/reducer-tour.js");
    let g = archenemyGame(["The Dead Shall Serve"]);
    for (const [p, n] of [["p2", "Mort A"], ["p3", "Mort B"]] as const) {
      g = put(g, p, creature(n));
      g = act(g, p, { type: "moveCard", cardId: named(g, p, n)[0]!, to: "graveyard", force: true });
    }
    g = setInMotion(g, [card(g.players.p2!.zones.graveyard[0]!), card(g.players.p3!.zones.graveyard[0]!)]);
    const mine = creaturesOf(g, "p1");
    expect(mine.map((id) => [nameOf(g, id), forcedPlayerAttackFor(g, id)])).toEqual([["Mort A", "p2"], ["Mort B", "p3"]]);
    g = passTurn(passTurn(g));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(mine.map((id) => forcedPlayerAttackFor(g, id))).toEqual(["p2", "p3"]);
  });

  describe("You Exist Only to Amuse", () => {
    const flyer = fakeCard("Dragon", { typeLine: "Creature — Dragon", power: "5", toughness: "5", oracleText: "Flying", keywords: ["Flying"], manaCost: "{5}{R}", manaValue: 6 });
    function amuse(lands: number, option?: 1 | 2): GameState {
      let g = archenemyGame(["You Exist Only to Amuse"]);
      for (let i = 0; i < lands; i++) g = put(g, "p1", land(`Forêt ${i}`));
      return setInMotion(put(g, "p2", flyer), [], option);
    }
    async function dragon(g: GameState): Promise<string> {
      const { creatureStats, hasKeyword } = await import("../src/combat.js");
      const c = g.cards[named(g, "p2", "Dragon")[0]!]!;
      const { power, toughness } = creatureStats(g, c);
      return `${power}/${toughness}${hasKeyword(g, c, "Flying") ? " vol" : ""}`;
    }

    it("cinq terrains : un seul mode, au choix", async () => {
      let g = amuse(5, 1);
      expect(tokens(g).length).toBe(3);
      expect(await dragon(g)).toBe("5/5 vol");
      g = amuse(5, 2);
      expect(tokens(g).length).toBe(0);
      expect(await dragon(g)).toBe("1/1");
    });

    it("six terrains : les deux modes sans rien demander, l'effet dure jusqu'au prochain tour de l'archenemy", async () => {
      let g = amuse(6);
      expect(tokens(g).length).toBe(3);
      expect(await dragon(g)).toBe("1/1");
      g = passTurn(g);
      expect(await dragon(g)).toBe("1/1");
      g = passTurn(g);
      expect(await dragon(g)).toBe("5/5 vol");
    });
  });
});

describe("Archenemy, lot 17 : machinations qui en remettent d'autres en marche, contrôle de masse", () => {
  it("les machinations de ce lot sont entièrement gérées", () => {
    const names = ["My Crushing Masterstroke", "My Undead Horde Awakens", "My Laughter Echoes", "Plots That Span Centuries"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });

  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const awaiting = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
  const decide = (g: GameState, accept: boolean, targets: Target[] = []) => settle(act(g, "p1", { type: "decideOptional", cardId: awaiting(g)!.instanceId, accept }), targets);
  /** Avance jusqu'à la prochaine première phase principale de l'archenemy, pile résolue. */
  const nextScheme = (g: GameState) => setInMotion(passTurn(passTurn(g)));
  const REST = "Your Will Is Not Your Own";
  /** Fait suivre `top` de machinations sans effet ni choix. */
  const blank = (g: GameState, from: number): GameState => {
    g = structuredClone(g);
    g.players.p1!.zones.schemes.slice(from).forEach((id, i) => {
      g.cardData[g.cards[id]!.cardId] = { ...real(REST), name: `Machination ${i}`, oracleText: "When you set this scheme in motion, you gain 1 life.", id: g.cards[id]!.cardId };
    });
    return g;
  };

  it("My Crushing Masterstroke : tous les permanents non-terrain adverses, dégagés, avec la célérité, attaquent leur propriétaire", async () => {
    const { forcedPlayerAttackFor } = await import("../src/reducer-tour.js");
    const { hasKeyword } = await import("../src/combat.js");
    let g = archenemyGame(["My Crushing Masterstroke"]);
    g = put(put(put(g, "p2", creature("Ours A")), "p3", creature("Ours B")), "p3", land("Forêt adverse"));
    g = structuredClone(g);
    g.cards[named(g, "p2", "Ours A")[0]!]!.tapped = true;
    g = setInMotion(g);
    const mine = creaturesOf(g, "p1");
    expect(mine.map((id) => [nameOf(g, id), g.cards[id]!.tapped, hasKeyword(g, g.cards[id]!, "Haste"), forcedPlayerAttackFor(g, id)])).toEqual([["Ours A", false, true, "p2"], ["Ours B", false, true, "p3"]]);
    expect(named(g, "p3", "Forêt adverse").length).toBe(1);
    // 508.1d : l'archenemy ne peut pas finir son tour sans ces attaques.
    expect(() => passTurn(g)).toThrow(/attaque/);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mine[0]!, defender: "p2" }, { cardId: mine[1]!, defender: "p3" }] });
    g = passTurn(g);
    expect([named(g, "p2", "Ours A").length, named(g, "p3", "Ours B").length]).toEqual([1, 1]);
  });

  it("Plots That Span Centuries : la fois suivante, trois machinations ; ensuite, de nouveau une seule", () => {
    let g = blank(archenemyGame(["Plots That Span Centuries"], { sharedTeamLife: false }), 1);
    g = setInMotion(g);
    const life = g.players.p1!.life;
    g = nextScheme(g);
    expect(g.players.p1!.life).toBe(life + 3);
    g = nextScheme(g);
    expect(g.players.p1!.life).toBe(life + 4);
  });

  describe("My Laughter Echoes", () => {
    // 60 points de vie au départ, un de plus chaque fois que la seconde machination est mise en marche.
    const start = () => nextScheme(setInMotion(blank(archenemyGame(["My Laughter Echoes"], { sharedTeamLife: false }), 1)));

    it("abandonnée, elle remet en marche la machination de l'événement", () => {
      let g = start();
      expect(awaiting(g)).toBeDefined();
      g = decide(g, true);
      expect(g.players.p1!.life).toBe(62);
      expect(faceUp(g)).toEqual([]);
    });

    it("gardée, elle reste face visible et la machination ne joue qu'une fois", () => {
      let g = start();
      g = decide(g, false);
      expect(g.players.p1!.life).toBe(61);
      expect(faceUp(g)).toEqual(["My Laughter Echoes"]);
    });
  });

  it("My Undead Horde Awakens : abandonnée quand meurt une créature qu'elle a fait revenir, pas une autre", () => {
    let g = blank(archenemyGame(["My Undead Horde Awakens"]), 1);
    g = put(put(g, "p2", creature("Mort A")), "p1", creature("Autre"));
    g = act(g, "p2", { type: "moveCard", cardId: named(g, "p2", "Mort A")[0]!, to: "graveyard", force: true });
    const dead = g.players.p2!.zones.graveyard[0]!;
    g = setInMotion(g);
    // Va jusqu'à l'étape de fin, où se déclenche « you may put target creature card … ».
    for (let i = 0; i < 24 && !awaiting(g) && named(g, "p1", "Mort A").length === 0; i++) g = g.stack.length > 0 ? settle(g, [{ kind: "card", id: dead }]) : act(g, "p1", { type: "nextStep" });
    if (awaiting(g)) g = decide(g, true, [{ kind: "card", id: dead }]);
    const raised = named(g, "p1", "Mort A")[0]!;
    expect(raised).toBeDefined();
    g = settle(act(g, "p1", { type: "moveCard", cardId: named(g, "p1", "Autre")[0]!, to: "graveyard", force: true }));
    expect(faceUp(g)).toContain("My Undead Horde Awakens");
    g = settle(act(g, "p1", { type: "moveCard", cardId: raised, to: "graveyard", force: true }));
    expect(faceUp(g)).not.toContain("My Undead Horde Awakens");
  });
});

describe("Archenemy, lot 18 : les cinq dernières machinations", () => {
  it("les machinations de ce lot sont entièrement gérées, et avec elles les 102", () => {
    const names = ["A Display of My Dark Power", "Choose Your Demise", "I Bask in Your Silent Awe", "Nature Shields Its Own", "You Live Only Because I Will It"];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
    expect((schemes as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => c.name)).toEqual([]);
  });

  const choose = (g: GameState, optionId: string) => settle(act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId }));
  const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
  const labels = (g: GameState) => g.replacementChoice!.options.map((o) => o.label);

  describe("A Display of My Dark Power", () => {
    const pool = (g: GameState, p: string) => Object.entries(g.players[p]!.manaPool).filter(([, n]) => n > 0);

    it("chaque joueur a un mana de plus par terrain, jusqu'au prochain tour de l'archenemy", () => {
      let g = archenemyGame(["A Display of My Dark Power"]);
      g = put(put(g, "p1", land("Forêt A")), "p2", land("Forêt B"));
      g = setInMotion(g);
      g = act(g, "p1", { type: "tapForMana", cardId: named(g, "p1", "Forêt A")[0]!, choice: 0 });
      expect(pool(g, "p1")).toEqual([["G", 2]]);
      g = passTurn(g);
      for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
      g = act(g, "p2", { type: "tapForMana", cardId: named(g, "p2", "Forêt B")[0]!, choice: 0 });
      expect(pool(g, "p2")).toEqual([["G", 2]]);
      g = passTurn(g);
      expect(g.manaTapEffects).toBeUndefined();
    });

    it("un terrain qui produit deux types : le joueur choisit lequel est doublé", () => {
      let g = archenemyGame(["A Display of My Dark Power"]);
      g = put(g, "p1", fakeCard("Karoo", { typeLine: "Land", oracleText: "{T}: Add {G}{W}.", manaCost: "", manaValue: 0 }));
      g = setInMotion(g);
      g = act(g, "p1", { type: "tapForMana", cardId: named(g, "p1", "Karoo")[0]!, choice: 0 });
      expect(g.replacementChoice?.playerId).toBe("p1");
      g = act(g, "p1", { type: "chooseReplacement", optionId: "W" });
      expect(Object.fromEntries(pool(g, "p1"))).toEqual({ G: 1, W: 2 });
    });
  });

  describe("Choose Your Demise", () => {
    /** Les quatre cartes du dessus, deux dans chaque tas ; p3 choisit. */
    function piles(): { g: GameState; top: string[] } {
      let g = structuredClone(archenemyGame(["Choose Your Demise"]));
      // Au premier tour, l'archenemy pioche avant de mettre la machination en marche.
      g = setInMotion(g);
      const top = g.players.p1!.zones.library.slice(0, 4);
      top.forEach((id, i) => { g = structuredClone(g); g.cardData[g.cards[id]!.cardId] = { ...creature(`Carte ${i}`), id: g.cards[id]!.cardId }; });
      return { g, top };
    }

    it("le tas face cachée n'est jamais montré à l'adversaire qui choisit ; le tas choisi va en main, le reste dessous", () => {
      let { g, top } = piles();
      expect(viewFor(g, "p2").replacementChoice!.what).not.toMatch(/Carte|carte 1/);
      for (const where of ["down", "up", "down", "up"]) g = choose(g, where);
      expect(labels(g)).toEqual(["Bruno", "Chloé", "David"]);
      g = choose(g, "p3");
      expect(g.replacementChoice?.playerId).toBe("p3");
      expect(labels(g)[0]).toBe("Tas face cachée : 2 cartes");
      expect(labels(g)[1]).not.toBe(labels(g)[0]);
      const up = [top[1]!, top[3]!].map((id) => nameOf(g, id));
      expect(labels(g)[1]).toBe(`Tas face visible : ${up.join(", ")}`);
      const [hand, size] = [g.players.p1!.zones.hand.length, g.players.p1!.zones.library.length];
      const hidden = [top[0]!, top[2]!].map((id) => nameOf(g, id));
      g = choose(g, "down");
      // L'autre tas est rangé par l'archenemy, dans l'ordre de son choix.
      expect(g.replacementChoice?.playerId).toBe("p1");
      g = choose(g, g.replacementChoice!.options[1]!.id);
      expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
      expect(g.players.p1!.zones.hand.slice(-2).map((id) => nameOf(g, id)).sort()).toEqual([...hidden].sort());
      expect(g.players.p1!.zones.library.length).toBe(size - 2);
      expect(g.players.p1!.zones.library.slice(-2).map((id) => nameOf(g, id))).toEqual([up[1], up[0]]);
    });
  });

  describe("I Bask in Your Silent Awe", () => {
    const spell = fakeCard("Regain", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "", manaValue: 0 });
    function start(): GameState {
      let g = setInMotion(archenemyGame(["I Bask in Your Silent Awe"]));
      g = structuredClone(g);
      for (const p of ["p1", "p2", "p3"]) for (const id of g.players[p]!.zones.hand.slice(0, 2)) g.cardData[g.cards[id]!.cardId] = { ...spell, id: g.cards[id]!.cardId };
      return g;
    }
    const cast = (g: GameState, p: string) => {
      for (let i = 0; i < 8 && g.priority && g.priority.playerId !== p; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
      return applyAction(g, { actorId: p, action: { type: "castSpell", cardId: g.players[p]!.zones.hand.find((id) => nameOf(g, id) === "Regain")! } });
    };
    const main = (g: GameState) => {
      for (let i = 0; i < 10 && g.turn.step !== "main1"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
      return settle(g);
    };

    it("un seul sort par tour pour chaque adversaire, pas pour l'archenemy", () => {
      let g = start();
      for (let i = 0; i < 2; i++) {
        const r = cast(g, "p1");
        if (!r.ok) throw new Error(r.error);
        g = settle(r.state);
      }
      g = main(passTurn(g));
      const first = cast(g, "p2");
      if (!first.ok) throw new Error(first.error);
      g = settle(first.state);
      const second = cast(g, "p2");
      expect(second.ok ? "" : second.error).toMatch(/un seul sort par tour/);
    });

    it("abandonnée à l'entretien si aucun adversaire n'a lancé de sort depuis la fin du dernier tour", () => {
      let g = main(passTurn(start()));
      const r = cast(g, "p2");
      if (!r.ok) throw new Error(r.error);
      g = settle(passTurn(settle(r.state)));
      g = main(g);
      expect(faceUp(g)).toContain("I Bask in Your Silent Awe");
      g = main(passTurn(passTurn(g)));
      expect(faceUp(g)).not.toContain("I Bask in Your Silent Awe");
    });
  });

  describe("Nature Shields Its Own", () => {
    /** Les adversaires attaquent l'archenemy avec `n` créatures de p2, qui n'est pas bloqué. */
    function attack(n: number): GameState {
      let g = setInMotion(archenemyGame(["Nature Shields Its Own"], { sharedTeamLife: false }));
      for (let i = 0; i < n; i++) g = put(g, "p2", creature(`Ours ${i}`));
      g = passTurn(g);
      for (let i = 0; i < 10 && g.turn.step !== "declareAttackers"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
      return settle(act(g, "p2", { type: "declareAttackers", attackers: creaturesOf(g, "p2").map((cardId) => ({ cardId, defender: "p1" })) }));
    }
    const until = (g: GameState, step: string) => {
      for (let i = 0; i < 12 && g.turn.step !== step; i++) g = settle(act(g, g.turn.activePlayerId, { type: "nextStep" }));
      return g;
    };
    function unblocked(g: GameState): GameState {
      g = until(g, "declareBlockers");
      if (g.combat && !g.combat.blocksDeclared.includes("p1")) g = settle(act(g, "p1", { type: "declareBlockers", blocks: [] }));
      return g;
    }

    it("une Plante 0/1 par attaquant non bloqué, qui le bloque : aucune blessure", () => {
      let g = attack(2);
      const life = g.players.p1!.life;
      g = unblocked(g);
      const plants = creaturesOf(g, "p1");
      expect(plants.length).toBe(2);
      expect(plants.flatMap((id) => g.combat!.blockers[id]!).sort()).toEqual([...creaturesOf(g, "p2")].sort());
      expect([...g.combat!.blocked].sort()).toEqual([...creaturesOf(g, "p2")].sort());
      g = until(g, "main2");
      expect(g.players.p1!.life).toBe(life);
      expect(creaturesOf(g, "p1")).toEqual([]);
      expect(faceUp(g)).toContain("Nature Shields Its Own");
    });

    it("abandonnée à la fin du combat, pas avant, quand quatre créatures attaquent l'archenemy", () => {
      let g = unblocked(attack(4));
      expect(creaturesOf(g, "p1").length).toBe(4);
      expect(faceUp(g)).toContain("Nature Shields Its Own");
      g = until(g, "main2");
      expect(faceUp(g)).not.toContain("Nature Shields Its Own");
    });
  });

  it.each([false, true])("Brimaz bloque : le jeton bloque le même attaquant (Brimaz mort en réponse : %s)", (dies) => {
    const brimaz = fakeCard("Brimaz, King of Oreskos", {
      typeLine: "Legendary Creature — Cat Soldier", power: "3", toughness: "4", keywords: ["Vigilance"], manaCost: "{1}{W}{W}", manaValue: 3,
      oracleText: "Vigilance\nWhenever Brimaz attacks, create a 1/1 white Cat Soldier creature token with vigilance that's attacking.\nWhenever Brimaz blocks a creature, create a 1/1 white Cat Soldier creature token with vigilance that's blocking that creature.",
    });
    let g = setInMotion(archenemyGame([]));
    g = put(put(g, "p1", brimaz), "p2", creature("Ours"));
    g = passTurn(g);
    for (let i = 0; i < 10 && g.turn.step !== "declareAttackers"; i++) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    const bear = named(g, "p2", "Ours")[0]!;
    const cat = named(g, "p1", "Brimaz, King of Oreskos")[0]!;
    g = settle(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p1" }] }));
    for (let i = 0; i < 6 && g.turn.step !== "declareBlockers"; i++) g = settle(act(g, g.turn.activePlayerId, { type: "nextStep" }));
    g = act(g, "p1", { type: "declareBlockers", blocks: [{ cardId: cat, attackerId: bear }] });
    if (dies) g = act(g, "p1", { type: "moveCard", cardId: cat, to: "graveyard", force: true });
    g = settle(g);
    const token = creaturesOf(g, "p1").find((id) => g.cards[id]!.isToken && /Cat/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))!;
    expect(g.combat!.blockers[token]).toEqual([bear]);
    expect(g.combat!.blocked).toEqual([bear]);
  });

  describe("You Live Only Because I Will It", () => {
    function start(prepare: (g: GameState) => void = () => {}): GameState {
      const g = structuredClone(archenemyGame(["You Live Only Because I Will It"], { sharedTeamLife: false }));
      [10, 40, 25, 5].forEach((n, i) => { g.players[`p${i + 1}`]!.life = n; });
      prepare(g);
      return setInMotion(g);
    }
    const lives = (g: GameState) => ["p1", "p2", "p3", "p4"].map((p) => g.players[p]!.life);

    it("chaque joueur reçoit l'un des totaux, une seule fois chacun", () => {
      let g = start();
      expect(labels(g)).toEqual(["40", "25", "10 (inchangé)", "5"]);
      g = choose(g, "40");
      expect(labels(g)).toEqual(["25", "10", "5"]);
      g = choose(g, "5");
      g = choose(g, "10");
      expect(g.replacementChoice).toBeUndefined();
      expect(lives(g)).toEqual([40, 5, 10, 25]);
    });

    it("garder tous les totaux : rien ne change", () => {
      let g = start();
      for (const v of ["10", "40", "25"]) g = choose(g, v);
      expect(lives(g)).toEqual([10, 40, 25, 5]);
    });

    it("un joueur qui ne peut pas perdre de points de vie ne reçoit pas un total plus bas (119.8)", () => {
      let g = start((s) => { s.players.p2!.cantLoseLifeTurn = s.turn.number; });
      // p2, à 40, ne peut que garder son total : personne d'autre ne peut le prendre.
      expect(labels(g)).toEqual(["25", "10 (inchangé)", "5"]);
      g = choose(g, "25");
      g = choose(g, "5");
      expect(lives(g)).toEqual([25, 40, 5, 10]);
    });

    it("une équipe qui partage ses points de vie compte pour un seul total", () => {
      const g = structuredClone(archenemyGame(["You Live Only Because I Will It"], { sharedTeamLife: true }));
      g.players.p1!.life = 7;
      let h = setInMotion(g);
      const team = h.players.p2!.life;
      h = choose(h, String(team));
      expect(lives(h)).toEqual([team, 7, 7, 7]);
    });
  });
});
