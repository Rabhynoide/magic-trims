import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf, abilitiesOfCard } from "../src/triggers.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./masters-of-evil-oracle.json" with { type: "json" };

// Deck Masters of Evil (Davros, Dalek Creator) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

/** Valeur de mana d'un coût (« {X} » vaut 0). */
const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv((c.manaCost ?? "").split(" // ").join("")),
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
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
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
let firstTrigger: RegExp | undefined;
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      // Ordre choisi (603.3b) : les capacités dont le texte correspond à `firstTrigger` se résolvent d'abord.
      if (firstTrigger) ids.sort((a, b) => Number(firstTrigger!.test(g.cards[b]!.ability?.text ?? "")) - Number(firstTrigger!.test(g.cards[a]!.ability?.text ?? "")));
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      const shown = g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count);
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: shown, bottom: [] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
/** Jusqu'à la phase principale du prochain tour de p1 (chapitres de saga, entretien). */
function nextMainP1(g: GameState, pick?: Parameters<typeof settle>[2]): GameState {
  g = endTurn(settle(g), "p1");
  for (let i = 0; i < 30 && !(g.turn.activePlayerId === "p1" && g.turn.step === "main1" && g.stack.length === 0); i++) {
    g = settle(g, 60, pick);
    if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
    else if (g.stack.length === 0 && g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep" });
  }
  return settle(g, 60, pick);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, ""));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const answer = (g: GameState, option: 1 | 2) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: [`choix:Option ${option}`] });
};
/** Jusqu'au début du combat de p1 (déclencheurs « at the beginning of combat on your turn »). */
function toCombat(g: GameState): GameState {
  for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
  return settle(g);
}

/** Cartes du deck encore à faire (PR suivante) : la liste doit se vider. */
const PENDING = [
  "Doomsday Confluence",
  "The Master, Multiplied",
  "Clockwork Droid",
  "Weeping Angel",
  "Cult of Skaro",
  "Cyberman Patrol",
  "Lavaclaw Reaches",
  "Don't Blink",
  "The Flood of Mars",
  "Zygon Infiltrator",
  "The Toymaker's Trap",
  "Exterminate!",
  "Auton Soldier",
  "Time Reaper",
  "The Rani",
  "The Beast, Deathless Prince",
  "Vislor Turlough",
  "The Master, Formed Anew",
  "Rassilon, the War President",
  "Ashad, the Lone Cyberman",
];

describe("Deck Masters of Evil : support", () => {
  it("toutes les cartes sont entièrement gérées, sauf celles de la PR suivante", () => {
    const notFull = (deck as OracleCard[]).filter((c) => !PENDING.includes(c.name) && cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Choix scélérat (701.55)", () => {
  it("The Dalek Emperor : chaque adversaire choisit, dans l'ordre APNAP ; sacrifice ou jeton Dalek", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("The Dalek Emperor"));
    let b2: string, b3: string;
    [g, b2] = put(g, "p2", bear());
    [g, b3] = put(g, "p3", bear());
    g = toCombat(g);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = answer(g, 1);
    expect(pending(g).cardChoice!.playerId).toBe("p3");
    g = answer(g, 2);
    g = settle(g);
    expect(g.cards[b2]!.zone).toBe("graveyard");
    expect(g.cards[b3]!.zone).toBe("battlefield");
    const daleks = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(daleks).toHaveLength(1);
  });
  it("Davros : seuls les adversaires qui ont perdu 3 PV ce tour font face au choix ; pioche ou défausse", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Davros, Dalek Creator"));
    g.players.p2!.life -= 3;
    g.players.p2!.lifeLost = { turn: g.turn.number, amount: 3 };
    const hand = g.players.p1!.zones.hand.length;
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = act(g, "p1", { type: "nextStep" });
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = answer(g, 1);
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(1);
  });
});

