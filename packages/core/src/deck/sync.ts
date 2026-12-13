/**
 * Lien d'un deck en ligne et synchronisation : on garde le lien du site sur le deck,
 * on relit la liste à la demande et on montre ce qui a été ajouté ou retiré.
 *
 * Sites : Archidekt (API publique en lecture), deckstats.net (export texte d'un deck public,
 * lu comme un clic sur « Exporter »). Moxfield n'a pas d'API publique (accès sur demande,
 * protégé par Cloudflare) : on ne contourne pas, le joueur colle l'export texte.
 */
import { archidektDeckId, fetchArchidektDeck } from "./archidekt.js";
import type { ResolvedDeck } from "./resolve.js";

export type DeckSite = "archidekt" | "deckstats" | "moxfield";

export interface DeckSource {
  site: DeckSite;
  /** Lien nettoyé, gardé sur le deck. */
  url: string;
}

const DECKSTATS_LINK = /^\s*(?:https?:\/\/)?(?:www\.)?deckstats\.net\/decks\/(\d+)\/(\d+)\b\S*\s*$/i;
const MOXFIELD_LINK = /^\s*(?:https?:\/\/)?(?:www\.)?moxfield\.com\/decks\/\S+\s*$/i;

/** Site d'origine si le texte est (seulement) un lien de deck reconnu. */
export function deckSourceOf(text: string): DeckSource | null {
  const archidekt = archidektDeckId(text);
  if (archidekt) return { site: "archidekt", url: `https://archidekt.com/decks/${archidekt}` };
  const deckstats = DECKSTATS_LINK.exec(text);
  if (deckstats) return { site: "deckstats", url: `https://deckstats.net/decks/${deckstats[1]}/${deckstats[2]}/` };
  if (MOXFIELD_LINK.test(text)) return { site: "moxfield", url: text.trim() };
  return null;
}

export const SITE_LABEL: Record<DeckSite, string> = {
  archidekt: "Archidekt",
  deckstats: "deckstats.net",
  moxfield: "Moxfield",
};

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Liste texte (et nom) du deck derrière un lien ; lève une erreur lisible si le site refuse. */
export async function fetchDeckFromLink(
  source: DeckSource,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
): Promise<{ name: string; text: string }> {
  if (source.site === "moxfield") {
    throw new Error(
      "Moxfield ne permet pas la lecture automatique (pas d'API publique). Ouvre ton deck, Export → Copy for Moxfield, et colle la liste.",
    );
  }
  if (source.site === "archidekt") {
    const id = archidektDeckId(source.url)!;
    return fetchArchidektDeck(id, fetchFn);
  }
  const response = await fetchFn(`${source.url}?export_txt=1&include_comments=1`, {
    headers: { Accept: "text/plain" },
  });
  if (response.status === 404) throw new Error("Deck deckstats introuvable (est-il privé ?).");
  if (!response.ok) throw new Error(`deckstats ne répond pas (${response.status}). Colle plutôt l'export texte.`);
  const text = await response.text();
  if (/^\s*</.test(text)) throw new Error("deckstats a renvoyé une page au lieu de la liste. Colle plutôt l'export texte.");
  return { name: "", text };
}

export interface DeckDiff {
  added: { name: string; quantity: number }[];
  removed: { name: string; quantity: number }[];
  changed: { name: string; from: number; to: number }[];
}

function counts(deck: ResolvedDeck): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of deck.commanders) m.set(`${c.name} (commandant)`, (m.get(`${c.name} (commandant)`) ?? 0) + 1);
  for (const { card, quantity } of deck.cards) m.set(card.name, (m.get(card.name) ?? 0) + quantity);
  return m;
}

/** Cartes ajoutées, retirées ou dont le nombre change entre l'ancien et le nouveau deck. */
export function diffDecks(before: ResolvedDeck, after: ResolvedDeck): DeckDiff {
  const a = counts(before);
  const b = counts(after);
  const diff: DeckDiff = { added: [], removed: [], changed: [] };
  for (const [name, to] of b) {
    const from = a.get(name);
    if (from === undefined) diff.added.push({ name, quantity: to });
    else if (from !== to) diff.changed.push({ name, from, to });
  }
  for (const [name, from] of a) if (!b.has(name)) diff.removed.push({ name, quantity: from });
  return diff;
}

export const isDiffEmpty = (d: DeckDiff): boolean => !d.added.length && !d.removed.length && !d.changed.length;
