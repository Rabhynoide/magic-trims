/**
 * Table « deck aléatoire pour tous » : l'hôte choisit la réserve (préconstruits, ou préconstruits et decks de la
 * communauté) et la tranche Commander AVANT le tirage ; chaque joueur, bots compris, reçoit un deck tiré au sort
 * parmi les decks de cette tranche gérés à 100 % par le moteur.
 */

/** Réserve du tirage. */
export type RandomDeckPool = "precons" | "preconsCommunity";

export interface RandomDecksConfig {
  pool: RandomDeckPool;
  /** Tranche estimée (`deckBracket`) de tous les decks tirés : 2 à 4 (l'estimation ne donne jamais 1 ni 5). */
  bracket: number;
}

export const RANDOM_DECK_POOLS: Record<RandomDeckPool, string> = {
  precons: "Préconstruit aléatoire pour tous",
  preconsCommunity: "Préconstruit ou deck de la communauté, aléatoire pour tous",
};

/** Tranches proposées pour le tirage (celles que l'estimation peut donner). */
export const RANDOM_DECK_BRACKETS = [2, 3, 4] as const;

export function isValidRandomDecks(value: unknown): value is RandomDecksConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as RandomDecksConfig;
  return (v.pool === "precons" || v.pool === "preconsCommunity") && (RANDOM_DECK_BRACKETS as readonly number[]).includes(v.bracket);
}

/**
 * Tire `count` decks dans `candidates` : tous différents tant que la réserve suffit, puis la réserve est reprise
 * (tirage sans remise, répété). `random` : nombre dans [0, 1[ (Math.random par défaut).
 */
export function drawRandomDecks<T>(candidates: readonly T[], count: number, random: () => number = Math.random): T[] {
  if (candidates.length === 0 || count <= 0) return [];
  const out: T[] = [];
  let bag: T[] = [];
  while (out.length < count) {
    if (bag.length === 0) bag = [...candidates];
    const i = Math.floor(random() * bag.length);
    out.push(bag.splice(Math.min(i, bag.length - 1), 1)[0]!);
  }
  return out;
}
