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
    "Ahoy Mateys": { taux: 42.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Aminatou, Veil Piercer (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Ashling, the Limitless (Bahdin)": { taux: 20, parties: 40, date: "2026-12-20", moteur: 165 },
    "Ashling, the Limitless (S3phir0th)": { taux: 40, parties: 40, date: "2026-12-20", moteur: 165 },
    "Atraxa Plainswalker": { taux: 17.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Atraxa, Praetors' Voice (S3phir0th)": { taux: 45, parties: 40, date: "2026-12-20", moteur: 165 },
    "Baldin, Century Herdmaster (Bahdin)": { taux: 35, parties: 40, date: "2026-12-20", moteur: 165 },
    "Blame Game": { taux: 40, parties: 40, date: "2026-12-20", moteur: 165 },
    "Blast from the Past": { taux: 12.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Blech, Loafing Pest (Bahdin)": { taux: 30, parties: 40, date: "2026-12-20", moteur: 165 },
    "Captain America, Team Leader (S3phir0th)": { taux: 20, parties: 40, date: "2026-12-20", moteur: 165 },
    "Child of Alara": { taux: 2.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Commodore Guff": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Creative Energy": { taux: 7.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Delina": { taux: 30, parties: 40, date: "2026-12-12", moteur: 86 },
    "Delina (Bahdin)": { taux: 25, parties: 40, date: "2026-12-20", moteur: 165 },
    "Elas il-Kor, Sadistic Pilgrim (S3phir0th)": { taux: 40, parties: 40, date: "2026-12-20", moteur: 165 },
    "Elven Empire": { taux: 30, parties: 40, date: "2026-12-20", moteur: 165 },
    "Eshki Dragonclaw (S3phir0th)": { taux: 25, parties: 40, date: "2026-12-20", moteur: 165 },
    "From Cute to Brute": { taux: 15, parties: 40, date: "2026-12-20", moteur: 165 },
    "Fynn, the Fangbearer v1": { taux: 52.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Fynn, the Fangbearer v2": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Grand Larceny": { taux: 7.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Hail, Caesar": { taux: 17.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Jodah, the Unifier (S3phir0th)": { taux: 35, parties: 40, date: "2026-12-20", moteur: 165 },
    "Jorn, God of Winter // Kaldring, the Rimestaff (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Kaalia of the Vast (S3phir0th)": { taux: 42.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Kotori, Pilot Prodigy": { taux: 32.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Land's Wrath": { taux: 15, parties: 40, date: "2026-12-20", moteur: 165 },
    "Lathril, Blade of the Elves": { taux: 17.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Masters of Evil": { taux: 25, parties: 40, date: "2026-12-20", moteur: 165 },
    "Monsieur fantastique (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Mutant Menace": { taux: 23.3, parties: 30, date: "2026-12-17", moteur: 106 },
    "Nekusar, the Mindrazer (S3phir0th)": { taux: 60, parties: 40, date: "2026-12-20", moteur: 165 },
    "Pantlaza, Sun-Favored (S3phir0th)": { taux: 35, parties: 40, date: "2026-12-20", moteur: 165 },
    "Planeswalker Party": { taux: 32.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Quandrix Unlimited": { taux: 15, parties: 40, date: "2026-12-20", moteur: 165 },
    "Rakdos, the Showstopper (Bahdin)": { taux: 32.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Rin and Seri, Inseparable (Bahdin)": { taux: 17.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Rograkh, Son of Rohgahh & Ardenn, Intrepid Archaeologist (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Sefris of the Hidden Ways (S3phir0th)": { taux: 15, parties: 40, date: "2026-12-20", moteur: 165 },
    "Sheoldred, the Apocalypse v1": { taux: 60, parties: 40, date: "2026-12-20", moteur: 165 },
    "Sheoldred, the Apocalypse v2": { taux: 37.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "The Prismatic Bridge": { taux: 7.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Thrun, Breaker of Silence (S3phir0th)": { taux: 5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Tidus, Yuna's Guardian (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Timey-Wimey": { taux: 25, parties: 40, date: "2026-12-20", moteur: 165 },
    "Toph, the First Metalbender (S3phir0th)": { taux: 12.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Tyranid Swarm": { taux: 30, parties: 40, date: "2026-12-20", moteur: 165 },
    "Ulalek, Fused Atrocity (S3phir0th)": { taux: 30, parties: 40, date: "2026-12-20", moteur: 165 },
    "Undead Unleashed": { taux: 17.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Urza, Lord High Artificer (S3phir0th)": { taux: 22.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Wakanda Forever": { taux: 27.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Wilhelt, the Rotcleaver (S3phir0th)": { taux: 27.5, parties: 40, date: "2026-12-20", moteur: 165 },
    "Zedruu the Greathearted v1": { taux: 15, parties: 40, date: "2026-12-20", moteur: 165 },
    "Zedruu the Greathearted v2": { taux: 0, parties: 40, date: "2026-12-20", moteur: 165 },
    "Zimone, Mystery Unraveler (Bahdin)": { taux: 35, parties: 40, date: "2026-12-20", moteur: 165 },
  },
};

export function mesureVictoire(deckName: string): MesureDeck | null {
  return MESURE_CAMPAGNE.decks[deckName] ?? null;
}

export function tauxVictoireMesure(deckName: string): number | null {
  return mesureVictoire(deckName)?.taux ?? null;
}
