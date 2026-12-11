/**
 * Taux de victoire mesuré en campagne de bots contre bots (4 joueurs, donc
 * 25 % = à égalité), par nom de deck. INDICATIF : le bot joue certains decks
 * mieux que d'autres.
 *
 * FICHIER GÉNÉRÉ par `scripts/bots/taux-victoire.mts` (appelé à la fin de
 * chaque campagne complète) : ne pas l'éditer à la main. Chaque deck garde la
 * mesure de la dernière campagne qui l'a joué.
 */
export interface MesureDeck {
  /** Taux de victoire en %. */
  taux: number;
  parties: number;
  /** Date de la campagne (AAAA-MM-JJ). */
  date: string;
  /** Version du moteur de la campagne. */
  moteur: number;
}

export const MESURE_CAMPAGNE: { decks: Record<string, MesureDeck> } = {
  decks: {
    "Blame Game": { taux: 40, parties: 40, date: "2026-12-11", moteur: 41 },
    "Blast from the Past": { taux: 15, parties: 40, date: "2026-12-11", moteur: 41 },
    "Child of Alara": { taux: 0, parties: 40, date: "2026-12-11", moteur: 41 },
    "Creative Energy": { taux: 25, parties: 40, date: "2026-12-11", moteur: 41 },
    "Delina (Bahdin)": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Elven Empire": { taux: 47.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "From Cute to Brute": { taux: 27.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Fynn, the Fangbearer v1": { taux: 52.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Fynn, the Fangbearer v2": { taux: 27.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Hail, Caesar": { taux: 20, parties: 40, date: "2026-12-11", moteur: 41 },
    "Kotori, Pilot Prodigy": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Land's Wrath": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Lathril, Blade of the Elves": { taux: 10, parties: 40, date: "2026-12-11", moteur: 41 },
    "Masters of Evil": { taux: 37.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Planeswalker Party": { taux: 25, parties: 40, date: "2026-12-11", moteur: 41 },
    "Quandrix Unlimited": { taux: 7.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Sheoldred, the Apocalypse v1": { taux: 62.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Sheoldred, the Apocalypse v2": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Timey-Wimey": { taux: 15, parties: 40, date: "2026-12-11", moteur: 41 },
    "Wakanda Forever": { taux: 20, parties: 40, date: "2026-12-11", moteur: 41 },
    "Zedruu the Greathearted v1": { taux: 15, parties: 40, date: "2026-12-11", moteur: 41 },
    "Zedruu the Greathearted v2": { taux: 5, parties: 40, date: "2026-12-11", moteur: 41 },
    "Zimone, Mystery Unraveler (Bahdin)": { taux: 42.5, parties: 40, date: "2026-12-11", moteur: 41 },
  },
};

export function mesureVictoire(deckName: string): MesureDeck | null {
  return MESURE_CAMPAGNE.decks[deckName] ?? null;
}

export function tauxVictoireMesure(deckName: string): number | null {
  return mesureVictoire(deckName)?.taux ?? null;
}
