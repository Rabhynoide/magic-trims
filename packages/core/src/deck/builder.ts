import { identiteDuDeck } from "../couleur-du-commandant.js";
import type { CardData } from "../types.js";
import { foldName } from "./scryfall.js";
import { parseDeckList, type DeckEntry } from "./parse.js";
import type { ResolvedDeck } from "./resolve.js";
import { CARD_ROLES, cardRoles } from "./roles.js";
import { CARD_TYPE_GROUPS, cardTypeGroup } from "./support.js";
import { canPairCommanders, maxCopies } from "./validate.js";

/**
 * Deck en cours d'édition : fonctions pures (chaque opération rend un nouveau deck, l'annulation garde les anciens).
 *
 * Tout ce que `ResolvedDeck` ne sait pas dire (catégories, réserve, notes) est écrit dans la liste texte du deck
 * (`builderText`, format d'Archidekt) : la synchronisation entre PC et le partage la transportent déjà.
 */
export type BuilderZone = "commander" | "main" | "maybe";

export interface BuilderEntry {
  card: CardData;
  quantity: number;
  zone: BuilderZone;
  /** Catégories posées par le joueur (la première est la principale). */
  categories: string[];
}

export interface BuilderDeck {
  name: string;
  notes: string;
  entries: BuilderEntry[];
  /** Lignes de la réserve dont la carte n'a pas pu être cherchée (hors ligne) : réécrites telles quelles. */
  unresolved: string[];
}

export const EMPTY_BUILDER: BuilderDeck = { name: "", notes: "", entries: [], unresolved: [] };
export const MAX_CATEGORY_LENGTH = 30;
/** Limite d'exemplaires d'une ligne acceptée par l'hôte d'une partie. */
const MAX_QUANTITY = 100;

export const entryKey = (e: Pick<BuilderEntry, "zone" | "card">): string => `${e.zone}:${e.card.id}`;
export const zoneCount = (deck: BuilderDeck, zone: BuilderZone): number =>
  deck.entries.reduce((n, e) => (e.zone === zone ? n + e.quantity : n), 0);
/** Cartes du deck, commandants compris et réserve exclue. */
export const deckCount = (deck: BuilderDeck): number => zoneCount(deck, "commander") + zoneCount(deck, "main");

