import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./aminatou-oracle.json" with { type: "json" };

// Deck Aminatou, Veil Piercer : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

describe("Regarder et ranger le dessus de la bibliothèque", () => {
  it("Diabolic Vision : une carte en main, les quatre autres sur la bibliothèque dans l'ordre choisi", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Diabolic Vision"));
    g = mana(g, "p1", "UB");
    const top = g.players.p1!.zones.library.slice(0, 5);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = resolveAll(g);
    const cid = (id: string) => g.cards[id]!.cardId;
    const ids = top.map(cid);
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [top[2]!] });
    const order = [top[4]!, top[0]!, top[3]!, top[1]!];
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: order });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.map(cid)).toContain(ids[2]);
    expect(g.players.p1!.zones.library.slice(0, 4).map(cid)).toEqual([ids[4], ids[0], ids[3], ids[1]]);
  });

  it("Terminus : toutes les créatures au-dessous de la bibliothèque de leur propriétaire", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"));
    [g, spell] = inHand(g, "p1", real("Terminus"));
    g = mana(g, "p1", "WWCCCC");
    const idA = g.cards[a]!.cardId;
    const idB = g.cards[b]!.cardId;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).not.toContain(a);
    expect(g.cards[g.players.p1!.zones.library.at(-1)!]!.cardId).toBe(idA);
    expect(g.cards[g.players.p2!.zones.library.at(-1)!]!.cardId).toBe(idB);
  });

  it("Sensei's Divining Top : piocher, puis la Toupie retourne sur la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let top: string;
    [g, top] = put(g, "p1", real("Sensei's Divining Top"));
    const first = g.players.p1!.zones.library[0]!;
    const topId = g.cards[top]!.cardId;
    g = act(g, "p1", { type: "activateAbility", cardId: top, index: abilityIndex(g, top, "{T}") });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(first);
    expect(g.cards[g.players.p1!.zones.library[0]!]!.cardId).toBe(topId);
  });
});

describe("Arcane Denial : pioches retardées à l'entretien du tour suivant", () => {
  it("le contrôleur du sort contré pioche jusqu'à deux cartes, le lanceur une", () => {
    let g = toMain(newTestGame(2));
    let denial: string, spell: string;
    [g, spell] = inHand(g, "p1", bear());
    [g, denial] = inHand(g, "p2", real("Arcane Denial"));
    g = mana(g, "p1", "GG");
    g = mana(g, "p2", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: denial, targets: [card(g, spell)] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.delayedTriggers).toHaveLength(2);
    const h1 = g.players.p1!.zones.hand.length;
    const h2 = g.players.p2!.zones.hand.length;
    g = endTurn(g, "p1");
    // Tour de p2 : à son entretien, les deux capacités retardées se déclenchent.
    for (let i = 0; i < 20 && !g.replacementChoice && (g.stack.length > 0 || g.turn.step !== "draw"); i++) {
      if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      else if (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "2" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 2);
    expect(g.players.p2!.zones.hand.length).toBeGreaterThanOrEqual(h2 + 1);
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });
});

describe("Arcane Denial : « the next turn's upkeep » avec un tour supplémentaire", () => {
  it("le tour supplémentaire de p1 est le tour suivant : les capacités se déclenchent à son entretien", () => {
    let g = toMain(newTestGame(2));
    let denial: string, spell: string;
    [g, spell] = inHand(g, "p1", bear());
    [g, denial] = inHand(g, "p2", real("Arcane Denial"));
    g = mana(g, "p1", "GG");
    g = mana(g, "p2", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: denial, targets: [card(g, spell)] });
    g = resolveAll(g);
    g = structuredClone(g);
    g.extraTurns = ["p1"];
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
    for (let i = 0; i < 20 && !g.replacementChoice && (g.stack.length > 0 || g.turn.step !== "draw"); i++) {
      if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      else if (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    // À l'entretien du tour supplémentaire de p1 (et non au tour de p2).
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.turn.activePlayerId).toBe("p1");
  });
});

describe("Aminatou, the Fateshifter", () => {
  it("+1 : piocher, puis remettre une carte de sa main sur la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let pw: string;
    [g, pw] = put(g, "p1", real("Aminatou, the Fateshifter"));
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "+1") });
    g = resolveAll(g);
    const pick = g.players.p1!.zones.hand[0]!;
    const pickId = g.cards[pick]!.cardId;
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g).instanceId, cardIds: [pick] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    expect(g.cards[g.players.p1!.zones.library[0]!]!.cardId).toBe(pickId);
  });

  it("−1 : exiler un permanent qu'on possède et le faire revenir sous son contrôle", () => {
    let g = toMain(newTestGame(2));
    let pw: string, b: string;
    [g, pw] = put(g, "p1", real("Aminatou, the Fateshifter"));
    [g, b] = put(g, "p1", bear());
    const id = g.cards[b]!.cardId;
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "−1"), targets: [card(g, b)] });
    g = resolveAll(g);
    const back = g.players.p1!.zones.battlefield.find((x) => g.cards[x]!.cardId === id);
    expect(back).toBeDefined();
    expect(g.log.some((l) => /exilé/.test(l.message))).toBe(true);
    expect(g.log.some((l) => /revient sur le champ de bataille/.test(l.message))).toBe(true);
  });

  it("−6 : gauche, chaque joueur prend les permanents non-terrain du joueur suivant (sauf Aminatou)", () => {
    let g = toMain(newTestGame(3));
    let pw: string, a: string, b: string, c: string, land: string;
    [g, pw] = put(g, "p1", real("Aminatou, the Fateshifter"));
    g.cards[pw]!.counters.loyalty = 6;
    [g, a] = put(g, "p1", bear("Ours 1"));
    [g, b] = put(g, "p2", bear("Ours 2"));
    [g, c] = put(g, "p3", bear("Ours 3"));
    [g, land] = put(g, "p2", fakeCard("Plaine", { typeLine: "Basic Land — Plains" }));
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: abilityIndex(g, pw, "−6") });
    g = resolveAll(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "left" });
    g = resolveAll(g);
    expect(g.cards[b]!.controllerId).toBe("p1");
    expect(g.cards[c]!.controllerId).toBe("p2");
    expect(g.cards[a]!.controllerId).toBe("p3");
    expect(g.cards[pw]!.controllerId).toBe("p1");
    expect(g.cards[land]!.controllerId).toBe("p2");
  });
});

