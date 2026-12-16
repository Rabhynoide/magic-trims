import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, isLegalTarget, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { grantedAbilityTexts } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder, endTurn, nextStepNoBlocks, advanceUntil } from "./helpers.js";
import deck from "./thrun-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
const bear = (name = "Bear", p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", power: p, toughness: t, manaCost: "{1}{G}" });

describe("Deck Thrun, Breaker of Silence", () => {
  it("les 12 cartes non gérées avant sont toutes « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(c as never).level, c.name).toBe("full");
  });

  it("Unnatural Growth double force et endurance au début du combat (701.10b)", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = put(g, "p1", bear("Ours", "3", "2"));
    [g] = [g];
    [g] = put(g, "p1", real("Unnatural Growth"), 1);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[b]!)).toEqual({ power: 6, toughness: 4 });
  });

  it("Nylea's Colossus double la force et l'endurance d'une créature ciblée en arrivant", () => {
    const e = parseSpellEffects("Double target creature's power and toughness until end of turn.", "~");
    expect(e.unknown).toEqual([]);
    expect(e.effects[0]).toMatchObject({ type: "doublePt" });
    expect(e.targets).toHaveLength(1);
  });

  it("Soul's Majesty pioche autant de cartes que la force de la créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let b: string, spell: string;
    [g, b] = put(g, "p1", bear("Brute", "3", "3"));
    [g, spell] = inHand(g, "p1", real("Soul's Majesty"), 1);
    g = mana(g, "p1", "CCCGG");
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 3);
  });

  it("Traverse the Outlands cherche X terrains de base, X = la plus grande force, engagés", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", bear("Brute", "3", "3"));
    [g] = put(g, "p1", bear("Petit", "1", "1"), 1);
    [g, spell] = inHand(g, "p1", real("Traverse the Outlands"), 2);
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.library.slice(0, 5)) g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Forest", { typeLine: "Basic Land — Forest" }), id: g.cards[id]!.cardId };
    g = mana(g, "p1", "CCCGG");
    const lands = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.tapped && /Land/.test(g.cardData[g.cards[id]!.cardId]!.typeLine));
    expect(lands()).toHaveLength(0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    if (g.cards[spell]!.cardChoice || g.stack.some((id) => g.cards[id]!.cardChoice)) {
      const holder = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice) ?? g.cards[spell]!;
      g = act(g, "p1", { type: "chooseCards", cardId: holder.instanceId, cardIds: holder.cardChoice!.options.slice(0, 3) });
      g = resolveAll(g);
    }
    expect(lands()).toHaveLength(3);
  });

  it("Giant Ankheg donne le piétinement et Ward {2} aux autres créatures", () => {
    let g = toMain(newTestGame(2));
    let b: string, ank: string;
    [g, b] = put(g, "p1", bear("Brute", "3", "3"));
    [g, ank] = put(g, "p1", real("Giant Ankheg"), 1);
    expect(hasKeyword(g, g.cards[b]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[ank]!, "Trample")).toBe(true);
    expect(grantedAbilityTexts(g, g.cards[b]!)).toContain("Ward {2}");
    expect(grantedAbilityTexts(g, g.cards[ank]!)).not.toContain("Ward {2}");
  });

  it("Thrun ne peut être ciblé que par les sources vertes des adversaires", () => {
    let g = toMain(newTestGame(2));
    let thrun: string, red: string, green: string, mine: string;
    [g, thrun] = put(g, "p1", real("Thrun, Breaker of Silence"));
    [g, red] = put(g, "p2", bear("Rouge", "1", "1"));
    [g, green] = put(g, "p2", bear("Vert", "1", "1"), 1);
    [g, mine] = put(g, "p1", bear("Incolore", "1", "1"), 1);
    g = structuredClone(g);
    g.cardData[g.cards[red]!.cardId]!.colors = ["R"];
    g.cardData[g.cards[green]!.cardId]!.colors = ["G"];
    const spec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } } as never;
    const t = { kind: "card", id: thrun } as const;
    expect(isLegalTarget(g, spec, t, "p2", red)).toBe(false);
    expect(isLegalTarget(g, spec, t, "p2", green)).toBe(true);
    expect(isLegalTarget(g, spec, t, "p1", mine)).toBe(true);
  });

  it("Tajuru Preserver : un sacrifice imposé par un adversaire est refusé", () => {
    let g = toMain(newTestGame(2));
    let victim: string, edict: string;
    [g, victim] = put(g, "p2", bear("Victime", "1", "1"));
    [g] = put(g, "p2", real("Tajuru Preserver"), 1);
    [g, edict] = inHand(g, "p1", fakeCard("Edit", { typeLine: "Sorcery", oracleText: "Target player sacrifices a creature.", manaCost: "{1}" }), 0);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: edict, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    if (g.stack.some((id) => g.cards[id]!.cardChoice)) {
      const holder = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
      g = act(g, "p2", { type: "chooseCards", cardId: holder.instanceId, cardIds: [victim] });
      g = resolveAll(g);
    }
    expect(g.cards[victim]!.zone).toBe("battlefield");
  });

  it("Staff of Titania crée un jeton Forêt Dryade terrain et créature", () => {
    const e = parseSpellEffects("Create a 1/1 green Forest Dryad land creature token.", "~");
    expect(e.unknown).toEqual([]);
    expect(e.effects[0]).toMatchObject({ type: "token", token: { land: true, subtypes: ["Forest", "Dryad"] } });
  });

  it("Tanuki Transplanter : le mana ajouté reste jusqu'à la fin du tour", () => {
    const e = parseSpellEffects("Add an amount of {G} equal to its power. Until end of turn, you don't lose this mana as steps and phases end.", "~");
    expect(e.unknown).toEqual([]);
    expect(e.effects[0]).toMatchObject({ type: "manaPer", persist: true });
  });
  it("Ordeal of Nylea : un marqueur par attaque, sacrifice au troisième, puis deux terrains de base engagés", () => {
    let g = toMain(newTestGame(2));
    let b: string, ordeal: string;
    [g, b] = put(g, "p1", bear("Ours", "1", "1"));
    [g, ordeal] = put(g, "p1", real("Ordeal of Nylea"), 1);
    g = act(g, "p1", { type: "attach", cardId: ordeal, targetId: b });
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.library.slice(0, 5)) g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Forest", { typeLine: "Basic Land — Forest" }), id: g.cards[id]!.cardId };
    for (let i = 1; i <= 3; i++) {
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p2" }] });
      g = resolveAll(g);
      if (i < 3) {
        expect(g.cards[b]!.counters["+1/+1"]).toBe(i);
        expect(g.cards[ordeal]!.zone).toBe("battlefield");
        g = endTurn(g, "p1");
        g = endTurn(g, "p2");
        g = resolveAll(g);
      }
    }
    expect(g.cards[b]!.counters["+1/+1"]).toBe(3);
    expect(g.cards[ordeal]!.zone).toBe("graveyard");
    const search = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (search) {
      g = act(g, "p1", { type: "chooseCards", cardId: search.instanceId, cardIds: search.cardChoice!.options.slice(0, 2) });
      g = resolveAll(g);
    }
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.tapped && /Land/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))).toHaveLength(2);
  });

  it("Hunter's Insight : pioche autant de cartes que de blessures de combat de la créature choisie", () => {
    let g = toMain(newTestGame(2));
    let b: string, spell: string;
    [g, b] = put(g, "p1", bear("Brute", "3", "3"));
    [g, spell] = inHand(g, "p1", real("Hunter's Insight"), 1);
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p2" }] });
    g = nextStepNoBlocks(g);
    g = advanceUntil(g, (s) => s.turn.step === "combatDamage" || s.turn.step === "endCombat");
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(37);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
  });
});
