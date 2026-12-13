import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./esika-oracle.json" with { type: "json" };

// Deck From Cute to Brute (Esika, God of the Tree) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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
    manaValue: mv((c.manaCost ?? "").split(" // ")[0]!),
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
/** Résout la pile : ordre des déclencheurs gardé, remplacements dans l'ordre proposé, cibles « up to » laissées vides, regards gardés dessus. */
function settle(g: GameState, max = 80, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
      continue;
    }
    if (g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count), bottom: [] });
      continue;
    }
    // Copie (« You may choose new targets for the copy ») : les mêmes cibles sont gardées.
    const copy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copy) {
      g = act(g, copy.retargetBy ?? copy.controllerId, { type: "chooseTargets", cardId: copy.instanceId, targets: copy.targets ?? [] });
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
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const bear = (name = "Ours", cost = "{1}{G}") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: cost, manaValue: mv(cost), colors: ["G"] });
const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);
const plus = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};
/** Le coût de mana payé en incolore pour le générique et X (X fois). */
const costPool = (cost: string, x = 0) => cost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, "C".repeat(x)).replace(/\{G\/U\}/g, "G");
const cast = (g: GameState, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}, playerId = "p1", n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = mana(g, playerId, costPool(data.manaCost.split(" // ")[extra.face ?? 0]!, extra.x ?? 0));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const tokensNamed = (g: GameState, playerId: string, re: RegExp) => g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && re.test(g.cardData[g.cards[id]!.cardId]?.name ?? ""));

