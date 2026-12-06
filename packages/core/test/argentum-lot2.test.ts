import { describe, expect, it } from "vitest";
import { cantBlock, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}
const land = fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] });

describe("Lot 2 (argentum) : conniver, découvrir, suspecter", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Raffine's Silencer", "Chimil, the Inner Sun", "Caught Red-Handed", "Convenient Target", "Atlantean Skirmisher"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("conniver : pioche, défausse choisie ; un non-terrain donne un marqueur", () => {
    let g = toMain(newTestGame(2));
    [g] = library(g, "p1", [creature("Pioché", 1, 1)]);
    let silencer: string;
    [g, silencer] = put(g, "p1", real("Raffine's Silencer"));
    g = resolveAll(g);
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice!.min).toBe(1);
    const hand = g.players.p1!.zones.hand;
    const drawn = hand.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Pioché")!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [drawn] }));
    expect(g.cards[drawn]!.zone).toBe("graveyard");
    expect(g.cards[silencer]!.counters["+1/+1"]).toBe(1);
  });

  it("conniver en défaussant un terrain : pas de marqueur", () => {
    let g = toMain(newTestGame(2));
    [g] = library(g, "p1", [land]);
    let silencer: string;
    [g, silencer] = put(g, "p1", real("Raffine's Silencer"));
    g = resolveAll(g);
    const top = g.cards[pending(g)!]!;
    const drawn = g.players.p1!.zones.hand.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Forêt")!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [drawn] }));
    expect(g.cards[silencer]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("découvrir : la carte non lancée va en main, les autres dessous", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [land, creature("Trop cher", 6, 6, { manaValue: 6 }), creature("Ours", 2, 2, { manaValue: 2 })]);
    let chimil: string;
    [g, chimil] = put(g, "p1", real("Chimil, the Inner Sun"));
    void chimil;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.pendingCast?.cardId).toBe(ids[2]);
    g = act(g, "p1", { type: "declineCast", cardId: ids[2]! });
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Ours")).toBe(true);
    const bottom = g.players.p1!.zones.library.slice(-2).map((id) => g.cardData[g.cards[id]!.cardId]?.name).sort();
    expect(bottom).toEqual(["Forêt", "Trop cher"]);
  });

  it("suspecter : Convenient Target donne la menace et empêche de bloquer", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    let aura: string;
    [g, aura] = inHand(g, "p1", real("Convenient Target"));
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.suspected).toBe(true);
    expect(hasKeyword(g, g.cards[bear]!, "Menace")).toBe(true);
    expect(cantBlock(g, g.cards[bear]!)).toBe(true);
    g = act(g, "p2", { type: "moveCard", cardId: bear, to: "hand", force: true });
    expect(g.cards[bear]!.suspected).toBeUndefined();
  });

  it("manifester la terreur : une carte face cachée, l'autre au cimetière", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("A", 1, 1), creature("B", 3, 3)]);
    let rat: string;
    [g, rat] = put(g, "p1", real("Innocuous Rat"));
    g = act(g, "p1", { type: "moveCard", cardId: rat, to: "graveyard", force: true });
    g = resolveAll(g);
    // Question posée au moment de l'effet (701.62a) : « 1 » = la deuxième carte (B).
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["0", "1"]);
    expect(ids).toHaveLength(2);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "1" }));
    const faceDown = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.faceDown);
    expect(faceDown).toHaveLength(1);
    expect(g.cardData[faceDown[0]!.cardId]?.name).toBe("B");
    expect(g.players.p1!.zones.graveyard.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "A")).toBe(true);
  });
});
