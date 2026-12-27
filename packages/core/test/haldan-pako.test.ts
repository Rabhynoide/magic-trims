import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { colorsOf, creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, isLegalTarget } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { stackDecision } from "../src/bot.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { restrictionFits } from "../src/reducer-mana.js";
import { abilitiesOfCard } from "../src/triggers.js";
import deck from "./haldan-pako-oracle.json" with { type: "json" };

// Deck Haldan & Pako : les 82 cartes sont gérées, et le comportement des 18 cartes ajoutées (Oracle exact de Scryfall).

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
    colors: [...new Set((c.manaCost ?? "").match(/[WUBRG]/g) ?? [])],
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


function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};

/** Répond « oui » (ou « non ») à la capacité facultative en attente. */
const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  return act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes });
};
const loyalty = (g: GameState, id: string) => g.cards[id]!.counters.loyalty ?? 0;
const counters = (g: GameState, id: string, kind: string) => g.cards[id]!.counters[kind] ?? 0;
const pw = (name = "Marcheur", loy = "3") => fakeCard(name, { typeLine: "Legendary Planeswalker — Testeur", loyalty: loy, manaCost: "{3}", manaValue: 3, oracleText: "+1: You gain 1 life.\n−1: Draw a card." });

const withLoyalty = (g: GameState, id: string, n: number) => {
  g = structuredClone(g);
  g.cards[id]!.counters.loyalty = n;
  return g;
};
const land = (name = "Montagne") => fakeCard(name, { typeLine: "Basic Land — Mountain", oracleText: "{T}: Add {R}." });
const instant = (name = "Éclair", cost = "{R}", text = "~ deals 2 damage to any target.") => fakeCard(name, { typeLine: "Instant", manaCost: cost, manaValue: mv(cost), oracleText: text });


/** Remplace la carte du dessus de la bibliothèque du joueur par la carte donnée. */
function withLibraryCard(g: GameState, playerId: string, data: CardData): GameState {
  g = structuredClone(g);
  const top = g.players[playerId]!.zones.library[0]!;
  g.cardData[g.cards[top]!.cardId] = { ...data, id: g.cards[top]!.cardId };
  return g;
}

const typesOf = (g: GameState, id: string) => characteristics(g, g.cards[id]!).types;
const abilityIndex = (g: GameState, id: string, re: RegExp) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => re.test(a.text));
const activate = (g: GameState, id: string, re: RegExp, targets?: { kind: "card" | "player"; id: string }[]) => {
  const index = abilityIndex(g, id, re);
  expect(index).toBeGreaterThanOrEqual(0);
  return settle(act(g, "p1", { type: "activateAbility", cardId: id, index, ...(targets ? { targets } : {}) }));
};

const player = (id: string) => ({ kind: "player" as const, id });
const blue = (name = "Esprit bleu") => fakeCard(name, { typeLine: "Creature — Spirit", power: "1", toughness: "1", manaCost: "{U}", manaValue: 1, colors: ["U"] });
const onField = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
const field = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => g.cardData[c.cardId]!.name === name);
const isTapped = (g: GameState, id: string) => !!g.cards[id]!.tapped;

describe("Haldan & Pako : support", () => {
  it("les 82 cartes du deck sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
    expect((deck as OracleCard[]).length).toBe(82);
  });
});