/** La face de dos d'une carte transformable, seule (planeswalker : avec ses marqueurs de loyauté). */
function back(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name.split(" // ")[0] === name)!;
  const f = (c.faces as { name: string; typeLine: string; oracleText?: string; power?: string; toughness?: string }[])[1]!;
  return fakeCard(f.name, { typeLine: f.typeLine, oracleText: f.oracleText ?? "", manaCost: "", manaValue: 0, ...(f.power ? { power: f.power, toughness: f.toughness } : {}) });
}
function putBack(g: GameState, playerId: string, name: string, loyalty = 0, n = 0): [GameState, string] {
  let id: string;
  [g, id] = put(g, playerId, back(name), n);
  if (loyalty > 0) g.cards[id]!.counters.loyalty = loyalty;
  return [g, id];
}
/** Fin du tour du joueur actif, puis phase principale du suivant. */
function nextTurn(g: GameState): GameState {
  g = settle(endTurn(settle(g), g.turn.activePlayerId));
  return settle(act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" }));
}
const land = (name = "Forest") => fakeCard(name, { typeLine: `Basic Land — ${name}`, manaCost: "", manaValue: 0 });
const instant = (name = "Choc") => fakeCard(name, { typeLine: "Instant", oracleText: "Draw a card.", manaCost: "{U}", manaValue: 1, colors: ["U"] });
/** Remplace la carte n° `i` de la bibliothèque (0 = dessus). */
function libraryCard(g: GameState, playerId: string, i: number, data: CardData): string {
  const id = g.players[playerId]!.zones.library[i]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  return id;
}
/** Un terrain de base pris sur la bibliothèque et mis sur le champ de bataille (la main reste intacte). */
function putLand(g: GameState, playerId: string): GameState {
  const id = libraryCard(g, playerId, 0, land());
  return act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
}
/** Met une carte au cimetière. */
function inGraveyard(g: GameState, playerId: string, data: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

describe("Deck From Cute to Brute : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Planeswalkers transformés", () => {
  it("Nissa, Sage Animist +1 : un terrain révélé va sur le champ de bataille, sinon en main", () => {
    let g = toMain(newTestGame(2));
    let nissa: string;
    [g, nissa] = putBack(g, "p1", "Nissa, Vastwood Seer", 3);
    const top = libraryCard(g, "p1", 0, land());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: nissa, index: 0 }));
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[nissa]!.counters.loyalty).toBe(4);
  });
  it("Nissa, Sage Animist −7 : six terrains dégagés deviennent des Élémentaux 6/6 pour toujours", () => {
    let g = toMain(newTestGame(2));
    let nissa: string, forest: string;
    [g, nissa] = putBack(g, "p1", "Nissa, Vastwood Seer", 8);
    [g, forest] = put(g, "p1", land(), 1);
    g.cards[forest]!.tapped = true;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: nissa, index: 2, targets: [card(forest)] }));
    expect(g.cards[forest]!.tapped).toBe(false);
    expect(stats(g, forest)).toMatchObject({ power: 6, toughness: 6 });
    g = nextTurn(g);
    expect(stats(g, forest)).toMatchObject({ power: 6, toughness: 6 });
  });
  it("Gideon, Battle-Forged +2 : seule la créature visée doit l'attaquer au prochain tour de son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let gideon: string, a: string, b: string;
    [g, gideon] = putBack(g, "p1", "Kytheon, Hero of Akros", 3);
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 0, targets: [card(a)] }));
    g = nextTurn(g);
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [] })).toMatch(/doit attaquer/);
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toMatch(/doit attaquer/);
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1", permanent: gideon }] });
    expect(g.combat!.attackers[b]).toBeUndefined();
  });
  it("Gideon, Battle-Forged +1 : indestructible jusqu'au prochain tour, et dégagée", () => {
    let g = toMain(newTestGame(2));
    let gideon: string, ours: string;
    [g, gideon] = putBack(g, "p1", "Kytheon, Hero of Akros", 3);
    [g, ours] = put(g, "p1", bear(), 1);
    g.cards[ours]!.tapped = true;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 1, targets: [card(ours)] }));
    expect(g.cards[ours]!.tapped).toBe(false);
    g = nextTurn(g);
    expect(hasKeyword(g, g.cards[ours]!, "Indestructible")).toBe(true);
  });
  it("Gideon, Battle-Forged 0 : une créature 4/4 indestructible qui reste un planeswalker", () => {
    let g = toMain(newTestGame(2));
    let gideon: string;
    [g, gideon] = putBack(g, "p1", "Kytheon, Hero of Akros", 3);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: gideon, index: 2 }));
    expect(stats(g, gideon)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[gideon]!, "Indestructible")).toBe(true);
  });
  it("Liliana, Defiant Necromancer −X : la carte de créature doit avoir une valeur de mana égale à X", () => {
    let g = toMain(newTestGame(2));
    let lili: string, ours: string;
    [g, lili] = putBack(g, "p1", "Liliana, Heretical Healer", 5);
    [g, ours] = inGraveyard(g, "p1", bear(), 1);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: lili, index: 1, x: 3, targets: [card(ours)] })).toMatch(/Cible invalide|cible/i);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: lili, index: 1, x: 2, targets: [card(ours)] }));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(g.cards[lili]!.counters.loyalty).toBe(3);
  });
  it("Lukka, Wayward Bonder +1 : défausser une carte de créature fait piocher deux cartes", () => {
    let g = toMain(newTestGame(2));
    let lukka: string;
    [g, lukka] = putBack(g, "p1", "Mila, Crafty Companion", 5);
    let [g1, ours] = inHand(g, "p1", bear(), 1);
    g = act(g1, "p1", { type: "activateAbility", cardId: lukka, index: 0 });
    g = settle(g);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(choose(g, [ours]));
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });
  it("Lukka, Wayward Bonder −2 : la créature revient avec la célérité et est exilée au début de ton prochain entretien", () => {
    let g = toMain(newTestGame(2));
    let lukka: string, ours: string;
    [g, lukka] = putBack(g, "p1", "Mila, Crafty Companion", 5);
    [g, ours] = inGraveyard(g, "p1", bear(), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: lukka, index: 1, targets: [card(ours)] }));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[ours]!, "Haste")).toBe(true);
    g = nextTurn(g);
    expect(g.cards[ours]!.zone).toBe("battlefield");
    g = nextTurn(g);
    g = settle(g);
    expect(g.cards[ours]?.zone ?? "exile").toBe("exile");
  });
  it("Mila, Crafty Companion : un adversaire attaque un de tes planeswalkers, chacun reçoit un marqueur de loyauté", () => {
    let g = toMain(newTestGame(2));
    let mila: string, garruk: string, ours: string;
    [g, mila] = put(g, "p1", real("Mila, Crafty Companion"));
    [g, garruk] = put(g, "p1", real("Garruk Relentless"), 1);
    g.cards[garruk]!.counters.loyalty = 3;
    g = nextTurn(g);
    [g, ours] = put(g, "p2", bear());
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p1", permanent: garruk }] });
    g = settle(g);
    expect(g.cards[garruk]!.counters.loyalty).toBe(4);
    expect(g.cards[mila]!.zone).toBe("battlefield");
  });
  it("Arlinn, the Pack's Hope +1 : flash pour les créatures et un marqueur +1/+1 en plus, jusqu'au prochain tour", () => {
    let g = toMain(newTestGame(2));
    let arlinn: string;
    [g, arlinn] = put(g, "p1", real("Arlinn, the Pack's Hope"));
    g.cards[arlinn]!.counters.loyalty = 4;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: arlinn, index: 0 }));
    g = nextTurn(g);
    let ours: string;
    [g, ours] = cast(g, bear());
    g = settle(g);
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(plus(g, ours)).toBe(1);
    g = nextTurn(g);
    expect(g.players.p1!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem")).toHaveLength(0);
  });
  it("Chandra, Roaring Flame −7 : 6 blessures à chaque adversaire, qui reçoit un emblème", () => {
    let g = toMain(newTestGame(3));
    let chandra: string;
    [g, chandra] = putBack(g, "p1", "Chandra, Fire of Kaladesh", 7);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: chandra, index: 2 }));
    expect(g.players.p2!.life).toBe(34);
    const emblems = (p: string) => g.players[p]!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem").length;
    expect([emblems("p1"), emblems("p2"), emblems("p3")]).toEqual([0, 1, 1]);
  });
  it("Nicol Bolas, the Arisen −12 : tout sauf la carte du dessous de la bibliothèque est exilé", () => {
    let g = toMain(newTestGame(2));
    let bolas: string;
    [g, bolas] = putBack(g, "p1", "Nicol Bolas, the Ravager", 12);
    const bottom = g.players.p2!.zones.library.at(-1)!;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: bolas, index: 3, targets: [player("p2")] }));
    expect(g.players.p2!.zones.library).toEqual([bottom]);
  });
  it("Jace, Telepath Unbound −3 : l'éphémère se lance depuis le cimetière ce tour, puis est exilé", () => {
    let g = toMain(newTestGame(2));
    let jace: string, spell: string;
    [g, jace] = putBack(g, "p1", "Jace, Vryn's Prodigy", 5);
    [g, spell] = inGraveyard(g, "p1", instant(), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: jace, index: 1, targets: [card(spell)] }));
    g = mana(g, "p1", "U");
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("exile");
  });
});

