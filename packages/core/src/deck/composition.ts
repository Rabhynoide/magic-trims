import { shuffleInPlace } from "../rng.js";
import type { CardData } from "../types.js";
import { cardTypeGroup } from "./support.js";

/** Couleurs de mana, dans l'ordre WUBRG. */
export const MANA_COLORS = ["W", "U", "B", "R", "G"] as const;
export type ManaColor = (typeof MANA_COLORS)[number];

type StatsCard = Pick<CardData, "name" | "manaCost" | "manaValue" | "typeLine" | "oracleText">;

export interface DeckComposition {
  /** Nombre de cartes (commandants compris). */
  total: number;
  lands: number;
  /** Cartes qui ne sont pas des terrains. */
  spells: number;
  /** Valeur de mana moyenne des cartes qui ne sont pas des terrains. */
  averageManaValue: number;
  /** Cartes hors terrains par valeur de mana : indices 0 à 7 (7 = « 7 et plus »). */
  curve: number[];
  /** Symboles de mana colorés des coûts (hybrides comptés pour chaque couleur). */
  pips: Record<ManaColor, number>;
  /** Cartes (terrains, pierres, créatures de mana) qui produisent chaque couleur. */
  sources: Record<ManaColor, number>;
  /** Nombre de cartes par catégorie (voir `cardTypeGroup`). */
  types: Record<string, number>;
}

function emptyColors(): Record<ManaColor, number> {
  return { W: 0, U: 0, B: 0, R: 0, G: 0 };
}

/** Couleurs qu'une carte peut produire d'après son texte (« Add {G} », « Add one mana of any color »). */
export function producedColors(card: Pick<CardData, "typeLine" | "oracleText">): ManaColor[] {
  const found = new Set<ManaColor>();
  for (const m of card.oracleText.matchAll(/\bAdd\b([^.\n]*)/g)) {
    const part = m[1] ?? "";
    if (/any (one )?color|any type|each color|of the chosen color|of any of/i.test(part)) {
      for (const c of MANA_COLORS) found.add(c);
    }
    for (const s of part.matchAll(/\{([WUBRG])\}/g)) found.add(s[1] as ManaColor);
  }
  // Un terrain de base : le texte de rappel est déjà lu ci-dessus ; les types servent aux terrains sans texte.
  const basics: Record<string, ManaColor> = { Plains: "W", Island: "U", Swamp: "B", Mountain: "R", Forest: "G" };
  if (/\bLand\b/.test(card.typeLine)) for (const [t, c] of Object.entries(basics)) if (card.typeLine.includes(t)) found.add(c);
  return MANA_COLORS.filter((c) => found.has(c));
}

/** Statistiques d'un deck : courbe de mana, symboles de couleur, sources de mana. */
export function deckComposition(entries: { card: StatsCard; quantity: number }[]): DeckComposition {
  const stats: DeckComposition = {
    total: 0,
    lands: 0,
    spells: 0,
    averageManaValue: 0,
    curve: Array.from({ length: 8 }, () => 0),
    pips: emptyColors(),
    sources: emptyColors(),
    types: {},
  };
  let mvSum = 0;
  for (const { card, quantity } of entries) {
    const group = cardTypeGroup(card.typeLine);
    stats.total += quantity;
    stats.types[group] = (stats.types[group] ?? 0) + quantity;
    for (const c of producedColors(card)) stats.sources[c] += quantity;
    if (group === "land") {
      stats.lands += quantity;
      continue;
    }
    stats.spells += quantity;
    mvSum += card.manaValue * quantity;
    const bucket = Math.min(7, Math.max(0, Math.floor(card.manaValue)));
    stats.curve[bucket]! += quantity;
    for (const s of card.manaCost.matchAll(/\{([^}]+)\}/g)) {
      const colors = new Set((s[1] ?? "").split("/").filter((p): p is ManaColor => (MANA_COLORS as readonly string[]).includes(p)));
      for (const c of colors) stats.pips[c] += quantity;
    }
  }
  stats.averageManaValue = stats.spells > 0 ? mvSum / stats.spells : 0;
  return stats;
}

/**
 * Main d'essai : mélange les 99 cartes (hors commandants), pioche 7 cartes ;
 * le mulligan (règle « Vancouver » de Commander : un mulligan gratuit puis
 * une carte de moins) repioche 7 cartes dans une bibliothèque remélangée.
 * Le joueur remet ensuite à la fin autant de cartes que de mulligans pris
 * (au-delà du premier, gratuit) : l'appelant garde simplement les premières.
 */
export function drawOpeningHand<T>(library: T[], seed: number): { hand: T[]; seed: number } {
  const pile = [...library];
  const next = shuffleInPlace(pile, seed);
  return { hand: pile.slice(0, 7), seed: next };
}

/** Nombre de cartes gardées après `mulligans` mulligans (le premier est gratuit en Commander). */
export function keptHandSize(mulligans: number): number {
  return Math.max(0, 7 - Math.max(0, mulligans - 1));
}