describe("Deux cibles d'un même groupe", () => {
  it("Last Night Together : les deux créatures sont dégagées, reçoivent deux marqueurs, et elles seules attaquent au combat ajouté", () => {
    let g = toMain(newTestGame());
    let a: string, b: string, autre: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, b] = put(g, "p1", bear("B"), 1);
    [g, autre] = put(g, "p1", bear("Autre"), 2);
    g = structuredClone(g);
    g.cards[a]!.tapped = true;
    g.cards[b]!.tapped = true;
    [g] = castFree(g, "p1", real("Last Night Together"), { targets: [card(g, a), card(g, b)] });
    g = settle(g);
    expect([a, b, autre].map((id) => isTapped(g, id))).toEqual([false, false, false]);
    expect([a, b, autre].map((id) => counters(g, id, "+1/+1"))).toEqual([2, 2, 0]);
    expect(hasKeyword(g, g.cards[b]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[autre]!, "Haste")).toBe(false);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: autre, defender: "p2" }] })).toBeTruthy();
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p3" }] });
    expect(Object.keys(g.combat!.attackers).sort()).toEqual([a, b].sort());
    // Le combat normal du tour suit : la restriction ne vaut que pour la phase ajoutée.
    g = advanceUntil(g, (s) => s.turn.step === "endCombat");
    g = advanceUntil(g, (s) => s.turn.step === "declareAttackers" || s.turn.step === "main2" || s.turn.step === "beginCombat");
    expect(g.turn.attackOnly).toBeUndefined();
  });
  it("Run Away Together : deux contrôleurs différents exigés, les deux créatures retournent en main", () => {
    let g = toMain(newTestGame());
    let a: string, a2: string, b: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, a2] = put(g, "p1", bear("A2"), 1);
    [g, b] = put(g, "p2", bear("B"), 0);
    let id: string;
    [g, id] = inHand(g, "p1", real("Run Away Together"));
    g = mana(g, "p1", "CU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, targets: [card(g, a), card(g, a2)] })).toMatch(/joueurs différents/);
    g = settle(act(g, "p1", { type: "castSpell", cardId: id, targets: [card(g, a), card(g, b)] }));
    expect([a, a2, b].map((x) => g.cards[x]!.zone)).toEqual(["hand", "battlefield", "hand"]);
  });
  it("Run Away Together : passées sous le contrôle d'un même joueur, les deux cibles sont illégales (608.2b)", () => {
    let g = toMain(newTestGame());
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, b] = put(g, "p2", bear("B"), 0);
    [g] = castFree(g, "p1", real("Run Away Together"), { targets: [card(g, a), card(g, b)] });
    g = structuredClone(g);
    addContinuousEffect(g, { layer: 2, duration: { type: "forever" }, affected: [b], mod: { kind: "control", playerId: "p1" } });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.cards[b]!.controllerId).toBe("p1");
    g = settle(g);
    expect([a, b].map((x) => g.cards[x]!.zone)).toEqual(["battlefield", "battlefield"]);
  });
});

describe("Choix à la résolution", () => {
  it("Spry and Mighty : deux créatures choisies, X = l'écart entre leurs forces", () => {
    let g = toMain(newTestGame());
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, b] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5" }), 1);
    [g, c] = put(g, "p1", bear("C"), 2);
    [g] = castFree(g, "p1", real("Spry and Mighty"));
    g = settle(g);
    const main = g.players.p1!.zones.hand.length;
    expect(pending(g).cardChoice).toMatchObject({ min: 2, max: 2 });
    g = settle(choose(g, [a, b]));
    expect(g.players.p1!.zones.hand.length).toBe(main + 3);
    expect([a, b, c].map((x) => creaturePower(g, x))).toEqual([5, 8, 2]);
    expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(true);
  });
  it("Spry and Mighty : avec une seule créature, rien n'est choisi", () => {
    let g = toMain(newTestGame());
    let a: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g] = castFree(g, "p1", real("Spry and Mighty"));
    const main = g.players.p1!.zones.hand.length;
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(main);
    expect(creaturePower(g, a)).toBe(2);
    expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(false);
  });
  it("Consuming Tide : chacun garde un permanent non-terrain, le reste retourne en main, puis une carte par adversaire qui en a plus", () => {
    let g = toMain(newTestGame());
    let a: string, a2: string, b: string, b2: string, t: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, a2] = put(g, "p1", bear("A2"), 1);
    [g, t] = put(g, "p2", land(), 0);
    [g, b] = put(g, "p2", bear("B"), 1);
    [g, b2] = put(g, "p2", bear("B2"), 2);
    [g] = castFree(g, "p1", real("Consuming Tide"));
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p1");
    g = settle(choose(g, [a]));
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    expect(pending(g).cardChoice!.options).not.toContain(t);
    const avant = g.players.p1!.zones.library.length;
    g = settle(choose(g, [b2]));
    expect([a, a2, b, b2, t].map((x) => g.cards[x]!.zone)).toEqual(["battlefield", "hand", "hand", "battlefield", "battlefield"]);
    const moi = g.players.p1!.zones.hand.length - (avant - g.players.p1!.zones.library.length);
    const plus = ["p2", "p3", "p4"].filter((p) => g.players[p]!.zones.hand.length > moi).length;
    expect(avant - g.players.p1!.zones.library.length).toBe(plus);
    expect(plus).toBeGreaterThan(0);
  });
  it("Ultimate Magic: Meteor : lancé de la main, seulement les blessures ; depuis l'exil, un artefact ou terrain de chaque adversaire est détruit", () => {
    for (const exil of [false, true]) {
      let g = toMain(newTestGame(3));
      let c: string, t2: string, t2b: string, t3: string, mien: string;
      [g, c] = put(g, "p2", bear("B"), 0);
      [g, t2] = put(g, "p2", land(), 1);
      [g, t2b] = put(g, "p2", land(), 2);
      [g, t3] = put(g, "p3", land(), 0);
      [g, mien] = put(g, "p1", land(), 0);
      let id: string;
      [g, id] = inHand(g, "p1", real("Ultimate Magic: Meteor"), 1);
      if (exil) {
        g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
        g = structuredClone(g);
        g.cards[id]!.castPermission = { free: true, turn: g.turn.number, reason: "test" };
      } else g = mana(g, "p1", "CCCCCCCRR");
      g = settle(act(g, "p1", { type: "castSpell", cardId: id }));
      if (exil) {
        expect(pending(g).cardChoice!.options.sort()).toEqual([t2, t2b].sort());
        g = settle(choose(g, [t2b]));
      }
      expect(onField(g, c)).toBe(false);
      expect([t2, t2b, t3, mien].map((x) => onField(g, x))).toEqual(exil ? [true, false, false, true] : [true, true, true, true]);
    }
  });
});