describe("Sagas à chapitres nommés", () => {
  it("Summon: Primal Odin II : il gagne « … that player loses the game » ; ses blessures de combat font perdre la partie", () => {
    let g = toMain(newTestGame(3));
    let odin: string;
    [g, odin] = put(g, "p1", real("Summon: Primal Odin"));
    g = resolveAll(g);
    g = nextMainP1(settle(g));
    expect(g.cards[odin]!.counters.lore).toBe(2);
    expect(g.log.some((l) => /loses the game/.test(l.message))).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: odin, defender: "p2" }] });
    for (let i = 0; i < 30 && !g.players.p2!.hasConceded && g.turn.step !== "end"; i++) {
      g = settle(g);
      if (!g.players.p2!.hasConceded) g = act(g, "p1", { type: "nextStep" });
    }
    expect(g.players.p2!.hasConceded).toBe(true);
  });

  it("Summon: Bahamut IV : blessures égales à la valeur de mana totale de ses autres permanents, à chaque adversaire", () => {
    let g = toMain(newTestGame(2));
    let bahamut: string;
    [g, bahamut] = put(g, "p1", real("Summon: Bahamut"));
    g = settle(g);
    [g] = put(g, "p1", bear());
    [g] = put(g, "p1", fakeCard("Caillou", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3 }));
    g.cards[bahamut]!.counters.lore = 3;
    const life = g.players.p2!.life;
    g = nextMainP1(g);
    expect(g.players.p2!.life).toBe(life - 5);
  });
});

