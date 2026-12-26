import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { evaluateOutcome } from "../src/modes.js";
import { performRestart } from "../src/reducer-restart.js";
import { createGame } from "../src/setup.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, fakeDeck, keepAllHands } from "./helpers.js";
import schemes from "./archenemy-oracle.json" with { type: "json" };

/** Supervillain Rumble (904.12) : chacun pour soi, une pioche de machinations par joueur. */

type OracleCard = { name: string; typeLine: string; oracleText: string };
const all = schemes as OracleCard[];
const real = (name: string): CardData => {
  const c = all.find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: "", manaValue: 0, colors: [], colorIdentity: [] });
};
const FILLER = ["Roots of All Evil", "The Iron Guardian Stirs", "Look Skyward and Despair", "Realms Befitting My Majesty", "Every Dream a Nightmare", "I Delight in Your Convulsions", "Know Naught but Fire", "Your Puny Minds Cannot Fathom", "Delight in the Hunt", "This World Belongs to Me"];
const NAMES = ["Alice", "Bruno", "Chloé"];
const QUIET = "The Iron Guardian Stirs";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Partie à trois ; `tops` : la première machination de p1, p2 et p3. */
function rumble(tops: [string, string, string] = [QUIET, QUIET, QUIET]): GameState {
  const g = keepAllHands(createGame({
    id: "t",
    seed: 3,
    mode: "supervillainRumble",
    randomTurnOrder: false,
    players: NAMES.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [], schemes: [tops[i]!, ...FILLER.filter((n) => n !== tops[i])].map(real) })),
  }));
  tops.forEach((name, i) => {
    const zones = g.players[`p${i + 1}`]!.zones;
    const top = zones.schemes.find((id) => g.cardData[g.cards[id]!.cardId]!.name === name)!;
    zones.schemes = [top, ...zones.schemes.filter((id) => id !== top)];
  });
  return g;
}

const faceUp = (g: GameState, id: string) => g.players[id]!.zones.command.map((c) => g.cardData[g.cards[c]!.cardId]!).filter((c) => /Scheme/.test(c.typeLine)).map((c) => c.name);
const setBy = (g: GameState) => g.log.flatMap((l) => /^(\S+) met en marche la machination (.+)\.$/.exec(l.message)?.slice(1, 3).join(" : ") ?? []);

/** Résout la pile ; s'arrête sur une question ; `targets` répond aux choix de cibles. */
function settle(g: GameState, targets: { kind: "player"; id: string }[] = []): GameState {
  for (let i = 0; i < 60; i++) {
    if (g.replacementChoice) return g;
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets });
    else if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else return g;
  }
  return g;
}
function toStep(g: GameState, step: string, targets: { kind: "player"; id: string }[] = []): GameState {
  for (let i = 0; i < 24 && g.turn.step !== step && !g.replacementChoice; i++) g = g.stack.length > 0 ? settle(g) : act(g, g.turn.activePlayerId, { type: "nextStep" });
  return settle(g, targets);
}
/** Joue la première phase principale du joueur actif, puis termine son tour. */
function playTurn(g: GameState): GameState {
  const active = g.turn.activePlayerId;
  g = toStep(g, "main1");
  for (let i = 0; i < 6 && g.turn.activePlayerId === active && !g.replacementChoice; i++) g = settle(endTurn(g, active));
  return g;
}
function put(g: GameState, playerId: string, card: CardData): GameState {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = `${g.cards[id]!.cardId}-${card.name}`;
  g.cardData[cardId] = { ...card, id: cardId };
  g.cards[id]!.cardId = cardId;
  return act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
}
const creature = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });

describe("Supervillain Rumble : mise en place (904.12)", () => {
  it("chacun pour soi, 40 points de vie, une pioche de machinations cachée par joueur", () => {
    const g = rumble();
    expect(g.teams).toEqual([["p1"], ["p2"], ["p3"]]);
    expect(g.archenemyId).toBeUndefined();
    expect(g.turnOrder.map((id) => g.players[id]!.life)).toEqual([40, 40, 40]);
    expect(g.turnOrder.every((id) => g.players[id]!.zones.schemes.length >= 10)).toBe(true);
    for (const id of g.turnOrder) expect(viewFor(g, "p2").players[id]!.zones.schemes.every((c) => c.hidden)).toBe(true);
  });

  it("refuse un joueur sans pioche de machinations, et une partie à deux", () => {
    const players = NAMES.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), ...(i < 2 ? { schemes: FILLER.map(real) } : {}) }));
    expect(() => createGame({ id: "t", mode: "supervillainRumble", players })).toThrow(/Chloé n'a pas de pioche/);
    expect(() => createGame({ id: "t", mode: "supervillainRumble", players: players.slice(0, 2) })).toThrow(/3 à 5/);
  });

  it("chaque joueur met en marche sa propre machination, à son tour seulement (904.9)", () => {
    let g = rumble(["Look Skyward and Despair", "Roots of All Evil", QUIET]);
    for (let i = 0; i < 3; i++) g = playTurn(g);
    expect(setBy(g)).toEqual(["Alice : Look Skyward and Despair", "Bruno : Roots of All Evil", `Chloé : ${QUIET}`]);
    const tokens = (id: string) => g.players[id]!.zones.battlefield.filter((c) => g.cards[c]!.isToken).length;
    expect(["p1", "p2", "p3"].map(tokens)).toEqual([1, 5, 1]);
    // 904.10 : chacune est retournée sous la pioche de son propriétaire.
    for (const id of g.turnOrder) expect(g.players[id]!.zones.schemes.every((c) => g.cards[c]!.ownerId === id)).toBe(true);
    expect(g.turnOrder.flatMap((id) => faceUp(g, id))).toEqual([]);
  });
});

