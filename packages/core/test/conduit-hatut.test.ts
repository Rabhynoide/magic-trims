import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { abilitiesOf } from "../src/triggers.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./wakanda-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[] };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", manaValue: c.manaValue ?? 0, colors: c.colors ?? [], ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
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
const abilityIndex = (card: CardData, zone: string) => abilitiesOf(card).activated.findIndex((a) => a.zone === zone);

describe("Conduit of Worlds + Hatut Zeraze Strike Force", () => {
  it("lance Hatut depuis le cimetière, copie liée au commandant", () => {
    let g = newTestGame(4);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    let conduit: string, hatut: string;
    [g, conduit] = put(g, "p1", real("Conduit of Worlds"), 0);
    [g, hatut] = inHand(g, "p1", real("Hatut Zeraze Strike Force"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: hatut, to: "graveyard", force: true });
    const index = abilityIndex(real("Conduit of Worlds"), "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: conduit, index, targets: [{ kind: "card", id: hatut }] });
    g = resolveAll(g);
    expect(g.cards[hatut]!.castPermission).toMatchObject({ alone: true });
    g = mana(g, "p1", "WWWW");
    g = act(g, "p1", { type: "castSpell", cardId: hatut });
    expect(g.cards[hatut]!.zone).toBe("stack");
    expect(g.players.p1!.noMoreSpellsTurn).toBe(g.turn.number);
  });

  it("explique pourquoi on ne peut plus lancer la carte (autre étape, sort déjà lancé)", () => {
    let g = newTestGame(2);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    let conduit: string, hatut: string;
    [g, conduit] = put(g, "p1", real("Conduit of Worlds"), 0);
    [g, hatut] = inHand(g, "p1", real("Hatut Zeraze Strike Force"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: hatut, to: "graveyard", force: true });
    const index = abilityIndex(real("Conduit of Worlds"), "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: conduit, index, targets: [{ kind: "card", id: hatut }] });
    g = resolveAll(g);
    g = mana(act(g, "p1", { type: "nextStep", to: "beginCombat" }), "p1", "WWWW");
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    const r = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: hatut } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/n'est plus valable/);
  });
});
