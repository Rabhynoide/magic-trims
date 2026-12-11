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
    "Blame Game": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Blast from the Past": { taux: 20, parties: 40, date: "2026-12-11", moteur: 42 },
    "Child of Alara": { taux: 0, parties: 40, date: "2026-12-11", moteur: 42 },
    "Creative Energy": { taux: 27.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Delina (Bahdin)": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Elven Empire": { taux: 45, parties: 40, date: "2026-12-11", moteur: 42 },
    "From Cute to Brute": { taux: 15, parties: 40, date: "2026-12-11", moteur: 42 },
    "Fynn, the Fangbearer v1": { taux: 35, parties: 40, date: "2026-12-11", moteur: 42 },
    "Fynn, the Fangbearer v2": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Hail, Caesar": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Kotori, Pilot Prodigy": { taux: 2.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Land's Wrath": { taux: 12.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Lathril, Blade of the Elves": { taux: 12.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Masters of Evil": { taux: 20, parties: 40, date: "2026-12-11", moteur: 42 },
    "Planeswalker Party": { taux: 35, parties: 40, date: "2026-12-11", moteur: 42 },
    "Quandrix Unlimited": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Sheoldred, the Apocalypse v1": { taux: 57.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Sheoldred, the Apocalypse v2": { taux: 37.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Timey-Wimey": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Wakanda Forever": { taux: 5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Zedruu the Greathearted v1": { taux: 20, parties: 40, date: "2026-12-11", moteur: 42 },
    "Zedruu the Greathearted v2": { taux: 2.5, parties: 40, date: "2026-12-11", moteur: 42 },
    "Zimone, Mystery Unraveler (Bahdin)": { taux: 40, parties: 40, date: "2026-12-11", moteur: 42 },
  },
};

export function mesureVictoire(deckName: string): MesureDeck | null {
  return MESURE_CAMPAGNE.decks[deckName] ?? null;
}

export function tauxVictoireMesure(deckName: string): number | null {
  return mesureVictoire(deckName)?.taux ?? null;
}
