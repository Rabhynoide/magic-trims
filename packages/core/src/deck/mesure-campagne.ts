/**
 * Taux de victoire mesuré en campagne de bots contre bots (4 joueurs, donc
 * 25 % = à égalité), par nom de deck. INDICATIF : le bot joue certains decks
 * mieux que d'autres. À mettre à jour à la main depuis `decks.csv` (colonne
 * « taux de victoire % ») après une campagne.
 */
export const MESURE_CAMPAGNE = {
  /** Campagne du 2026-12-08 (moteur 4, 40 parties par deck). */
  date: "2026-12-08",
  moteur: 4,
  parties: 40,
  tauxVictoire: {
    "Blame Game": 45,
    "Blast from the Past": 12.5,
    "Creative Energy": 42.5,
    "Elven Empire": 50,
    "From Cute to Brute": 25,
    "Land's Wrath": 7.5,
    "Masters of Evil": 30,
    "Planeswalker Party": 12.5,
    "Quandrix Unlimited": 0,
    "Timey-Wimey": 20,
    "Wakanda Forever": 47.5,
  } as Record<string, number>,
};

export function tauxVictoireMesure(deckName: string): number | null {
  return MESURE_CAMPAGNE.tauxVictoire[deckName] ?? null;
}
