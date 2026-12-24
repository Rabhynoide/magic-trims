/**
 * Écarts isolés (ecarts.md §7 à §9) : « discarded this way » hors du cimetière, recherche d'une simple quantité (701.23d),
 * appariement rompu (702.95e), actions d'état entre les deux passages de blessures (510.4), « entered under your control »,
 * mana neige sur un symbole hybride.
 */
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { matchesPermanent } from "../src/effects-match.js";
import { thisWayOf } from "../src/effects-variable.js";
import { emptyPool, parseManaCost, payFromPool } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const creature = (name: string, power: number, oracleText = "", keywords: string[] = []) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(power), manaCost: "{1}", manaValue: 1, colors: ["G"], oracleText, keywords });

let serial = 0;
function put(g: GameState, playerId: string, data: CardData, to: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.at(-1)!;
  const cardId = `mi-${serial++}`;
  g.cardData[cardId] = { ...data, id: cardId };
  g.cards[id]!.cardId = cardId;
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true } as GameAction);
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const main = () => act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });

describe("recherche d'une simple quantité (701.23d)", () => {
  const tutor = (text: string) => fakeCard("Tuteur", { typeLine: "Sorcery", oracleText: text, manaCost: "{B}", manaValue: 1, colors: ["B"] });
  function cast(text: string): GameState {
    let g = main();
    let id: string;
    [g, id] = put(g, "p1", tutor(text), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "B", delta: 1 } as GameAction);
    g = act(g, "p1", { type: "castSpell", cardId: id } as GameAction);
    for (let i = 0; i < 10 && g.stack.length > 0 && !g.stack.some((s) => g.cards[s]!.cardChoice); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    return g;
  }

  it("« Search your library for a card » : une carte doit être prise", () => {
    const g = cast("Search your library for a card, put that card into your hand, then shuffle.");
    const spell = g.cards[g.stack.at(-1)!]!;
    expect(spell.cardChoice!.min).toBe(1);
    expect(applyAction(g, { actorId: "p1", action: { type: "chooseCards", cardId: spell.instanceId, cardIds: [] } }).ok).toBe(false);
  });

  it("avec une qualité (« a creature card »), on peut ne rien trouver (701.23b)", () => {
    let g = main();
    [g] = put(g, "p1", creature("Ours", 2), "hand");
    const h = cast("Search your library for a creature card, reveal it, put it into your hand, then shuffle.");
    expect(h.stack.map((s) => h.cards[s]!.cardChoice?.min ?? 0)).not.toContain(1);
  });
});

describe("âme liée (702.95e)", () => {
  it("l'appariement prend fin dès qu'une des deux cesse d'être une créature", () => {
    let g = main();
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("A", 2));
    [g, b] = put(g, "p1", creature("B", 2));
    g.cards[a]!.pairedWith = b;
    g.cards[b]!.pairedWith = a;
    g.cardData[g.cards[b]!.cardId] = { ...g.cardData[g.cards[b]!.cardId]!, typeLine: "Artifact" };
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    expect(g.cards[a]!.pairedWith).toBeUndefined();
    expect(g.cards[b]!.pairedWith).toBeUndefined();
  });
});

describe("510.4 : actions d'état entre les deux passages de blessures", () => {
  it("un joueur à 0 après l'initiative perd avant le passage normal", () => {
    let g = main();
    let vif: string, lent: string;
    [g, vif] = put(g, "p1", creature("Vif", 2, "First strike", ["First strike"]));
    [g, lent] = put(g, "p1", creature("Lent", 3, "Lifelink", ["Lifelink"]));
    g.players.p2!.life = 2;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: vif, defender: "p2" }, { cardId: lent, defender: "p2" }] });
    for (let i = 0; i < 20 && g.turn.step !== "main2"; i++) {
      g = keepTriggerOrder(g);
      g = g.stack.length > 0 ? act(g, g.priority!.playerId, { type: "passPriority" }) : g.turn.step === "declareBlockers" ? act(g, "p1", { type: "nextStep", to: "main2" } as GameAction) : act(g, "p1", { type: "nextStep" } as GameAction);
    }
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.players.p1!.life).toBe(life);
  });
});

describe("Shaile : « entered the battlefield under your control this turn »", () => {
  it("une créature arrivée chez un adversaire puis volée ne compte pas", () => {
    let g = main();
    let mienne: string, volee: string;
    [g, mienne] = put(g, "p1", creature("Mienne", 2));
    [g, volee] = put(g, "p2", creature("Volée", 2));
    g.cards[volee]!.controllerId = "p1";
    const filtre = parsePermanentFilter("creature that entered the battlefield under your control this turn")!;
    expect(matchesPermanent(g, g.cards[mienne]!, filtre, "p1")).toBe(true);
    expect(matchesPermanent(g, g.cards[volee]!, filtre, "p1")).toBe(false);
  });
});

describe("701.9 : « discarded this way » quelle que soit la zone d'arrivée", () => {
  it("la tournure lit la défausse et non le passage au cimetière", () => {
    expect(thisWayOf("card discarded this way")).toEqual({ from: "hand", discarded: true });
  });
});

describe("Draugr Necromancer : le mana neige paie aussi un symbole hybride", () => {
  it("{W/U} payé avec un mana rouge de source neige", () => {
    const pool = { ...emptyPool(), R: 1 };
    expect(payFromPool(pool, parseManaCost("{W/U}"), 0, 0, pool, true).ok).toBe(true);
    expect(payFromPool(pool, parseManaCost("{W/U}"), 0, 0, pool, false).ok).toBe(false);
  });
});
