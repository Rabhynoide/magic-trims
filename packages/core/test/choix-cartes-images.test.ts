import { describe, expect, it } from "vitest";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, put, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./zimone-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string };
const zimone = (deck as OracleCard[]).find((d) => d.name === "Zimone, Mystery Unraveler")!;

function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

describe("Fenêtre de choix : les options qui désignent une carte la montrent en image", () => {
  it("Manifester la terreur : le joueur qui choisit voit les deux cartes, les autres rien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", fakeCard(zimone.name, { typeLine: zimone.typeLine, oracleText: zimone.oracleText ?? "", manaCost: zimone.manaCost ?? "", power: "3", toughness: "3" }));
    let top: string[];
    [g, top] = library(g, "p1", [creature("Loup", 3, 3), creature("Ours", 2, 2)]);
    let land: string;
    [g, land] = inHand(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] }));
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
    expect(g.replacementChoice?.what).toMatch(/Manifester la terreur/);

    const mine = viewFor(g, "p1").replacementChoice!;
    expect(mine.options.map((o) => o.card?.instanceId)).toEqual(top);
    const loup = mine.options[0]!.card!;
    expect(viewFor(g, "p1").cardData[loup.cardId]?.name).toBe("Loup");

    // L'adversaire ne voit ni les noms ni les cartes (choix secret).
    const theirs = viewFor(g, "p2").replacementChoice!;
    expect(theirs.options.every((o) => !o.card)).toBe(true);
    expect(viewFor(g, "p2").cardData[loup.cardId]).toBeUndefined();
  });
});
