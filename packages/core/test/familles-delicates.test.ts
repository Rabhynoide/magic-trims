import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { cantAttackPlayer, creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { effectiveControllers } from "../src/layers.js";
import { grantedTo } from "../src/statics.js";
import { drawCards } from "../src/reducer.js";
import { goadersOf } from "../src/statics-divers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { act, creature, mana, pending, put, inHand, resolveAll, toMain } from "./argentum-helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Cartes délicates restantes des issues `effet` #73, #75, #77, #93, #94 (textes Oracle exacts des préconstruits).

/** Une carte avec son texte Oracle exact (fichier des préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

const KILL = fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}" });
const card = (id: string) => ({ kind: "card" as const, id });
/** Résout la pile en choisissant les cibles demandées par `pick`. */
function settle(g: GameState, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined, max = 60): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    // Regard (scry / surveil) : tout reste au-dessus, dans le même ordre.
    const looking = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (looking) {
      const top = g.players[looking.controllerId]!.zones.library.slice(0, looking.scry!.count);
      g = act(g, looking.controllerId, { type: "scry", cardId: looking.instanceId, top, bottom: [] });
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
const toEnd = (g: GameState) => resolveAll(act(g, g.turn.activePlayerId, { type: "nextStep", to: "end" }));

describe("Avacyn, Angel of Horror (#73)", () => {
  const AVACYN = real("Avacyn, Angel of Horror", { power: "5", toughness: "5" });
  it("est gérée", () => expect(cardSupport(AVACYN)).toEqual({ level: "full", unknown: [] }));

  it("une créature non-jeton morte revient sur le champ de bataille au début de la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let bear: string, kill: string;
    [g] = put(g, "p1", AVACYN);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(bear)] }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    g = toEnd(g);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.controllerId).toBe("p1");
  });

  it("rien si la carte a quitté le cimetière avant l'étape de fin (400.7)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, kill: string;
    [g] = put(g, "p1", AVACYN);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(bear)] }));
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "exile", force: true });
    g = toEnd(g);
    expect(g.cards[bear]!.zone).toBe("exile");
  });
});

describe("Tri-Sentinel, Act of Vengeance (#77)", () => {
  const TRI = real("Tri-Sentinel, Act of Vengeance", { power: "6", toughness: "6", manaCost: "{6}" });
  it("est gérée", () => expect(cardSupport(TRI)).toEqual({ level: "full", unknown: [] }));

  it("3 blessures à une créature de chaque adversaire", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string, tri: string;
    [g, a] = put(g, "p2", creature("Ours 2", 2, 3));
    [g, b] = put(g, "p3", creature("Ours 3", 4, 4));
    [g, tri] = inHand(g, "p1", TRI);
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: tri, targets: [] });
    g = settle(g, () => [card(a), card(b)]);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.damage).toBe(3);
  });

  it("refuse deux cibles chez le même adversaire", () => {
    let g = toMain(newTestGame(3));
    let a: string, a2: string, tri: string;
    [g, a] = put(g, "p2", creature("Ours 2", 2, 3));
    [g, a2] = put(g, "p2", creature("Ours 2b", 2, 3), 1);
    [g, tri] = inHand(g, "p1", TRI);
    g = mana(g, "p1", "CCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: tri, targets: [] });
    expect(() => settle(g, () => [card(a), card(a2)])).toThrow();
  });
});

describe("Setzer, Wandering Gambler (#77)", () => {
  const SETZER = real("Setzer, Wandering Gambler", { power: "2", toughness: "4", manaCost: "{1}{B}{R}" });
  it("est gérée", () => expect(cardSupport(SETZER)).toEqual({ level: "full", unknown: [] }));

  it("crée The Blackjack, Véhicule légendaire non-créature 3/3 volant avec équipage 2, qu'on pilote", () => {
    let g = toMain(newTestGame(2));
    let setzer: string, pilot: string;
    [g, pilot] = put(g, "p1", creature("Pilote", 2, 2), 1);
    [g, setzer] = inHand(g, "p1", SETZER);
    g = mana(g, "p1", "CBR");
    g = settle(act(g, "p1", { type: "castSpell", cardId: setzer, targets: [] }));
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens).toHaveLength(1);
    const bj = g.cards[tokens[0]!]!;
    const data = g.cardData[bj.cardId]!;
    expect(data.name).toBe("The Blackjack");
    expect(data.typeLine).toMatch(/^Legendary .*Artifact — Vehicle$/);
    expect(data.power).toBe("3");
    expect(isCreature(g, bj)).toBe(false);
    expect(hasKeyword(g, bj, "Flying")).toBe(true);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bj.instanceId, index: 0, crew: [pilot] }));
    expect(isCreature(g, g.cards[bj.instanceId]!)).toBe(true);
    expect(g.cards[pilot]!.tapped).toBe(true);
  });
});

