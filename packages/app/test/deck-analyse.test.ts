import { describe, expect, it } from "vitest";
import { deckFullySupported } from "@magic-trims/core";
import { fakeDeck } from "../../core/test/helpers.js";
import { deckComplet, deckDuJoueur, legaliteDuDeck, supportDuDeck, trancheDuDeck } from "../src/renderer/src/deck-analyse";

describe("analyses de deck gardées en mémoire", () => {
  it("ne relit pas un deck inchangé, et répond comme le moteur", () => {
    const deck = fakeDeck("Un");
    expect(supportDuDeck(deck)).toBe(supportDuDeck(deck));
    expect(trancheDuDeck(deck)).toBe(trancheDuDeck(deck));
    expect(legaliteDuDeck(deck)).toBe(legaliteDuDeck(deck));
    expect(deckComplet(deck)).toBe(deckFullySupported(deck));
    // Un deck modifié est un nouvel objet : il est relu.
    expect(supportDuDeck({ ...deck, cards: deck.cards.slice(1) }).total).toBeLessThan(supportDuDeck(deck).total);
    expect(deckComplet({ ...deck, commanders: [], cards: [] })).toBe(false);
  });

  it("deck du joueur : celui qu'il a choisi, sinon le premier jouable (Campagne : cartes toutes possédées)", () => {
    const deck = fakeDeck("Un");
    const sansCommandant = { id: "a", deck: { ...deck, commanders: [] } };
    const decks = [sansCommandant, { id: "b", deck }, { id: "c", deck: fakeDeck("Deux") }];
    expect(deckDuJoueur(decks, "c")?.id).toBe("c");
    expect(deckDuJoueur(decks, null)?.id).toBe("b");
    expect(deckDuJoueur(decks, "supprimé")?.id).toBe("b");
    expect(deckDuJoueur([sansCommandant], null)?.id).toBe("a");
    expect(deckDuJoueur([], null)).toBeUndefined();
    const deux = new Set([...decks[2]!.deck.commanders, ...decks[2]!.deck.cards.map((c) => c.card)].map((c) => c.name.toLowerCase()));
    expect(deckDuJoueur(decks, null, deux)?.id).toBe("c");
  });
});
