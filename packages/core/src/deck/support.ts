import { cardSupport, type CardSupport, type SupportCardData } from "../effects.js";
import type { ResolvedDeck } from "./resolve.js";

/**
 * Ce que le moteur gère d'un deck entier, carte par carte (exemplaires
 * compris, commandants inclus), d'après la même analyse du texte Oracle que
 * les pastilles « non géré » de la table.
 */
export interface DeckSupport {
  /** Nombre total de cartes (exemplaires compris). */
  total: number;
  /** Cartes entièrement gérées par le moteur. */
  full: number;
  /** Cartes dont une partie seulement est gérée. */
  partial: number;
  /** Cartes que le moteur ne gère pas du tout (à jouer à la main). */
  manual: number;
  /** Noms des cartes gérées en partie (une fois chacune). */
  partialNames: string[];
  /** Noms des cartes à jouer à la main (une fois chacune). */
  manualNames: string[];
}

export function deckSupport(deck: ResolvedDeck): DeckSupport {
  return cardsSupport([...deck.commanders.map((card) => ({ card, quantity: 1 })), ...deck.cards]);
}

/**
 * Même calcul pour une simple liste de cartes (nom, type et texte Oracle
 * suffisent). `levels` garde le niveau de chaque carte d'un appel à l'autre,
 * pour ne pas relire le texte d'une carte présente dans plusieurs decks.
 */
export function cardsSupport(
  entries: { card: SupportCardData; quantity: number }[],
  levels: Map<string, CardSupport["level"]> = new Map(),
): DeckSupport {
  const result: DeckSupport = { total: 0, full: 0, partial: 0, manual: 0, partialNames: [], manualNames: [] };
  const seen = new Set<string>();
  for (const { card, quantity } of entries) {
    let level = levels.get(card.name);
    if (!level) {
      level = cardSupport(card).level;
      levels.set(card.name, level);
    }
    if (!seen.has(card.name)) {
      seen.add(card.name);
      if (level === "partial") result.partialNames.push(card.name);
      if (level === "manual") result.manualNames.push(card.name);
    }
    result.total += quantity;
    result[level] += quantity;
  }
  return result;
}

/** Part des cartes entièrement gérées, en pour cent arrondi (null pour un deck vide). */
export function deckSupportPercent(s: DeckSupport): number | null {
  return s.total === 0 ? null : Math.floor((s.full / s.total) * 100);
}

/**
 * Vrai quand chaque carte de chaque deck de la table est entièrement gérée :
 * le jeu manuel est alors superflu (calculé par l'hôte au lancement, pour
 * que tous les clients soient d'accord).
 */
export function allDecksFullySupported(decks: ResolvedDeck[]): boolean {
  const levels = new Map<string, CardSupport["level"]>();
  return (
    decks.length > 0 &&
    decks.every((deck) => {
      const s = cardsSupport([...deck.commanders.map((card) => ({ card, quantity: 1 })), ...deck.cards], levels);
      return s.total > 0 && s.full === s.total;
    })
  );
}

/** Vrai quand chaque carte du deck est entièrement gérée (seuls ces decks peuvent être joués). */
export function deckFullySupported(deck: ResolvedDeck): boolean {
  return allDecksFullySupported([deck]);
}

/** Catégories d'affichage d'une liste de deck, dans l'ordre d'affichage. */
export const CARD_TYPE_GROUPS = [
  { id: "creature", label: "Créatures" },
  { id: "planeswalker", label: "Planeswalkers" },
  { id: "battle", label: "Batailles" },
  { id: "instant", label: "Éphémères" },
  { id: "sorcery", label: "Rituels" },
  { id: "artifact", label: "Artefacts" },
  { id: "enchantment", label: "Enchantements" },
  { id: "land", label: "Terrains" },
  { id: "other", label: "Autres" },
] as const;

export type CardTypeGroup = (typeof CARD_TYPE_GROUPS)[number]["id"];

/**
 * Catégorie d'une carte dans la liste d'un deck, d'après sa ligne de types
 * (face avant pour une carte à deux faces). Une carte à plusieurs types va dans
 * la première catégorie de la liste (créature avant artefact, etc., mais
 * terrain avant artefact : « Artifact Land » est un terrain).
 */
export function cardTypeGroup(typeLine: string): CardTypeGroup {
  const front = (typeLine.split("//")[0] ?? "").toLowerCase();
  if (front.includes("creature")) return "creature";
  if (front.includes("planeswalker")) return "planeswalker";
  if (front.includes("battle")) return "battle";
  if (front.includes("land")) return "land";
  if (front.includes("artifact")) return "artifact";
  if (front.includes("enchantment")) return "enchantment";
  if (front.includes("instant")) return "instant";
  if (front.includes("sorcery")) return "sorcery";
  return "other";
}