describe("Kang, Suspicious Captain (#77)", () => {
  const KANG = real("Kang, Suspicious Captain", { power: "3", toughness: "3", manaCost: "{1}{U}{R}" });
  it("est gérée", () => expect(cardSupport(KANG)).toEqual({ level: "full", unknown: [] }));

  it("Kang et la créature ciblée sont provoqués tant que son contrôleur contrôle Kang", () => {
    let g = toMain(newTestGame(3));
    let kang: string, bear: string;
    [g, bear] = put(g, "p2", creature("Ours 2", 2, 2));
    [g, kang] = inHand(g, "p1", KANG);
    g = mana(g, "p1", "CUR");
    g = settle(act(g, "p1", { type: "castSpell", cardId: kang, targets: [] }), () => [card(bear)]);
    expect(goadersOf(g, g.cards[bear]!)).toEqual(["p1"]);
    expect(goadersOf(g, g.cards[kang]!)).toEqual(["p1"]);
    g = act(g, "p1", { type: "moveCard", cardId: kang, to: "hand", force: true });
    expect(goadersOf(g, g.cards[bear]!)).toEqual([]);
  });

  it("la provocation cesse si un autre joueur prend le contrôle de Kang", () => {
    let g = toMain(newTestGame(3));
    let kang: string, bear: string;
    [g, bear] = put(g, "p2", creature("Ours 2", 2, 2));
    [g, kang] = inHand(g, "p1", KANG);
    g = mana(g, "p1", "CUR");
    g = settle(act(g, "p1", { type: "castSpell", cardId: kang, targets: [] }), () => [card(bear)]);
    g = structuredClone(g);
    g.cards[kang]!.controllerId = "p3";
    expect(goadersOf(g, g.cards[bear]!)).toEqual([]);
  });
});

describe("Archon of Coronation (#94)", () => {
  const ARCHON = real("Archon of Coronation", { power: "5", toughness: "5" });
  it("est géré", () => expect(cardSupport(ARCHON)).toEqual({ level: "full", unknown: [] }));

  it("monarque : les blessures ne font pas perdre de points de vie ; sinon, si", () => {
    let g = toMain(newTestGame(2));
    let bolt: string;
    [g] = put(g, "p1", ARCHON);
    g.monarch = "p1";
    const BOLT = fakeCard("Lightning Bolt", { typeLine: "Instant", oracleText: "Lightning Bolt deals 3 damage to any target.", manaCost: "{R}" });
    [g, bolt] = inHand(g, "p1", BOLT, 0);
    g = mana(g, "p1", "R");
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(life);
    g = structuredClone(g);
    g.monarch = "p2";
    [g, bolt] = inHand(g, "p1", BOLT, 1);
    g = mana(g, "p1", "R");
    g = settle(act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(life - 3);
  });
});

describe("Fealty to the Realm (#94)", () => {
  const FEALTY = real("Fealty to the Realm", { manaCost: "{4}{W}" });
  it("est géré", () => expect(cardSupport(FEALTY)).toEqual({ level: "full", unknown: [] }));

  it("le monarque contrôle la créature enchantée, qui ne peut pas attaquer le contrôleur de l'Aura", () => {
    let g = toMain(newTestGame(3));
    let bear: string, fealty: string;
    [g, bear] = put(g, "p2", creature("Ours 2", 2, 2));
    [g, fealty] = inHand(g, "p1", FEALTY);
    g = mana(g, "p1", "CCCCW");
    g = settle(act(g, "p1", { type: "castSpell", cardId: fealty, targets: [card(bear)] }));
    expect(g.monarch).toBe("p1");
    expect(g.cards[bear]!.controllerId).toBe("p1");
    expect(grantedTo(g, g.cards[bear]!).keywords).toContain("attacks each combat if able");
    // Un autre joueur devient le monarque : il prend la créature.
    g = structuredClone(g);
    g.monarch = "p3";
    expect(effectiveControllers(g).get(bear)).toBe("p3");
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).not.toBeNull();
    expect(cantAttackPlayer(g, g.cards[bear]!, "p2")).toBeNull();
    // Ses planeswalkers restent attaquables (« can't attack you » seulement).
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1", "pw")).toBeNull();
  });
});

describe("Tamiyo, Upriser Crowned (#94)", () => {
  const TAMIYO = real("Tamiyo, Upriser Crowned", { power: "3", toughness: "3" });
  it("est gérée", () => expect(cardSupport(TAMIYO)).toEqual({ level: "full", unknown: [] }));

  /** p1 attaque p2 (qui contrôle Tamiyo) avec deux créatures non bloquées. */
  function attack(monarch: string): [GameState, string, string] {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = put(g, "p2", TAMIYO);
    [g, a] = put(g, "p1", creature("Ours A", 2, 2));
    [g, b] = put(g, "p1", creature("Ours B", 3, 3), 1);
    g = settle(g);
    g.monarch = monarch;
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "end"; i++) g = settle(nextStepNoBlocks(settle(g)));
    return [g, a, b];
  }

  it("le monarque blessé au combat : les créatures du lot reçoivent un marqueur étourdissement, et le monarque change", () => {
    const [g, a, b] = attack("p2");
    expect(g.cards[a]!.counters["stun"]).toBe(1);
    expect(g.cards[b]!.counters["stun"]).toBe(1);
    expect(g.monarch).toBe("p1");
  });

  it("rien si p2 n'était pas le monarque", () => {
    const [g, a] = attack("p1");
    expect(g.cards[a]!.counters["stun"] ?? 0).toBe(0);
  });
});