describe("Autres effets du deck", () => {
  it("Hagra Mauling coûte {1} de moins si un adversaire ne contrôle aucun terrain de base", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p2", bear());
    let [g1, id] = inHand(g, "p1", real("Hagra Mauling"));
    g1 = mana(g1, "p1", "CBB");
    g1 = settle(act(g1, "p1", { type: "castSpell", cardId: id, targets: [card(ours)] }));
    expect(g1.cards[ours]!.zone).toBe("graveyard");
    let forest: string;
    [g, forest] = put(g, "p2", land(), 1);
    expect(forest).toBeTruthy();
    [g1, id] = inHand(g, "p1", real("Hagra Mauling"));
    expect(refuse(mana(g1, "p1", "CBB"), "p1", { type: "castSpell", cardId: id, targets: [card(ours)] })).toBeTruthy();
  });
  it("Dennick, Pious Apparition : les cartes des cimetières ne peuvent pas être ciblées ; enquête une fois par tour", () => {
    let g = toMain(newTestGame(2));
    let dennick: string, a: string, b: string, lili: string;
    [g, dennick] = putBack(g, "p1", "Dennick, Pious Apprentice");
    [g, lili] = putBack(g, "p1", "Liliana, Heretical Healer", 5, 1);
    [g, a] = inGraveyard(g, "p1", bear("Ours A"), 2);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: lili, index: 1, x: 2, targets: [card(a)] })).toBeTruthy();
    [g, b] = inGraveyard(g, "p2", bear("Ours B"));
    g = settle(g);
    expect(tokensNamed(g, "p1", /Clue/)).toHaveLength(1);
    expect(b).toBeTruthy();
  });
  it("Embrose, Dean of Shadow : un marqueur +1/+1, puis 2 blessures à la même créature", () => {
    let g = toMain(newTestGame(2));
    let embrose: string, ours: string;
    [g, embrose] = putBack(g, "p1", "Shaile, Dean of Radiance");
    [g, ours] = put(g, "p2", bear());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: embrose, index: 0, targets: [card(ours)] }));
    expect(plus(g, ours)).toBe(1);
    expect(g.cards[ours]!.damage).toBe(2);
  });
  it("Shaile, Dean of Radiance : un marqueur sur chaque créature arrivée sous ton contrôle ce tour", () => {
    let g = toMain(newTestGame(2));
    let shaile: string, old: string, fresh: string;
    [g, shaile] = put(g, "p1", real("Shaile, Dean of Radiance"));
    [g, old] = put(g, "p1", bear("Ancien"), 1);
    g = nextTurn(nextTurn(g));
    [g, fresh] = put(g, "p1", bear("Nouveau"), 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: shaile, index: 0 }));
    expect([plus(g, old), plus(g, fresh)]).toEqual([0, 1]);
  });
  it("Withengar Unbound : treize marqueurs +1/+1 quand un joueur perd la partie", () => {
    let g = toMain(newTestGame(3));
    let w: string;
    [g, w] = putBack(g, "p1", "Elbrus, the Binding Blade");
    g = settle(act(g, "p3", { type: "concede" }));
    expect(plus(g, w)).toBe(13);
  });
  it("Rhys the Redeemed : une copie de chaque jeton créature", () => {
    let g = toMain(newTestGame(2));
    let rhys: string;
    [g, rhys] = put(g, "p1", real("Rhys the Redeemed"));
    [g] = cast(g, real("Tireless Provisioner"));
    g = settle(g);
    let tok: string;
    [g, tok] = put(g, "p1", bear("Jeton Ours"), 1);
    g.cards[tok]!.isToken = true;
    g = mana(g, "p1", "CCCCGG");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: rhys, index: 1 }));
    expect(tokensNamed(g, "p1", /Jeton Ours/)).toHaveLength(2);
  });
  it("Jolrael : force et endurance de base X/X, X = cartes en main", () => {
    let g = toMain(newTestGame(2));
    let jol: string;
    [g, jol] = put(g, "p1", real("Jolrael, Mwonvuli Recluse"));
    g = mana(g, "p1", "CCCCGG");
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: jol, index: 0 }));
    expect(stats(g, jol)).toMatchObject({ power: hand, toughness: hand });
  });
  it("Valakut Awakening : les cartes choisies vont au-dessous, puis autant de cartes plus une sont piochées", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = cast(g, real("Valakut Awakening"));
    g = settle(g);
    const [a, b] = g.players.p1!.zones.hand;
    const data = [g.cards[a!]!.cardId, g.cards[b!]!.cardId];
    const hand = g.players.p1!.zones.hand.length;
    g = settle(choose(g, [a!, b!]));
    // Les cartes changent d'identifiant en changeant de zone : on compare leurs données.
    expect(g.players.p1!.zones.library.slice(-2).map((id) => g.cards[id]!.cardId)).toEqual(data);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 2 + 3);
    expect(id).toBeTruthy();
  });
  it("Augusta, Dean of Order : quand tu attaques, tout se dégage, puis tu engages les créatures choisies", () => {
    let g = toMain(newTestGame(2));
    let augusta: string, a: string, b: string;
    [g, augusta] = putBack(g, "p1", "Plargg, Dean of Chaos");
    [g, a] = put(g, "p1", bear("Ours A"), 1);
    [g, b] = put(g, "p1", bear("Ours B"), 2);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = settle(g);
    g = settle(choose(g, [b]));
    expect([g.cards[a]!.tapped, g.cards[b]!.tapped]).toEqual([false, true]);
  });
  it("Valentin, Dean of the Vein : la créature adverse est exilée ; en payant {2}, un Nuisible", () => {
    let g = toMain(newTestGame(2));
    let valentin: string, ours: string;
    [g, valentin] = put(g, "p1", real("Valentin, Dean of the Vein"));
    [g, ours] = put(g, "p2", bear());
    [g] = cast(g, real("Hagra Mauling"), { targets: [card(ours)] });
    g = settle(g);
    expect(g.cards[ours]?.zone ?? "exile").toBe("exile");
    // « When you do, you may pay {2} » : la capacité réflexe propose le paiement.
    const reflexive = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === valentin)!;
    expect(reflexive.ability?.awaitingDecision).toBe(true);
    g = settle(act(mana(g, "p1", "CC"), "p1", { type: "decideOptional", cardId: reflexive.instanceId, accept: true }));
    expect(tokensNamed(g, "p1", /Pest/)).toHaveLength(1);
  });
  it("Sphinx of the Second Sun : une phase de début supplémentaire après la seconde phase principale", () => {
    let g = nextTurn(nextTurn(toMain(newTestGame(2))));
    let sphinx: string, ours: string;
    [g, sphinx] = put(g, "p1", real("Sphinx of the Second Sun"));
    [g, ours] = put(g, "p1", bear(), 1);
    g.cards[ours]!.tapped = true;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = settle(g);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "nextStep" }));
    for (let i = 0; i < 4 && g.turn.step !== "draw"; i++) g = settle(act(g, "p1", { type: "nextStep" }));
    expect(g.turn.step).toBe("draw");
    expect(g.cards[ours]!.tapped).toBe(false);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    g = settle(act(g, "p1", { type: "nextStep" }));
    expect(g.turn.step).toBe("end");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(sphinx).toBeTruthy();
  });
  it("Diluvian Primordial : un éphémère par adversaire, lancé sans payer, puis exilé", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inGraveyard(g, "p2", instant());
    [g] = cast(g, real("Diluvian Primordial"));
    g = settle(g, 80, () => [card(spell)]);
    expect(g.pendingCast?.cardId).toBe(spell);
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("exile");
  });
  it("The World Tree : autant de cartes de Dieu que voulu, sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let tree: string;
    [g, tree] = put(g, "p1", real("The World Tree"));
    const god = fakeCard("Dieu", { typeLine: "Legendary Creature — God", manaCost: "{G}", manaValue: 1, power: "1", toughness: "1" });
    const god2 = fakeCard("Dieu Deux", { typeLine: "Legendary Creature — God", manaCost: "{G}", manaValue: 1, power: "1", toughness: "1" });
    for (let i = 0; i < 6; i++) g = putLand(g, "p1");
    const a = libraryCard(g, "p1", 3, god);
    const b = libraryCard(g, "p1", 5, god2);
    g.cards[tree]!.tapped = false;
    g = mana(g, "p1", "WWUUBBRRGG");
    const idx = 0;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: tree, index: idx }));
    g = settle(choose(g, [a, b]));
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["battlefield", "battlefield"]);
  });
});

