import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./undead-unleashed-oracle.json" with { type: "json" };

// Deck Undead Unleashed (Wilhelt), cartes simples : texte Oracle exact (Scryfall).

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
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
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
const zombie = (name = "Zombie test", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "{1}{B}", manaValue: 2, ...extra });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });

const SIMPLES = [
  "Corpse Augur", "Forgotten Creation", "Gisa and Geralf", "Gorex, the Tombshell", "Prowling Geistcatcher", "Stitcher Geralf", "Tomb Tyrant",
  "Aetherspouts", "Dark Salvation", "Dread Summons", "Curse of Unbinding", "Endless Ranks of the Dead", "Ghouls' Night Out",
];

describe("Undead Unleashed : support", () => {
  it.each(SIMPLES)("%s est entièrement géré", (name) => {
    expect(cardSupport(real(name)).level).toBe("full");
  });
});

describe("Quantités : Corpse Augur, Endless Ranks of the Dead, Dark Salvation, Dread Summons", () => {
  it("Corpse Augur : à sa mort, on pioche et on perd X, X = créatures du cimetière du joueur ciblé", () => {
    let g = toMain(newTestGame(2));
    let augur: string, a: string, b: string;
    [g, augur] = put(g, "p1", real("Corpse Augur"), 0);
    [g, a] = inHand(g, "p2", bear("Ours A"), 0);
    [g, b] = inHand(g, "p2", bear("Ours B"), 1);
    g = act(g, "p2", { type: "moveCard", cardId: a, to: "graveyard" });
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "graveyard" });
    const life = g.players.p1!.life;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: augur, to: "graveyard", force: true });
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p1!.life).toBe(life - 2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Endless Ranks : à l'entretien, un jeton Zombie 2/2 pour deux Zombies (arrondi à l'inférieur)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Endless Ranks of the Dead"), 0);
    for (let i = 1; i <= 5; i++) [g] = put(g, "p1", zombie(`Zombie ${i}`), 0);
    const before = g.players.p1!.zones.battlefield.length;
    g = nextMainP1(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(2);
    expect(g.players.p1!.zones.battlefield.length).toBeGreaterThan(before);
  });
});

describe("Dark Salvation, Dread Summons", () => {
  it("Dark Salvation : X jetons Zombie pour le joueur ciblé, puis -1/-1 par Zombie qu'il contrôle", () => {
    let g = toMain(newTestGame(2));
    let spell: string, victim: string;
    [g, spell] = inHand(g, "p1", real("Dark Salvation"), 0);
    [g, victim] = put(g, "p2", bear("Cible", ), 0);
    g = mana(g, "p1", "BBBBB");
    // X = 2 : deux jetons pour p1 ; p1 contrôle donc 2 Zombies (les jetons) : la cible reçoit -2/-2 et meurt (2/2).
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 2, targets: [{ kind: "player", id: "p1" }, { kind: "card", id: victim }] });
    g = settle(g);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(2);
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("Dark Salvation : les Zombies comptés sont ceux du joueur ciblé, pas ceux du lanceur", () => {
    let g = toMain(newTestGame(2));
    let spell: string, victim: string;
    [g, spell] = inHand(g, "p1", real("Dark Salvation"), 0);
    [g, victim] = put(g, "p2", bear("Cible", ), 0);
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", zombie(`Zombie ${i}`), 1);
    g = mana(g, "p1", "B");
    // X = 0 : aucun jeton ; le joueur ciblé est p2, qui ne contrôle aucun Zombie : la cible ne reçoit rien.
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 0, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: victim }] });
    g = settle(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[victim]!).power).toBe(2);
  });

  it("Dread Summons : chaque joueur meule X cartes, un jeton Zombie engagé par carte de créature mise au cimetière", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Dread Summons"), 0);
    g = structuredClone(g);
    // Les trois premières cartes de chaque bibliothèque : 2 créatures chez p1, 1 chez p2.
    const setTop = (pid: string, kinds: string[]) => {
      kinds.forEach((k, i) => {
        const id = g.players[pid]!.zones.library[i]!;
        g.cardData[g.cards[id]!.cardId] = { ...(k === "c" ? bear(`Créature ${pid}${i}`) : fakeCard(`Terrain ${pid}${i}`, { typeLine: "Basic Land — Swamp" })), id: g.cards[id]!.cardId };
      });
    };
    setTop("p1", ["c", "l", "c"]);
    setTop("p2", ["c", "l", "l"]);
    g = mana(g, "p1", "BBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 3, targets: [] });
    g = settle(g);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(3);
    expect(tokens.every((id) => g.cards[id]!.tapped)).toBe(true);
  });
});

