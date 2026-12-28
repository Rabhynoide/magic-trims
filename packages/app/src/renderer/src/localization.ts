import {
  applyLocalization,
  type CardData,
  type GameView,
  type LocalizedCard,
  type ResolvedDeck,
  type SharedTranslations,
  chunkTranslations,
} from "@magic-trims/core";
import { storage } from "./storage";

/**
 * Langue des cartes, propre à chaque joueur : l'hôte envoie les cartes en
 * anglais, et chaque appli va chercher sur Scryfall leur version imprimée
 * dans la langue choisie (en gardant l'anglais quand elle n'existe pas).
 * Pendant une partie, les traductions trouvées sont partagées avec les autres
 * joueurs (par l'hôte), et celles des autres sont gardées comme les siennes.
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
  /** Envoi aux autres joueurs de la partie (absent hors partie). */
  private sharer: ((lang: string, cards: SharedTranslations) => void) | null = null;

  /** Synchronisation en cours avec le serveur (une seule à la fois) et heure de la dernière réussie, par langue. */
  private serverSync: { lang: string; promise: Promise<void> } | null = null;
  private lastServerSync = new Map<string, number>();

  /**
   * Récupère du serveur du groupe les traductions modifiées depuis la dernière fois (gardées sur ce PC comme
   * celles de Scryfall). Sans serveur, en anglais ou hors ligne : ne fait rien, sans erreur. `waitMs` : attend
   * au plus ce délai, ou jusqu'à `giveUp` (la récupération continue ensuite en arrière-plan) ; `minAgeMs` : saute si elle date de moins.
   */
  async syncFromServer(options: { waitMs?: number; minAgeMs?: number; giveUp?: Promise<void> } = {}): Promise<void> {
    const conn = storage.getCentral();
    const lang = this.lang;
    if (!conn || lang === "en" || !window.magic) return;
    const last = this.lastServerSync.get(`${conn.url}|${lang}`);
    if (last !== undefined && options.minAgeMs !== undefined && Date.now() - last < options.minAgeMs) return;
    if (this.serverSync?.lang !== lang) {
      const promise = (async () => {
        try {
          const r = await window.magic!.central.syncTranslations({ url: conn.url, token: conn.token }, lang);
          if (r.ok) {
            this.lastServerSync.set(`${conn.url}|${lang}`, Date.now());
            // Une traduction corrigée sur le serveur (saisie à la main, image) remplace tout de suite celle déjà en mémoire.
            if (lang === this.lang && r.value?.updated) this.applyServer(r.value.updated);
          }
        } catch (err) {
          console.warn("Traductions du serveur indisponibles", err);
        } finally {
          this.serverSync = null;
        }
      })();
      this.serverSync = { lang, promise };
    }
    const running = this.serverSync!.promise;
    if (options.waitMs === undefined) await running;
    else {
      const waits = [running, new Promise<void>((resolve) => setTimeout(resolve, options.waitMs))];
      // « Continuer sans attendre » : la récupération se poursuit en arrière-plan.
      if (options.giveUp) waits.push(options.giveUp);
      await Promise.race(waits);
    }
  }

  private applyServer(cards: Record<string, LocalizedCard | null>) {
    let changed = false;
    for (const [id, value] of Object.entries(cards)) {
      const known = this.found.get(id);
      // Même règle que dans le cache du PC : « pas de traduction » ne remplace jamais une traduction connue.
      if (value === null && known) continue;
      if (known === value) continue;
      this.found.set(id, value);
      this.asked.add(id);
      this.queued.delete(id);
      changed = true;
    }
    if (changed) this.notify();
  }

  /** Envoie au serveur du groupe des traductions trouvées chez Scryfall (sans attendre ni échouer : il garde ce qui lui manque). */
  private uploadToServer(lang: string, cards: SharedTranslations) {
    const conn = storage.getCentral();
    if (!conn || lang === "en" || !window.magic || Object.keys(cards).length === 0) return;
    for (const chunk of chunkTranslations(cards)) {
      void window.magic.central.uploadTranslations({ url: conn.url, token: conn.token }, lang, chunk).catch(() => undefined);
    }
  }

  setSharer(sharer: ((lang: string, cards: SharedTranslations) => void) | null) {
    this.sharer = sharer;
  }

  /** Traductions partagées par un autre joueur : gardées sur ce PC, et utilisées tout de suite si c'est notre langue. */
  receive(lang: string, cards: SharedTranslations) {
    void window.magic?.storeLocalizedCards(lang, cards).catch(() => undefined);
    if (lang !== this.lang) return;
    let changed = false;
    for (const [id, value] of Object.entries(cards)) {
      const known = this.found.get(id);
      if (known !== undefined && (known !== null || value === null)) continue;
      this.found.set(id, value);
      this.asked.add(id);
      this.queued.delete(id);
      changed = true;
    }
    if (changed) this.notify();
  }

  /** Partage les traductions d'un deck (celles qu'on connaît tout de suite, les autres dès qu'elles arrivent). */
  shareDeck(deck: ResolvedDeck) {
    if (this.lang === "en" || !window.magic) return;
    const known: SharedTranslations = {};
    for (const card of deckCards(deck)) {
      const localized = this.found.get(card.id);
      if (localized !== undefined) known[card.id] = localized;
      else if (!this.asked.has(card.id)) this.queue(card);
    }
    if (Object.keys(known).length > 0) this.sharer?.(this.lang, known);
  }

  /**
   * Cherche à l'avance les traductions de toutes les cartes de ces decks
   * (gardées sur ce PC pour les parties suivantes). `missing` : cartes sans
   * réponse de Scryfall, à redemander plus tard.
   */
  async cacheDecks(
    decks: ResolvedDeck[],
    onProgress: (done: number, total: number) => void,
  ): Promise<{ total: number; translated: number; english: number; missing: number }> {
    const lang = this.lang;
    const unique = new Map<string, CardData>();
    for (const deck of decks) for (const card of deckCards(deck)) unique.set(card.id, card);
    const cards = [...unique.values()];
    const summary = { total: cards.length, translated: 0, english: 0, missing: 0 };
    if (lang === "en" || !window.magic) return summary;
    // Le serveur du groupe a peut-être déjà tout : on ne cherche chez Scryfall que ce qui manque encore.
    await this.syncFromServer();
    for (let i = 0; i < cards.length; i += Localizer.CHUNK) {
      if (lang !== this.lang) break;
      const chunk = cards.slice(i, i + Localizer.CHUNK);
      let result: Record<string, LocalizedCard | null> = {};
      try {
        result = await window.magic.localizeCards(chunk.map(toLocalize), lang);
      } catch (err) {
        console.warn("Traduction des cartes impossible", err);
      }
      this.uploadToServer(lang, Object.fromEntries(chunk.filter((c) => c.id in result).map((c) => [c.id, result[c.id] ?? null])));
      for (const card of chunk) {
        if (!(card.id in result)) summary.missing++;
        else {
          const value = result[card.id] ?? null;
          if (value) summary.translated++;
          else summary.english++;
          if (lang === this.lang) {
            this.found.set(card.id, value);
            this.asked.add(card.id);
          }
        }
      }
      onProgress(Math.min(i + chunk.length, cards.length), cards.length);
    }
    if (lang === this.lang) this.notify();
    return summary;
  }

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
    this.pending.clear();
    this.failures = 0;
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

  /** Traduction déjà reçue d'une carte, sans rien demander à Scryfall. */
  connue(card: CardData): LocalizedCard | null {
    return this.lang === "en" ? null : (this.found.get(card.id) ?? null);
  }

  private queue(card: CardData) {
    this.asked.add(card.id);
    this.queued.set(card.id, card);
    this.timer ??= setTimeout(() => void this.fetch(), 50);
  }

  /** Cartes par appel : les traductions arrivent par morceaux, et un échec n'en perd qu'un. */
  private static readonly CHUNK = 30;
  /** Échecs de suite (remis à zéro dès qu'une traduction arrive) : l'attente avant de réessayer grandit. */
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  /** Les cartes non traduites par manque de réponse (Scryfall limité ou injoignable) sont redemandées, sans limite. */
  private retryLater(ids: string[], lang: string) {
    for (const id of ids) this.pending.add(id);
    if (this.retryTimer) return;
    const delay = Math.min(15_000 * 2 ** this.failures, 5 * 60_000);
    this.failures++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (lang !== this.lang) return;
      for (const id of this.pending) this.asked.delete(id);
      this.pending.clear();
      this.notify();
    }, delay);
  }
  private pending = new Set<string>();

  private async fetch() {
    this.timer = null;
    const lang = this.lang;
    const cards = [...this.queued.values()].map(toLocalize);
    this.queued.clear();
    if (cards.length === 0 || !window.magic) return;
    for (let i = 0; i < cards.length; i += Localizer.CHUNK) {
      const chunk = cards.slice(i, i + Localizer.CHUNK);
      let result: Record<string, LocalizedCard | null>;
      try {
        result = await window.magic.localizeCards(chunk, lang);
      } catch (err) {
        console.warn("Traduction des cartes impossible", err);
        if (lang === this.lang) this.retryLater(cards.slice(i).map((c) => c.id), lang);
        return;
      }
      if (lang !== this.lang) return;
      const missing: string[] = [];
      const shared: SharedTranslations = {};
      for (const card of chunk) {
        // Absente de la réponse = pas de réponse (à redemander) ; `null` = pas de traduction dans cette langue.
        if (card.id in result) {
          const value = result[card.id] ?? null;
          // Une traduction reçue d'un autre joueur entre-temps n'est pas effacée par « pas de traduction ».
          if (value !== null || !this.found.get(card.id)) this.found.set(card.id, value);
          shared[card.id] = value;
        } else missing.push(card.id);
      }
      if (Object.keys(shared).length > 0) {
        this.sharer?.(lang, shared);
        this.uploadToServer(lang, shared);
      }
      if (missing.length < chunk.length) this.failures = 0;
      if (missing.length > 0) this.retryLater(missing, lang);
      this.notify();
    }
  }
}

function toLocalize({ id, oracleId, set, collectorNumber }: CardData) {
  return { id, oracleId, set, collectorNumber };
}

function deckCards(deck: ResolvedDeck): CardData[] {
  return [...deck.commanders, ...deck.cards.map((e) => e.card)];
}

export const localizer = new Localizer();

/**
 * Message sur un deck (cartes manquantes, légalité) dont les noms de cartes, anglais dans les données, sont remplacés
 * par ceux de la langue du joueur.
 */
export function traduireNoms(deck: Pick<ResolvedDeck, "commanders" | "cards">, texte: string): string {
  const noms = new Map<string, string>();
  for (const c of [...deck.commanders, ...deck.cards.map((e) => e.card)]) {
    const traduit = !noms.has(c.name) && texte.includes(c.name) ? localizer.card(c).localized?.name : undefined;
    if (traduit) noms.set(c.name, traduit);
  }
  if (noms.size === 0) return texte;
  // Le plus long d'abord : un nom peut en contenir un autre.
  const motifs = [...noms.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return texte.replace(new RegExp(`(?<!\\p{L})(?:${motifs.join("|")})(?!\\p{L})`, "gu"), (n) => noms.get(n)!);
}