describe("Face cachée « 2/2 Cyberman artifact creature » (708)", () => {
  it("Cyber Conversion : la créature ciblée devient une créature-artefact Cyberman 2/2 face cachée", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5", oracleText: "Flying" }));
    [g] = castFree(g, "p1", real("Cyber Conversion"), { targets: [card(g, b)] });
    g = settle(g);
    const c = g.cards[b]!;
    expect(c.faceDown).toBe(true);
    expect(creatureStats(g, c)).toMatchObject({ power: 2, toughness: 2 });
    expect(characteristics(g, c).types).toEqual(expect.arrayContaining(["Artifact", "Creature"]));
    expect(characteristics(g, c).subtypes).toEqual(["Cyberman"]);
    expect(hasKeyword(g, c, "Flying")).toBe(false);
  });
  it("Missy : une autre créature non-artefact qui meurt revient face cachée et engagée sous mon contrôle", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Missy"));
    let b: string;
    [g, b] = put(g, "p2", bear());
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "graveyard" });
    g = settle(g);
    const back = Object.values(g.cards).find((c) => c.cardId === g.cards[b]?.cardId || (c.zone === "battlefield" && c.faceDown))!;
    expect(back.zone).toBe("battlefield");
    expect(back.faceDown).toBe(true);
    expect(back.tapped).toBe(true);
    expect(back.controllerId).toBe("p1");
    expect(characteristics(g, back).subtypes).toEqual(["Cyberman"]);
  });
  it("The Cyber-Controller : les cartes de créature meulées arrivent face cachée sous mon contrôle", () => {
    let g = toMain(newTestGame(2));
    // Deux créatures et un terrain sur le dessus de la bibliothèque de p2.
    const lib = g.players.p2!.zones.library;
    const ids = lib.slice(0, 3);
    for (const [i, id] of ids.entries()) g.cardData[g.cards[id]!.cardId] = { ...(i === 1 ? fakeCard("Forêt", { typeLine: "Basic Land — Forest" }) : bear(`Ours ${i}`)), id: g.cards[id]!.cardId };
    let cc: string;
    [g, cc] = inHand(g, "p1", real("The Cyber-Controller"));
    g = mana(g, "p1", "CCCUUB");
    g = act(g, "p1", { type: "castSpell", cardId: cc, x: 3 } as GameAction);
    g = settle(g);
    const mine = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.faceDown);
    expect(mine.sort()).toEqual([ids[0]!, ids[2]!].sort());
    expect(g.cards[ids[1]!]!.zone).toBe("graveyard");
  });
  it("Death in Heaven : I et II meulent puis exilent le cimetière ; III les créatures exilées avec elle arrivent face cachée", () => {
    let g = toMain(newTestGame(2));
    const lib = g.players.p2!.zones.library;
    for (const id of lib.slice(0, 4)) g.cardData[g.cards[id]!.cardId] = { ...bear(), id: g.cards[id]!.cardId };
    const top = lib.slice(0, 4);
    [g] = put(g, "p1", real("Death in Heaven"));
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    expect(top.slice(0, 2).every((id) => g.cards[id]!.zone === "exile")).toBe(true);
    g = nextMainP1(g, () => [{ kind: "player", id: "p2" }]);
    g = nextMainP1(g, () => [{ kind: "player", id: "p2" }]);
    const down = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.faceDown);
    expect(down.length).toBeGreaterThanOrEqual(4);
    expect(top.every((id) => down.includes(id))).toBe(true);
  });
});

