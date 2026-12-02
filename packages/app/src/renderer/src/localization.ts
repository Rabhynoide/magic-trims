import { applyLocalization, type CardData, type GameView, type LocalizedCard } from "@magic-trims/core";
import { storage } from "./storage";

/**
 * Langue des cartes, propre à chaque joueur : l'hôte envoie les cartes en
 * anglais, et chaque appli va chercher sur Scryfall leur version imprimée
 * dans la langue choisie (en gardant l'anglais quand elle n'existe pas).
 */
class Localizer {
  lang: string = storage.getCardLang();
  private found = new Map<string, LocalizedCard | null>();
  private queued = new Map<string, CardData>();
  private asked = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  /** Change à chaque traduction reçue ou changement de langue (pour useSyncExternalStore). */
  version = 0;
  private cache: { view: GameView; size: number; version: number; result: GameView } | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify() {
    this.version++;
    for (const l of this.listeners) l();
  }

  setLang(lang: string) {
    if (lang === this.lang) return;
    this.lang = lang;
    storage.setCardLang(lang);
    this.found.clear();
    this.queued.clear();
    this.asked.clear();
    this.notify();
  }

  /** La vue de la partie avec les cartes traduites qu'on connaît déjà. */
  apply(view: GameView): GameView {
    if (this.lang === "en" || !window.magic) return view;
    const size = Object.keys(view.cardData).length;
    const c = this.cache;
    if (c && c.view === view && c.size === size && c.version === this.version) return c.result;

    const cardData: Record<string, CardData> = {};
    for (const [id, card] of Object.entries(view.cardData)) {
      const localized = this.found.get(id);
      if (localized === undefined && !this.asked.has(id)) this.queue(card);
      cardData[id] = applyLocalization(card, localized);
    }
    const result = { ...view, cardData };
    this.cache = { view, size, version: this.version, result };
    return result;
  }

  /** Une carte hors partie (liste des decks), traduite si on connaît déjà sa traduction. */
  card(card: CardData): CardData {
    if (this.lang === "en" || !window.magic) return card;
    const localized = this.found.get(card.id);
    if (localized === undefined && !this.asked.has(card.id)) this.queue(card);
    return applyLocalization(card, localized);
  }

  private queue(card: CardData) {
    this.asked.add(card.id);
    this.queued.set(card.id, card);
    this.timer ??= setTimeout(() => void this.fetch(), 50);
  }

  /** Cartes par appel : les traductions arrivent par morceaux, et un échec n'en perd qu'un. */
  private static readonly CHUNK = 30;
  private retries = 0;

  private async fetch() {
    this.timer = null;
    const lang = this.lang;
    const cards = [...this.queued.values()].map(({ id, oracleId, set, collectorNumber }) => ({
      id,
      oracleId,
      set,
      collectorNumber,
    }));
    this.queued.clear();
    if (cards.length === 0 || !window.magic) return;
    for (let i = 0; i < cards.length; i += Localizer.CHUNK) {
      const chunk = cards.slice(i, i + Localizer.CHUNK);
      let result: Record<string, LocalizedCard | null>;
      try {
        result = await window.magic.localizeCards(chunk, lang);
      } catch (err) {
        // Scryfall injoignable ou limité : anglais pour l'instant, nouvel essai dans une minute (3 fois au plus).
        console.warn("Traduction des cartes impossible", err);
        const failed = cards.slice(i);
        if (lang === this.lang && this.retries++ < 3) {
          setTimeout(() => {
            if (lang !== this.lang) return;
            for (const c of failed) this.asked.delete(c.id);
            this.notify();
          }, 60_000);
        }
        return;
      }
      if (lang !== this.lang) return;
      for (const card of chunk) this.found.set(card.id, result[card.id] ?? null);
      this.notify();
    }
  }
}

export const localizer = new Localizer();
