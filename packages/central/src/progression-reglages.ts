/**
 * Réglages du mode Campagne côté serveur : TOUS les prix et gains sont ici (valeurs de départ, à ajuster en jouant).
 * Les réglages du tirage des boosters sont dans `core/src/progression/reglages.ts`.
 */

/** Raretés payantes (un terrain de base est gratuit et ne compte jamais comme doublon). */
export type RaretePayante = "c" | "u" | "r" | "m";

/** Les raretés « spéciales » (bonus, etc.) se paient comme des rares. */
export const RARETE_SPECIALE_COMME: RaretePayante = "r";

/** Rareté d'une carte qu'aucune édition à boosters ne connaît (préconstruits anciens) : prix et doublon de cette rareté. */
export const RARETE_SANS_EDITION: RaretePayante = "r";

/** Pièces du joueur à son entrée dans la Campagne. */
export const PIECES_DE_DEPART = 0;

/** Préconstruits proposés au départ : les 6 decks les plus proches du niveau médian au classement de force (26/12, bot simple, 1 000 parties, 6 points au plus de la médiane), couleurs variées. À revoir quand le bot progressera. */
export const PRECONS_DE_DEPART: string[] = [
  "sld/from-cute-to-brute",
  "mic/undead-unleashed",
  "who/timey-wimey",
  "nec/buckle-up",
  "pip/hail-caesar",
  "40k/tyranid-swarm-collectors-edition",
];

export const PRIX = {
  boosterAuHasard: 100,
  boosterChoisi: 150,
  preconstruit: 1000,
  carte: { c: 50, u: 100, r: 500, m: 1000 } as Record<RaretePayante, number>,
};

/** Pièces rendues pour un doublon, selon la rareté de l'exemplaire. */
export const DOUBLON: Record<RaretePayante, number> = { c: 2, u: 5, r: 20, m: 40 };

/** Gains d'une partie. */
export const GAINS = {
  /** Partie avec au moins deux joueurs humains (les bots éventuels ne changent pas le tarif). */
  entreJoueurs: {
    /** Victoire : 300 de base (écart de moins de 100), 400 de 100 à 200, 500 au-delà de 200 points Elo de plus chez les adversaires (moyenne). */
    victoire: 300,
    victoireEcartElo: [
      { ecartMin: 200, strict: true, pieces: 500 },
      { ecartMin: 100, strict: false, pieces: 400 },
    ],
    defaite: 100,
  },
  /** Partie d'un seul joueur humain contre des bots, selon le niveau du bot. */
  contreBot: {
    victoire: { facile: 100, moyen: 150, difficile: 200, expert: 250 },
    defaite: 50,
  },
  /** Abandon : rien (celui qui reste est payé normalement). */
  abandon: 0,
} as const;

/**
 * Elo de la Campagne (docs/progression-elo.md). Calculé sur les parties Campagne seulement.
 * Les Elo des niveaux de bot sont FIXES. Mesurés le 26/12 (150 parties à 4 niveaux, moteur 255, `scripts/bots/classement.mts niveaux`) :
 * facile 1000, moyen 1400, difficile 1490, expert 1490 sur l'échelle de la mesure. Calage : le niveau Moyen (celui par défaut) vaut 1000, l'Elo de départ d'un joueur ;
 * on garde les écarts mesurés (facile −400, difficile +90). Expert et difficile ne se départagent pas à cette précision : expert = difficile + 25 pour garder l'ordre.
 */
export const ELO = {
  depart: 1000,
  /** Plancher : un Elo ne descend jamais plus bas. */
  plancher: 100,
  /** Jusqu'à ce nombre de parties jouées, l'Elo est « provisoire » et bouge plus vite. */
  partiesProvisoires: 10,
  kProvisoire: 40,
  k: 20,
  niveauxBot: { facile: 600, moyen: 1000, difficile: 1090, expert: 1115 } as Record<"facile" | "moyen" | "difficile" | "expert", number>,
};