/** Nom de catégorie sûr dans la liste texte (pas de crochets, d'accolades ni de virgules). */
export function cleanCategory(name: string): string {
  return name.replace(/[[\]{},^#]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_LENGTH);
}

const NOTE_PREFIX = "#note:";

/** Ouvre un deck enregistré : cartes déjà connues, catégories et notes relues dans le texte ; `maybe` : réserve à chercher. */
export function openBuilder(name: string, deck: ResolvedDeck, text: string): { deck: BuilderDeck; maybe: DeckEntry[] } {
  const parsed = parseDeckList(text);
  const categories = new Map<string, string[]>();
  for (const e of [...parsed.commanders, ...parsed.mainboard]) if (e.categories) categories.set(foldName(e.name), e.categories);
  const of = (card: CardData) => [...(categories.get(foldName(card.name)) ?? categories.get(foldName(card.name.split(" // ")[0]!)) ?? [])];
  const entries: BuilderEntry[] = [
    ...deck.commanders.map((card) => ({ card, quantity: 1, zone: "commander" as const, categories: of(card) })),
    ...deck.cards.map(({ card, quantity }) => ({ card, quantity, zone: "main" as const, categories: of(card) })),
  ];
  return { deck: { name, notes: readNotes(text), entries, unresolved: [] }, maybe: parsed.other };
}

/** Ajoute les cartes de la réserve, une fois cherchées (`null` : introuvable, la ligne est gardée). */
export function withMaybe(deck: BuilderDeck, lines: DeckEntry[], cards: (CardData | null)[]): BuilderDeck {
  const entries = [...deck.entries];
  const unresolved = [...deck.unresolved];
  lines.forEach((line, i) => {
    const card = cards[i];
    if (!card) return void unresolved.push(entryLine(line.quantity, line.name, line.set, line.collectorNumber, line.categories ?? []));
    const same = entries.findIndex((e) => e.zone === "maybe" && e.card.id === card.id);
    if (same >= 0) entries[same] = { ...entries[same]!, quantity: entries[same]!.quantity + line.quantity };
    else entries.push({ card, quantity: line.quantity, zone: "maybe", categories: line.categories ?? [] });
  });
  return { ...deck, entries, unresolved };
}

/** Ligne à chercher sur Scryfall pour une carte de la réserve. */
export const maybeLine = (e: DeckEntry): string => entryLine(e.quantity, e.name, e.set, e.collectorNumber, []);

export function toResolvedDeck(deck: BuilderDeck): ResolvedDeck {
  return {
    commanders: deck.entries.filter((e) => e.zone === "commander").map((e) => e.card),
    cards: deck.entries.filter((e) => e.zone === "main").map(({ card, quantity }) => ({ card, quantity })),
  };
}

function entryLine(quantity: number, name: string, set: string | undefined, number: string | undefined, categories: string[]): string {
  const print = set ? ` (${set.toUpperCase()})${number ? ` ${number}` : ""}` : "";
  return `${quantity} ${name}${print}${categories.length > 0 ? ` [${categories.join(",")}]` : ""}`;
}

export type DeckTextFormat = "complet" | "edition" | "simple";

/**
 * Liste texte du deck. « complet » : catégories et notes comprises (c'est ce qui est enregistré, relu aussi par
 * Archidekt) ; « edition » : édition et numéro (Moxfield) ; « simple » : quantité et nom seulement.
 */
export function builderText(deck: BuilderDeck, format: DeckTextFormat = "complet"): string {
  const line = (e: BuilderEntry) =>
    format === "simple"
      ? entryLine(e.quantity, e.card.name, undefined, undefined, [])
      : entryLine(e.quantity, e.card.name, e.card.set, e.card.collectorNumber, format === "complet" ? e.categories : []);
  const block = (title: string, zone: BuilderZone, extra: string[] = []) => {
    const lines = [...deck.entries.filter((e) => e.zone === zone).map(line), ...extra];
    return lines.length > 0 ? [`//${title}\n${lines.join("\n")}`] : [];
  };
  const notes = format === "complet" && deck.notes.trim() ? [deck.notes.trimEnd().split("\n").map((l) => `${NOTE_PREFIX} ${l}`).join("\n")] : [];
  return [...notes, ...block("Commander", "commander"), ...block("Main", "main"), ...block("Maybeboard", "maybe", deck.unresolved)].join("\n\n");
}

function readNotes(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((l) => l.startsWith(NOTE_PREFIX))
    .map((l) => l.slice(NOTE_PREFIX.length).replace(/^ /, ""))
    .join("\n");
}

const map = (deck: BuilderDeck, key: string, change: (e: BuilderEntry) => BuilderEntry | null): BuilderDeck => ({
  ...deck,
  entries: deck.entries.flatMap((e) => {
    if (entryKey(e) !== key) return [e];
    const next = change(e);
    return next ? [next] : [];
  }),
});

/** Ajoute des exemplaires ; une carte déjà là (même dans une autre édition) augmente sa ligne. */
export function addCard(deck: BuilderDeck, card: CardData, zone: BuilderZone = "main", quantity = 1, categories: string[] = []): BuilderDeck {
  if (zone === "commander") return addCommander(deck, card);
  const at = deck.entries.find((e) => e.zone === zone && e.card.id === card.id) ?? deck.entries.find((e) => e.zone === zone && e.card.oracleId === card.oracleId);
  if (at) {
    return map(deck, entryKey(at), (e) => ({
      ...e,
      quantity: Math.min(MAX_QUANTITY, e.quantity + quantity),
      categories: [...new Set([...e.categories, ...categories])],
    }));
  }
  return { ...deck, entries: [...deck.entries, { card, quantity: Math.min(MAX_QUANTITY, quantity), zone, categories }] };
}

/** Nombre d'exemplaires d'une ligne (0 : retirée). Un commandant reste à un exemplaire. */
export function setQuantity(deck: BuilderDeck, key: string, quantity: number): BuilderDeck {
  const n = Math.min(MAX_QUANTITY, Math.max(0, Math.floor(quantity) || 0));
  return map(deck, key, (e) => (n === 0 ? null : e.zone === "commander" ? e : { ...e, quantity: n }));
}

/**
 * Désigne un commandant. Il s'ajoute à un commandant seul s'ils vont ensemble (« Partner », Historique…) ;
 * sinon il prend la place, et les anciens commandants passent dans le deck.
 */
export function addCommander(deck: BuilderDeck, card: CardData): BuilderDeck {
  const current = deck.entries.filter((e) => e.zone === "commander");
  if (current.some((e) => e.card.oracleId === card.oracleId)) return deck;
  const pair = current.length === 1 && canPairCommanders(current[0]!.card, card);
  // La carte quitte le deck et la réserve : elle n'est qu'à un endroit.
  const old = deck.entries.find((e) => e.zone !== "commander" && e.card.oracleId === card.oracleId);
  let rest: BuilderDeck = { ...deck, entries: deck.entries.filter((e) => (e.zone !== "commander" || pair) && e.card.oracleId !== card.oracleId) };
  if (!pair) for (const e of current) rest = addCard(rest, e.card, "main", 1, e.categories);
  const commander: BuilderEntry = { card, quantity: 1, zone: "commander", categories: old?.categories ?? [] };
  const at = rest.entries.filter((e) => e.zone === "commander").length;
  return { ...rest, entries: [...rest.entries.slice(0, at), commander, ...rest.entries.slice(at)] };
}

/** Déplace une ligne entière d'une zone à l'autre. */
export function moveEntry(deck: BuilderDeck, key: string, zone: BuilderZone): BuilderDeck {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.zone === zone) return deck;
  if (zone === "commander") return addCommander(deck, entry.card);
  return addCard(map(deck, key, () => null), entry.card, zone, entry.quantity, entry.categories);
}

export function toggleCategory(deck: BuilderDeck, key: string, category: string): BuilderDeck {
  const name = cleanCategory(category);
  if (!name) return deck;
  return map(deck, key, (e) => ({ ...e, categories: e.categories.includes(name) ? e.categories.filter((c) => c !== name) : [...e.categories, name] }));
}

/** Glisser une carte d'une catégorie vers une autre : elle change de catégorie principale. `null` : sans catégorie. */
export function moveCategory(deck: BuilderDeck, key: string, from: string | null, to: string | null): BuilderDeck {
  return map(deck, key, (e) => ({ ...e, categories: [...(to ? [to] : []), ...e.categories.filter((c) => c !== from && c !== to)] }));
}

/** Renomme une catégorie sur tout le deck (`to` vide : la supprime). */
export function renameCategory(deck: BuilderDeck, from: string, to: string): BuilderDeck {
  const name = cleanCategory(to);
  return {
    ...deck,
    entries: deck.entries.map((e) =>
      e.categories.includes(from) ? { ...e, categories: [...new Set(e.categories.flatMap((c) => (c === from ? (name ? [name] : []) : [c])))] } : e,
    ),
  };
}

/** Change l'édition d'une carte ; fusionne avec la ligne qui a déjà cette édition. */
export function changePrinting(deck: BuilderDeck, key: string, card: CardData): BuilderDeck {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.card.id === card.id || entry.card.oracleId !== card.oracleId) return deck;
  const twin = deck.entries.find((e) => e.zone === entry.zone && e.card.id === card.id);
  if (!twin) return map(deck, key, (e) => ({ ...e, card }));
  return map(map(deck, key, () => null), entryKey(twin), (e) => ({ ...e, quantity: Math.min(MAX_QUANTITY, e.quantity + entry.quantity) }));
}