describe("Champions of Minas Tirith (#94)", () => {
  const CHAMPIONS = real("Champions of Minas Tirith", { power: "3", toughness: "4" });
  it("est gérée", () => expect(cardSupport(CHAMPIONS)).toEqual({ level: "full", unknown: [] }));

  /** p2 (monarque) contrôle Champions ; p1 arrive au début du combat de son tour. */
  function atCombat(accept: boolean): [GameState, string] {
    let g = toMain(newTestGame(3));
    let bear: string;
    [g] = put(g, "p2", CHAMPIONS);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = settle(g);
    g.monarch = "p2";
    const hand = g.players.p1!.zones.hand.length;
    g = settle(act(g, "p1", { type: "nextStep" }));
    g = mana(g, "p1", "C".repeat(hand));
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(ab).toBeDefined();
    g = act(g, "p1", { type: "decideOptional", cardId: ab!.instanceId, accept });
    g = settle(g);
    if (accept) expect(g.players.p1!.manaPool.C ?? 0).toBe(0);
    return [g, bear];
  }

  it("sans paiement, p1 ne peut pas attaquer le monarque pendant ce combat (les autres adversaires, si)", () => {
    let [g, bear] = atCombat(false);
    g = act(g, "p1", { type: "nextStep" });
    expect(cantAttackPlayer(g, g.cards[bear]!, "p2")).not.toBeNull();
    expect(cantAttackPlayer(g, g.cards[bear]!, "p3")).toBeNull();
  });

  it("en payant X = cartes en main, l'attaque reste possible", () => {
    let [g, bear] = atCombat(true);
    g = act(g, "p1", { type: "nextStep" });
    expect(cantAttackPlayer(g, g.cards[bear]!, "p2")).toBeNull();
  });
});

describe("Coin of Fate (#94)", () => {
  const COIN = real("Coin of Fate", { manaCost: "{W}" });
  it("est géré", () => expect(cardSupport(COIN)).toEqual({ level: "full", unknown: [] }));

  it("l'adversaire choisit la carte exilée qui va sous la bibliothèque ; l'autre revient engagée ; tu deviens le monarque", () => {
    let g = toMain(newTestGame(2));
    let coin: string, a: string, b: string;
    [g, coin] = put(g, "p1", COIN);
    g = settle(g);
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p1", creature("Ours B", 3, 3), 0);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    g = mana(g, "p1", "CCCW");
    g = act(g, "p1", { type: "activateAbility", cardId: coin, index: 0, exile: [a, b] });
    for (let i = 0; i < 10 && !g.replacementChoice && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p2");
    const bottomId = g.replacementChoice!.options.find((o) => o.label === "Ours B")!.id;
    g = settle(act(g, "p2", { type: "chooseReplacement", optionId: bottomId }));
    const lib = g.players.p1!.zones.library;
    expect(g.cardData[g.cards[lib[lib.length - 1]!]!.cardId]!.name).toBe("Ours B");
    const back = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]!.name === "Ours A");
    expect(back?.tapped).toBe(true);
    expect(g.monarch).toBe("p1");
  });
});

describe("Desert Warfare (#73)", () => {
  const WARFARE = real("Desert Warfare", { manaCost: "{3}{R}{G}{W}" });
  const DESERT = fakeCard("Désert", { typeLine: "Land — Desert", oracleText: "{T}, Sacrifice this land: You gain 1 life." });
  it("est géré", () => expect(cardSupport(WARFARE)).toEqual({ level: "full", unknown: [] }));

  it("un Désert sacrifié revient sur le champ de bataille au début de ta prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let desert: string;
    [g] = put(g, "p1", WARFARE);
    [g, desert] = put(g, "p1", DESERT, 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: desert, index: 0 }));
    expect(g.cards[desert]!.zone).toBe("graveyard");
    for (let i = 0; i < 5 && g.turn.step !== "end"; i++) g = settle(toEnd(g));
    g = settle(g);
    expect(g.cards[desert]!.zone).toBe("battlefield");
    expect(g.cards[desert]!.controllerId).toBe("p1");
  });

  it("avec cinq Déserts au début du combat : cinq Guerriers des sables 1/1 rouges, verts et blancs, avec la célérité", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", WARFARE);
    for (let i = 0; i < 5; i++) [g] = put(g, "p1", { ...DESERT, name: `Désert ${i}` }, 1);
    g = settle(act(g, "p1", { type: "nextStep" }));
    const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(tokens).toHaveLength(5);
    expect(g.cardData[tokens[0]!.cardId]!.colors.sort()).toEqual(["G", "R", "W"]);
    expect(hasKeyword(g, tokens[0]!, "Haste")).toBe(true);
  });
});