describe("Mots-clés conférés ou nouveaux", () => {
  it("Hyena Umbra (armure d'ombre) : la créature survit, ses blessures sont retirées et l'Aura est détruite", () => {
    let g = toMain(newTestGame(2));
    let b: string, aura: string, kill: string;
    [g, b] = put(g, "p1", bear());
    [g, aura] = put(g, "p1", real("Hyena Umbra"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: b });
    [g, kill] = inHand(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}" }), 1);
    g = mana(g, "p1", "B");
    g.cards[b]!.damage = 1;
    g = act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(g, b)] });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[b]!.damage ?? 0).toBe(0);
    expect(g.players.p1!.zones.battlefield).not.toContain(aura);
  });

  it("The Master of Keys : X marqueurs et deux fois X cartes meulées ; un enchantement du cimetière a l'échappée", () => {
    let g = toMain(newTestGame(2));
    let keys: string, ench: string;
    [g, keys] = inHand(g, "p1", real("The Master of Keys"));
    g = mana(g, "p1", "WUBCC");
    const lib = g.players.p1!.zones.library.length;
    g = act(g, "p1", { type: "castSpell", cardId: keys, x: 2, targets: [] });
    g = resolveAll(g);
    expect(g.cards[keys]!.counters["+1/+1"]).toBe(2);
    expect(g.players.p1!.zones.library.length).toBe(lib - 4);
    // Un enchantement du cimetière se lance pour son coût de mana en exilant trois autres cartes.
    [g, ench] = inHand(g, "p1", fakeCard("Glyphe", { typeLine: "Enchantment", manaCost: "{1}{W}", oracleText: "" }));
    g = act(g, "p1", { type: "moveCard", cardId: ench, to: "graveyard", force: true });
    ench = g.players.p1!.zones.graveyard.at(-1)!;
    const others = g.players.p1!.zones.graveyard.filter((id) => id !== ench).slice(0, 3);
    g = mana(g, "p1", "WC");
    g = act(g, "p1", { type: "castSpell", cardId: ench, targets: [], graveyardCast: "escape", escapeExile: others });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Glyphe")).toBe(true);
  });

  it("Aminatou, Veil Piercer : un enchantement pioché en premier a le miracle, pour son coût réduit de {4}", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Aminatou, Veil Piercer"));
    // La carte du dessus de p2 devient un enchantement à {5}{U} ; p2 la pioche en premier à son tour... on pioche ici pour p1.
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Grand Sort", { typeLine: "Enchantment", manaCost: "{5}{U}", oracleText: "" }), id: g.cards[top]!.cardId };
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    // Tour de p1 : la première carte piochée est l'enchantement.
    for (let i = 0; i < 20 && !g.players.p1!.miracleOffer; i++) {
      g = settle(g);
      if (!g.players.p1!.miracleOffer) g = act(g, "p1", { type: "nextStep" });
    }
    const offer = g.players.p1!.miracleOffer!;
    expect(offer).toBeDefined();
    expect(g.cardData[g.cards[offer.cardId]!.cardId]?.name).toBe("Grand Sort");
    g = act(g, "p1", { type: "revealMiracle", cardId: offer.cardId });
    g = settle(g);
    g = mana(g, "p1", "UC");
    const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    g = act(g, "p1", { type: "decideOptional", cardId: decide.instanceId, accept: true });
    g = settle(g);
    expect(g.pendingCast?.cardId).toBe(offer.cardId);
    expect(g.cards[offer.cardId]!.castPermission?.altCost).toBe("{1}{U}");
    g = act(g, "p1", { type: "castSpell", cardId: offer.cardId, targets: [] });
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Grand Sort")).toBe(true);
  });

  it("Metamorphosis Fanatic : le miracle d'une créature est géré", () => {
    expect(cardSupport(real("Metamorphosis Fanatic")).level).toBe("full");
  });
});

