import { describe, expect, it } from "vitest";
import { keywordBadges, viewFor, type CardData, type GameState } from "../src/index.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { applyAction } from "./preparation.js";

/** Met une créature de texte donné sur le champ de bataille de p1. */
function creature(extra: Partial<CardData>): { g: GameState; id: string } {
  const g = newTestGame(2);
  const id = g.players["p1"]!.zones.hand[0]!;
  const card = fakeCard("Créature", { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  const r = applyAction(g, { actorId: "p1", action: { type: "moveCard", cardId: id, to: "battlefield", force: true } });
  if (!r.ok) throw new Error(r.error);
  return { g: r.state, id };
}

const badges = (extra: Partial<CardData>) => {
  const { g, id } = creature(extra);
  return keywordBadges(g, g.cards[id]!);
};

describe("icônes de capacités", () => {
  it("liste les mots-clés du combat d'abord, sans doubler l'initiative", () => {
    expect(badges({ oracleText: "Haste\nFirst strike, double strike\nFlying, deathtouch" }).map((b) => b.id)).toEqual(["flying", "double strike", "deathtouch", "haste"]);
  });

  it("donne les qualités de la protection", () => {
    expect(badges({ oracleText: "Flying, protection from black and from red" })).toEqual([{ id: "flying" }, { id: "protection", from: ["black", "red"] }]);
  });

  it("« hexproof from black » n'est pas la défense talismanique entière, même listée « Hexproof » par Scryfall", () => {
    const knight = { oracleText: "First strike\nHexproof from black (This creature can't be the target of black spells.)", keywords: ["Hexproof from", "Hexproof", "First strike"] };
    expect(badges(knight)).toEqual([{ id: "first strike" }, { id: "hexproof", from: ["black"] }]);
  });

  it("ne cite pas un mot-clé qu'une phrase nomme sans le donner", () => {
    expect(badges({ oracleText: "Creatures with flying can't block this creature." })).toEqual([]);
  });

  it("face cachée : rien de la carte n'est montré, ni à l'adversaire ni à son contrôleur", () => {
    const { g, id } = creature({ oracleText: "Flying, lifelink" });
    g.cards[id] = { ...g.cards[id]!, faceDown: true };
    for (const viewer of ["p1", "p2"]) {
      const card = viewFor(g, viewer).players["p1"]!.zones.battlefield.find((c) => c.instanceId === id)!;
      expect(card.keywords).toBeUndefined();
    }
  });
});