describe("Unsettled Mariner (#75)", () => {
  const MARINER = real("Unsettled Mariner", { power: "2", toughness: "2" });
  const BOLT = fakeCard("Lightning Bolt", { typeLine: "Instant", oracleText: "Lightning Bolt deals 3 damage to any target.", manaCost: "{R}" });
  it("est géré", () => expect(cardSupport(MARINER)).toEqual({ level: "full", unknown: [] }));

  /** p2 lance Lightning Bolt sur p1 (qui contrôle Unsettled Mariner) en réponse à un sort de p1. */
  function boltOnP1(payMana: boolean): GameState {
    let g = toMain(newTestGame(2));
    let bear: string, bolt: string;
    [g] = put(g, "p1", MARINER);
    [g, bear] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{G}", manaValue: 1 }), 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: bear, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    [g, bolt] = inHand(g, "p2", BOLT, 0);
    g = mana(g, "p2", payMana ? "RC" : "R");
    g = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p1" }] });
    g = settle(g);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(ab).toBeDefined();
    return settle(act(g, "p2", { type: "decideOptional", cardId: ab!.instanceId, accept: payMana }));
  }

  it("un sort adverse qui cible son contrôleur est contré si l'adversaire ne paie pas {1}", () => {
    const g = boltOnP1(false);
    expect(g.players.p1!.life).toBe(40);
  });

  it("en payant {1}, le sort se résout", () => {
    const g = boltOnP1(true);
    expect(g.players.p1!.life).toBe(37);
  });
});

describe("River Song (#93)", () => {
  const RIVER = real("River Song", { power: "2", toughness: "2" });
  it("est gérée", () => expect(cardSupport(RIVER)).toEqual({ level: "full", unknown: [] }));

  it("son contrôleur pioche par le dessous de sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", RIVER);
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library;
    const bottom = lib[lib.length - 1]!;
    const top = lib[0]!;
    drawCards(g, g.players.p1!, 1);
    expect(g.cards[bottom]!.zone).toBe("hand");
    expect(g.cards[top]!.zone).toBe("library");
  });

  it("un adversaire qui regarde (scry) : un marqueur +1/+1, puis autant de blessures que sa force à ce joueur", () => {
    let g = toMain(newTestGame(2));
    let river: string, bear: string, opt: string;
    [g, river] = put(g, "p1", RIVER);
    [g, bear] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{G}", manaValue: 1 }), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: bear, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    [g, opt] = inHand(g, "p2", fakeCard("Opt", { typeLine: "Instant", oracleText: "Scry 1.\nDraw a card.", manaCost: "{U}" }), 0);
    g = mana(g, "p2", "U");
    const life = g.players.p2!.life;
    g = settle(act(g, "p2", { type: "castSpell", cardId: opt, targets: [] }));
    expect(g.cards[river]!.counters["+1/+1"]).toBe(1);
    expect(g.players.p2!.life).toBe(life - 3);
  });
});

/** Donne des marqueurs à un permanent (préparation de test). */
function withCounters(g: GameState, id: string, counters: Record<string, number>): GameState {
  g = structuredClone(g);
  g.cards[id]!.counters = { ...g.cards[id]!.counters, ...counters };
  return g;
}
/** Détruit la créature `id` avec un sort de p1 (`n` : la carte de la main qui devient le sort). */
function kill(g: GameState, id: string, n = 0): GameState {
  let spell: string;
  [g, spell] = inHand(g, "p1", KILL, n);
  g = mana(g, "p1", "B");
  return act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(id)] });
}

describe("Slurrk, All-Ingesting (#73)", () => {
  const SLURRK = real("Slurrk, All-Ingesting", { power: "0", toughness: "0" });
  it("est géré", () => expect(cardSupport(SLURRK)).toEqual({ level: "full", unknown: [] }));

  it("une créature morte avec un marqueur +1/+1 : un marqueur sur chaque créature qui en a un (dernière information connue)", () => {
    let g = toMain(newTestGame(2));
    let slurrk: string, bear: string, wolf: string, cat: string;
    [g, slurrk] = put(g, "p1", SLURRK);
    g = withCounters(g, slurrk, { "+1/+1": 5 });
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, wolf] = put(g, "p1", creature("Loup", 2, 2), 1);
    [g, cat] = put(g, "p1", creature("Chat", 1, 1), 1);
    g = withCounters(g, bear, { "+1/+1": 1 });
    g = withCounters(g, wolf, { "+1/+1": 2 });
    g = settle(kill(g, bear));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[slurrk]!.counters["+1/+1"]).toBe(6);
    expect(g.cards[wolf]!.counters["+1/+1"]).toBe(3);
    expect(g.cards[cat]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("rien si la créature morte n'avait pas de marqueur +1/+1 (603.4)", () => {
    let g = toMain(newTestGame(2));
    let slurrk: string, bear: string;
    [g, slurrk] = put(g, "p1", SLURRK);
    g = withCounters(g, slurrk, { "+1/+1": 5 });
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    g = withCounters(g, bear, { "-1/-1": 1 });
    g = settle(kill(g, bear));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[slurrk]!.counters["+1/+1"]).toBe(5);
  });
});

