import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./yuriko-oracle.json" with { type: "json" };

// Deck Yuriko, the Tiger's Shadow : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

describe("Deck Yuriko : cartes à lire", () => {
  it("les cartes du deck sont toutes entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });

  it("Throatseeker : seuls les Ninjas attaquants non bloqués gagnent le lien de vie", () => {
    let g = toMain(newTestGame(2));
    let seeker: string, ninja: string, ours: string;
    [g, seeker] = put(g, "p1", real("Throatseeker"));
    [g, ninja] = put(g, "p1", fakeCard("Ninja de test", { typeLine: "Creature — Human Ninja", power: "2", toughness: "2", manaCost: "{1}{U}" }), 1);
    [g, ours] = put(g, "p1", bear(), 2);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    let blocker: string;
    [g, blocker] = put(g, "p2", bear("Bloqueur"));
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ninja, defender: "p2" }, { cardId: ours, defender: "p2" }] });
    expect(hasKeyword(g, g.cards[ninja]!, "Lifelink")).toBe(false);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: ours }] });
    expect(seeker).toBeTruthy();
    expect(hasKeyword(g, g.cards[ninja]!, "Lifelink")).toBe(true);
    expect(hasKeyword(g, g.cards[ours]!, "Lifelink")).toBe(false);
  });

  it("Kaito : pendant ton tour, avec des marqueurs de loyauté, c'est une créature Ninja 3/4 hexproof", () => {
    let g = toMain(newTestGame(2));
    let kaito: string;
    [g, kaito] = put(g, "p1", real("Kaito, Bane of Nightmares"));
    g.cards[kaito]!.counters.loyalty = 4;
    expect(stats(g, kaito)).toMatchObject({ power: 3, toughness: 4 });
    expect(hasKeyword(g, g.cards[kaito]!, "Hexproof")).toBe(true);
    g.cards[kaito]!.counters.loyalty = 0;
    expect(hasKeyword(g, g.cards[kaito]!, "Hexproof")).toBe(false);
  });

  it("Sleep : les créatures du joueur visé ne se dégagent pas à sa prochaine étape de dégagement", () => {
    let g = toMain(newTestGame(2));
    let sleep: string, a: string;
    [g, a] = put(g, "p2", bear());
    [g, sleep] = cast(g, real("Sleep"), { targets: [player("p2")] });
    g = settle(g);
    expect(g.cards[a]!.tapped).toBe(true);
    expect(sleep).toBeTruthy();
    g = nextTurn(g);
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[a]!.tapped).toBe(true);
    g = nextTurn(nextTurn(g));
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[a]!.tapped).toBe(false);
  });

  it("Commit : le sort ciblé va en deuxième position de la bibliothèque de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let victim: string, commit: string;
    [g, victim] = put(g, "p2", bear());
    [g, commit] = cast(g, real("Commit // Memory"), { targets: [card(victim)] });
    g = settle(g);
    const second = g.players.p2!.zones.library[1]!;
    expect(g.cardData[g.cards[second]!.cardId]!.name).toBe("Ours");
    expect(g.players.p2!.zones.battlefield.length).toBe(0);
    expect(commit).toBeTruthy();
  });

  it("Scroll Rack : les cartes exilées reviennent sur la bibliothèque, autant de cartes du dessus vont en main", () => {
    let g = toMain(newTestGame(2));
    let rack: string;
    [g, rack] = put(g, "p1", real("Scroll Rack"));
    g = mana(g, "p1", "C");
    const [a, b] = g.players.p1!.zones.hand;
    const dessus = g.players.p1!.zones.library.slice(0, 2).map((id) => g.cards[id]!.cardId);
    const data = [g.cards[a!]!.cardId, g.cards[b!]!.cardId];
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: rack, index: 0 });
    g = settle(g);
    g = settle(choose(g, [a!, b!]));
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    expect(g.players.p1!.zones.hand.map((id) => g.cards[id]!.cardId)).toEqual(expect.arrayContaining(dessus));
    expect(g.players.p1!.zones.library.slice(0, 2).map((id) => g.cards[id]!.cardId)).toEqual(data);
  });

  it("Draco : le coût d'entretien baisse de {2} par type de terrain de base", () => {
    let g = toMain(newTestGame(2));
    let draco: string;
    [g, draco] = put(g, "p1", real("Draco"));
    [g, ] = put(g, "p1", fakeCard("Île", { typeLine: "Basic Land — Island", manaCost: "" }), 1);
    [g, ] = put(g, "p1", fakeCard("Marais", { typeLine: "Basic Land — Swamp", manaCost: "" }), 2);
    g = settle(endTurn(settle(g), "p1"));
    g = settle(endTurn(settle(g), "p2"));
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(waiting?.ability?.awaitingDecision).toBeTruthy();
    expect(draco).toBeTruthy();
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "decideOptional", cardId: waiting!.instanceId, accept: true });
    g = settle(g);
    expect(g.cards[draco]!.zone).toBe("battlefield");
    expect(g.players.p1!.manaPool.C).toBe(0);
  });

  it("Mistblade Shinobi : renvoie une créature du joueur blessé dans sa main", () => {
    let g = toMain(newTestGame(2));
    let shinobi: string, victim: string;
    [g, shinobi] = put(g, "p1", real("Mistblade Shinobi"));
    [g, victim] = put(g, "p2", bear());
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: shinobi, defender: "p2" }] });
    g = advanceUntil(g, (s) => s.stack.length > 0 || s.turn.step === "main2", 10);
    g = settle(g, 80, () => [card(victim)]);
    const decision = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (decision) g = settle(act(g, "p1", { type: "decideOptional", cardId: decision.instanceId, accept: true }), 80, () => [card(victim)]);
    expect(g.players.p2!.zones.battlefield.length).toBe(0);
    expect(g.players.p2!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ours")).toBe(true);
  });

  it("Lim-Dûl's Vault : payer des PV met les cartes regardées au-dessous et en montre cinq autres", () => {
    let g = toMain(newTestGame(2));
    [g] = cast(g, real("Lim-Dûl's Vault"));
    const vues = g.players.p1!.zones.library.slice(0, 5).map((id) => g.cards[id]!.cardId);
    const suivantes = g.players.p1!.zones.library.slice(5, 10).map((id) => g.cards[id]!.cardId);
    let paiements = 0;
    for (let i = 0; i < 100; i++) {
      if (!g.replacementChoice) {
        if (g.stack.length === 0 || !g.priority) break;
        g = act(g, g.priority.playerId, { type: "passPriority" });
        continue;
      }
      const oui = g.replacementChoice.options.find((o) => o.id === "oui");
      // Un seul paiement ; les ordres de cartes gardent la première proposition.
      const id = oui && paiements === 0 ? "oui" : oui ? "non" : g.replacementChoice.options[0]!.id;
      if (oui && id === "oui") paiements++;
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: id });
    }
    expect(paiements).toBe(1);
    expect(g.players.p1!.life).toBe(39);
    const bibliotheque = g.players.p1!.zones.library.map((id) => g.cards[id]!.cardId);
    // Après le paiement, les cinq premières cartes regardées sont parties au-dessous : les cinq suivantes sont les dernières regardées, remises au-dessus après le mélange.
    expect(bibliotheque.slice(0, 5).some((c) => vues.includes(c))).toBe(false);
    expect(new Set(bibliotheque.slice(0, 5))).toEqual(new Set(suivantes));
  });
});