/** Toutes les catégories du deck, par ordre alphabétique. */
export function allCategories(deck: BuilderDeck): string[] {
  return [...new Set(deck.entries.flatMap((e) => e.categories))].sort((a, b) => a.localeCompare(b, "fr"));
}

/** Problèmes de construction par ligne (hors réserve), pour les signaler sur la carte elle-même. */
export function entryProblems(deck: BuilderDeck): Map<string, string[]> {
  const played = deck.entries.filter((e) => e.zone !== "maybe");
  const identity = identiteDuDeck(played.filter((e) => e.zone === "commander").map((e) => e.card), played.filter((e) => e.zone !== "commander").map((e) => ({ colorIdentity: e.card.colorIdentity, quantity: e.quantity })));
  const hasCommander = played.some((e) => e.zone === "commander");
  const copies = new Map<string, number>();
  for (const e of played) copies.set(e.card.oracleId, (copies.get(e.card.oracleId) ?? 0) + e.quantity);
  const problems = new Map<string, string[]>();
  for (const e of played) {
    const list: string[] = [];
    if (hasCommander && e.card.colorIdentity.some((c) => !identity.has(c))) list.push("Hors de l'identité couleur du commandant");
    if (e.card.commanderLegality === "banned") list.push("Bannie en Commander");
    else if (e.card.commanderLegality === "not_legal") list.push("Non légale en Commander");
    if (copies.get(e.card.oracleId)! > maxCopies(e.card)) list.push("Trop d'exemplaires");
    if (list.length > 0) problems.set(entryKey(e), list);
  }
  return problems;
}