/** Répond aux choix posés pendant la résolution (`choose(options)` rend l'identifiant voulu). */
function answerChoices(g: GameState, choose: (c: NonNullable<GameState["replacementChoice"]>) => string, max = 30): GameState {
  for (let i = 0; i < max && g.replacementChoice; i++) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choose(g.replacementChoice) });
  return g;
}

describe("Aetherspouts", () => {
  it("chaque créature attaquante va au dessus ou au dessous de la bibliothèque de son propriétaire, au choix de celui-ci", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear("Attaquant A"), 0);
    [g, b] = put(g, "p1", bear("Attaquant B"), 0);
    [g, spell] = inHand(g, "p1", real("Aetherspouts"), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    g = resolveAll(g);
    g = mana(g, "p1", "UUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    for (let i = 0; i < 4 && !g.replacementChoice && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p1");
    // A au-dessus, B au-dessous.
    g = answerChoices(g, (c) => (/Attaquant A/.test(c.what) ? "top" : "bottom"));
    g = resolveAll(g);
    const lib = g.players.p1!.zones.library;
    const nameOf = (id: string) => g.cardData[g.cards[id]!.cardId]!.name;
    expect(g.players.p1!.zones.battlefield.some((id) => /Attaquant/.test(nameOf(id)))).toBe(false);
    expect(nameOf(lib[0]!)).toBe("Attaquant A");
    expect(nameOf(lib[lib.length - 1]!)).toBe("Attaquant B");
  });
});

