import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword, isCreature } from "../src/combat.js";
import { goadersOf } from "../src/statics-divers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, mana, put, inHand, resolveAll, toMain } from "./argentum-helpers.js";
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
