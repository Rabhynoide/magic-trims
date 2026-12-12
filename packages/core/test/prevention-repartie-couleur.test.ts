import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 615 : boucliers répartis entre plusieurs cibles (Embolden) et sources « of the color of your choice » (Prismatic Strands, Avacyn).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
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
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
function cast(g: GameState, card: CardData, pool: string, targets: { kind: "card" | "player"; id: string }[], n: number): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", card, n);
  g = mana(g, "p1", pool);
  g = act(g, "p1", { type: "castSpell", cardId: id, targets });
  return resolveAll(g);
}
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "5", colors: ["G"] });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", oracleText: "Shock deals 2 damage to any target.", colors: ["R"], manaValue: 1 });
const THORN = fakeCard("Thorn Shot", { typeLine: "Instant", manaCost: "{G}", oracleText: "Thorn Shot deals 2 damage to any target.", colors: ["G"], manaValue: 1 });
const EMBOLDEN = fakeCard("Embolden", { typeLine: "Instant", manaCost: "{2}{W}", oracleText: "Prevent the next 4 damage that would be dealt this turn to any number of targets, divided as you choose.\nFlashback {1}{W} (You may cast this card from your graveyard for its flashback cost. Then exile it.)", colors: ["W"], manaValue: 3 });
const STRANDS = fakeCard("Prismatic Strands", { typeLine: "Instant", manaCost: "{2}{W}", oracleText: "Prevent all damage that sources of the color of your choice would deal this turn.", colors: ["W"], manaValue: 3 });
const AVACYN = fakeCard("Avacyn, Guardian Angel", { typeLine: "Legendary Creature — Angel", manaCost: "{2}{W}{W}{W}", power: "5", toughness: "4", colors: ["W"], oracleText: "Flying, vigilance\n{1}{W}: Prevent all damage that would be dealt to another target creature this turn by sources of the color of your choice.\n{5}{W}{W}: Prevent all damage that would be dealt to target player or planeswalker this turn by sources of the color of your choice." });

describe("Préventions réparties et couleur choisie (615)", () => {
  it("les cartes sont entièrement gérées", () => {
    for (const c of [EMBOLDEN, STRANDS, AVACYN]) expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
    const remedy = fakeCard("Remedy", { typeLine: "Instant", oracleText: "Prevent the next 5 damage that would be dealt this turn to any number of targets, divided as you choose." });
    expect(cardSupport(remedy).level).toBe("full");
  });

  it("Embolden : 4 blessures prévenues réparties entre un joueur et une créature, chaque bouclier ne vaut que pour son destinataire", () => {
    let g = newTestGame(2);
    let b: string;
    [g, b] = put(g, "p2", bear("Ours"));
    g = cast(g, EMBOLDEN, "WWW", [{ kind: "player", id: "p2" }, { kind: "card", id: b }, { kind: "card", id: b }, { kind: "card", id: b }], 0);
    expect(g.damagePreventions).toEqual([
      expect.objectContaining({ remaining: 1, toPlayers: ["p2"] }),
      expect.objectContaining({ remaining: 3, toCardIds: [b] }),
    ]);
    const life = g.players.p2!.life;
    g = cast(g, SHOCK, "R", [{ kind: "card", id: b }], 0);
    expect(g.cards[b]!.damage ?? 0).toBe(0);
    g = cast(g, SHOCK, "R", [{ kind: "player", id: "p2" }], 0);
    expect(g.players.p2!.life).toBe(life - 1);
    g = cast(g, SHOCK, "R", [{ kind: "card", id: b }], 0);
    expect(g.cards[b]!.damage).toBe(1);
  });

  it("Prismatic Strands : le lanceur choisit la couleur ; seules les sources de cette couleur sont prévenues", () => {
    let g = newTestGame(2);
    g = cast(g, STRANDS, "WWW", [], 0);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "R" });
    g = resolveAll(g);
    expect(g.damagePreventions?.[0]).toMatchObject({ bySourceColors: ["R"] });
    const life = g.players.p2!.life;
    g = cast(g, SHOCK, "R", [{ kind: "player", id: "p2" }], 0);
    expect(g.players.p2!.life).toBe(life);
    g = cast(g, THORN, "G", [{ kind: "player", id: "p2" }], 0);
    expect(g.players.p2!.life).toBe(life - 2);
  });
});