describe("Transformations du deck (701.27, 712)", () => {
  it("Treasure Map : au troisième marqueur, les marqueurs partent, elle se transforme et crée trois Trésors", () => {
    let g = toMain(newTestGame(2));
    let map: string;
    [g, map] = put(g, "p1", real("Treasure Map"));
    for (let i = 0; i < 3; i++) {
      g.cards[map]!.tapped = false;
      g = mana(g, "p1", "C");
      g = act(g, "p1", { type: "activateAbility", cardId: map, index: 0 });
      g = settle(g);
    }
    expect(g.cards[map]!.faceIndex).toBe(1);
    expect(g.cards[map]!.counters.landmark ?? 0).toBe(0);
    expect(tokensNamed(g, "p1", /Treasure/)).toHaveLength(3);
  });
  it("Garruk Relentless : 3 blessures à la créature, qui le blesse en retour ; à deux marqueurs ou moins, il se transforme", () => {
    let g = toMain(newTestGame(2));
    let garruk: string, ours: string;
    [g, garruk] = put(g, "p1", real("Garruk Relentless"));
    g.cards[garruk]!.counters.loyalty = 3;
    [g, ours] = put(g, "p2", bear());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: garruk, index: 0, targets: [card(ours)] }));
    expect(g.cards[ours]?.zone ?? "graveyard").toBe("graveyard");
    expect(g.cards[garruk]!.counters.loyalty).toBe(1);
    expect(g.cards[garruk]!.faceIndex).toBe(1);
  });
  it("Valki : chaque adversaire révèle sa main, une carte de créature est exilée jusqu'à ce que Valki parte", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = inHand(g, "p2", bear());
    let valki: string;
    [g, valki] = cast(g, real("Valki, God of Lies"));
    g = settle(g);
    const exiled = Object.values(g.cards).find((c) => c.zone === "exile" && c.cardId === g.cards[ours]?.cardId) ?? Object.values(g.cards).find((c) => c.zone === "exile" && g.cardData[c.cardId]?.name === "Ours");
    expect(exiled).toBeTruthy();
    expect(g.cards[valki]!.zone).toBe("battlefield");
  });
  it("Tibalt, Cosmic Impostor : l'emblème permet de jouer les cartes exilées avec lui", () => {
    let g = toMain(newTestGame(2));
    let tibalt: string;
    [g, tibalt] = putBack(g, "p1", "Valki, God of Lies", 5);
    const emblem = g.players.p1!.zones.command.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]?.typeLine === "Emblem");
    expect(emblem).toBeTruthy();
    const top = g.players.p2!.zones.library[0]!;
    const topData = g.cards[top]!.cardId;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: tibalt, index: 0 }));
    const exiled = Object.values(g.cards).find((c) => c.zone === "exile" && c.cardId === topData)!;
    expect(exiled.exiledWith).toBe(tibalt);
  });
  it("The Prismatic Bridge : à l'entretien, révèle jusqu'à une créature ou un planeswalker et la met sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let bridge: string;
    [g, bridge] = putBack(g, "p1", "Esika, God of the Tree");
    const lib = g.players.p1!.zones.library;
    const target = libraryCard(g, "p1", 2, bear("Révélé"));
    for (const i of [0, 1]) libraryCard(g, "p1", i, land());
    g = nextTurn(nextTurn(g));
    expect(g.cards[target]?.zone ?? Object.values(g.cards).find((c) => g.cardData[c.cardId]?.name === "Révélé")?.zone).toBe("battlefield");
    expect(lib.length).toBeGreaterThan(0);
    expect(bridge).toBeTruthy();
    const lignes = g.log.map((l) => l.message).filter((m) => / jusqu'à /.test(m));
    expect(lignes.some((m) => /une carte créature ou planeswalker/.test(m))).toBe(true);
    expect(lignes.some((m) => /creature|de type/.test(m))).toBe(false);
  });
  it("Tireless Provisioner : le joueur choisit une Nourriture ou un Trésor", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Tireless Provisioner"));
    [g] = put(g, "p1", land(), 1);
    g = settle(g);
    expect(tokensNamed(g, "p1", /Food|Treasure/)).toHaveLength(1);
  });
  it("Thaumatic Compass : à ton étape de fin, avec sept terrains, il se transforme", () => {
    let g = toMain(newTestGame(2));
    let compass: string;
    [g, compass] = put(g, "p1", real("Thaumatic Compass"));
    for (let i = 0; i < 7; i++) g = putLand(g, "p1");
    g = settle(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.cards[compass]!.faceIndex).toBe(1);
  });
  it("Kytheon : s'il a attaqué avec deux autres créatures, il revient transformé à la fin du combat", () => {
    let g = toMain(newTestGame(2));
    let k: string, a: string, b: string;
    [g, k] = put(g, "p1", real("Kytheon, Hero of Akros"));
    [g, a] = put(g, "p1", bear("Ours A"), 1);
    [g, b] = put(g, "p1", bear("Ours B"), 2);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [k, a, b].map((cardId) => ({ cardId, defender: "p2" })) });
    g = advanceUntil(settle(g), (s) => s.turn.step === "main2" && s.stack.length === 0, 30);
    const gideon = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.faceIndex === 1 && /Kytheon/.test(g.cardData[c.cardId]?.name ?? ""));
    expect(gideon).toBeTruthy();
  });
});