describe("Lancer sans payer, depuis le dessus de la bibliothèque", () => {
  it("Omniscience : un sort de la main sans payer son coût de mana", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("Omniscience"));
    [g, spell] = inHand(g, "p1", bear());
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [], grantedAlt: "life" })).toMatch(/points de vie/);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [], grantedAlt: "free" });
    g = settle(g);
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });

  it("One with the Multiverse : terrain du dessus joué, puis un seul sort gratuit par tour, pendant son tour", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("One with the Multiverse"));
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Île", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)" }), id: g.cards[top]!.cardId };
    g = act(g, "p1", { type: "playLand", cardId: top });
    expect(g.cards[top]!.zone).toBe("battlefield");
    const next = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[next]!.cardId] = { ...bear("Ours du dessus"), id: g.cards[next]!.cardId };
    g = act(g, "p1", { type: "castSpell", cardId: next, targets: [], grantedAlt: "free" });
    g = settle(g);
    expect(g.cards[next]!.zone).toBe("battlefield");
    let other: string;
    [g, other] = inHand(g, "p1", bear("Ours de la main"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: other, targets: [], grantedAlt: "free" })).toMatch(/sans payer/);
  });

  it("Verge Rangers : terrains du dessus seulement si un adversaire contrôle plus de terrains", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Verge Rangers"));
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Plaine", { typeLine: "Basic Land — Plains" }), id: g.cards[top]!.cardId };
    expect(refuse(g, "p1", { type: "playLand", cardId: top })).toBeTruthy();
    [g] = put(g, "p2", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    g = act(g, "p1", { type: "playLand", cardId: top });
    expect(g.cards[top]!.zone).toBe("battlefield");
  });

  it("Verge Rangers : la carte du dessus est envoyée à son seul propriétaire, à tout moment", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Verge Rangers"));
    const top = g.players.p1!.zones.library[0]!;
    const mine = viewFor(g, "p1").players.p1!.zones.library[0]!;
    const theirs = viewFor(g, "p2").players.p1!.zones.library[0]!;
    expect(mine.hidden).toBeFalsy();
    expect(mine.instanceId).toBe(top);
    expect(theirs.hidden).toBe(true);
    expect(JSON.stringify(viewFor(g, "p2"))).not.toContain(top);
  });

  it("Demon of Fate's Design : un enchantement payé en PV une fois par tour ; sacrifier un enchantement donne +X/+0", () => {
    let g = toMain(newTestGame(2));
    let demon: string, a: string, b: string, ench: string;
    [g, demon] = put(g, "p1", real("Demon of Fate's Design"));
    [g, a] = inHand(g, "p1", fakeCard("Glyphe A", { typeLine: "Enchantment", manaCost: "{2}{W}", manaValue: 3 }));
    [g, b] = inHand(g, "p1", fakeCard("Glyphe B", { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2 }), 1);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: a, targets: [], grantedAlt: "life" });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life - 3);
    expect(refuse(g, "p1", { type: "castSpell", cardId: b, targets: [], grantedAlt: "life" })).toMatch(/points de vie/);
    // Sacrifier l'enchantement de valeur de mana 3 : +3/+0 jusqu'à la fin du tour.
    ench = a;
    g = mana(g, "p1", "BCC");
    g = act(g, "p1", { type: "activateAbility", cardId: demon, index: abilityIndex(g, demon, "Sacrifice another enchantment"), sacrifice: ench });
    g = settle(g);
    expect(creaturePower(g, demon)).toBe(9);
  });

  it("Aminatou's Augury : un terrain sur le champ de bataille, puis un sort gratuit par type de carte", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Aminatou's Augury"));
    const lib = g.players.p1!.zones.library;
    const set = (i: number, c: CardData) => (g.cardData[g.cards[lib[i]!]!.cardId] = { ...c, id: g.cards[lib[i]!]!.cardId });
    set(0, fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    set(1, bear("Ours A"));
    set(2, bear("Ours B"));
    set(3, fakeCard("Golem", { typeLine: "Artifact Creature — Golem", power: "3", toughness: "3", manaCost: "{3}", manaValue: 3 }));
    const ids = lib.slice(0, 4);
    g = mana(g, "p1", "UUCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g);
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [ids[0]!] });
    g = settle(g);
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    g = act(g, "p1", { type: "castSpell", cardId: ids[1]!, targets: [] });
    g = settle(g);
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
    // Le type « créature » a servi : le second Ours ne peut plus être lancé ainsi.
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[2]!, targets: [] })).toMatch(/déjà été lancé/);
    // Le Golem utilise le type « artefact », sans question (le type créature est déjà pris).
    g = act(g, "p1", { type: "castSpell", cardId: ids[3]!, targets: [] });
    g = settle(g);
    expect(g.cards[ids[3]!]!.zone).toBe("battlefield");
  });
});

