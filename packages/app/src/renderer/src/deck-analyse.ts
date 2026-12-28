import { deckBracket, deckLegalityByMode, deckSupport, GAME_MODES, type GameModeType, type ResolvedDeck } from "@magic-trims/core";

/**
 * Analyses d'un deck (prise en charge, tranche, légalité) gardées tant que le deck ne change pas : elles relisent
 * une centaine de textes de cartes, et les listes de decks se redessinent à chaque lettre tapée dans la recherche.
 */
function parDeck<T>(calcul: (deck: ResolvedDeck) => T): (deck: ResolvedDeck) => T {
  const connus = new WeakMap<ResolvedDeck, { valeur: T }>();
  return (deck) => {
    let connu = connus.get(deck);
    if (!connu) connus.set(deck, (connu = { valeur: calcul(deck) }));
    return connu.valeur;
  };
}

const MODES = Object.keys(GAME_MODES) as GameModeType[];

export const supportDuDeck = parDeck(deckSupport);
export const trancheDuDeck = parDeck(deckBracket);
export const legaliteDuDeck = parDeck((deck) => deckLegalityByMode(deck, MODES));

/** Même réponse que `deckFullySupported` du moteur : chaque carte est entièrement gérée. */
export function deckComplet(deck: ResolvedDeck): boolean {
  const s = supportDuDeck(deck);
  return s.total > 0 && s.full === s.total;
}