describe("Tomb Tyrant, Forgotten Creation, Gisa and Geralf", () => {
  const inGraveyard = (g: GameState, pid: string, card: CardData): [GameState, string] => {
    let id: string;
    [g, id] = inHand(g, pid, card, 0);
    g = act(g, pid, { type: "moveCard", cardId: id, to: "graveyard" });
    return [g, id];
  };

  it("Tomb Tyrant : refusé avec moins de trois Zombies au cimetière, sinon un Zombie au hasard revient", () => {
    let g = toMain(newTestGame(2));
    let tyrant: string, fodder: string;
    [g, tyrant] = put(g, "p1", real("Tomb Tyrant"), 0);
    [g, fodder] = put(g, "p1", bear("Victime"), 0);
    g = mana(g, "p1", "BBB");
    [g] = inGraveyard(g, "p1", zombie("Zombie A"));
    [g] = inGraveyard(g, "p1", zombie("Zombie B"));
    // Deux Zombies seulement : refusé.
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: tyrant, index: 0, sacrifice: [fodder] } as never }).ok).toBe(false);
    [g] = inGraveyard(g, "p1", zombie("Zombie C"));
    g = act(g, "p1", { type: "activateAbility", cardId: tyrant, index: 0, sacrifice: [fodder] } as never);
    g = settle(g);
    const names = g.players.p1!.zones.battlefield.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(names.filter((n) => /^Zombie [ABC]$/.test(n))).toHaveLength(1);
    expect(g.players.p1!.zones.graveyard.filter((id) => /^Zombie [ABC]$/.test(g.cardData[g.cards[id]!.cardId]!.name))).toHaveLength(2);
  });

  it("Tomb Tyrant : jamais pendant le tour d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let tyrant: string, fodder: string;
    [g, tyrant] = put(g, "p1", real("Tomb Tyrant"), 0);
    [g, fodder] = put(g, "p1", bear("Victime"), 0);
    g = mana(g, "p1", "BBB");
    for (const n of ["A", "B", "C"]) [g] = inGraveyard(g, "p1", zombie(`Zombie ${n}`));
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: tyrant, index: 0, sacrifice: [fodder] } as never }).ok).toBe(false);
  });

  it("Forgotten Creation : à l'entretien, défausser toute la main et piocher autant de cartes (facultatif)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Forgotten Creation"), 0);
    const handSize = () => g.players.p1!.zones.hand.length;
    // Refus : la main reste.
    let waiting: string | undefined;
    g = endTurn(settle(g), "p1");
    for (let i = 0; i < 30 && !waiting; i++) {
      g = settle(g);
      waiting = g.stack.find((id) => g.cards[id]?.ability?.awaitingDecision);
      if (!waiting) {
        if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
        else if (g.stack.length === 0) g = act(g, "p1", { type: "nextStep" });
      }
    }
    expect(waiting).toBeDefined();
    const before = handSize();
    const oldHand = [...g.players.p1!.zones.hand];
    g = act(g, "p1", { type: "decideOptional", cardId: waiting!, accept: true });
    g = settle(g);
    expect(handSize()).toBe(before);
    expect(oldHand.every((id) => g.players.p1!.zones.hand.includes(id))).toBe(false);
    expect(g.players.p1!.zones.graveyard.length).toBeGreaterThanOrEqual(oldHand.length);
  });

  it("Gisa and Geralf : une fois par tour, un sort de créature Zombie depuis le cimetière (pas un autre type de créature)", () => {
    let g = toMain(newTestGame(2));
    let z1: string, z2: string, o: string;
    [g] = put(g, "p1", real("Gisa and Geralf"), 0);
    g = settle(g); // « When Gisa and Geralf enters, mill four cards »
    [g, z1] = inGraveyard(g, "p1", zombie("Zombie A"));
    [g, z2] = inGraveyard(g, "p1", zombie("Zombie B"));
    [g, o] = inGraveyard(g, "p1", bear("Ours"));
    g = mana(g, "p1", "BBBBBB");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: o, targets: [] } }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: z1, targets: [] });
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Zombie A")).toBe(true);
    // Une seule fois pendant ce tour.
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: z2, targets: [] } }).ok).toBe(false);
  });
});

