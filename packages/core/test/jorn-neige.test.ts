import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { parseManaCost, payFromPool, emptyPool } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";
import deck from "./jorn-oracle.json" with { type: "json" };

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
type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };
/** Une carte du deck Jorn, avec son texte Oracle exact. */
export function real(name: string, extra: Partial<CardData> = {}): CardData {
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
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const snowIsland = () => fakeCard("Snow-Covered Island", { typeLine: "Basic Snow Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "" });
const island = () => fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "" });

describe("Mana {S} (107.4h) : sources neige", () => {
  it("{S} se lit comme un symbole propre, payé seulement par du mana de source neige", () => {
    const cost = parseManaCost("{1}{S}");
    expect(cost).toEqual([{ kind: "generic", amount: 1 }, { kind: "snow" }]);
    const pool = { ...emptyPool(), U: 2 };
    expect(payFromPool(pool, cost).ok).toBe(false);
    expect(payFromPool(pool, cost, 0, 0, { ...emptyPool(), U: 1 })).toMatchObject({ ok: true, snowSpent: ["U"] });
    expect(payFromPool({ ...emptyPool(), U: 1 }, [{ kind: "snow" }], 0, 0, { ...emptyPool(), U: 1 })).toMatchObject({ ok: true, snowSpent: ["U"] });
  });

  it("une capacité à {S} refuse un terrain non neige et accepte un terrain neige", () => {
    let g = toMain(newTestGame(2));
    let eyes: string;
    [g, eyes] = put(g, "p1", real("Frost Augur"));
    const [g1] = put(g, "p1", island());
    expect(refuse(g1, "p1", { type: "activateAbility", cardId: eyes, index: 0 })).toMatch(/mana|neige/i);
    const [g2] = put(g, "p1", snowIsland());
    expect(() => act(g2, "p1", { type: "activateAbility", cardId: eyes, index: 0 })).not.toThrow();
  });

  it("« the amount of {S} spent to cast ~ » compte le mana neige dépensé, pas l'autre", () => {
    let g = toMain(newTestGame(2));
    let lore: string;
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", snowIsland());
    for (let i = 3; i < 5; i++) [g] = put(g, "p1", island());
    [g, lore] = inHand(g, "p1", real("Graven Lore"));
    g = act(g, "p1", { type: "castSpell", cardId: lore });
    expect(g.cards[lore]!.snowSpentCast?.length).toBe(3);
    g = resolveAll(g);
    expect(cardSupport(real("Graven Lore")).level).toBe("full");
  });
});
