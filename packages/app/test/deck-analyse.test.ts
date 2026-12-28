import { describe, expect, it } from "vitest";
import { deckFullySupported } from "@magic-trims/core";
import { fakeDeck } from "../../core/test/helpers.js";
import { deckComplet, legaliteDuDeck, supportDuDeck, trancheDuDeck } from "../src/renderer/src/deck-analyse";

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
});
