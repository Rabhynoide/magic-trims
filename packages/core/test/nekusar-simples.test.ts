import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./nekusar-simples-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

const colorsOf = (cost: string) => [...new Set(cost.match(/[WUBRG]/g) ?? [])];

/** Une carte du deck Nekusar (cartes simples), avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: colorsOf(c.manaCost ?? ""),
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...extra,
  });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Met une carte de la main au cimetière avec les données voulues. */
function inGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const redGoblin = () => fakeCard("Gobelin rouge", { typeLine: "Creature — Goblin", power: "1", toughness: "1", manaCost: "{R}", colors: ["R"] });

/** Fait perdre `n` PV à `victim` avec un instantané lancé par `caster` (de vrais PV perdus : l'événement part, contrairement à l'aide de montage). */
function loseLife(g: GameState, caster: string, victim: string, n: number): GameState {
  let spell: string;
  [g, spell] = inHand(g, caster, fakeCard(`Perte ${n}`, { typeLine: "Instant", manaCost: "{B}", colors: ["B"], oracleText: `Target player loses ${n} life.` }));
  g = mana(g, caster, "B");
  g = act(g, caster, { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: victim }] });
  return resolveAll(g);
}

describe("Deck Nekusar : cartes simples", () => {
  it("toutes les cartes sont gérées entièrement", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(c as never).level, c.name).toBe("full");
  });

  it("Winds of Change : chaque joueur mélange sa main dans sa bibliothèque et pioche autant de cartes", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Winds of Change"));
    const before = [g.players.p1!.zones.hand.length - 1, g.players.p2!.zones.hand.length];
    const library = [g.players.p1!.zones.library.length, g.players.p2!.zones.library.length];
    const oldHand = [...g.players.p2!.zones.hand];
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(before[0]);
    expect(g.players.p2!.zones.hand.length).toBe(before[1]);
    expect(g.players.p2!.zones.library.length).toBe(library[1]);
    expect(g.players.p1!.zones.library.length).toBe(library[0]!);
    expect(g.players.p2!.zones.hand.some((id) => !oldHand.includes(id))).toBe(true);
  });

  it("Whirlpool Warrior : à l'arrivée, sa main est mélangée puis repiochée ; sacrifié, tout le monde le fait", () => {
    let g = toMain(newTestGame(2));
    let warrior: string;
    [g, warrior] = inHand(g, "p1", real("Whirlpool Warrior"));
    g = mana(g, "p1", "UUU");
    g = act(g, "p1", { type: "castSpell", cardId: warrior });
    g = resolveAll(g);
    const hand = g.players.p1!.zones.hand.length;
    expect(g.cards[warrior]!.zone).toBe("battlefield");
    expect(hand).toBe(6);
    delete g.cards[warrior]!.summoningSick;
    const oldP2 = [...g.players.p2!.zones.hand];
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "activateAbility", cardId: warrior, index: 0 });
    g = resolveAll(g);
    expect(g.cards[warrior]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    expect(g.players.p2!.zones.hand.length).toBe(oldP2.length);
    expect(g.players.p2!.zones.hand.some((id) => !oldP2.includes(id))).toBe(true);
  });

  it("Wheel and Deal : les adversaires ciblés défaussent leur main puis piochent sept cartes, vous piochez une carte", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Wheel and Deal"));
    const p1 = g.players.p1!.zones.hand.length - 1;
    const p3Hand = [...g.players.p3!.zones.hand];
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.hand.length).toBe(7);
    expect(g.players.p2!.zones.graveyard.length).toBe(7);
    expect(g.players.p3!.zones.hand).toEqual(p3Hand);
    expect(g.players.p1!.zones.hand.length).toBe(p1 + 1);
  });

  it("Razorkin Needlehead : première frappe pendant son tour seulement, 1 blessure à un adversaire qui pioche", () => {
    let g = toMain(newTestGame(2));
    let razorkin: string;
    [g, razorkin] = put(g, "p1", real("Razorkin Needlehead"));
    expect(hasKeyword(g, g.cards[razorkin]!, "First strike")).toBe(true);
    g = act(g, "p2", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(39);
    g = act(g, "p1", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(40);
    g = endTurn(g, "p1");
    expect(hasKeyword(g, g.cards[razorkin]!, "First strike")).toBe(false);
  });

  it("Kederekt Parasite : seulement avec un permanent rouge, au choix du contrôleur", () => {
    let g = toMain(newTestGame(2));
    let parasite: string;
    [g, parasite] = put(g, "p1", real("Kederekt Parasite"));
    g = act(g, "p2", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
    expect(g.stack.length).toBe(0);
    let red: string;
    [g, red] = put(g, "p1", redGoblin(), 0);
    void red;
    g = act(g, "p2", { type: "draw", count: 1 });
    g = resolveAll(g);
    const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    expect(decide).toBeDefined();
    g = act(g, "p1", { type: "decideOptional", cardId: decide.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(39);
    void parasite;
  });

  it("Valgavoth : un marqueur et une carte la première fois qu'un adversaire perd des PV pendant son tour", () => {
    let g = toMain(newTestGame(2));
    let valgavoth: string;
    [g, valgavoth] = put(g, "p1", real("Valgavoth, Harrower of Souls"));
    // Pendant le tour de p1 : rien.
    g = loseLife(g, "p1", "p2", 1);
    expect(g.cards[valgavoth]!.counters?.["+1/+1"] ?? 0).toBe(0);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    const hand = g.players.p1!.zones.hand.length;
    g = loseLife(g, "p2", "p2", 2);
    expect(g.cards[valgavoth]!.counters?.["+1/+1"]).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    g = loseLife(g, "p2", "p2", 2);
    expect(g.cards[valgavoth]!.counters?.["+1/+1"]).toBe(1);
  });

  it("Ob Nixilis : exactement 1 PV perdu par un adversaire, marqueur, exil du dessus et jeu jusqu'à sa prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let ob: string;
    [g, ob] = put(g, "p1", real("Ob Nixilis, Captive Kingpin"));
    g = loseLife(g, "p1", "p2", 2);
    expect(g.cards[ob]!.counters?.["+1/+1"] ?? 0).toBe(0);
    const top = g.players.p1!.zones.library[0]!;
    g = loseLife(g, "p1", "p2", 1);
    expect(g.cards[ob]!.counters?.["+1/+1"]).toBe(1);
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.castPermission?.untilNextEndStep).toBe(true);
    // La permission finit au début de l'étape de fin de p1.
    g = act(g, "p1", { type: "nextStep", to: "end" });
    expect(g.cards[top]!.castPermission).toBeUndefined();
  });

  it("Nightscape Familiar : les sorts bleus et rouges coûtent {1} de moins, pas les autres", () => {
    let g = toMain(newTestGame(2));
    let familiar: string, red: string, green: string;
    [g, familiar] = put(g, "p1", real("Nightscape Familiar"));
    void familiar;
    [g, red] = inHand(g, "p1", fakeCard("Éclair rouge", { typeLine: "Sorcery", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "You gain 1 life." }));
    [g, green] = inHand(g, "p1", fakeCard("Pousse verte", { typeLine: "Sorcery", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], oracleText: "You gain 1 life." }), 1);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: red });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(41);
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "castSpell", cardId: green })).toMatch(/mana/);
  });

  it("Crawlspace : au plus deux créatures attaquent son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g] = put(g, "p1", real("Crawlspace"));
    [g, a] = put(g, "p2", redGoblin(), 0);
    [g, b] = put(g, "p2", redGoblin(), 0);
    [g, c] = put(g, "p2", redGoblin(), 0);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [a, b, c].map((cardId) => ({ cardId, defender: "p1" })) })).toMatch(/2 créatures/);
    g = act(g, "p2", { type: "declareAttackers", attackers: [a, b].map((cardId) => ({ cardId, defender: "p1" })) });
    expect(g.combat?.attackers).toBeDefined();
  });

  it("Snapcaster Mage : l'instantané ou le rituel du cimetière gagne la rétrospective à son coût de mana, puis est exilé", () => {
    let g = toMain(newTestGame(2));
    let spell: string, snap: string;
    [g, spell] = inGraveyard(g, "p1", fakeCard("Soin", { typeLine: "Sorcery", manaCost: "{1}{W}", oracleText: "You gain 3 life." }));
    [g, snap] = inHand(g, "p1", real("Snapcaster Mage"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "flashback" })).toMatch(/rétrospective/);
    g = mana(g, "p1", "1U".replace("1", "C"));
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: snap });
    g = resolveAll(g);
    const trig = g.stack.at(-1);
    if (trig && g.cards[trig]!.ability?.needsTargets) {
      g = act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: spell }] });
      g = resolveAll(g);
    }
    expect(g.cards[spell]!.flashbackGrant?.turn).toBe(g.turn.number);
    g = mana(g, "p1", "CW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "flashback" });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(43);
    expect(g.cards[spell]!.zone).toBe("exile");
  });
});
