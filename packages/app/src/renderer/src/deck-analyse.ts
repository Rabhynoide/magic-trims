import { cartesAbsentes, deckBracket, deckLegalityByMode, deckSupport, GAME_MODES, type GameModeType, type ResolvedDeck } from "@magic-trims/core";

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

/** Le deck peut être joué : un commandant, des cartes toutes gérées et, en Campagne (`possedees`), toutes possédées. */
export const deckJouable = (deck: ResolvedDeck, possedees?: Set<string> | null): boolean =>
  deck.commanders.length > 0 && deckComplet(deck) && (!possedees || cartesAbsentes(deck, possedees).length === 0);

/** Deck du joueur, le même à l'accueil et au salon : celui qu'il a choisi, sinon le premier jouable. */
export function deckDuJoueur<D extends { id: string; deck: ResolvedDeck }>(decks: D[], choisi: string | null, possedees?: Set<string> | null): D | undefined {
  return decks.find((d) => d.id === choisi) ?? decks.find((d) => deckJouable(d.deck, possedees)) ?? decks[0];
}