describe("Reyhan, Last of the Abzan (#73)", () => {
  const REYHAN = real("Reyhan, Last of the Abzan", { power: "0", toughness: "0" });
  const BOUNCE = fakeCard("Renvoi", { typeLine: "Instant", oracleText: "Return target creature to its owner's hand.", manaCost: "{U}" });
  it("est gérée", () => expect(cardSupport(REYHAN)).toEqual({ level: "full", unknown: [] }));

  it("autant de marqueurs +1/+1 que la créature morte en avait, sur la cible (« you may »)", () => {
    let g = toMain(newTestGame(2));
    let reyhan: string, bear: string, wolf: string;
    [g, reyhan] = put(g, "p1", REYHAN);
    g = withCounters(g, reyhan, { "+1/+1": 3 });
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, wolf] = put(g, "p1", creature("Loup", 2, 2), 1);
    g = withCounters(g, bear, { "+1/+1": 2 });
    g = settle(kill(g, bear), () => [card(wolf)]);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (ab) g = settle(act(g, "p1", { type: "decideOptional", cardId: ab.instanceId, accept: true }), () => [card(wolf)]);
    expect(g.cards[wolf]!.counters["+1/+1"]).toBe(2);
  });

  it("un commandant renvoyé en main qui va dans la zone de commandement déclenche aussi (903.9b)", () => {
    let g = toMain(newTestGame(2));
    let reyhan: string, cmd: string, wolf: string, spell: string;
    [g, reyhan] = put(g, "p1", REYHAN);
    [g, cmd] = put(g, "p1", creature("Commandant", 2, 2), 1);
    [g, wolf] = put(g, "p1", creature("Loup", 2, 2), 1);
    g = structuredClone(g);
    g.cards[cmd]!.isCommander = true;
    g = withCounters(g, cmd, { "+1/+1": 4 });
    [g, spell] = inHand(g, "p1", BOUNCE, 0);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(cmd)] });
    g = settle(g, () => [card(wolf)]);
    expect(g.replacementChoice).toBeDefined();
    g = act(g, "p1", { type: "chooseReplacement", optionId: "command" });
    g = settle(g, () => [card(wolf)]);
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (ab) g = settle(act(g, "p1", { type: "decideOptional", cardId: ab.instanceId, accept: true }), () => [card(wolf)]);
    expect(g.cards[cmd]!.zone).toBe("command");
    expect(g.cards[wolf]!.counters["+1/+1"]).toBe(4);
    expect(g.cards[reyhan]!.counters["+1/+1"]).toBe(3);
  });
});

describe("Hateful Eidolon (#73)", () => {
  const EIDOLON = real("Hateful Eidolon", { power: "3", toughness: "2" });
  const AURA = fakeCard("Aura test", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+0.", manaCost: "{W}" });
  it("est gérée", () => expect(cardSupport(EIDOLON)).toEqual({ level: "full", unknown: [] }));

  it("une créature enchantée meurt : une carte par Aura contrôlée par le contrôleur d'Eidolon qui lui était attachée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, a1: string, a2: string, a3: string;
    [g] = put(g, "p1", EIDOLON);
    [g, bear] = put(g, "p2", creature("Ours", 2, 2), 1);
    [g, a1] = put(g, "p1", AURA, 1);
    [g, a2] = put(g, "p1", AURA, 1);
    [g, a3] = put(g, "p2", AURA, 1);
    g = structuredClone(g);
    for (const a of [a1, a2, a3]) g.cards[a]!.attachedTo = bear;
    const hand = g.players.p1!.zones.hand.length;
    g = settle(kill(g, bear));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    // Le sort lancé quitte la main (−1), puis deux pioches.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });

  it("rien pour une créature non enchantée", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", EIDOLON);
    [g, bear] = put(g, "p2", creature("Ours", 2, 2), 1);
    const hand = g.players.p1!.zones.hand.length;
    g = settle(kill(g, bear));
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
  });
});

describe("Scrap Trawler (#73)", () => {
  const TRAWLER = real("Scrap Trawler", { power: "3", toughness: "2", manaValue: 3 });
  const art = (name: string, mv: number) => fakeCard(name, { typeLine: "Artifact", oracleText: "", manaValue: mv });
  it("est géré", () => expect(cardSupport(TRAWLER)).toEqual({ level: "full", unknown: [] }));

  it("un autre artefact au cimetière : rend une carte d'artefact de valeur de mana inférieure", () => {
    let g = toMain(newTestGame(2));
    let big: string, small: string, same: string;
    [g] = put(g, "p1", TRAWLER);
    [g, big] = put(g, "p1", art("Gros", 4), 1);
    [g, small] = put(g, "p1", art("Petit", 2), 1);
    [g, same] = put(g, "p1", art("Pareil", 4), 1);
    // Dans cet ordre, aucun déclenchement n'a de cible (rien de valeur de mana inférieure au cimetière).
    g = act(g, "p1", { type: "moveCard", cardId: same, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: small, to: "graveyard", force: true });
    expect(g.stack).toEqual([]);
    g = act(g, "p1", { type: "moveCard", cardId: big, to: "graveyard", force: true });
    // Seule « Petit » est une cible légale (« Pareil » a la même valeur de mana, « Gros » est l'artefact parti) : choisie d'office.
    const ab = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.eventCardId === big);
    expect(ab?.targets).toEqual([card(small)]);
    g = settle(g);
    expect(g.cards[small]!.zone).toBe("hand");
  });

  it("Scrap Trawler qui meurt rend un artefact de valeur de mana inférieure à la sienne", () => {
    let g = toMain(newTestGame(2));
    let trawler: string, small: string;
    [g, trawler] = put(g, "p1", TRAWLER);
    [g, small] = put(g, "p1", art("Petit", 2), 1);
    g = act(g, "p1", { type: "moveCard", cardId: small, to: "graveyard", force: true });
    g = settle(kill(g, trawler), () => [card(small)]);
    expect(g.cards[trawler]!.zone).toBe("graveyard");
    expect(g.cards[small]!.zone).toBe("hand");
  });
});