describe("Animer, types et déclencheurs de départ", () => {
  const kill = (g: GameState, target: string, n = 1): GameState => {
    let k: string;
    [g, k] = inHand(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}" }), n);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: k, targets: [card(g, target)] });
    return settle(g);
  };
  const isCreatureNow = (g: GameState, id: string) => characteristics(g, g.cards[id]!).types.includes("Creature");

  it("Athreos : pas une créature sous sept de dévotion ; une créature avec un marqueur pièce qui meurt revient sous votre contrôle", () => {
    let g = toMain(newTestGame(2));
    let ath: string, b: string;
    [g, ath] = put(g, "p1", real("Athreos, Shroud-Veiled"));
    expect(isCreatureNow(g, ath)).toBe(false);
    [g, b] = put(g, "p2", bear());
    g.cards[b]!.counters = { coin: 1 };
    const cid = g.cards[b]!.cardId;
    g = kill(g, b);
    const back = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.cardId === cid);
    expect(back).toBeDefined();
    expect(g.cards[back!]!.controllerId).toBe("p1");
  });

  it("Enduring Curiosity : revient en enchantement qui n'est plus une créature", () => {
    let g = toMain(newTestGame(2));
    let cur: string;
    [g, cur] = put(g, "p1", real("Enduring Curiosity"));
    const cid = g.cards[cur]!.cardId;
    g = kill(g, cur);
    const back = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.cardId === cid)!;
    expect(back).toBeDefined();
    const ch = characteristics(g, g.cards[back]!);
    expect(ch.types).toEqual(["Enchantment"]);
    expect(ch.subtypes).toEqual([]);
  });

  it("Zur : un enchantement non-Aura devient une créature de force et endurance égales à sa valeur de mana", () => {
    let g = toMain(newTestGame(2));
    let zur: string, ench: string;
    [g, zur] = put(g, "p1", real("Zur, Eternal Schemer"));
    [g, ench] = put(g, "p1", fakeCard("Glyphe", { typeLine: "Enchantment", manaCost: "{2}{W}", manaValue: 3, oracleText: "" }), 1);
    g = mana(g, "p1", "WC");
    g = act(g, "p1", { type: "activateAbility", cardId: zur, index: abilityIndex(g, zur, "{1}{W}"), targets: [card(g, ench)] });
    g = settle(g);
    expect(isCreatureNow(g, ench)).toBe(true);
    expect(creatureStats(g, g.cards[ench]!)).toMatchObject({ power: 3, toughness: 3 });
  });

  it("Starfield of Nyx : à cinq enchantements, les autres enchantements non-Aura sont des créatures (valeur de mana)", () => {
    let g = toMain(newTestGame(2));
    let star: string;
    const ench: string[] = [];
    [g, star] = put(g, "p1", real("Starfield of Nyx"));
    for (let i = 1; i <= 3; i++) {
      let e: string;
      [g, e] = put(g, "p1", fakeCard(`Glyphe ${i}`, { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2, oracleText: "" }), 0);
      ench.push(e);
    }
    expect(isCreatureNow(g, ench[0]!)).toBe(false);
    let e4: string;
    [g, e4] = put(g, "p1", fakeCard("Glyphe 4", { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2, oracleText: "" }), 0);
    expect(isCreatureNow(g, e4)).toBe(true);
    expect(creatureStats(g, g.cards[e4]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(isCreatureNow(g, star)).toBe(false);
  });

  it("Archetype of Finality : les créatures adverses perdent le contact mortel et ne peuvent pas le regagner", () => {
    let g = toMain(newTestGame(2));
    let b: string, mine: string;
    [g, b] = put(g, "p2", fakeCard("Vipère", { typeLine: "Creature — Snake", power: "1", toughness: "1", manaCost: "{G}", oracleText: "Deathtouch" }));
    [g, mine] = put(g, "p1", fakeCard("Vipère alliée", { typeLine: "Creature — Snake", power: "1", toughness: "1", manaCost: "{G}", oracleText: "Deathtouch" }), 0);
    expect(hasKeyword(g, g.cards[b]!, "Deathtouch")).toBe(true);
    [g] = put(g, "p1", real("Archetype of Finality"), 0);
    expect(hasKeyword(g, g.cards[b]!, "Deathtouch")).toBe(false);
    expect(hasKeyword(g, g.cards[mine]!, "Deathtouch")).toBe(true);
    // Un effet plus récent qui le donne ne le rend pas.
    g = structuredClone(g);
    addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [b], mod: { kind: "keywords", keywords: ["deathtouch"] } });
    expect(hasKeyword(g, g.cards[b]!, "Deathtouch")).toBe(false);
  });
});

