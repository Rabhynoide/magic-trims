import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { FINALITY } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function toMain(g: GameState): GameState {
  return act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", oracleText: "" });
const spell = (name: string, oracleText: string, typeLine = "Sorcery") => fakeCard(name, { typeLine, manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText });

describe("retour depuis le cimetière : lecture", () => {
  const cases: [string, string][] = [
    ["Death's Duet", "Return two target creature cards from your graveyard to your hand.\nFlashback {1}{B}"],
    ["Evil Reawakened", "Return target creature card from your graveyard to the battlefield with two additional +1/+1 counters on it."],
    ["Yore-Tiller", "Return target creature card from your graveyard to the battlefield tapped and attacking."],
    ["Warden", "Return target noncreature, nonland card from your graveyard to your hand."],
    ["Replenish", "Return all enchantment cards from your graveyard to the battlefield."],
    ["Rise", "Put all creature cards from all graveyards onto the battlefield under your control."],
    ["Revive the Fallen", "Return target creature card from a graveyard to its owner's hand."],
    ["Brotherhood", "Return target Aura or Equipment card with mana value 3 or less from your graveyard to the battlefield."],
    ["Puppeteer", "Put target creature card from an opponent's graveyard onto the battlefield under your control."],
  ];
  for (const [name, text] of cases) {
    it(`${name} : phrase lue`, () => {
      expect(parseSpellEffects(text.split("\n")[0]!, name).unknown).toEqual([]);
    });
  }
  it("Retrofitted Transmogrant : revenir avec des marqueurs", () => {
    const c = { name: "Retrofitted Transmogrant", typeLine: "Artifact Creature — Phyrexian Shapeshifter", oracleText: "{3}{B}: Return this card from your graveyard to the battlefield tapped with two +1/+1 counters on it. Activate only as a sorcery." };
    expect(cardSupport(c as never).unknown).toEqual([]);
  });
  it("Balustrade Wurm : le marqueur de finalité lu dans la phrase est bien celui du remplacement (même clé)", () => {
    const effects = parseSpellEffects("Return this card from your graveyard to the battlefield with a finality counter on it.", "Balustrade Wurm").effects;
    expect(effects).toEqual([{ type: "returnSelfToBattlefield", faceChoice: false, counters: { kind: FINALITY, n: 1 } }]);
  });
});

describe("retour depuis le cimetière : exécution", () => {
  it("Evil Reawakened : la créature revient avec deux marqueurs de plus", () => {
    let g = toMain(newTestGame(2));
    let dead: string, sp: string;
    [g, dead] = toGraveyard(g, "p1", bear("Ours mort"), 0);
    [g, sp] = inHand(g, "p1", spell("Evil Reawakened", "Return target creature card from your graveyard to the battlefield with two additional +1/+1 counters on it."), 0);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    expect(g.cards[dead]!.zone).toBe("battlefield");
    expect(g.cards[dead]!.counters["+1/+1"]).toBe(2);
  });

  it("Replenish : tous les enchantements du cimetière reviennent, pas les créatures", () => {
    let g = toMain(newTestGame(2));
    let e1: string, e2: string, c: string, sp: string;
    [g, e1] = toGraveyard(g, "p1", fakeCard("Ench A", { typeLine: "Enchantment", oracleText: "" }), 0);
    [g, e2] = toGraveyard(g, "p1", fakeCard("Ench B", { typeLine: "Enchantment", oracleText: "" }), 0);
    [g, c] = toGraveyard(g, "p1", bear("Ours"), 0);
    [g, sp] = inHand(g, "p1", spell("Replenish", "Return all enchantment cards from your graveyard to the battlefield."), 0);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [] });
    g = resolveAll(g);
    expect(g.cards[e1]!.zone).toBe("battlefield");
    expect(g.cards[e2]!.zone).toBe("battlefield");
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("Death's Duet : deux cibles distinctes reviennent en main", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, sp: string;
    [g, a] = toGraveyard(g, "p1", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p1", bear("Ours B"), 0);
    [g, sp] = inHand(g, "p1", spell("Death's Duet", "Return two target creature cards from your graveyard to your hand."), 0);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("hand");
  });
});