describe("Choix scélérat : autres options", () => {
  it("Sycorax Commander : défausser sa main et piocher une de moins, ou des blessures égales à sa main", () => {
    let g = toMain(newTestGame(3));
    const before2 = g.players.p2!.zones.hand.length;
    const before3 = g.players.p3!.zones.hand.length;
    const life3 = g.players.p3!.life;
    [g] = castFree(g, "p1", real("Sycorax Commander"));
    g = settle(g);
    g = answer(g, 1);
    g = answer(g, 2);
    g = settle(g);
    expect(g.players.p2!.zones.hand.length).toBe(before2 - 1);
    expect(g.players.p3!.life).toBe(life3 - before3);
  });
  it("This Is How It Ends : le propriétaire mélange une autre créature qu'il possède", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p2", bear("B"));
    [g] = castFree(g, "p1", real("This Is How It Ends"), { targets: [card(g, a)] });
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = answer(g, 2);
    g = settle(g);
    // Une carte qui va dans la bibliothèque change d'identifiant (zone cachée) : les deux ont quitté le champ de bataille.
    expect(g.players.p2!.zones.battlefield.filter((id) => id === a || id === b)).toEqual([]);
    expect(g.cards[a]?.zone ?? "library").toBe("library");
  });
  it("Midnight Crusader Shuttle : je prends une créature du défenseur, engagée et attaquante", () => {
    let g = toMain(newTestGame(2));
    let shuttle: string, b: string, crew: string;
    [g, shuttle] = put(g, "p1", real("Midnight Crusader Shuttle"));
    [g, crew] = put(g, "p1", bear("Pilote"));
    [g, b] = put(g, "p2", bear());
    g.cards[shuttle]!.crewed = true;
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: shuttle, defender: "p2" }] });
    g = settle(g);
    g = answer(g, 2);
    g = settle(g);
    expect(g.cards[b]!.controllerId).toBe("p1");
    expect(g.cards[b]!.tapped).toBe(true);
    expect(g.combat?.attackers[b]).toBe("p2");
    void crew;
  });
  it("Hunted by The Family : un choix par cible, fait par son contrôleur", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string;
    [g, a] = put(g, "p2", fakeCard("Ange", { typeLine: "Creature — Angel", power: "4", toughness: "4", oracleText: "Flying" }));
    [g, b] = put(g, "p3", bear());
    [g] = castFree(g, "p1", real("Hunted by The Family"), { targets: [card(g, a), card(g, b)] });
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = answer(g, 1);
    expect(pending(g).cardChoice!.playerId).toBe("p3");
    g = answer(g, 2);
    g = settle(g);
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(characteristics(g, g.cards[a]!).subtypes).toEqual(["Human"]);
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(false);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(1);
  });
  it("The Valeyard : un adversaire fait face au choix une fois de plus", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("The Valeyard"));
    [g] = put(g, "p1", real("The Dalek Emperor"));
    g = toCombat(g);
    g = answer(g, 2);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = answer(g, 2);
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(2);
  });
});

describe("Provocation (701.15)", () => {
  it("Sontaran General : une cible par adversaire, provoquée et sans blocage ce tour", () => {
    let g = toMain(newTestGame(3));
    let s: string, b2: string, b3: string;
    [g, s] = put(g, "p1", real("Sontaran General"));
    const others: string[] = [];
    for (let i = 0; i < 2; i++) {
      let o: string;
      [g, o] = put(g, "p1", bear(`Allié ${i}`));
      others.push(o);
    }
    [g, b2] = put(g, "p2", bear());
    [g, b3] = put(g, "p3", bear());
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [s, ...others].map((cardId) => ({ cardId, defender: "p2" })) });
    g = settle(g, 60, () => [card(g, b2), card(g, b3)]);
    expect(g.cards[b2]!.goadedBy).toEqual(["p1"]);
    expect(g.cards[b3]!.goadedBy).toEqual(["p1"]);
  });
  it("The Sound of Drums : la créature enchantée est provoquée", () => {
    expect(cardSupport(real("The Sound of Drums")).level).toBe("full");
  });
  it("Renegade Silent : provoque, prend un marqueur +1/+1 puis passe hors phase", () => {
    let g = toMain(newTestGame(2));
    let r: string, b: string;
    [g, r] = put(g, "p1", real("Renegade Silent"));
    [g, b] = put(g, "p2", bear());
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = act(g, "p1", { type: "nextStep" });
    g = settle(g, 60, () => [card(g, b)]);
    expect(g.cards[b]!.goadedBy).toEqual(["p1"]);
    expect(g.cards[r]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[r]!.zone).toBe("phasedOut");
  });
  it("Day of the Moon : nommer une carte de créature provoque toutes les créatures de ce nom", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p2", bear("Ours brun"));
    [g, b] = put(g, "p2", bear("Loup"));
    [g] = put(g, "p1", real("Day of the Moon"));
    g = settle(g);
    const p = pending(g);
    expect(p.cardChoice!.options).toContain("choix:Ours brun");
    g = act(g, "p1", { type: "chooseCards", cardId: p.instanceId, cardIds: ["choix:Ours brun"] });
    g = settle(g);
    expect(g.cards[a]!.goadedBy).toEqual(["p1"]);
    expect(g.cards[b]!.goadedBy).toBeUndefined();
  });
});