describe("Elena, Turk Recruit (#77)", () => {
  const ELENA = real("Elena, Turk Recruit", { power: "1", toughness: "4" });
  it("est gérée", () => expect(cardSupport(ELENA)).toEqual({ level: "full", unknown: [] }));

  it("rend une carte historique non-Assassin du cimetière (700.6) ; ni Assassin, ni carte non historique", () => {
    let g = toMain(newTestGame(2));
    let relic: string, assassin: string, bear: string;
    [g, relic] = put(g, "p1", fakeCard("Relique", { typeLine: "Artifact", oracleText: "" }));
    [g, assassin] = put(g, "p1", fakeCard("Tueuse", { typeLine: "Legendary Creature — Human Assassin", oracleText: "", power: "1", toughness: "1" }));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    for (const id of [relic, assassin, bear]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = settle(g);
    [g] = put(g, "p1", ELENA);
    // Une seule cible légale : choisie d'office.
    g = settle(g, () => [card(relic)]);
    expect(g.cards[relic]!.zone).toBe("hand");
    expect(g.cards[assassin]!.zone).toBe("graveyard");
    expect(g.cards[bear]!.zone).toBe("graveyard");
  });
});

describe("Ferrafor, Young Yew (#77)", () => {
  const FERRAFOR = real("Ferrafor, Young Yew", { power: "2", toughness: "3" });
  it("est géré", () => expect(cardSupport(FERRAFOR)).toEqual({ level: "full", unknown: [] }));

  it("autant de Saprolings que de marqueurs (toutes sortes) sur les créatures du joueur ciblé", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, art: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, b] = put(g, "p2", creature("Loup", 2, 2));
    [g, art] = put(g, "p2", fakeCard("Pierre", { typeLine: "Artifact", oracleText: "" }));
    g = withCounters(g, a, { "+1/+1": 2, stun: 1 });
    g = withCounters(g, b, { "-1/-1": 1 });
    g = withCounters(g, art, { charge: 5 });
    [g] = put(g, "p1", FERRAFOR);
    g = settle(g, () => [{ kind: "player", id: "p2" }]);
    const saprolings = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && c.controllerId === "p1");
    expect(saprolings).toHaveLength(4);
  });
});

describe("Cloud, Ex-SOLDIER (#77)", () => {
  const CLOUD = real("Cloud, Ex-SOLDIER", { power: "4", toughness: "4" });
  const SWORD = fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +3/+0.\nEquip {2}" });
  it("est géré", () => expect(cardSupport(CLOUD)).toEqual({ level: "full", unknown: [] }));

  function attackWith(equipCloud: boolean): GameState {
    let g = toMain(newTestGame(2));
    let cloud: string, bear: string, sword: string, sword2: string;
    [g, cloud] = put(g, "p1", CLOUD);
    g = settle(g);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, sword] = put(g, "p1", SWORD);
    [g, sword2] = put(g, "p1", SWORD);
    g = structuredClone(g);
    g.cards[sword]!.attachedTo = bear;
    if (equipCloud) g.cards[sword2]!.attachedTo = cloud;
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: cloud, defender: "p2" }, { cardId: bear, defender: "p2" }] });
    return settle(g);
  }

  it("une carte par créature attaquante équipée ; deux Trésors si Cloud a 7 de force ou plus", () => {
    const hand0 = attackWith(false);
    const treasures = (g: GameState) => Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && c.controllerId === "p1").length;
    expect(treasures(hand0)).toBe(0);
    const g = attackWith(true);
    expect(treasures(g)).toBe(2);
    // Deux créatures équipées attaquent : une carte de plus qu'avec une seule.
    expect(g.players.p1!.zones.hand.length - hand0.players.p1!.zones.hand.length).toBe(1);
  });
});