describe("Supervillain Rumble : machinations « your opponents' end step » (décisions du 2017-06-13)", () => {
  /** p1 a « Because I Have Willed It » ; `counts` : sorts lancés par p2 et p3 pendant le tour de p2. */
  function willed(counts: { p2: number; p3: number }): GameState {
    let g = playTurn(rumble(["Because I Have Willed It", QUIET, QUIET]));
    expect(g.turn.activePlayerId).toBe("p2");
    g = structuredClone(toStep(g, "main1"));
    for (const id of ["p2", "p3"] as const) g.players[id]!.spellsCast = { turn: g.turn.number, count: counts[id] };
    return toStep(g, "end");
  }
  it("Because I Have Willed It : le joueur dont c'est le tour doit avoir lancé quatre sorts à lui seul", () => {
    expect(faceUp(willed({ p2: 3, p3: 3 }), "p1")).toEqual(["Because I Have Willed It"]);
    expect(faceUp(willed({ p2: 4, p3: 0 }), "p1")).toEqual([]);
  });

  it("My Forces Are Innumerable : à l'étape de fin de chaque adversaire, lui seul peut sacrifier", () => {
    let g = rumble(["My Forces Are Innumerable", "This World Belongs to Me", "This World Belongs to Me"]);
    for (const s of ["A", "B"]) g = put(g, "p3", creature(`Ours ${s}`));
    g = playTurn(g);
    // Tour de p2, sans créature : p3 en a deux, mais n'est pas consulté.
    g = playTurn(g);
    expect(g.replacementChoice).toBeFalsy();
    expect(g.turn.activePlayerId).toBe("p3");
    g = toStep(toStep(g, "main1"), "end");
    expect(g.replacementChoice?.playerId).toBe("p3");
    for (let i = 0; i < 2; i++) g = act(g, "p3", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => o.id !== "none")!.id });
    expect(faceUp(settle(g), "p1")).toEqual([]);
  });

  it("My Laughter Echoes : ne réagit pas à la machination d'un autre joueur", () => {
    let g = playTurn(rumble(["My Laughter Echoes", "Roots of All Evil", QUIET]));
    g = playTurn(g);
    expect(faceUp(g, "p1")).toEqual(["My Laughter Echoes"]);
    expect(setBy(g)).toHaveLength(2);
  });
});

describe("Supervillain Rumble : un joueur quitte la partie", () => {
  it("ses machinations partent avec lui, les autres continuent (800.4a)", () => {
    let g = playTurn(rumble(["The Very Soil Shall Shake", "The Very Soil Shall Shake", QUIET]));
    g = playTurn(g);
    g = act(g, "p1", { type: "concede" });
    expect(evaluateOutcome(g).winners).toBeNull();
    expect(faceUp(g, "p1")).toEqual([]);
    expect(faceUp(g, "p2")).toEqual(["The Very Soil Shall Shake"]);
    g = playTurn(g);
    expect(g.turn.activePlayerId).toBe("p2");
    g = toStep(g, "main1");
    expect(setBy(g)).toHaveLength(4);
  });

  it("Know Evil : ses interdictions durent jusqu'au moment où son tour aurait commencé (800.4m)", () => {
    let g = toStep(rumble(["Know Evil", QUIET, QUIET]), "main1", [{ kind: "player", id: "p2" }, { kind: "player", id: "p3" }]);
    for (let i = 0; i < 4 && g.replacementChoice; i++) g = settle(act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id }));
    expect(g.playerBans).toHaveLength(2);
    g = endTurn(g, "p1");
    g = act(g, "p1", { type: "concede" });
    expect(g.playerBans).toHaveLength(2);
    g = playTurn(g);
    expect(g.playerBans).toHaveLength(2);
    g = playTurn(g);
    // Au tour de p2 : celui de p1 aurait commencé juste avant.
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.playerBans).toBeUndefined();
  });
});

