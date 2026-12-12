import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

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

/** Une carte avec son texte Oracle exact (fichier des préconstruits) ; le coût de mana est celui de la carte imprimée. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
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
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
/** Passe la priorité jusqu'à ce que la pile ne contienne plus que des capacités (le sort lui-même est résolu). */
function resolveSpell(g: GameState, spellId: string): GameState {
  for (let i = 0; i < 20 && g.cards[spellId]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}
/** Résout la pile en choisissant, quand une recherche le demande, le maximum de cartes proposées. */
function resolveWithChoices(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.stack.length > 0; i++) {
    const asking = Object.values(g.cards).find((c) => c.cardChoice);
    if (asking) {
      const choice = asking.cardChoice!;
      g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: choice.options.slice(0, choice.max) });
    } else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const abilitiesOnStack = (g: GameState) => g.stack.filter((id) => g.cards[id]!.ability);

describe("Kicker : niveau de support (702.33)", () => {
  it("les cartes dont seul le kicker manquait sont entièrement gérées", () => {
    for (const name of ["Goblin Bushwhacker", "Kor Sanctifiers", "Mold Shambler", "Lightkeeper of Emeria", "Josu Vess, Lich Knight", "Verix Bladewing", "Blood-Sport Champion", "Everflowing Chalice", "Wolfbriar Elemental", "Dismantling Blow", "Primal Growth"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });
});

describe("Multikicker (702.33c)", () => {
  it("Everflowing Chalice : un marqueur par kicker payé, chaque paiement coûte {2}", () => {
    let g = toMain(newTestGame(2));
    let chalice: string;
    [g, chalice] = inHand(g, "p1", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: chalice, kickCount: 2 });
    expect(g.players.p1!.manaPool.C).toBe(0);
    g = resolveAll(g);
    expect(g.cards[chalice]!.zone).toBe("battlefield");
    expect(g.cards[chalice]!.counters["charge"]).toBe(2);
  });

  it("sans kicker, la Chalice arrive sans marqueur ; avec un seul kicker, un marqueur", () => {
    let g = toMain(newTestGame(2));
    let chalice: string;
    [g, chalice] = inHand(g, "p1", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    g = act(g, "p1", { type: "castSpell", cardId: chalice });
    g = resolveAll(g);
    expect(g.cards[chalice]!.counters["charge"] ?? 0).toBe(0);

    let h = toMain(newTestGame(2));
    let c2: string;
    [h, c2] = inHand(h, "p1", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    h = mana(h, "p1", "CC");
    h = act(h, "p1", { type: "castSpell", cardId: c2, kicked: true });
    h = resolveAll(h);
    expect(h.cards[c2]!.counters["charge"]).toBe(1);
  });

  it("le mana manquant refuse le kicker payé plusieurs fois", () => {
    let g = toMain(newTestGame(2));
    let chalice: string;
    [g, chalice] = inHand(g, "p1", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    g = mana(g, "p1", "CCC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: chalice, kickCount: 2 })).toMatch(/mana/i);
  });

  it("Wolfbriar Elemental : un loup 2/2 par kicker payé", () => {
    let g = toMain(newTestGame(2));
    let wolfbriar: string;
    [g, wolfbriar] = inHand(g, "p1", real("Wolfbriar Elemental", { manaCost: "{2}{G}{G}", manaValue: 4, power: "4", toughness: "4", colors: ["G"] }));
    g = mana(g, "p1", "CCGGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: wolfbriar, kickCount: 3 });
    g = resolveAll(g);
    const wolves = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(wolves).toHaveLength(3);
    for (const w of wolves) expect(creatureStats(g, w)).toEqual({ power: 2, toughness: 2 });
  });

  it("un kicker simple ne se paie qu'une fois", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = inHand(g, "p1", real("Goblin Bushwhacker", { manaCost: "{R}", manaValue: 1, power: "1", toughness: "1", colors: ["R"] }));
    g = mana(g, "p1", "RRRR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: b, kickCount: 2 })).toMatch(/une seule fois/);
  });
});

describe("« When ~ enters, if it was kicked, … » (702.33d, intervening if)", () => {
  it("Goblin Bushwhacker : le bonus n'arrive qu'avec le kicker, sans rien mettre sur la pile sinon", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = inHand(g, "p1", real("Goblin Bushwhacker", { manaCost: "{R}", manaValue: 1, power: "1", toughness: "1", colors: ["R"] }));
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: b });
    g = resolveSpell(g, b);
    expect(abilitiesOnStack(g)).toHaveLength(0);
    expect(creatureStats(g, g.cards[b]!)).toEqual({ power: 1, toughness: 1 });

    let h = toMain(newTestGame(2));
    let b2: string;
    [h, b2] = inHand(h, "p1", real("Goblin Bushwhacker", { manaCost: "{R}", manaValue: 1, power: "1", toughness: "1", colors: ["R"] }));
    h = mana(h, "p1", "RR");
    h = act(h, "p1", { type: "castSpell", cardId: b2, kicked: true });
    h = resolveSpell(h, b2);
    expect(abilitiesOnStack(h)).toHaveLength(1);
    h = resolveAll(h);
    expect(creatureStats(h, h.cards[b2]!)).toEqual({ power: 2, toughness: 1 });
  });

  it("Kor Sanctifiers : sans kicker, aucune capacité ne se déclenche (donc aucune cible demandée)", () => {
    let g = toMain(newTestGame(2));
    let relic: string, k: string;
    [g, relic] = put(g, "p2", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    [g, k] = inHand(g, "p1", real("Kor Sanctifiers", { manaCost: "{2}{W}", manaValue: 3, power: "2", toughness: "3", colors: ["W"] }));
    g = mana(g, "p1", "CCW");
    g = act(g, "p1", { type: "castSpell", cardId: k });
    g = resolveSpell(g, k);
    expect(abilitiesOnStack(g)).toHaveLength(0);
    expect(g.cards[relic]!.zone).toBe("battlefield");
  });

  it("Kor Sanctifiers : avec le kicker {W}, la capacité se déclenche", () => {
    let g = toMain(newTestGame(2));
    let k: string;
    [g, ] = put(g, "p2", real("Everflowing Chalice", { manaCost: "{0}", manaValue: 0 }));
    [g, k] = inHand(g, "p1", real("Kor Sanctifiers", { manaCost: "{2}{W}", manaValue: 3, power: "2", toughness: "3", colors: ["W"] }));
    g = mana(g, "p1", "CCWW");
    g = act(g, "p1", { type: "castSpell", cardId: k, kicked: true });
    g = resolveSpell(g, k);
    expect(abilitiesOnStack(g).length).toBeGreaterThanOrEqual(1);
  });
});

describe("Kicker à coût autre que du mana (702.33a)", () => {
  const forests = (g: GameState): GameState => {
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.library.slice(0, 3)) {
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...g.cardData[cardId]!, typeLine: "Basic Land — Forest", name: "Forest", oracleText: "{T}: Add {G}." };
    }
    return g;
  };
  const landsOnBattlefield = (g: GameState) => g.players.p1!.zones.battlefield.filter((id) => /Land/.test(g.cardData[g.cards[id]!.cardId]!.typeLine)).length;

  it("Primal Growth : sans kicker un terrain ; « Kicker—Sacrifice a creature » donne deux terrains au lieu d'un", () => {
    let g = forests(toMain(newTestGame(2)));
    let pg: string;
    [g, pg] = inHand(g, "p1", real("Primal Growth", { manaCost: "{2}{G}", manaValue: 3, colors: ["G"] }));
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: pg });
    g = resolveWithChoices(g);
    expect(landsOnBattlefield(g)).toBe(1);

    let h = forests(toMain(newTestGame(2)));
    let pg2: string, bear: string;
    [h, bear] = put(h, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 1);
    [h, pg2] = inHand(h, "p1", real("Primal Growth", { manaCost: "{2}{G}", manaValue: 3, colors: ["G"] }));
    h = mana(h, "p1", "CCG");
    expect(refuse(h, "p1", { type: "castSpell", cardId: pg2, kicked: true })).toMatch(/sacrifier/);
    h = act(h, "p1", { type: "castSpell", cardId: pg2, kicked: true, sacrifice: bear });
    expect(h.cards[bear]!.zone).toBe("graveyard");
    h = resolveWithChoices(h);
    expect(landsOnBattlefield(h)).toBe(2);
  });

  it("Blood Tribute : « Kicker—Tap an untapped Vampire you control » exige un Vampire dégagé", () => {
    let g = toMain(newTestGame(2));
    let bt: string, vamp: string, bear: string;
    [g, vamp] = put(g, "p1", fakeCard("Vampire", { typeLine: "Creature — Vampire", power: "1", toughness: "1" }), 1);
    [g, bear] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 2);
    [g, bt] = inHand(g, "p1", real("Blood Tribute", { manaCost: "{3}{B}{B}", manaValue: 5, colors: ["B"] }));
    g = mana(g, "p1", "CCCBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: bt, kicked: true, targets: [{ kind: "player", id: "p2" }] })).toMatch(/engager/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: bt, kicked: true, tapCost: bear, targets: [{ kind: "player", id: "p2" }] })).toMatch(/engager/);
    g = act(g, "p1", { type: "castSpell", cardId: bt, kicked: true, tapCost: vamp, targets: [{ kind: "player", id: "p2" }] });
    expect(g.cards[vamp]!.tapped).toBe(true);
    expect(g.cards[bt]!.kicked).toBe(true);
  });
});
