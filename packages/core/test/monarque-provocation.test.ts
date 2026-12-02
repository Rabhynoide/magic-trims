// Provocation (701.15) statique et de groupe, conditions du monarque (724) : « If you're the monarch, … instead » (texte Oracle exact).
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";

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

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });
const legend = (name: string) => creature(name, { typeLine: "Legendary Creature — Human" });



const text = (name: string, typeLine: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine, oracleText, manaCost: "", ...extra });

const PREDATORY = text("Predatory Impetus", "Enchantment — Aura", "Enchant creature\nEnchanted creature gets +3/+3, must be blocked if able, and is goaded.", { manaCost: "{3}{R}" });
const DISRUPT = text("Disrupt Decorum", "Sorcery", "Goad all creatures you don't control.");
const COURT_OF_GRACE = text(
  "Court of Grace",
  "Enchantment",
  "When this enchantment enters, you become the monarch.\nAt the beginning of your upkeep, create a 1/1 white Spirit creature token with flying. If you're the monarch, create a 4/4 white Angel creature token with flying instead.",
  { manaCost: "{4}{W}" },
);
const COURT_OF_IRE = text(
  "Court of Ire",
  "Enchantment",
  "When this enchantment enters, you become the monarch.\nAt the beginning of your upkeep, this enchantment deals 2 damage to any target. If you're the monarch, it deals 7 damage instead.",
  { manaCost: "{3}{R}" },
);

describe("Provocation par une capacité statique (« is goaded »)", () => {
  it("les Auras Impetus sont entièrement gérées", () => {
    expect(cardSupport(PREDATORY)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(text("Incriminating Impetus", "Enchantment — Aura", "Enchant creature\nEnchanted creature gets +2/+2 and is goaded.")).level).toBe("full");
  });

  it("la créature enchantée est provoquée par le contrôleur de l'Aura (elle doit attaquer un autre joueur que lui)", () => {
    let g = toMain(newTestGame(3));
    let c: string, aura: string;
    [g, c] = put(g, "p1", creature("Enchantée"));
    [g, aura] = put(g, "p2", PREDATORY);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = c;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    // Elle doit attaquer : on ne peut pas passer la déclaration.
    expect(g.turn.step).toBe("declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [] })).toMatch(/provoqu|attaque/);
    // Pas le joueur qui l'a provoquée.
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p2" }] })).toMatch(/provoqu/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p3" }] });
    expect(g.combat!.attackers[c]).toBe("p3");
  });
});

describe("Provocation de groupe", () => {
  it("Disrupt Decorum : toutes les créatures que l'on ne contrôle pas sont provoquées", () => {
    expect(cardSupport(DISRUPT)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(3));
    let mine: string, a: string, b: string, spell: string;
    [g, mine] = put(g, "p1", creature("Mienne"));
    [g, a] = put(g, "p2", creature("Voisine A"));
    [g, b] = put(g, "p3", creature("Voisine B"));
    [g, spell] = inHand(g, "p1", DISRUPT, 1);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.cards[a]!.goadedBy).toEqual(["p1"]);
    expect(g.cards[b]!.goadedBy).toEqual(["p1"]);
    expect(g.cards[mine]!.goadedBy).toBeUndefined();
  });

  it("« Tap target creature an opponent controls. Goad it. » (Oceanus Dragon) est lu", () => {
    const dragon = text("Oceanus Dragon", "Creature — Dragon", "Flying\nWhen this creature enters, tap target creature an opponent controls. Goad it.", { power: "4", toughness: "4" });
    expect(cardSupport(dragon).level).toBe("full");
  });
});

describe("Monarque : « If you're the monarch, … instead »", () => {
  it("Court of Grace : un ange 4/4 pour le monarque, sinon un esprit 1/1", () => {
    expect(cardSupport(COURT_OF_GRACE)).toEqual({ level: "full", unknown: [] });
    for (const monarch of [true, false]) {
      let g = toMain(newTestGame(2));
      [g] = put(g, "p1", COURT_OF_GRACE);
      g = resolveAll(g);
      g = act(g, "p1", { type: "setMonarch", playerId: monarch ? "p1" : "p2" });
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      g = resolveAll(g);
      const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
      expect(tokens.map((c) => g.cardData[c.cardId]!.name), `monarque : ${monarch}`).toEqual([monarch ? "Angel" : "Spirit"]);
    }
  });

  it("Court of Ire : 7 blessures au lieu de 2 pour le monarque", () => {
    expect(cardSupport(COURT_OF_IRE).level).toBe("full");
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", COURT_OF_IRE);
    g = resolveAll(g);
    g = act(g, "p1", { type: "setMonarch", playerId: "p1" });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    const t = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    expect(t).toBeDefined();
    const before = g.players.p2!.life;
    g = act(g, "p1", { type: "chooseTargets", cardId: t!.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(before - 7);
  });

  it("la file « Queen Marchesa » : « if an opponent is the monarch » est lu comme condition d'état", () => {
    const marchesa = text("Queen Marchesa", "Legendary Creature — Human Advisor", "Deathtouch, haste\nWhen Queen Marchesa enters, you become the monarch.\nAt the beginning of your upkeep, if an opponent is the monarch, create a 1/1 black Assassin creature token with deathtouch and haste.", { power: "3", toughness: "3" });
    expect(cardSupport(marchesa).level).toBe("full");
  });
});