describe("Combat, cibles et contresorts", () => {
  it("Cartouche of Strength : la créature enchantée se bat contre la cible", () => {
    let g = toMain(newTestGame());
    let mine: string, theirs: string;
    [g, mine] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "3", toughness: "5" }), 0);
    [g, theirs] = put(g, "p2", bear("B"), 0);
    [g] = castFree(g, "p1", real("Cartouche of Strength"), { targets: [card(g, mine)] });
    g = settle(g, 60, () => [card(g, theirs)]);
    g = settle(accept(g));
    expect(onField(g, theirs)).toBe(false);
    expect(g.cards[mine]!.damage).toBe(2);
    expect(creaturePower(g, mine)).toBe(4);
  });
  it("Temur Battle Rage : piétinement seulement avec une créature de force 4 ou plus", () => {
    for (const force of ["2", "4"]) {
      let g = toMain(newTestGame());
      let a: string;
      [g, a] = put(g, "p1", fakeCard("A", { typeLine: "Creature — Bear", power: force, toughness: "4" }), 0);
      [g] = castFree(g, "p1", real("Temur Battle Rage"), { targets: [card(g, a)] });
      g = settle(g);
      expect(hasKeyword(g, g.cards[a]!, "Double strike")).toBe(true);
      expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(force === "4");
    }
  });
  it("Lost in the Maze : X créatures engagées, un marqueur étourdi seulement sur celles des autres", () => {
    let g = toMain(newTestGame());
    let mine: string, theirs: string;
    [g, mine] = put(g, "p1", bear("A"), 0);
    [g, theirs] = put(g, "p2", bear("B"), 0);
    g = mana(g, "p1", "CCUU");
    [g] = castFree(g, "p1", real("Lost in the Maze"), { x: 2 });
    g = settle(g, 60, () => [card(g, mine), card(g, theirs)]);
    expect([mine, theirs].map((x) => isTapped(g, x))).toEqual([true, true]);
    expect([mine, theirs].map((x) => counters(g, x, "stun"))).toEqual([0, 1]);
  });
  it("Lost in the Maze : pas assez de créatures pour X, la capacité est retirée de la pile (603.3d) ; le bot en choisit exactement X", () => {
    let g = toMain(newTestGame());
    let mine: string, theirs: string;
    [g, mine] = put(g, "p1", bear("A"), 0);
    g = mana(g, "p1", "CCUU");
    [g] = castFree(g, "p1", real("Lost in the Maze"), { x: 2 });
    g = settle(g);
    expect(isTapped(g, mine)).toBe(false);
    expect(g.stack).toEqual([]);
    [g, theirs] = put(g, "p2", bear("B"), 0);
    g = mana(g, "p1", "CUU");
    [g] = castFree(g, "p1", real("Lost in the Maze"), { x: 1 });
    for (let i = 0; i < 8 && !g.stack.some((id) => g.cards[id]!.ability?.needsTargets); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const coup = stackDecision(g, "p1");
    expect(coup).toMatchObject({ type: "chooseTargets" });
    expect((coup as { targets: unknown[] }).targets).toHaveLength(1);
    g = settle(act(g, "p1", coup!));
    expect([mine, theirs].filter((x) => isTapped(g, x))).toHaveLength(1);
  });
  it("Repulsive Mutation : le sort est contrecarré si son contrôleur ne paie pas la plus grande force", () => {
    for (const cible of [true, false]) {
      let g = toMain(newTestGame());
      let mine: string, sort: string;
      [g, mine] = put(g, "p1", bear("A"), 0);
      [g, sort] = castFree(g, "p1", instant("Éclair", "{R}", "~ deals 2 damage to any target."), { targets: [player("p2")] });
      g = mana(g, "p1", "C");
      [g] = castFree(g, "p1", real("Repulsive Mutation"), { x: 1, targets: [card(g, mine), ...(cible ? [card(g, sort)] : [])] });
      g = settle(g);
      if (cible) {
        expect(pending(g).cardChoice).toMatchObject({ payMana: "{3}" });
        g = settle(choose(g, []));
      }
      expect(counters(g, mine, "+1/+1")).toBe(1);
      expect(g.players.p2!.life).toBe(cible ? 40 : 38);
    }
  });
  it("Dire-Strain Rampage : deux terrains de base pour un terrain détruit, un seul sinon", () => {
    for (const terrain of [true, false]) {
      let g = toMain(newTestGame());
      let cible: string;
      [g, cible] = put(g, "p2", terrain ? land("Cible") : fakeCard("Babiole", { typeLine: "Artifact" }), 0);
      g = structuredClone(g);
      const biblio = g.players.p2!.zones.library;
      for (const id of biblio.slice(0, 4)) g.cardData[g.cards[id]!.cardId] = { ...land("Forêt de base"), id: g.cards[id]!.cardId };
      const avant = g.players.p2!.zones.battlefield.length - 1;
      [g] = castFree(g, "p1", real("Dire-Strain Rampage"), { targets: [card(g, cible)] });
      g = settle(g);
      if (terrain) {
        // « Up to two » : le joueur accepte de chercher, puis prend les cartes une à une.
        g = settle(act(g, "p2", { type: "chooseReplacement", optionId: "oui" }));
        for (let i = 0; i < 2; i++) g = settle(act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice!.options[0]!.id }));
      } else {
        const choix = pending(g).cardChoice!;
        expect(choix).toMatchObject({ playerId: "p2", max: 1 });
        g = settle(choose(g, choix.options.slice(0, 1)));
      }
      expect(g.stack.length).toBe(0);
      expect(onField(g, cible)).toBe(false);
      expect(g.players.p2!.zones.battlefield.length).toBe(avant + (terrain ? 2 : 1));
      expect(field(g, "p2", "Forêt de base").every((c) => c.tapped)).toBe(true);
    }
  });
  it("Waltz of Rage : la créature blesse les autres, et chaque créature à soi qui meurt exile une carte jouable", () => {
    let g = toMain(newTestGame());
    let gros: string, petit: string, theirs: string;
    [g, gros] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "4", toughness: "4" }), 0);
    [g, petit] = put(g, "p1", bear("A"), 1);
    [g, theirs] = put(g, "p2", bear("B"), 0);
    const dessus = g.players.p1!.zones.library[0]!;
    [g] = castFree(g, "p1", real("Waltz of Rage"), { targets: [card(g, gros)] });
    g = settle(g);
    expect([gros, petit, theirs].map((x) => onField(g, x))).toEqual([true, false, false]);
    expect(g.cards[dessus]!.zone).toBe("exile");
    expect(g.cards[dessus]!.castPermission).toMatchObject({ untilNextTurnEnd: true });
  });
});