it("recommencer la partie (727) : une machination face visible retourne dans la pioche de machinations, pas en bibliothèque", () => {
  const g = structuredClone(playTurn(rumble(["The Very Soil Shall Shake", QUIET, QUIET])));
  const total = g.players.p1!.zones.schemes.length + 1;
  g.restartPending = { controllerId: "p2", keep: [], putOnBattlefield: false };
  performRestart(g);
  expect(g.players.p1!.zones.schemes).toHaveLength(total);
  expect(faceUp(g, "p1")).toEqual([]);
  const cards = [...g.players.p1!.zones.library, ...g.players.p1!.zones.hand];
  expect(cards.some((id) => /Scheme/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))).toBe(false);
});

it("trois bots enchaînent leurs machinations sans se bloquer", () => {
  let g = rumble();
  for (let i = 0; i < 400 && g.turn.number < 10 && !evaluateOutcome(g).winners; i++) {
    const id = g.turnOrder.find((p) => chooseBotAction(g, p));
    expect(id).toBeDefined();
    g = act(g, id!, chooseBotAction(g, id!)!);
  }
  expect(new Set(setBy(g).map((s) => s.split(" ")[0]))).toEqual(new Set(NAMES));
  expect(g.turn.number).toBe(10);
});

describe("Blocages trouvés en jouant des parties entières de bots", () => {
  const card = (name: string, typeLine: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, manaCost: "{1}", manaValue: 1, ...extra });
  const idOf = (g: GameState, name: string) => Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]!.name === name)!.instanceId;
  /** Le bot p1 choisit les cibles de sa machination : son choix doit être accepté. */
  function botAims(g: GameState): string[] {
    for (let i = 0; i < 10 && g.stack.length === 0; i++) g = act(g, "p1", { type: "nextStep" });
    const aim = chooseBotAction(g, "p1")!;
    expect(aim.type).toBe("chooseTargets");
    act(g, "p1", aim);
    return (aim as Extract<GameAction, { type: "chooseTargets" }>).targets.map((t) => (t.kind === "card" ? g.cardData[g.cards[t.id]!.cardId]!.name : t.id));
  }

  it("bot : un permanent par adversaire pour Chaos Is My Plaything", () => {
    let g = rumble(["Chaos Is My Plaything", QUIET, QUIET]);
    g = put(put(g, "p2", creature("Ours A")), "p3", creature("Ours B"));
    expect(botAims(g)).toEqual(["Ours A", "Ours B"]);
  });

  it("bot : sans artefact en jeu, All Shall Smolder in My Wake vise quand même l'enchantement", () => {
    expect(botAims(put(rumble(["All Shall Smolder in My Wake", QUIET, QUIET]), "p2", card("Malédiction", "Enchantment")))).toEqual(["Malédiction"]);
  });

  function attackStep(g: GameState): GameState {
    g = structuredClone(toStep(toStep(g, "main1"), "beginCombat"));
    for (const id of g.players.p1!.zones.battlefield) delete g.cards[id]!.summoningSick;
    return act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  }

  it("508.1d : une créature obligée d'attaquer un joueur n'a pas à payer sa taxe d'attaque", () => {
    let g = put(rumble(), "p1", creature("Zombie"));
    g = put(g, "p3", card("Prison", "Enchantment", { oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." }));
    g = attackStep(g);
    g = structuredClone(g);
    g.forcedPlayerAttacks = [{ creatureId: idOf(g, "Zombie"), defender: "p3", turn: g.turn.number, eachCombat: true }];
    act(g, "p1", { type: "declareAttackers", attackers: [] });
  });

  it("509.4b : un jeton arrivé en bloquant une créature avec la menace n'empêche pas un autre joueur de déclarer ses bloqueurs", () => {
    let g = put(put(rumble(), "p1", card("Démon", "Creature — Demon", { power: "3", toughness: "3", oracleText: "Menace" })), "p1", creature("Ours"));
    g = put(put(g, "p2", creature("Plante")), "p3", creature("Garde"));
    g = attackStep(g);
    const [demon, bear, plant] = [idOf(g, "Démon"), idOf(g, "Ours"), idOf(g, "Plante")];
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: demon, defender: "p2" }, { cardId: bear, defender: "p3" }] });
    g = settle(g);
    for (let i = 0; i < 3 && g.turn.step !== "declareBlockers"; i++) g = settle(act(g, "p1", { type: "nextStep" }));
    g = structuredClone(act(g, "p2", { type: "declareBlockers", blocks: [] }));
    g.combat!.blockers[plant] = [demon];
    act(g, "p3", { type: "declareBlockers", blocks: [] });
  });
});
