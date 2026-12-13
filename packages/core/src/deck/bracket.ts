import { GAME_CHANGERS, MASS_LAND_DENIAL } from "./game-changers.js";
import type { ResolvedDeck } from "./resolve.js";

/**
 * Estimation de la tranche officielle de Commander (Brackets, 1 à 5) d'un deck.
 *
 * Calculable : nombre de « Game Changers », destruction massive de terrains,
 * tours supplémentaires en chaîne. NON calculable ici : les combos à deux
 * cartes (pas de liste fiable hors ligne), l'intention de la table (tranche 1
 * « Exhibition ») et la tranche 5 (cEDH, d'après le métagame). La tranche
 * rendue est donc un MINIMUM : un deck à combos peut être plus fort.
 */
export interface DeckBracket {
  /** 2 à 4 (1 et 5 relèvent de l'intention, pas du texte des cartes). */
  bracket: 2 | 3 | 4;
  gameChangers: string[];
  massLandDenial: string[];
  /** Nombre de cartes qui donnent un tour supplémentaire. */
  extraTurns: number;
  /** Raisons lisibles, en français. */
  reasons: string[];
}

const GC = new Set(GAME_CHANGERS);
const MLD = new Set(MASS_LAND_DENIAL);
const MLD_TEXT = /\b(destroy|exile) all lands\b|\breturn all lands\b|destroy all artifacts, creatures, and lands/i;
const EXTRA_TURN = /\btakes? (an|\w+) extra turns?\b/i;

/** Seuil de tours supplémentaires au-delà duquel on suppose une chaîne. */
const EXTRA_TURN_CHAIN = 3;

export function deckBracket(deck: ResolvedDeck): DeckBracket {
  return entriesBracket([...deck.commanders, ...deck.cards.map((e) => e.card)]);
}

/** Même calcul pour une liste de cartes (nom et texte Oracle suffisent). */
export function entriesBracket(cards: { name: string; oracleText?: string }[]): DeckBracket {
  const gameChangers: string[] = [];
  const massLandDenial: string[] = [];
  let extraTurns = 0;
  const seen = new Set<string>();
  for (const card of cards) {
    if (seen.has(card.name)) continue;
    seen.add(card.name);
    if (GC.has(card.name)) gameChangers.push(card.name);
    if (MLD.has(card.name) || MLD_TEXT.test(card.oracleText ?? "")) massLandDenial.push(card.name);
    if (EXTRA_TURN.test(card.oracleText ?? "")) extraTurns++;
  }
  const reasons: string[] = [];
  let bracket: 2 | 3 | 4 = 2;
  if (gameChangers.length > 0) {
    bracket = gameChangers.length <= 3 ? 3 : 4;
    reasons.push(`${gameChangers.length} Game Changer${gameChangers.length > 1 ? "s" : ""} : ${gameChangers.join(", ")}`);
  }
  if (massLandDenial.length > 0) {
    bracket = 4;
    reasons.push(`Destruction massive de terrains : ${massLandDenial.join(", ")}`);
  }
  if (extraTurns >= EXTRA_TURN_CHAIN) {
    bracket = 4;
    reasons.push(`${extraTurns} cartes de tour supplémentaire (chaîne probable)`);
  }
  return { bracket, gameChangers, massLandDenial, extraTurns, reasons };
}

/** Texte d'infobulle : tranche, raisons et limites du calcul. */
export function bracketTitle(b: DeckBracket, measuredWinRate?: number | null): string {
  const lines = [`Tranche Commander estimée : ${b.bracket === 2 ? "2 (ou 1)" : b.bracket}`];
  lines.push(...(b.reasons.length > 0 ? b.reasons : ["Aucun Game Changer, ni destruction de terrains."]));
  lines.push("Combos à deux cartes non détectés : la tranche réelle peut être plus haute.");
  if (measuredWinRate != null) {
    lines.push(`Taux de victoire mesuré en bots (4 joueurs, 25 % = à égalité) : ${measuredWinRate} % (indicatif).`);
  }
  return lines.join("\n");
}

/** Limite de tranche d'une table : entier de 1 à 5 (absente : aucune limite). */
export function isValidMaxBracket(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * Message de refus si la tranche estimée d'un deck dépasse la limite de la table, sinon `null`.
 * Le calcul est un minimum (combos à deux cartes non détectés) : un deck peut être plus fort que son estimation.
 */
export function bracketLimitProblem(bracket: number, maxBracket: number | undefined): string | null {
  if (maxBracket === undefined || bracket <= maxBracket) return null;
  return `Ce deck est estimé à la tranche ${bracket}, mais la table est limitée à la tranche ${maxBracket} au maximum.`;
}