describe("Haldan et Pako", () => {
  const attaque = () => {
    let g = toMain(newTestGame(3));
    let pako: string, haldan: string;
    [g, pako] = put(g, "p1", real("Pako, Arcane Retriever"), 0);
    [g, haldan] = put(g, "p1", real("Haldan, Avid Arcanist"), 1);
    g = settle(g, 60, () => [player("p1")]);
    for (let i = 0; i < 3 && g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision); i++) g = settle(pending(g) ? choose(g, []) : accept(g, false));
    g = withLibraryCard(g, "p1", bear("Ours exilé"));
    g = withLibraryCard(g, "p2", instant("Éclair adverse", "{R}"));
    g = withLibraryCard(g, "p3", land("Terrain adverse"));
    const cartes = ["p1", "p2", "p3"].map((p) => g.players[p]!.zones.library[0]!) as [string, string, string];
    g = settle(attackWith(g, "p1", [pako], "p2"));
    return { g, pako, haldan, cartes };
  };
  it("les cartes exilées par Pako se jouent grâce à Haldan : terrains et sorts non-créature, avec du mana de n'importe quelle couleur", () => {
    let { g, pako, cartes: [ours, eclair, terrain] } = attaque();
    expect([ours, eclair, terrain].map((id) => [g.cards[id]!.zone, counters(g, id, "fetch"), g.cards[id]!.exiledBy])).toEqual(Array(3).fill(["exile", 1, "p1"]));
    expect(counters(g, pako, "+1/+1")).toBe(2);
    g = mana(g, "p1", "WCG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ours })).toMatch(/pas une créature/);
    expect(refuse(g, "p2", { type: "castSpell", cardId: eclair, targets: [player("p1")] })).toBeTruthy();
    const pv = g.players.p3!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: eclair, targets: [player("p3")] }));
    expect(g.players.p3!.life).toBe(pv - 2);
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    g = act(g, "p1", { type: "playLand", cardId: terrain });
    expect(g.cards[terrain]).toMatchObject({ zone: "battlefield", controllerId: "p1", ownerId: "p3" });
    expect(g.cards[terrain]!.exiledBy).toBeUndefined();
  });
  it("Haldan parti, ou une carte exilée par quelqu'un d'autre : rien ne se joue", () => {
    let { g, haldan, cartes: [, eclair, terrain] } = attaque();
    g = structuredClone(g);
    g.cards[terrain]!.exiledBy = "p2";
    delete g.cards[terrain]!.castPermission;
    g = act(g, "p1", { type: "moveCard", cardId: haldan, to: "graveyard", force: true });
    g = mana(g, "p1", "R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: eclair, targets: [player("p2")] })).toBeTruthy();
    g = act(g, "p1", { type: "moveCard", cardId: haldan, to: "battlefield", force: true });
    g = settle(g, 60, () => [player("p1")]);
    expect(g.cards[eclair]!.castPermission).toMatchObject({ caster: "p1" });
    expect(g.cards[terrain]!.castPermission).toBeUndefined();
  });
});

