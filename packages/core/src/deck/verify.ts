import type { CardData, CardFace } from "../types.js";
import type { ScryfallClient } from "./scryfall.js";

/**
 * Vérification, côté hôte, des cartes envoyées par un client : le texte Oracle
 * (et tout ce que le moteur lit) doit être celui de Scryfall, pas un texte inventé
 * par une appli modifiée. Source de confiance : le client Scryfall de l'hôte
 * (son cache disque d'abord, puis le réseau), par édition + numéro de collection.
 *
 * Le verrou : retourne `null` si tout est bon, sinon le message d'erreur à montrer.
 * Il remplace en place les légalités par celles de l'hôte (elles évoluent avec le
 * temps : deux caches d'âges différents ne doivent pas faire refuser un deck).
 */
export type CardVerifier = (cards: CardData[]) => Promise<string | null>;

/** Plus de cartes distinctes que cela : refusé sans interroger Scryfall. */
export const MAX_VERIFIED_CARDS = 400;

function sameList(a: string[] | undefined, b: string[] | undefined): boolean {
  const x = [...(a ?? [])].sort();
  const y = [...(b ?? [])].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

function sameFace(a: CardFace, b: CardFace): boolean {
  return (
    a.name === b.name &&
    a.manaCost === b.manaCost &&
    a.typeLine === b.typeLine &&
    a.oracleText === b.oracleText &&
    a.power === b.power &&
    a.toughness === b.toughness &&
    a.loyalty === b.loyalty &&
    a.defense === b.defense
  );
}

/** Vrai si tout ce que le moteur lit de la carte est identique (images, nom imprimé, traduction ignorés). */
export function sameRules(card: CardData, trusted: CardData): boolean {
  if (
    card.oracleId !== trusted.oracleId ||
    card.name !== trusted.name ||
    card.manaCost !== trusted.manaCost ||
    card.manaValue !== trusted.manaValue ||
    card.typeLine !== trusted.typeLine ||
    card.oracleText !== trusted.oracleText ||
    card.power !== trusted.power ||
    card.toughness !== trusted.toughness ||
    card.loyalty !== trusted.loyalty ||
    card.defense !== trusted.defense ||
    !sameList(card.colors, trusted.colors) ||
    !sameList(card.colorIdentity, trusted.colorIdentity) ||
    !sameList(card.keywords, trusted.keywords)
  ) {
    return false;
  }
  const a = card.faces ?? [];
  const b = trusted.faces ?? [];
  return a.length === b.length && a.every((face, i) => sameFace(face, b[i]!));
}

export function createCardVerifier(client: ScryfallClient): CardVerifier {
  return async (cards) => {
    const byPrinting = new Map<string, CardData[]>();
    for (const card of cards) {
      if (typeof card.set !== "string" || typeof card.collectorNumber !== "string" || !card.set || !card.collectorNumber) {
        return `Carte non vérifiable : ${String(card.name)}.`;
      }
      const key = `${card.set.toLowerCase()}#${card.collectorNumber.toLowerCase()}`;
      byPrinting.set(key, [...(byPrinting.get(key) ?? []), card]);
    }
    if (byPrinting.size > MAX_VERIFIED_CARDS) return "Trop de cartes différentes dans ce deck.";
    let found: Awaited<ReturnType<ScryfallClient["getCollection"]>>;
    try {
      found = await client.getCollection(
        [...byPrinting.values()].map(([c]) => ({ set: c!.set.toLowerCase(), collector_number: c!.collectorNumber })),
      );
    } catch {
      return "Impossible de vérifier les cartes du deck (Scryfall injoignable chez l'hôte).";
    }
    for (const [key, group] of byPrinting) {
      const trusted = found.found.get(`set:${key}`);
      const sample = group[0]!;
      if (!trusted) return `Carte inconnue de Scryfall : ${sample.name}.`;
      for (const card of group) {
        if (!sameRules(card, trusted)) {
          return `Le texte de ${trusted.name} ne correspond pas à Scryfall : deck refusé. Mets l'appli à jour puis réimporte le deck.`;
        }
        card.commanderLegality = trusted.commanderLegality;
        if (trusted.duelLegality) card.duelLegality = trusted.duelLegality;
        else delete card.duelLegality;
      }
    }
    return null;
  };
}