describe("Coûts et attaques", () => {
  it("Ancient Cellarspawn : un Démon coûte {1} de moins, et l'adversaire ciblé perd la différence", () => {
    let g = toMain(newTestGame(2));
    let demon: string;
    [g] = put(g, "p1", real("Ancient Cellarspawn"));
    [g, demon] = inHand(g, "p1", fakeCard("Démon", { typeLine: "Creature — Demon", power: "3", toughness: "3", manaCost: "{2}{B}", manaValue: 3, oracleText: "" }), 1);
    g = mana(g, "p1", "CB");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: demon, targets: [] });
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (trig) g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(g.players.p2!.life).toBe(life - 1);
  });

  it("Ancient Cellarspawn : rien si le sort a été payé en entier", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g] = put(g, "p1", real("Ancient Cellarspawn"));
    [g, ours] = inHand(g, "p1", bear(), 1);
    g = mana(g, "p1", "CG");
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: ours, targets: [] });
    expect(g.stack.some((id) => g.cards[id]!.ability?.needsTargets)).toBe(false);
    g = settle(g);
    expect(g.players.p2!.life).toBe(life);
  });

  it("Soaring Lightbringer : un Glimmer 1/1 engagé et attaquant pour chaque joueur attaqué", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string;
    [g] = put(g, "p1", real("Soaring Lightbringer"));
    [g, a] = put(g, "p1", bear("Ours A"), 0);
    [g, b] = put(g, "p1", bear("Ours B"), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p3" }] });
    g = settle(g);
    const glimmers = Object.keys(g.combat!.attackers).filter((id) => g.cardData[g.cards[id]!.cardId]?.name.includes("Glimmer"));
    expect(glimmers.length).toBe(2);
    expect(glimmers.map((id) => g.combat!.attackers[id]).sort()).toEqual(["p2", "p3"]);
    expect(glimmers.every((id) => g.cards[id]!.tapped)).toBe(true);
  });

  it("Storm of Saruman : le deuxième sort du tour est copié, la copie n'est pas légendaire", () => {
    let g = toMain(newTestGame(2));
    let first: string, hero: string;
    [g] = put(g, "p1", real("Storm of Saruman"));
    [g, first] = inHand(g, "p1", bear(), 1);
    [g, hero] = inHand(g, "p1", fakeCard("Héros", { typeLine: "Legendary Creature — Human", power: "2", toughness: "2", manaCost: "{1}{W}", manaValue: 2, oracleText: "" }), 2);
    g = mana(g, "p1", "CGCW");
    g = act(g, "p1", { type: "castSpell", cardId: first, targets: [] });
    g = settle(g);
    g = act(g, "p1", { type: "castSpell", cardId: hero, targets: [] });
    g = settle(g);
    const heroes = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Héros");
    expect(heroes.length).toBe(2);
    expect(heroes.filter((id) => g.cards[id]!.isToken).map((id) => g.cardData[g.cards[id]!.cardId]!.typeLine)).toEqual(["Creature — Human"]);
  });

  it("Extravagant Replication : à l'entretien, un jeton copie d'un autre permanent non-terrain", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g] = put(g, "p1", real("Extravagant Replication"));
    [g, ours] = put(g, "p1", bear(), 0);
    const cid = g.cards[ours]!.cardId;
    g = nextMainP1(g, () => [{ kind: "card", id: ours }]);
    const bears = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.cardId === cid || g.cardData[g.cards[id]!.cardId]?.name === "Ours");
    expect(bears.length).toBe(2);
  });

  it("Imprisoned in the Moon : le permanent enchanté est un terrain incolore qui ne fait que {C}", () => {
    let g = toMain(newTestGame(2));
    let b: string, aura: string;
    [g, b] = put(g, "p2", fakeCard("Ours volant", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, oracleText: "Flying" }));
    [g, aura] = put(g, "p1", real("Imprisoned in the Moon"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: b });
    const ch = characteristics(g, g.cards[b]!);
    expect(ch.types).toEqual(["Land"]);
    expect(ch.colors).toEqual([]);
    expect(hasKeyword(g, g.cards[b]!, "Flying")).toBe(false);
    g.cards[b]!.summoningSick = false;
    g = act(g, "p2", { type: "tapForMana", cardId: b });
    expect(g.players.p2!.manaPool.C ?? 0).toBe(1);
  });

  it("Spirit-Sister's Call : sacrifier un permanent du même type ramène la carte du cimetière, exilée si elle repart", () => {
    let g = toMain(newTestGame(2));
    let dead: string, fodder: string;
    [g] = put(g, "p1", real("Spirit-Sister's Call"));
    [g, fodder] = put(g, "p1", bear("Soldat"), 0);
    [g, dead] = inHand(g, "p1", bear("Revenant"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    dead = g.players.p1!.zones.graveyard.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Revenant")!;
    const deadCard = g.cards[dead]!.cardId;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, 60, () => [{ kind: "card", id: dead }]);
    const choice = pending(g);
    expect(choice.cardChoice!.options).toContain(fodder);
    g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [fodder] });
    g = settle(g);
    const back = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.cardId === deadCard)!;
    expect(back).toBeDefined();
    expect(g.cards[back]!.exileIfLeavesBattlefield).toBe(true);
    expect(g.players.p1!.zones.battlefield).not.toContain(fodder);
  });
});