describe("Capacités données entre guillemets", () => {
  it("Sword Coast Sailor : le commandant est imblocable s'il attaque le joueur qui a le plus de PV", () => {
    for (const [pv2, imblocable] of [[45, true], [30, false], [40, true]] as const) {
      let g = toMain(newTestGame(3));
      let c: string;
      [g, c] = put(g, "p1", bear("Commandant"), 0);
      [g] = put(g, "p1", real("Sword Coast Sailor"), 1);
      g = structuredClone(g);
      g.cards[c]!.isCommander = true;
      g.players.p1!.life = 60;
      g.players.p2!.life = pv2;
      g = settle(attackWith(g, "p1", [c], "p2"));
      expect(hasKeyword(g, g.cards[c]!, "can't be blocked" as never)).toBe(imblocable);
    }
  });
  it("Blitzball Stadium : soutien X, puis une carte par genre de marqueur", () => {
    let g = toMain(newTestGame());
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("A"), 0);
    [g, b] = put(g, "p1", bear("B"), 1);
    g = mana(g, "p1", "CC");
    let stade: string;
    [g, stade] = castFree(g, "p1", real("Blitzball Stadium"), { x: 2 });
    g = settle(g, 60, () => [card(g, a), card(g, b)]);
    expect([a, b].map((x) => counters(g, x, "+1/+1"))).toEqual([1, 1]);
    g = structuredClone(g);
    g.cards[a]!.counters.shield = 2;
    g = activate(mana(g, "p1", "CCC"), stade, /Goal/, [card(g, a)]);
    expect(hasKeyword(g, g.cards[a]!, "can't be blocked" as never)).toBe(true);
    const main = g.players.p1!.zones.hand.length;
    g = attackWith(g, "p1", [a], "p2");
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    expect(g.players.p1!.zones.hand.length).toBe(main + 2);
  });
});