describe("Frenzied Fugue (#77)", () => {
  const FUGUE = real("Frenzied Fugue");
  it("est gérée", () => expect(cardSupport(FUGUE)).toEqual({ level: "full", unknown: [] }));

  it("en arrivant : contrôle du permanent enchanté jusqu'à la fin du tour, dégagé, avec la célérité", () => {
    let g = toMain(newTestGame(2));
    let bear: string, fugue: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    g = structuredClone(g);
    g.cards[bear]!.tapped = true;
    g.cards[bear]!.summoningSick = true;
    [g, fugue] = put(g, "p1", FUGUE);
    g = structuredClone(g);
    g.cards[fugue]!.attachedTo = bear;
    g = settle(g);
    expect(g.cards[bear]!.controllerId).toBe("p1");
    expect(g.cards[bear]!.tapped).toBe(false);
    expect(hasKeyword(g, g.cards[bear]!, "Haste")).toBe(true);
    // Au nettoyage, l'effet de contrôle prend fin (514.2).
    g = endTurn(g, "p1");
    expect(g.cards[bear]!.controllerId).toBe("p2");
  });
});

describe("U.S.S. Defiant, Mirror Migrant (#77)", () => {
  const DEFIANT = real("U.S.S. Defiant, Mirror Migrant");
  it("est géré", () => expect(cardSupport(DEFIANT)).toEqual({ level: "full", unknown: [] }));

  it("en arrivant, il et une créature ciblée qu'on contrôle sont mis hors phase (702.26)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, defiant: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, defiant] = put(g, "p1", DEFIANT);
    g = settle(g, () => [card(bear)]);
    expect(g.cards[defiant]!.zone).toBe("phasedOut");
    expect(g.cards[bear]!.zone).toBe("phasedOut");
  });
});

/** Répond « oui » à toutes les questions de résolution (choix d'un objet attaché…). */
function sayYes(g: GameState, pick?: Parameters<typeof settle>[1]): GameState {
  for (let i = 0; i < 10; i++) {
    g = settle(g, pick);
    if (!g.replacementChoice) return g;
    g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options.find((o) => o.id === "oui")?.id ?? g.replacementChoice.options[0]!.id });
  }
  return g;
}

describe("Gerrard, Weatherlight Hero (#73)", () => {
  const GERRARD = real("Gerrard, Weatherlight Hero", { power: "3", toughness: "3" });
  it("est géré", () => expect(cardSupport(GERRARD)).toEqual({ level: "full", unknown: [] }));

  it("en mourant : exilé, et les cartes d'artefact et de créature mortes ce tour reviennent ; pas une carte défaussée", () => {
    let g = toMain(newTestGame(2));
    let gerrard: string, bear: string, rock: string, discarded: string;
    [g, gerrard] = put(g, "p1", GERRARD);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, rock] = put(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", oracleText: "" }), 1);
    [g, discarded] = inHand(g, "p1", creature("Défaussé", 1, 1), 1);
    g = act(g, "p1", { type: "moveCard", cardId: discarded, to: "graveyard", force: true });
    g = settle(kill(g, bear));
    g = act(g, "p1", { type: "moveCard", cardId: rock, to: "graveyard", force: true });
    g = settle(kill(g, gerrard));
    expect(g.cards[gerrard]!.zone).toBe("exile");
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[rock]!.zone).toBe("battlefield");
    expect(g.cards[discarded]!.zone).toBe("graveyard");
  });
});

describe("Cass, Hand of Vengeance (#73)", () => {
  const CASS = real("Cass, Hand of Vengeance", { power: "3", toughness: "3" });
  const AURA = fakeCard("Aura test", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+0." });
  const SWORD = fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+0.\nEquip {2}" });
  it("est gérée", () => expect(cardSupport(CASS)).toEqual({ level: "full", unknown: [] }));

  it("une créature enchantée et équipée meurt : l'Aura revient et l'Équipement s'attache à la créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, wolf: string, aura: string, sword: string;
    [g] = put(g, "p1", CASS);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, wolf] = put(g, "p1", creature("Loup", 2, 2), 1);
    [g, aura] = put(g, "p1", AURA, 1);
    [g, sword] = put(g, "p1", SWORD, 1);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = bear;
    g.cards[sword]!.attachedTo = bear;
    g = sayYes(kill(g, bear), () => [card(wolf)]);
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[aura]!.zone).toBe("battlefield");
    expect(g.cards[aura]!.attachedTo).toBe(wolf);
    expect(g.cards[sword]!.attachedTo).toBe(wolf);
  });

  it("rien pour une créature ni enchantée ni équipée (603.4)", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", CASS);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g] = put(g, "p1", creature("Loup", 2, 2), 1);
    g = kill(g, bear);
    for (let i = 0; i < 10 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.stack).toEqual([]);
    expect(g.cards[bear]!.zone).toBe("graveyard");
  });
});

