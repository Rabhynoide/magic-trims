import type { CentralGroup, CentralMember, Grouping, ResolvedDeck, Sorting } from "@magic-trims/core";

/** Petites préférences gardées sur ce PC (nom, decks importés, dernière partie). */

export interface SavedDeck {
  id: string;
  name: string;
  /** Liste d'origine, pour pouvoir la réimporter. */
  text: string;
  deck: ResolvedDeck;
  importedAt: number;
  /** Dernière modification (ms), posée par `storage.setDecks` ; sert à la synchronisation entre PC. */
  updatedAt?: number;
  /** Préconstruit officiel d'origine (identifiant mtg.wtf), s'il y en a un. */
  preconId?: string;
  /** Lien du deck sur un site (Archidekt, deckstats) : le deck peut être resynchronisé. */
  sourceUrl?: string;
  /** Modifié dans l'éditeur depuis la dernière lecture du site : ses différences avec le site sont voulues. */
  edited?: boolean;
}

/** Deck en cours d'édition, pas encore enregistré (retrouvé si l'appli se ferme) : la liste texte suffit. */
export interface BuilderDraft {
  deckId: string | null;
  name: string;
  text: string;
}

/** Affichage choisi dans l'éditeur de deck. */
export interface BuilderPrefs {
  view: "images" | "stacks" | "list";
  group: Grouping;
  sort: Sorting;
  /** Dans la recherche : seulement les cartes gérées à 100 % par le moteur. */
  onlyFull: boolean;
}

export interface LastSession {
  url: string;
  token: string;
  name: string;
  isHost: boolean;
}

/** Connexion au serveur central facultatif (partage de decks). */
export interface CentralSettings {
  url: string;
  token: string;
  member: CentralMember;
  group: CentralGroup;
}

/** Préfixe d'un jeton chiffré par `safeStorage` (voir `secrets` dans le préchargement). */
const CHIFFRE = "enc:";

/** Jeton chiffré (préfixe compris) ; en clair si le chiffrement est indisponible (hors Electron). */
async function sceller(token: string): Promise<string> {
  try {
    const chiffre = await window.magic?.secrets?.encrypt(token);
    return chiffre ? CHIFFRE + chiffre : token;
  } catch {
    return token;
  }
}

/** Connexion au groupe en clair, tenue en mémoire : le stockage est lu de façon synchrone, le chiffrement est asynchrone. `undefined` : pas encore chargée. */
let centralMemoire: CentralSettings | null | undefined;

function ecrireCentral(central: CentralSettings | null): void {
  if (!central) return void write(KEYS.central, null);
  void sceller(central.token).then((token) => {
    // Une autre écriture a pu passer entre-temps : on n'écrase pas avec un état périmé.
    if (centralMemoire === central) write(KEYS.central, { ...central, token });
  });
}

const KEYS = {
  name: "magic-trims.name",
  decks: "magic-trims.decks",
  session: "magic-trims.session",
  selectedDeck: "magic-trims.selectedDeck",
  selectedCampaignDeck: "magic-trims.selectedCampaignDeck",
  cardLang: "magic-trims.cardLang",
  central: "magic-trims.central",
  manualMana: "magic-trims.manualMana",
  logOpen: "magic-trims.logOpen",
  logWidth: "magic-trims.logWidth",
  deletedDecks: "magic-trims.deletedDecks",
  builderDraft: "magic-trims.builderDraft",
  builderPrefs: "magic-trims.builderPrefs",
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** Faux si l'écriture a échoué (stockage plein). */
function write(key: string, value: unknown): boolean {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Stockage plein ou indisponible : on continue sans mémoriser.
    return false;
  }
}

/** Deck supprimé ici, à propager aux autres PC à la prochaine synchronisation. */
export interface DeckDeletion {
  id: string;
  deletedAt: number;
}

/** Evénements de `window` : les decks ont changé ici (à synchroniser) / viennent d'être mis à jour par la synchro. */
export const DECKS_CHANGED = "magic-trims:decks-changed";
export const DECKS_SYNCED = "magic-trims:decks-synced";

const sameDeck = (a: SavedDeck, b: SavedDeck) =>
  JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

/** Date de dernière modification d'un deck (celle d'import pour les decks d'avant la synchro). */
export const deckTime = (d: SavedDeck) => d.updatedAt ?? d.importedAt;

/**
 * Copie des decks importés et de la connexion au groupe dans un fichier du dossier de données (voir `benchmark:miroir`),
 * pour que `scripts/bots/benchmark.mts` joue aussi les decks importés et ceux de la communauté. Sans effet hors Electron.
 */
let miroirTimer: ReturnType<typeof setTimeout> | undefined;
function mirrorForBenchmark(): void {
  if (!window.magic?.writeBenchmarkMirror) return;
  clearTimeout(miroirTimer);
  miroirTimer = setTimeout(() => {
    const central = storage.getCentral();
    const contenu = JSON.stringify({
      version: 1,
      decks: read<SavedDeck[]>(KEYS.decks, []),
      central: central ? { url: central.url, token: central.token, groupe: central.group.name } : null,
    });
    void window.magic?.writeBenchmarkMirror(contenu).catch(() => undefined);
  }, 2000);
}
if (typeof window !== "undefined") window.addEventListener("load", mirrorForBenchmark);

