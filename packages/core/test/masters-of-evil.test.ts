import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf, abilitiesOfCard } from "../src/triggers.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import { goadersOf, legendRuleApplies } from "../src/statics.js";
import { viewFor } from "../src/view.js";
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

/** Cartes du deck encore à faire : aucune. */
const PENDING: string[] = [];

describe("Deck Masters of Evil : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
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

describe("Deck Masters of Evil, lot 2 : comportement", () => {
  const dalek = (name = "Dalek") => fakeCard(name, { typeLine: "Artifact Creature — Dalek", power: "3", toughness: "3", manaCost: "{3}", manaValue: 3, colors: ["B"] });
  const toAttack = (g: GameState) => {
    for (let i = 0; i < 4 && g.turn.step !== "declareAttackers"; i++) g = act(g, "p1", { type: "nextStep" });
    return g;
  };

  it("Clockwork Droid : épuisé en attaquant, il ne peut pas être bloqué, regarde 1 carte et ne se dégagera pas", () => {
    let g = toMain(newTestGame(2));
    let droid: string, other: string;
    [g, droid] = put(g, "p1", real("Clockwork Droid"));
    [g, other] = put(g, "p1", bear());
    g = toAttack(g);
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: other, defender: "p2", exert: true }] })).toMatch(/épuisé/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: droid, defender: "p2", exert: true }] });
    g = settle(g);
    expect(hasKeyword(g, g.cards[droid]!, "can't be blocked" as never) || characteristics(g, g.cards[droid]!).keywords.includes("can't be blocked")).toBe(true);
    expect(g.cards[droid]!.skipUntap).toEqual({ player: "p1", steps: 1 });
  });

  it("Cult of Skaro : un mode tiré au hasard quand il attaque", () => {
    let g = toMain(newTestGame(2));
    let cult: string;
    [g, cult] = put(g, "p1", real("Cult of Skaro"));
    g = toAttack(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: cult, defender: "p2" }] });
    g = settle(g);
    expect(g.log.map((l) => JSON.stringify(l)).join("\n")).toMatch(/Mode tiré au hasard/);
  });

  it("Doomsday Confluence : X = 2, le même mode deux fois (deux Daleks)", () => {
    let g = toMain(newTestGame(2));
    let sp: string;
    [g, sp] = inHand(g, "p1", real("Doomsday Confluence"));
    g = mana(g, "p1", "CCCCB");
    g = act(g, "p1", { type: "castSpell", cardId: sp, x: 2 } as GameAction);
    const before = g.players.p1!.zones.battlefield.length;
    for (let i = 0; i < 10 && !g.cards[sp]!.modes; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(refuse(g, "p1", { type: "chooseModes", cardId: sp, modes: [1] })).toMatch(/2/);
    g = act(g, "p1", { type: "chooseModes", cardId: sp, modes: [1, 1] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 2);
  });

  it("Weeping Angel : n'est plus une créature jusqu'à la fin du tour quand un adversaire lance une créature", () => {
    let g = toMain(newTestGame(2));
    let angel: string;
    [g, angel] = put(g, "p1", real("Weeping Angel"));
    g.turn.activePlayerId = "p2";
    g.priority = { playerId: "p2", passes: 0 } as never;
    let b: string;
    [g, b] = inHand(g, "p2", fakeCard("Ours flash", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{G}", manaValue: 1, oracleText: "Flash" }));
    g = mana(g, "p2", "G");
    g = act(g, "p2", { type: "castSpell", cardId: b });
    g = settle(g);
    expect(characteristics(g, g.cards[angel]!).types).not.toContain("Creature");
  });

  it("Cyberman Patrol : les créatures-artefacts que je contrôle ont l'afflict 3", () => {
    let g = toMain(newTestGame(2));
    let d: string;
    [g] = put(g, "p1", real("Cyberman Patrol"));
    [g, d] = put(g, "p1", dalek());
    expect(characteristics(g, g.cards[d]!).abilities).toContain("Whenever this creature becomes blocked, defending player loses 3 life.");
  });

  it("Ashad : le premier sort d'artefact non légendaire du tour a la victime 2 (copie en jeton)", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g] = put(g, "p1", real("Ashad, the Lone Cyberman"));
    [g, victim] = put(g, "p1", bear("Victime"), 1);
    [g] = castFree(g, "p1", real("Clockwork Droid"), { casualty: victim } as never);
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Clockwork Droid").length).toBe(2);
  });

  it("Exterminate! : réplique en engageant un Dalek par paiement", () => {
    let g = toMain(newTestGame(2));
    let d1: string, d2: string, t1: string, t2: string, sp: string;
    [g, d1] = put(g, "p1", dalek("Dalek 1"));
    [g, d2] = put(g, "p1", dalek("Dalek 2"), 1);
    [g, t1] = put(g, "p2", bear("Cible 1"));
    [g, t2] = put(g, "p2", bear("Cible 2"), 1);
    [g, sp] = inHand(g, "p1", real("Exterminate!"), 2);
    g = mana(g, "p1", "CCB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: sp, targets: [card(g, t1)], kickCount: 2, replicateTap: [d1] } as never)).toMatch(/Réplique/);
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [card(g, t1)], kickCount: 1, replicateTap: [d1] } as never);
    expect(g.cards[d1]!.tapped).toBe(true);
    for (let i = 0; i < 10 && !g.stack.some((id) => g.cards[id]!.newTargets); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const copy = g.stack.find((id) => g.cards[id]!.newTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [card(g, t2)] });
    g = settle(g);
    expect(g.cards[t2]!.zone).toBe("graveyard");
    expect(g.cards[t1]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBeLessThan(40);
    void d2;
  });

  it("Rassilon : le sort non-créature lancé depuis l'exil a la conspiration", () => {
    let g = toMain(newTestGame(2));
    let c1: string, c2: string, sp: string;
    [g] = put(g, "p1", real("Rassilon, the War President"));
    [g, c1] = put(g, "p1", fakeCard("Zombie 1", { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "{B}", manaValue: 1, colors: ["B"] }), 1);
    [g, c2] = put(g, "p1", fakeCard("Zombie 2", { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "{B}", manaValue: 1, colors: ["B"] }), 1);
    [g, sp] = inHand(g, "p1", fakeCard("Sondage", { typeLine: "Sorcery", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], oracleText: "Draw a card." }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: sp, to: "exile", force: true });
    g.cards[sp]!.castPermission = { free: false, turn: g.turn.number, lasting: true, reason: "test", caster: "p1" };
    g = mana(g, "p1", "CB");
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: sp, conspire: [c1, c2] } as never);
    g = settle(g);
    expect(g.cards[c1]!.tapped && g.cards[c2]!.tapped).toBe(true);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Don't Blink : une créature qui reviendrait de l'exil est mélangée dans la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = inHand(g, "p2", bear());
    const cid = g.cards[b]!.cardId;
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "exile", force: true });
    const ex = Object.values(g.cards).find((c) => c.cardId === cid)!.instanceId;
    [g] = castFree(g, "p1", real("Don't Blink"), {});
    g = settle(g);
    g = act(g, "p2", { type: "moveCard", cardId: ex, to: "battlefield", force: true });
    const now = Object.values(g.cards).filter((c) => c.cardId === cid);
    expect(now.map((c) => c.zone)).toEqual(["library"]);
  });

  it("The Toymaker's Trap : nombre secret caché à l'adversaire, mauvaise réponse = PV perdus et pioche", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("The Toymaker's Trap"));
    g = endTurn(settle(g), "p1");
    g = endTurn(settle(g), "p2");
    for (let i = 0; i < 3 && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) g = settle(g);
    let p = pending(g);
    expect(p.cardChoice!.options).toEqual(["choix:1", "choix:2", "choix:3", "choix:4", "choix:5"]);
    g = act(g, "p1", { type: "chooseCards", cardId: p.instanceId, cardIds: ["choix:3"] });
    g = settle(g);
    p = pending(g);
    expect(p.cardChoice!.playerId).toBe("p2");
    const seen = viewFor(g, "p2").stack.find((c) => !c.hidden && c.instanceId === p.instanceId) as { choices?: Record<number, string[]> } | undefined;
    expect(Object.values(seen?.choices ?? {}).flat()).not.toContain("choix:3");
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p2", { type: "chooseCards", cardId: p.instanceId, cardIds: ["choix:2"] });
    g = settle(g);
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Vislor Turlough : l'adversaire en prend le contrôle et elle est provoquée tant qu'il la contrôle", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = castFree(g, "p1", real("Vislor Turlough"));
    g = settle(g);
    const t = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (t) g = act(g, "p1", { type: "decideOptional", cardId: t.instanceId, accept: true });
    g = settle(g);
    expect(g.cards[v]!.controllerId).toBe("p2");
    expect(goadersOf(g, g.cards[v]!)).toEqual(["p1"]);
  });

  it("Zygon Infiltrator : copie de la créature engagée tant qu'elle reste engagée", () => {
    let g = toMain(newTestGame(2));
    let z: string, b: string;
    [g, z] = put(g, "p1", real("Zygon Infiltrator"));
    [g, b] = put(g, "p2", bear("Ours brun"));
    g = mana(g, "p1", "CCU");
    g = act(g, "p1", { type: "activateAbility", cardId: z, index: abilityIndex(g, z, "Body-print"), targets: [card(g, b)] });
    g = settle(g);
    expect(g.cards[b]!.tapped).toBe(true);
    expect(g.cards[b]!.counters.stun).toBe(1);
    expect(g.cardData[g.cards[z]!.cardId]!.name).toBe("Ours brun");
    g = act(g, "p2", { type: "setTapped", cardIds: g.players.p2!.zones.battlefield, tapped: false });
    g = settle(g);
    expect(g.cardData[g.cards[z]!.cardId]!.name).toBe("Zygon Infiltrator");
  });

  it("The Flood of Mars : un terrain ciblé devient une Île en plus de ses types", () => {
    let g = toMain(newTestGame(2));
    let f: string, land: string;
    [g, f] = put(g, "p1", real("The Flood of Mars"));
    [g, land] = put(g, "p2", fakeCard("Montagne", { typeLine: "Basic Land — Mountain", oracleText: "({T}: Add {R}.)" }));
    g = toAttack(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: f, defender: "p2" }] });
    g = settle(g, 60, () => [card(g, land)]);
    expect(g.cards[land]!.counters.flood).toBe(1);
    expect(characteristics(g, g.cards[land]!).subtypes).toEqual(expect.arrayContaining(["Mountain", "Island"]));
  });

  it("The Master, Multiplied : la règle des légendes ne s'applique pas à mes jetons de créature", () => {
    let g = toMain(newTestGame(2));
    let tok: string;
    [g] = put(g, "p1", real("The Master, Multiplied"));
    [g, tok] = put(g, "p1", fakeCard("Légende", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" }), 1);
    g.cards[tok]!.isToken = true;
    expect(legendRuleApplies(g, g.cards[tok]!)).toBe(false);
  });
});