describe("Salles (Rooms, 709.5)", () => {
  it("Secret Arcade : la porte lancée est déverrouillée ; vos permanents et sorts de permanent sont des enchantements", () => {
    let g = toMain(newTestGame(2));
    let room: string, b: string, spell: string;
    [g, room] = inHand(g, "p1", real("Secret Arcade // Dusty Parlor"));
    [g, b] = put(g, "p1", bear(), 1);
    g = mana(g, "p1", "CCCCW");
    g = act(g, "p1", { type: "castSpell", cardId: room, face: 0, targets: [] });
    g = settle(g);
    const r = g.cards[room]!;
    expect(r.zone).toBe("battlefield");
    expect(r.unlocked).toEqual([true, false]);
    expect(g.cardData[r.cardId]!.name).toBe("Secret Arcade");
    expect(g.cardData[r.cardId]!.manaValue).toBe(5);
    expect(characteristics(g, g.cards[b]!).types).toContain("Enchantment");
    // Un sort de créature est un sort d'enchantement : Inquisitive Glimmer le réduit.
    [g] = put(g, "p1", real("Inquisitive Glimmer"), 0);
    [g, spell] = inHand(g, "p1", bear("Ourson"), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    expect(g.cards[spell]!.zone).toBe("stack");
  });

  it("Déverrouiller l'autre porte (réduite par Inquisitive Glimmer) : la Salle est entièrement déverrouillée, Fear of Sleep Paralysis étourdit", () => {
    let g = toMain(newTestGame(2));
    let room: string, foe: string, ours: string;
    [g, room] = inHand(g, "p1", real("Secret Arcade // Dusty Parlor"));
    g = mana(g, "p1", "CCCCW");
    g = act(g, "p1", { type: "castSpell", cardId: room, face: 0, targets: [] });
    g = settle(g);
    [g] = put(g, "p1", real("Inquisitive Glimmer"), 0);
    [g] = put(g, "p1", real("Fear of Sleep Paralysis"), 0);
    g = settle(g, 60, () => []);
    [g, foe] = put(g, "p2", bear("Ennemi"));
    // Le déverrouillage coûte {2}{W} − {1}.
    g = mana(g, "p1", "W");
    expect(() => act(g, "p1", { type: "unlockDoor", cardId: room, door: 1 })).toThrow();
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "unlockDoor", cardId: room, door: 1 });
    expect(g.cards[room]!.unlocked).toEqual([true, true]);
    expect(g.cardData[g.cards[room]!.cardId]!.name).toBe("Secret Arcade // Dusty Parlor");
    g = settle(g, 60, () => [{ kind: "card", id: foe }]);
    expect(g.cards[foe]!.tapped).toBe(true);
    expect(g.cards[foe]!.counters.stun).toBe(1);
    // Dusty Parlor : un sort d'enchantement (une créature, grâce à Secret Arcade) donne autant de marqueurs que sa valeur de mana.
    [g, ours] = put(g, "p1", bear("Cible"), 0);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "3", toughness: "3", manaCost: "{2}{G}", manaValue: 3, oracleText: "" }), 0);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g, 60, () => [{ kind: "card", id: ours }]);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(3);
  });

  it("Fear of Sleep Paralysis : les marqueurs d'étourdissement ne quittent pas les permanents adverses", () => {
    let g = toMain(newTestGame(2));
    let foe: string;
    [g] = put(g, "p1", real("Fear of Sleep Paralysis"));
    g = settle(g, 60, () => []);
    [g, foe] = put(g, "p2", bear("Ennemi"));
    g.cards[foe]!.tapped = true;
    g.cards[foe]!.counters = { stun: 1 };
    g = endTurn(settle(g), "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[foe]!.tapped).toBe(true);
    expect(g.cards[foe]!.counters.stun).toBe(1);
  });
});

describe("deck Aminatou : support", () => {
  it("toutes les cartes du deck sont « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full", unknown: [] });
  });
});