export const GROUPINGS = [
  { id: "type", label: "Type" },
  { id: "category", label: "Mes catégories" },
  { id: "role", label: "Rôle" },
  { id: "mv", label: "Valeur de mana" },
  { id: "color", label: "Couleur" },
  { id: "none", label: "Aucun" },
] as const;
export type Grouping = (typeof GROUPINGS)[number]["id"];

export const SORTINGS = [
  { id: "name", label: "Nom" },
  { id: "mv", label: "Valeur de mana" },
  { id: "color", label: "Couleur" },
  { id: "type", label: "Type" },
] as const;
export type Sorting = (typeof SORTINGS)[number]["id"];

export interface BuilderGroup {
  id: string;
  label: string;
  /** Nom de la catégorie (groupement « Mes catégories ») ; `null` : sans catégorie ou autre groupement. */
  category: string | null;
  entries: BuilderEntry[];
  count: number;
}

const COLOR_GROUPS: [string, string][] = [["W", "Blanc"], ["U", "Bleu"], ["B", "Noir"], ["R", "Rouge"], ["G", "Vert"], ["M", "Multicolore"], ["C", "Incolore"], ["L", "Terrains"]];
const isLand = (card: CardData) => cardTypeGroup(card.typeLine) === "land";
const colorGroup = (card: CardData) => (isLand(card) ? "L" : card.colors.length > 1 ? "M" : (card.colors[0] ?? "C"));

/** Groupe d'une ligne : identifiant et rang d'affichage. */
function groupOf(e: BuilderEntry, by: Grouping): { id: string; label: string; rank: number; category?: string } {
  if (by === "type") {
    const i = CARD_TYPE_GROUPS.findIndex((g) => g.id === cardTypeGroup(e.card.typeLine));
    return { id: CARD_TYPE_GROUPS[i]!.id, label: CARD_TYPE_GROUPS[i]!.label, rank: i };
  }
  if (by === "category") {
    const category = e.categories[0];
    return category ? { id: `c:${category}`, label: category, rank: 0, category } : { id: "sans", label: "Sans catégorie", rank: 1 };
  }
  if (by === "role") {
    const role = cardRoles(e.card)[0];
    const i = CARD_ROLES.findIndex((r) => r.id === role);
    return i >= 0 ? { id: CARD_ROLES[i]!.id, label: CARD_ROLES[i]!.label, rank: i === 0 ? 99 : i } : { id: "autres", label: "Autres cartes", rank: 98 };
  }
  if (by === "mv") {
    if (isLand(e.card)) return { id: "land", label: "Terrains", rank: 99 };
    const mv = Math.min(7, Math.floor(e.card.manaValue));
    return { id: `mv${mv}`, label: mv === 7 ? "7 et plus" : String(mv), rank: mv };
  }
  if (by === "color") {
    const i = COLOR_GROUPS.findIndex(([c]) => c === colorGroup(e.card));
    return { id: COLOR_GROUPS[i]![0], label: COLOR_GROUPS[i]![1], rank: i };
  }
  return { id: "tout", label: "Cartes", rank: 0 };
}

/** Lignes d'une zone, groupées et triées. `nameOf` : nom affiché (langue du joueur), pour l'ordre alphabétique. */
export function groupEntries(entries: BuilderEntry[], by: Grouping, sort: Sorting, nameOf: (card: CardData) => string = (c) => c.name): BuilderGroup[] {
  const groups = new Map<string, BuilderGroup & { rank: number }>();
  for (const e of entries) {
    const g = groupOf(e, by);
    let group = groups.get(g.id);
    if (!group) groups.set(g.id, (group = { id: g.id, label: g.label, category: g.category ?? null, rank: g.rank, entries: [], count: 0 }));
    group.entries.push(e);
    group.count += e.quantity;
  }
  const value = (e: BuilderEntry): number =>
    sort === "mv"
      ? e.card.manaValue
      : sort === "color"
        ? COLOR_GROUPS.findIndex(([c]) => c === colorGroup(e.card))
        : sort === "type"
          ? CARD_TYPE_GROUPS.findIndex((g) => g.id === cardTypeGroup(e.card.typeLine))
          : 0;
  for (const g of groups.values()) g.entries.sort((a, b) => value(a) - value(b) || nameOf(a.card).localeCompare(nameOf(b.card), "fr"));
  return [...groups.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, "fr"));
}
