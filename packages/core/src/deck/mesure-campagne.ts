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
    "Ahoy Mateys": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Aminatou, Veil Piercer (S3phir0th)": { taux: 12.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Ashling, the Limitless (Bahdin)": { taux: 40, parties: 40, date: "2026-12-11", moteur: 60 },
    "Ashling, the Limitless (S3phir0th)": { taux: 35, parties: 40, date: "2026-12-11", moteur: 60 },
    "Blame Game": { taux: 27.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Blast from the Past": { taux: 2.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Captain America, Team Leader (S3phir0th)": { taux: 32.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Child of Alara": { taux: 2.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Creative Energy": { taux: 20, parties: 40, date: "2026-12-11", moteur: 60 },
    "Delina (Bahdin)": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Elven Empire": { taux: 37.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Eshki Dragonclaw (S3phir0th)": { taux: 30, parties: 40, date: "2026-12-11", moteur: 60 },
    "From Cute to Brute": { taux: 25, parties: 40, date: "2026-12-11", moteur: 60 },
    "Fynn, the Fangbearer v1": { taux: 47.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Fynn, the Fangbearer v2": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Hail, Caesar": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Jodah, the Unifier (S3phir0th)": { taux: 45, parties: 40, date: "2026-12-11", moteur: 60 },
    "Kotori, Pilot Prodigy": { taux: 12.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Land's Wrath": { taux: 10, parties: 40, date: "2026-12-11", moteur: 60 },
    "Lathril, Blade of the Elves": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Masters of Evil": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Monsieur fantastique (S3phir0th)": { taux: 25, parties: 40, date: "2026-12-11", moteur: 60 },
    "Planeswalker Party": { taux: 27.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Quandrix Unlimited": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Sheoldred, the Apocalypse v1": { taux: 57.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Sheoldred, the Apocalypse v2": { taux: 22.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Timey-Wimey": { taux: 20, parties: 40, date: "2026-12-11", moteur: 60 },
    "Wakanda Forever": { taux: 30, parties: 40, date: "2026-12-11", moteur: 60 },
    "Zedruu the Greathearted v1": { taux: 17.5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Zedruu the Greathearted v2": { taux: 5, parties: 40, date: "2026-12-11", moteur: 60 },
    "Zimone, Mystery Unraveler (Bahdin)": { taux: 35, parties: 40, date: "2026-12-11", moteur: 60 },
  },
};

export function mesureVictoire(deckName: string): MesureDeck | null {
  return MESURE_CAMPAGNE.decks[deckName] ?? null;
}

export function tauxVictoireMesure(deckName: string): number | null {
  return mesureVictoire(deckName)?.taux ?? null;
}
