import type { CentralGroup, CentralMember, ResolvedDeck } from "@magic-trims/core";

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

/** Jeton prêt à être écrit : chiffré si possible, sinon en clair (hors Electron ou chiffrement indisponible). */
function sceller(token: string): string {
  const chiffre = window.magic?.secrets?.encrypt(token);
  return chiffre ? CHIFFRE + chiffre : token;
}

/** Jeton en clair ; `null` si un jeton chiffré ne peut plus être déchiffré (autre session Windows, clé perdue) : l'utilisateur devra se reconnecter au groupe. */
const dechiffres = new Map<string, string | null>();
function desceller(token: string): string | null {
  if (!token.startsWith(CHIFFRE)) return token;
  if (!dechiffres.has(token)) dechiffres.set(token, window.magic?.secrets?.decrypt(token.slice(CHIFFRE.length)) ?? null);
  return dechiffres.get(token) ?? null;
}

const KEYS = {
  name: "magic-trims.name",
  decks: "magic-trims.decks",
  lastCode: "magic-trims.lastCode",
  session: "magic-trims.session",
  selectedDeck: "magic-trims.selectedDeck",
  cardLang: "magic-trims.cardLang",
  central: "magic-trims.central",
  manualMana: "magic-trims.manualMana",
  deletedDecks: "magic-trims.deletedDecks",
  openRoom: "magic-trims.openRoom",
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage plein ou indisponible : on continue sans mémoriser.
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
 * Copie des decks importés et de la connexion au groupe dans un fichier du dossier de données (voir `campagne:miroir`),
 * pour que `scripts/bots/campagne.mts` joue aussi les decks importés et ceux de la communauté. Sans effet hors Electron.
 */
let miroirTimer: ReturnType<typeof setTimeout> | undefined;
export function mirrorForCampaign(): void {
  if (!window.magic?.writeCampaignMirror) return;
  clearTimeout(miroirTimer);
  miroirTimer = setTimeout(() => {
    const central = storage.getCentral();
    const contenu = JSON.stringify({
      version: 1,
      decks: read<SavedDeck[]>(KEYS.decks, []),
      central: central ? { url: central.url, token: central.token, groupe: central.group.name } : null,
    });
    void window.magic?.writeCampaignMirror(contenu).catch(() => undefined);
  }, 2000);
}
if (typeof window !== "undefined") window.addEventListener("load", mirrorForCampaign);

export const storage = {
  getName: () => read<string>(KEYS.name, ""),
  setName: (name: string) => write(KEYS.name, name),
  getDecks: () => read<SavedDeck[]>(KEYS.decks, []),
  /**
   * Enregistre les decks. Les decks nouveaux ou modifiés reçoivent la date du
   * moment, ceux qui disparaissent laissent une trace de suppression : la
   * synchronisation entre PC s'en sert sans que les écrans aient à s'en soucier.
   */
  setDecks: (decks: SavedDeck[]) => {
    const now = Date.now();
    const previous = new Map(read<SavedDeck[]>(KEYS.decks, []).map((d) => [d.id, d]));
    const next = decks.map((d) => {
      const before = previous.get(d.id);
      return before && sameDeck(before, d) ? { ...d, ...(before.updatedAt !== undefined ? { updatedAt: before.updatedAt } : {}) } : { ...d, updatedAt: now };
    });
    const kept = new Set(next.map((d) => d.id));
    const deletions = read<DeckDeletion[]>(KEYS.deletedDecks, []).filter((x) => !kept.has(x.id));
    for (const id of previous.keys()) if (!kept.has(id) && !deletions.some((x) => x.id === id)) deletions.push({ id, deletedAt: now });
    write(KEYS.decks, next);
    write(KEYS.deletedDecks, deletions.slice(-500));
    window.dispatchEvent(new Event(DECKS_CHANGED));
    mirrorForCampaign();
  },
  getDeckDeletions: () => read<DeckDeletion[]>(KEYS.deletedDecks, []),
  /** Écriture venue de la synchronisation : garde les dates reçues et ne crée pas de suppression. */
  applySyncedDecks: (decks: SavedDeck[], settledDeletions: string[]) => {
    write(KEYS.decks, decks);
    const settled = new Set(settledDeletions);
    write(KEYS.deletedDecks, read<DeckDeletion[]>(KEYS.deletedDecks, []).filter((x) => !settled.has(x.id)));
    window.dispatchEvent(new Event(DECKS_SYNCED));
    mirrorForCampaign();
  },
  getLastCode: () => read<string>(KEYS.lastCode, ""),
  setLastCode: (code: string) => write(KEYS.lastCode, code),
  getSession: () => read<LastSession | null>(KEYS.session, null),
  setSession: (session: LastSession | null) => write(KEYS.session, session),
  getSelectedDeck: () => read<string | null>(KEYS.selectedDeck, null),
  setSelectedDeck: (id: string | null) => write(KEYS.selectedDeck, id),
  /** Langue des cartes (code Scryfall), le français par défaut. */
  getCardLang: () => read<string>(KEYS.cardLang, "fr"),
  setCardLang: (lang: string) => write(KEYS.cardLang, lang),
  /** Choisir soi-même les sources de mana en lançant un sort (activé par défaut). */
  getManualMana: () => read<boolean>(KEYS.manualMana, true),
  setManualMana: (on: boolean) => write(KEYS.manualMana, on),
  /** Ouvrir ses salles d'attente au groupe (liste des parties ouvertes + Discord). Désactivé par défaut : une partie solo contre des bots n'est jamais annoncée. */
  getOpenRoom: () => read<boolean>(KEYS.openRoom, false),
  setOpenRoom: (on: boolean) => write(KEYS.openRoom, on),
  /** Connexion au groupe, jeton déchiffré. Un ancien jeton en clair est chiffré au passage. */
  getCentral: (): CentralSettings | null => {
    const brut = read<CentralSettings | null>(KEYS.central, null);
    if (!brut) return null;
    const token = desceller(brut.token);
    if (token === null) return null;
    if (!brut.token.startsWith(CHIFFRE)) {
      const scelle = sceller(token);
      if (scelle !== token) write(KEYS.central, { ...brut, token: scelle });
    }
    return { ...brut, token };
  },
  setCentral: (central: CentralSettings | null) => {
    write(KEYS.central, central ? { ...central, token: sceller(central.token) } : null);
    mirrorForCampaign();
  },
};
