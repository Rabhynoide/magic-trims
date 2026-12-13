import type { CardImages, LocalizedCard } from "./types.js";

/**
 * Traductions de cartes échangées entre les applis d'une même partie (par
 * l'hôte) : chaque joueur partage ce qu'il a déjà trouvé sur Scryfall, pour
 * que les autres n'aient pas à le redemander. Clé : identifiant de
 * l'impression (`CardData.id`) ; `null` = jamais imprimée dans cette langue.
 * Le moteur ne lit jamais ces textes (seul l'Oracle anglais compte).
 */
export type SharedTranslations = Record<string, LocalizedCard | null>;

export interface TranslationsPage {
  cards: SharedTranslations;
  /** Date de la dernière traduction de la page : à redonner comme `depuis` pour la suite. */
  since: number;
  /** Il reste des changements après cette page : redemander tout de suite. */
  more: boolean;
  /** Changements restants après cette page (pour une barre de progression). */
  remaining: number;
}

export interface TranslationStats {
  /** Cartes à traduire connues du serveur. */
  catalog: number;
  /** Traductions trouvées. */
  translated: number;
  /** Cartes sans version dans cette langue (restent en anglais). */
  none: number;
  /** Cartes pas encore cherchées. */
  pending: number;
}

/** Cartes par message (un deck tient en deux ou trois messages). */
export const TRANSLATIONS_PER_MESSAGE = 50;

const MAX_ID = 64;
const MAX_NAME = 200;
const MAX_TYPE = 200;
const MAX_TEXT = 4000;
const MAX_FACES = 4;

const isLang = (lang: unknown): lang is string => typeof lang === "string" && /^[a-z]{2,3}$/.test(lang);

function str(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

/**
 * Hôtes d'images acceptés : Scryfall, plus quelques hébergeurs courants pour l'illustration d'une carte
 * saisie à la main (administration du serveur). Un lien vers un autre hôte ne fait rien charger ; la même
 * liste figure dans la politique de sécurité de l'appli (`img-src`, `renderer/index.html`).
 */
export const HOTES_IMAGES = ["cards.scryfall.io", "cdn.discordapp.com", "media.discordapp.net", "i.imgur.com", "www.magic-ville.com", "magic-ville.com", "smfcorp.net", "www.smfcorp.net"];

/** Image intégrée (carte saisie à la main, `data:`) : png, jpeg ou webp, 400 000 caractères au plus (≈ 300 Ko). */
export const MAX_IMAGE_DONNEES = 400_000;
const IMAGE_DONNEES = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

function imageUrl(value: unknown): string | undefined {
  if (typeof value === "string" && value.length <= MAX_IMAGE_DONNEES && IMAGE_DONNEES.test(value)) return value;
  if (typeof value !== "string" || value.length > 500) return undefined;
  const m = /^https:\/\/([\w.-]+)\/[\w./%~+-]+(\?[\w=&.%-]*)?$/.exec(value);
  return m && HOTES_IMAGES.includes(m[1]!) ? value : undefined;
}

function cleanImages(raw: unknown): CardImages | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const small = imageUrl(r.small);
  const normal = imageUrl(r.normal);
  const large = imageUrl(r.large);
  if (!small || !normal || !large) return undefined;
  const images: CardImages = { small, normal, large };
  const artCrop = imageUrl(r.artCrop);
  if (artCrop) images.artCrop = artCrop;
  return images;
}

/** Une traduction reçue d'un autre joueur, réduite aux champs attendus (`undefined` si elle est mal formée). */
function cleanLocalizedCard(raw: unknown, lang: string): LocalizedCard | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, MAX_NAME);
  if (r.lang !== lang || !name) return undefined;
  const card: LocalizedCard = { lang, name };
  const typeLine = str(r.typeLine, MAX_TYPE);
  if (typeLine) card.typeLine = typeLine;
  const oracleText = str(r.oracleText, MAX_TEXT);
  if (oracleText) card.oracleText = oracleText;
  const image = cleanImages(r.image);
  if (image) card.image = image;
  if (Array.isArray(r.faces) && r.faces.length > 0 && r.faces.length <= MAX_FACES) {
    const faces: NonNullable<LocalizedCard["faces"]> = [];
    for (const f of r.faces as unknown[]) {
      if (!f || typeof f !== "object") return undefined;
      const fr = f as Record<string, unknown>;
      const faceName = str(fr.name, MAX_NAME);
      if (!faceName) return undefined;
      const face: NonNullable<LocalizedCard["faces"]>[number] = { name: faceName };
      const t = str(fr.typeLine, MAX_TYPE);
      if (t) face.typeLine = t;
      const o = str(fr.oracleText, MAX_TEXT);
      if (o) face.oracleText = o;
      const i = cleanImages(fr.image);
      if (i) face.image = i;
      faces.push(face);
    }
    card.faces = faces;
  }
  return card;
}

/**
 * Lot de traductions reçu : langue valide, au plus `TRANSLATIONS_PER_MESSAGE`
 * cartes ; les entrées mal formées sont ignorées. `null` si le lot entier est
 * inutilisable.
 */
export function cleanTranslations(lang: unknown, cards: unknown): { lang: string; cards: SharedTranslations } | null {
  if (!isLang(lang) || !cards || typeof cards !== "object" || Array.isArray(cards)) return null;
  const entries = Object.entries(cards as Record<string, unknown>);
  if (entries.length > TRANSLATIONS_PER_MESSAGE) return null;
  const result: SharedTranslations = {};
  for (const [id, value] of entries) {
    if (id.length === 0 || id.length > MAX_ID || !/^[\w-]+$/.test(id)) continue;
    if (value === null) result[id] = null;
    else {
      const card = cleanLocalizedCard(value, lang);
      if (card) result[id] = card;
    }
  }
  return { lang, cards: result };
}

/** Découpe des traductions en lots d'au plus `TRANSLATIONS_PER_MESSAGE` cartes. */
export function chunkTranslations(cards: SharedTranslations): SharedTranslations[] {
  const entries = Object.entries(cards);
  const chunks: SharedTranslations[] = [];
  for (let i = 0; i < entries.length; i += TRANSLATIONS_PER_MESSAGE) {
    chunks.push(Object.fromEntries(entries.slice(i, i + TRANSLATIONS_PER_MESSAGE)));
  }
  return chunks;
}

/**
 * Réserve de traductions d'une partie, tenue par l'hôte. `add` renvoie les
 * entrées nouvelles (à transmettre aux autres joueurs) : une traduction
 * remplace un `null`, jamais l'inverse.
 */
export class TranslationPool {
  private readonly entries = new Map<string, LocalizedCard | null>();
  constructor(private readonly max = 20_000) {}

  get size(): number {
    return this.entries.size;
  }

  add(lang: string, cards: SharedTranslations): SharedTranslations {
    const added: SharedTranslations = {};
    for (const [id, value] of Object.entries(cards)) {
      const key = `${lang}:${id}`;
      const known = this.entries.get(key);
      if (known !== undefined && (known !== null || value === null)) continue;
      if (known === undefined && this.entries.size >= this.max) continue;
      this.entries.set(key, value);
      added[id] = value;
    }
    return added;
  }

  /** Toutes les traductions, par langue. */
  byLang(): Map<string, SharedTranslations> {
    const result = new Map<string, SharedTranslations>();
    for (const [key, value] of this.entries) {
      const sep = key.indexOf(":");
      const lang = key.slice(0, sep);
      let cards = result.get(lang);
      if (!cards) result.set(lang, (cards = {}));
      cards[key.slice(sep + 1)] = value;
    }
    return result;
  }
}
