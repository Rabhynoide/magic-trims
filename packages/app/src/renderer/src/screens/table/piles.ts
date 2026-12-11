import type { CardView } from "@magic-trims/core";

/** Champs qui diffèrent d'un exemplaire à l'autre sans rien changer à ce que le joueur voit. */
const IGNORED = new Set(["instanceId", "timestamp", "moves", "enteredTurn", "lastKnown", "revealedTo", "hidden", "zone"]);

/** Un permanent, ou une pile de permanents identiques (le premier exemplaire la représente). */
export interface PermanentGroup {
  key: string;
  cards: CardView[];
}

/**
 * Clé d'identité visible d'un permanent : même carte et même état (engagé, marqueurs, effets, jeton, mal
 * d'invocation, blessures…). `null` : ce permanent ne se range jamais en pile (carte cachée, commandant,
 * cible ou hôte d'attachement, choisi ou étiqueté par l'interface…).
 */
export function pileKey(card: CardView, extra: string): string | null {
  if (card.hidden || !card.instanceId || card.isCommander || card.attachedTo) return null;
  const shown = JSON.stringify(card, (k, v) => {
    if (IGNORED.has(k) || v === undefined || v === false || v === null) return undefined;
    if (Array.isArray(v) && v.length === 0) return undefined;
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) return undefined;
    return v;
  });
  return `${shown}|${extra}`;
}

/**
 * Regroupe les permanents identiques consécutifs ou non (l'ordre est celui du premier exemplaire).
 * `extra(card)` renvoie un complément de clé, ou `null` pour exclure la carte du regroupement.
 */
export function groupIdentical(cards: CardView[], extra: (card: CardView) => string | null, enabled = true): PermanentGroup[] {
  const groups: PermanentGroup[] = [];
  const byKey = new Map<string, PermanentGroup>();
  cards.forEach((card, index) => {
    const more = enabled ? extra(card) : null;
    const key = more === null ? null : pileKey(card, more);
    if (key === null) {
      groups.push({ key: `solo:${card.instanceId ?? index}`, cards: [card] });
      return;
    }
    const found = byKey.get(key);
    if (found) found.cards.push(card);
    else {
      const group = { key, cards: [card] };
      byKey.set(key, group);
      groups.push(group);
    }
  });
  return groups;
}