export const storage = {
  getName: () => read<string>(KEYS.name, ""),
  setName: (name: string) => void write(KEYS.name, name),
  getDecks: () => read<SavedDeck[]>(KEYS.decks, []),
  /**
   * Enregistre les decks. Les decks nouveaux ou modifiés reçoivent la date du
   * moment, ceux qui disparaissent laissent une trace de suppression : la
   * synchronisation entre PC s'en sert sans que les écrans aient à s'en soucier.
   * Faux si l'enregistrement a échoué (stockage plein) : rien n'a changé.
   */
  setDecks: (decks: SavedDeck[]): boolean => {
    const now = Date.now();
    const previous = new Map(read<SavedDeck[]>(KEYS.decks, []).map((d) => [d.id, d]));
    const next = decks.map((d) => {
      const before = previous.get(d.id);
      return before && sameDeck(before, d) ? { ...d, ...(before.updatedAt !== undefined ? { updatedAt: before.updatedAt } : {}) } : { ...d, updatedAt: now };
    });
    const kept = new Set(next.map((d) => d.id));
    const deletions = read<DeckDeletion[]>(KEYS.deletedDecks, []).filter((x) => !kept.has(x.id));
    for (const id of previous.keys()) if (!kept.has(id) && !deletions.some((x) => x.id === id)) deletions.push({ id, deletedAt: now });
    if (!write(KEYS.decks, next)) return false;
    write(KEYS.deletedDecks, deletions.slice(-500));
    window.dispatchEvent(new Event(DECKS_CHANGED));
    mirrorForBenchmark();
    return true;
  },
  getBuilderDraft: () => read<BuilderDraft | null>(KEYS.builderDraft, null),
  setBuilderDraft: (draft: BuilderDraft | null) => void write(KEYS.builderDraft, draft),
  getBuilderPrefs: (): BuilderPrefs => ({ view: "images", group: "type", sort: "name", onlyFull: true, ...read<Partial<BuilderPrefs>>(KEYS.builderPrefs, {}) }),
  setBuilderPrefs: (prefs: BuilderPrefs) => void write(KEYS.builderPrefs, prefs),
  getDeckDeletions: () => read<DeckDeletion[]>(KEYS.deletedDecks, []),
  /** Écriture venue de la synchronisation : garde les dates reçues et ne crée pas de suppression. */
  applySyncedDecks: (decks: SavedDeck[], settledDeletions: string[]) => {
    write(KEYS.decks, decks);
    const settled = new Set(settledDeletions);
    write(KEYS.deletedDecks, read<DeckDeletion[]>(KEYS.deletedDecks, []).filter((x) => !settled.has(x.id)));
    window.dispatchEvent(new Event(DECKS_SYNCED));
    mirrorForBenchmark();
  },
  getSession: () => read<LastSession | null>(KEYS.session, null),
  setSession: (session: LastSession | null) => void write(KEYS.session, session),
  getSelectedDeck: () => read<string | null>(KEYS.selectedDeck, null),
  setSelectedDeck: (id: string | null) => void write(KEYS.selectedDeck, id),
  getSelectedCampaignDeck: () => read<string | null>(KEYS.selectedCampaignDeck, null),
  setSelectedCampaignDeck: (id: string | null) => void write(KEYS.selectedCampaignDeck, id),
  /** Langue des cartes (code Scryfall), le français par défaut. */
  getCardLang: () => read<string>(KEYS.cardLang, "fr"),
  setCardLang: (lang: string) => void write(KEYS.cardLang, lang),
  /** Choisir soi-même les sources de mana en lançant un sort (activé par défaut). */
  getManualMana: () => read<boolean>(KEYS.manualMana, true),
  setManualMana: (on: boolean) => void write(KEYS.manualMana, on),
  /** Colonne du journal ouverte ou fermée à droite de la table. */
  getLogOpen: () => read<boolean>(KEYS.logOpen, false),
  setLogOpen: (on: boolean) => void write(KEYS.logOpen, on),
  /** Largeur de la colonne du journal choisie à la souris (px), ou null : largeur relative par défaut. */
  getLogWidth: () => read<number | null>(KEYS.logWidth, null),
  setLogWidth: (px: number | null) => void write(KEYS.logWidth, px),
  /**
   * Charge le jeton du groupe (déchiffrement asynchrone) : à attendre une fois au démarrage, avant d'afficher l'interface.
   * Un jeton illisible (autre session Windows, clé perdue) donne « pas de groupe » : l'utilisateur se reconnecte.
   * Un ancien jeton en clair, ou dont la clé a changé, est chiffré à nouveau au passage.
   */
  init: async (): Promise<void> => {
    const brut = read<CentralSettings | null>(KEYS.central, null);
    if (!brut) {
      centralMemoire = null;
      return;
    }
    let token: string | null = brut.token;
    let reecrire = false;
    if (brut.token.startsWith(CHIFFRE)) {
      let r: { clair: string; rechiffrer: boolean } | null = null;
      try {
        r = (await window.magic?.secrets?.decrypt(brut.token.slice(CHIFFRE.length))) ?? null;
      } catch {
        r = null;
      }
      token = r ? r.clair : null;
      reecrire = Boolean(r?.rechiffrer);
    } else {
      reecrire = true;
    }
    centralMemoire = token === null ? null : { ...brut, token };
    if (centralMemoire && reecrire) ecrireCentral(centralMemoire);
  },
  /** Connexion au groupe, jeton déchiffré (après `init`). */
  getCentral: (): CentralSettings | null => centralMemoire ?? null,
  setCentral: (central: CentralSettings | null) => {
    centralMemoire = central;
    ecrireCentral(central);
    mirrorForBenchmark();
  },
};
