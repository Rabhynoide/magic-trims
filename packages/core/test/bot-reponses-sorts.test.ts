// #616 / #617 : réponses du bot (changement de cibles, contre « unless pays »).
// (en-tête hérité) « Counter target spell unless its controller pays … » à montant variable (Oppressive Will, Spell Rupture…) et « unless you pay N life » (texte Oracle exact).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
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
import { chooseBotAction } from "../src/bot.js";
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const text = (name: string, typeLine: string, oracleText: string) => fakeCard(name, { typeLine, oracleText, manaCost: "" });
const CHEAP = text("Rituel", "Sorcery", "You gain 1 life.");
const DENIAL = text("Contre", "Instant", "Counter target spell unless its controller pays {3}.");

describe("Bot : contre « unless pays » sans le mana (#617)", () => {
  it("ne paie pas quand il n'a pas le mana : il répond sans carte et le sort est contré", () => {
    let g = toMain(newTestGame(2));
    let spell: string, cid: string;
    [g, spell] = inHand(g, "p1", CHEAP, 0);
    [g, cid] = inHand(g, "p2", DENIAL, 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: cid, targets: [{ kind: "card", id: spell }] });
    g = resolveAll(g);
    expect(g.cards[cid]!.cardChoice?.payMana).toBe("{3}");
    const move = chooseBotAction(g, "p1");
    expect(move).toEqual({ type: "chooseCards", cardId: cid, cardIds: [] });
    g = act(g, "p1", move!);
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });
});

describe("Bot : changement de cibles par un autre joueur (#616)", () => {
  it("c'est le joueur qui change les cibles (retargetBy) qui répond, pas le contrôleur du sort", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "", oracleText: "Éclair deals 2 damage to any target." }), 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = structuredClone(g);
    g.cards[spell]!.newTargets = true;
    g.cards[spell]!.retargetBy = "p2";
    g.cards[spell]!.mustChange = true;
    expect(chooseBotAction(g, "p1")?.type).not.toBe("chooseTargets");
    const move = chooseBotAction(g, "p2");
    expect(move).toMatchObject({ type: "chooseTargets", cardId: spell });
    // La partie continue : le moteur accepte la réponse, et la cible a bien changé.
    g = act(g, "p2", move!);
    expect(g.cards[spell]!.targets).not.toEqual([{ kind: "player", id: "p2" }]);
    expect(g.cards[spell]!.newTargets).toBeUndefined();
  });
});