describe("Disa the Restless (#75)", () => {
  const DISA = real("Disa the Restless", { power: "5", toughness: "6" });
  it("est gérée", () => expect(cardSupport(DISA)).toEqual({ level: "full", unknown: [] }));

  it("blessures de combat à un joueur : un jeton Tarmogoyf, sa force = types de carte dans les cimetières", () => {
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g] = put(g, "p1", DISA);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    // Au cimetière : un éphémère et une créature (2 types).
    [g, spell] = inHand(g, "p2", KILL, 0);
    g = act(g, "p2", { type: "moveCard", cardId: spell, to: "graveyard", force: true });
    let dead: string;
    [g, dead] = inHand(g, "p2", creature("Mort", 1, 1), 0);
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = settle(g);
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "end"; i++) g = settle(nextStepNoBlocks(settle(g)));
    const goyf = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.isToken && c.controllerId === "p1");
    expect(goyf).toBeDefined();
    expect(goyf!.cardId && g.cardData[goyf!.cardId]?.name).toBe("Tarmogoyf");
    expect(creatureStats(g, goyf!)).toEqual({ power: 2, toughness: 3 });
  });
});

describe("Klaw, Master of Sound et Prosper, Tome-Bound (#75)", () => {
  const KLAW = real("Klaw, Master of Sound", { power: "3", toughness: "3" });
  const PROSPER = real("Prosper, Tome-Bound", { power: "1", toughness: "4" });
  const LAND = fakeCard("Terre test", { typeLine: "Land", oracleText: "{T}: Add {C}." });
  it("sont gérés", () => {
    expect(cardSupport(KLAW)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(PROSPER)).toEqual({ level: "full", unknown: [] });
  });

  it("Klaw exile face cachée le dessus de la bibliothèque du joueur blessé ; jouer ce terrain depuis l'exil : indestructible (Klaw) et un Trésor (Prosper)", () => {
    let g = toMain(newTestGame(2));
    let klaw: string;
    [g, klaw] = put(g, "p1", KLAW);
    [g] = put(g, "p1", PROSPER);
    g = structuredClone(g);
    const top = g.players.p2!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...LAND, id: g.cards[top]!.cardId };
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: klaw, defender: "p2" }] });
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = settle(nextStepNoBlocks(settle(g)));
    expect(g.turn.step).toBe("main2");
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.faceDown).toBe(true);
    g = settle(act(g, "p1", { type: "playLand", cardId: top }));
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[top]!.controllerId).toBe("p1");
    expect(hasKeyword(g, g.cards[klaw]!, "Indestructible")).toBe(true);
    const treasures = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.isToken && c.controllerId === "p1");
    expect(treasures).toHaveLength(1);
  });
});

describe("Hama Pashar, Ruin Seeker (#94)", () => {
  const HAMA = real("Hama Pashar, Ruin Seeker", { power: "2", toughness: "3" });
  const VENTURE = fakeCard("S'aventurer", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Venture into the dungeon." });
  it("est géré", () => expect(cardSupport(HAMA)).toEqual({ level: "full", unknown: [] }));

  it("la capacité de salle se déclenche une fois de plus (Trapped Entry : chaque joueur perd 2 PV au lieu de 1)", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", HAMA);
    [g, spell] = inHand(g, "p1", VENTURE);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const p = pending(g);
    if (p) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: ["choix:Tomb of Annihilation"] }));
    g = settle(g);
    expect(g.players.p1!.dungeon).toMatchObject({ name: "Tomb of Annihilation", room: "Trapped Entry" });
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(38);
  });
});

describe("Kang Dynasty (#94)", () => {
  const KANG = real("Kang Dynasty");
  it("est gérée", () => expect(cardSupport(KANG)).toEqual({ level: "full", unknown: [] }));

  it("I : une créature engagée et provoquée par adversaire ; jusqu'à ton prochain tour, ses blessures de combat à un joueur te font piocher", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, b] = put(g, "p3", creature("Loup", 2, 2));
    [g] = put(g, "p1", KANG);
    g = settle(g, (c) => (c.ability?.needsTargets ? [card(a), card(b)] : undefined));
    expect(g.cards[a]!.tapped).toBe(true);
    expect(g.cards[b]!.tapped).toBe(true);
    expect(goadersOf(g, g.cards[a]!)).toContain("p1");
    expect(goadersOf(g, g.cards[b]!)).toContain("p1");
    expect(g.delayedTriggers?.some((d) => d.cardIds?.includes(a) && d.cardIds.includes(b) && d.untilNextTurn)).toBe(true);
  });

  it("III : +1/+1 par carte en main jusqu'à la fin du tour, et ne peut pas être bloquée (même texte lancé comme rituel)", () => {
    const III = fakeCard("Chapitre III", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Target creature you control gets +1/+1 until end of turn for each card in your hand and can't be blocked this turn." });
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, spell] = inHand(g, "p1", III);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(bear)] }));
    const hand = g.players.p1!.zones.hand.length;
    expect(hand).toBeGreaterThan(0);
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 2 + hand, toughness: 2 + hand });
    expect(grantedTo(g, g.cards[bear]!).keywords).toContain("can't be blocked");
  });
});