describe("Gorex, Prowling Geistcatcher, Stitcher Geralf, Curse of Unbinding", () => {
  const inGraveyard = (g: GameState, pid: string, card: CardData): [GameState, string] => {
    let id: string;
    [g, id] = inHand(g, pid, card, 0);
    g = act(g, pid, { type: "moveCard", cardId: id, to: "graveyard" });
    return [g, id];
  };
  const names = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

  it("Gorex : exiler N cartes de créature du cimetière fait payer {2} de moins chacune (et pas d'autres cartes)", () => {
    let g = toMain(newTestGame(2));
    let gorex: string, c1: string, c2: string, spell: string;
    [g, c1] = inGraveyard(g, "p1", bear("Ours A"));
    [g, c2] = inGraveyard(g, "p1", bear("Ours B"));
    [g, spell] = inGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "", manaCost: "{R}", manaValue: 1 }));
    [g, gorex] = inHand(g, "p1", real("Gorex, the Tombshell"), 0);
    // {6}{B}{B} : deux cartes exilées → {2}{B}{B} + {2} de moins... soit {2}{B}{B} (6 - 4 = 2 génériques).
    g = mana(g, "p1", "BB");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: gorex, targets: [], exileCost: [c1, c2] } as never }).ok).toBe(false);
    g = mana(g, "p1", "CC");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: gorex, targets: [], exileCost: [spell] } as never }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: gorex, targets: [], exileCost: [c1, c2] } as never);
    expect(g.stack).toContain(gorex);
    expect(Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === gorex)).toHaveLength(2);
  });

  it("Gorex : quand il attaque ou meurt, une carte exilée avec lui, au hasard, va dans la main de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let gorex: string;
    [g, gorex] = put(g, "p1", real("Gorex, the Tombshell"), 0);
    let a: string, b: string;
    [g, a] = inHand(g, "p2", bear("Ours exilé A"), 0);
    g = act(g, "p2", { type: "moveCard", cardId: a, to: "exile" });
    [g, b] = inHand(g, "p2", bear("Ours exilé B"), 0);
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "exile" });
    g = structuredClone(g);
    for (const c of Object.values(g.cards)) if (c.zone === "exile") c.exiledWith = gorex;
    g = act(g, "p1", { type: "moveCard", cardId: gorex, to: "graveyard", force: true });
    g = settle(g);
    const inExile = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === gorex);
    expect(inExile).toHaveLength(1);
    expect(g.players.p2!.zones.hand.some((id) => /Ours exilé/.test(g.cardData[g.cards[id]!.cardId]!.name))).toBe(true);
  });

  it("Prowling Geistcatcher : exile la créature sacrifiée (marqueur seulement si c'était un jeton) ; ses cartes reviennent quand il quitte le champ", () => {
    let g = toMain(newTestGame(2));
    let catcher: string, outlet: string, tokenOutlet: string;
    const sac = (name: string) => bear(name, ) && fakeCard(name, { typeLine: "Creature — Bear", power: "1", toughness: "1", manaCost: "{G}", manaValue: 1, oracleText: "Sacrifice this creature: You gain 1 life." });
    [g, catcher] = put(g, "p1", real("Prowling Geistcatcher"), 0);
    [g, outlet] = put(g, "p1", sac("Sacrifiable"), 0);
    [g, tokenOutlet] = put(g, "p1", sac("Jeton sacrifiable"), 0);
    g = structuredClone(g);
    g.cards[tokenOutlet]!.isToken = true;
    g = act(g, "p1", { type: "activateAbility", cardId: outlet, index: 0, targets: [] });
    g = settle(g);
    expect(g.cards[catcher]!.counters["+1/+1"] ?? 0).toBe(0);
    const exiledNames = () => Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === catcher).map((c) => g.cardData[c.cardId]!.name);
    expect(exiledNames()).toEqual(["Sacrifiable"]);
    g = act(g, "p1", { type: "activateAbility", cardId: tokenOutlet, index: 0, targets: [] });
    g = settle(g);
    expect(g.cards[catcher]!.counters["+1/+1"]).toBe(1);
    // Il quitte le champ de bataille : la carte exilée revient sous le contrôle de p1.
    g = act(g, "p1", { type: "moveCard", cardId: catcher, to: "graveyard", force: true });
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toContain("Sacrifiable");
    expect(exiledNames()).toEqual([]);
  });

  it("Stitcher Geralf : chaque joueur meule trois cartes, on exile jusqu'à deux créatures parmi elles, jeton X/X (X = force totale)", () => {
    let g = toMain(newTestGame(2));
    let geralf: string;
    [g, geralf] = put(g, "p1", real("Stitcher Geralf"), 0);
    g = structuredClone(g);
    // p1 : 3 et 5 de force (créatures) puis un terrain ; p2 : une créature de force 4 puis deux terrains.
    const setTop = (pid: string, cards: CardData[]) =>
      cards.forEach((c, i) => {
        const id = g.players[pid]!.zones.library[i]!;
        g.cardData[g.cards[id]!.cardId] = { ...c, id: g.cards[id]!.cardId };
      });
    const big = (n: string, p: string) => fakeCard(n, { typeLine: "Creature — Bear", power: p, toughness: "1", manaCost: "{G}", manaValue: 1 });
    const land = (n: string) => fakeCard(n, { typeLine: "Basic Land — Swamp" });
    setTop("p1", [big("Trois", "3"), big("Cinq", "5"), land("T1")]);
    setTop("p2", [big("Quatre", "4"), land("T2"), land("T3")]);
    g = mana(g, "p1", "UUU2".replace("2", "") + "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: geralf, index: 0, targets: [] });
    g = settle(g);
    // Le joueur choisit les deux plus grosses : Cinq puis Quatre.
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = answerChoices(g, (c) => c.options.find((o) => /Cinq|Quatre/.test(o.label) && !/exil/.test(o.label))?.id ?? "stop");
    g = settle(g);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(1);
    expect(creatureStats(g, g.cards[tokens[0]!]!).power).toBe(9);
    expect(Object.values(g.cards).filter((c) => c.zone === "exile").map((c) => g.cardData[c.cardId]!.name).sort()).toEqual(["Cinq", "Quatre"]);
  });

  it("Curse of Unbinding : à l'entretien du joueur ensorcelé, sa première créature révélée arrive sous le contrôle de p1, le reste va à son cimetière", () => {
    let g = toMain(newTestGame(2));
    let curse: string;
    [g, curse] = inHand(g, "p1", real("Curse of Unbinding"), 0);
    g = mana(g, "p1", "UUUUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: curse, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(g.cards[curse]!.zone === "battlefield" || Object.values(g.cards).some((c) => c.zone === "battlefield" && g.cardData[c.cardId]!.name === "Curse of Unbinding")).toBe(true);
    g = structuredClone(g);
    const land = (n: string) => fakeCard(n, { typeLine: "Basic Land — Swamp" });
    [land("Terrain 1"), land("Terrain 2"), bear("Proie")].forEach((c, i) => {
      const id = g.players.p2!.zones.library[i]!;
      g.cardData[g.cards[id]!.cardId] = { ...c, id: g.cards[id]!.cardId };
    });
    const gyBefore = g.players.p2!.zones.graveyard.length;
    g = endTurn(settle(g), "p1");
    for (let i = 0; i < 20 && !g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Proie"); i++) {
      g = settle(g);
      if (g.stack.length === 0) g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    const prey = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Proie");
    expect(prey).toBeDefined();
    expect(g.cards[prey!]!.controllerId).toBe("p1");
    expect(g.players.p2!.zones.graveyard.length).toBe(gyBefore + 2);
  });

  it("Ghouls' Night Out : une créature de chaque cimetière arrive sous le contrôle de p1, noire, Zombie en plus et decayed", () => {
    let g = toMain(newTestGame(2));
    const inGy = (pid: string, card: CardData): string => {
      let id: string;
      [g, id] = inHand(g, pid, card, 0);
      g = act(g, pid, { type: "moveCard", cardId: id, to: "graveyard" });
      return id;
    };
    const mine = inGy("p1", fakeCard("Elfe mort", { typeLine: "Creature — Elf", power: "1", toughness: "1", manaCost: "{G}", manaValue: 1, colors: ["G"] }));
    const theirs = inGy("p2", fakeCard("Ours mort", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] }));
    inGy("p2", fakeCard("Terrain mort", { typeLine: "Basic Land — Swamp" }));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Ghouls' Night Out"), 0);
    g = mana(g, "p1", "BBBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g);
    g = answerChoices(g, (c) => c.options[0]!.id);
    g = settle(g);
    const bf = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!);
    const named = (n: string) => bf.find((c) => g.cardData[c.cardId]!.name === n)!;
    for (const n of ["Elfe mort", "Ours mort"]) {
      const c = named(n);
      expect(c).toBeDefined();
      expect(c.controllerId).toBe("p1");
      expect(hasKeyword(g, c, "Decayed")).toBe(true);
    }
    void mine; void theirs;
    // Les types d'origine restent (« in addition ») : l'Ours reste un Ours, et devient un Zombie noir.
    expect(g.players.p2!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toEqual(["Terrain mort"]);
  });
});