describe("Autres cartes", () => {
  it("Sidequest: Play Blitzball : transformé et attaché après 6 blessures de combat, pas avant", () => {
    for (const force of ["3", "4"]) {
      let g = toMain(newTestGame());
      let a: string, quete: string;
      [g, a] = put(g, "p1", fakeCard("A", { typeLine: "Creature — Bear", power: force, toughness: "4" }), 0);
      [g, quete] = put(g, "p1", real("Sidequest: Play Blitzball"), 1);
      for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
      g = settle(g, 60, () => [card(g, a)]);
      g = attackWith(g, "p1", [a], "p2");
      g = advanceUntil(g, (s) => s.turn.step === "main2");
      expect(g.players.p2!.life).toBe(40 - parseInt(force, 10) - 2);
      expect(g.cards[quete]!.faceIndex).toBe(force === "4" ? 1 : 0);
      expect(g.cards[quete]!.attachedTo).toBe(force === "4" ? a : undefined);
    }
  });
  it("Veil of Secrecy : raccordé en renvoyant une créature bleue ; la même carte reste en main", () => {
    let g = toMain(newTestGame());
    let bleu: string, ours: string, veil: string, arcane: string;
    [g, bleu] = put(g, "p1", blue(), 0);
    [g, ours] = put(g, "p1", bear("A"), 1);
    [g, veil] = inHand(g, "p1", real("Veil of Secrecy"), 0);
    [g, arcane] = inHand(g, "p1", fakeCard("Arcane", { typeLine: "Instant — Arcane", manaCost: "{R}", manaValue: 1, oracleText: "~ deals 2 damage to target player." }), 1);
    g = mana(g, "p1", "R");
    const cibles = [player("p2"), card(g, ours)];
    expect(refuse(g, "p1", { type: "castSpell", cardId: arcane, splice: [veil], targets: cibles })).toMatch(/Raccord/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: arcane, splice: [veil], altPay: [ours], targets: cibles })).toMatch(/Raccord/);
    g = settle(act(g, "p1", { type: "castSpell", cardId: arcane, splice: [veil], altPay: [bleu], targets: cibles }));
    expect([bleu, veil].map((x) => g.cards[x]!.zone)).toEqual(["hand", "hand"]);
    expect(g.players.p2!.life).toBe(38);
    expect(hasKeyword(g, g.cards[ours]!, "Shroud")).toBe(true);
    expect(hasKeyword(g, g.cards[ours]!, "can't be blocked" as never)).toBe(true);
  });
  it("Soul Tether : le jeton Heartwood est un artefact rouge et vert qui produit {R} ou {G}", () => {
    let g = toMain(newTestGame());
    let id: string;
    [g, id] = inHand(g, "p1", fakeCard("Lien", { typeLine: "Sorcery", manaCost: "{G}", manaValue: 1, oracleText: real("Heartwood Crafter").faces![1]!.oracleText }));
    g = settle(act(mana(g, "p1", "G"), "p1", { type: "castSpell", cardId: id }));
    const [jeton] = field(g, "p1", "Heartwood");
    expect(jeton?.isToken).toBe(true);
    expect(currentTypeLine(g, jeton!)).toBe("Token Artifact");
    expect(colorsOf(g, jeton!).sort()).toEqual(["G", "R"]);
    g = act(g, "p1", { type: "tapForMana", cardId: jeton!.instanceId, choice: 1 });
    expect(g.players.p1!.manaPool.G).toBe(1);
  });
  it("Tam : défense talismanique contre les couleurs de la créature, toutes après sa capacité", () => {
    let g = toMain(newTestGame());
    let tam: string, vert: string, id: string;
    [g, tam] = put(g, "p1", real("Tam, Mindful First-Year"), 0);
    [g, vert] = put(g, "p1", { ...bear("A"), colors: ["G"] }, 1);
    [g, id] = inHand(g, "p2", instant("Éclair", "{R}", "~ deals 2 damage to target creature."));
    g = structuredClone(g);
    g.cardData[g.cards[id]!.cardId]!.colors = ["R"];
    const eclair = { kind: "card" as const, id: vert };
    const spec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };
    expect(isLegalTarget(g, spec, eclair, "p2", id)).toBe(true);
    g = activate(g, tam, /all colors/, [card(g, vert)]);
    expect(colorsOf(g, g.cards[vert]!).length).toBe(5);
    expect(isLegalTarget(g, spec, eclair, "p2", id)).toBe(false);
    // Son contrôleur peut toujours la cibler, et Tam ne se protège pas elle-même.
    expect(isLegalTarget(g, spec, eclair, "p1", id)).toBe(true);
    expect(isLegalTarget(g, spec, { kind: "card", id: tam }, "p2", id)).toBe(true);
  });
});
