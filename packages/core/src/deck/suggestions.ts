import { identiteDuDeck } from "../couleur-du-commandant.js";
import type { CardData } from "../types.js";
import { deckCount, type BuilderDeck } from "./builder.js";
import { COMBOS } from "./combos.js";
import { deckComposition, MANA_COLORS, type ManaColor } from "./composition.js";
import { cardTypeGroup } from "./support.js";

/** Aides de l'éditeur de deck : pistes de recherche, combos presque complets, terrains de base, probabilités. */

export interface DeckTheme {
  id: string;
  label: string;
  /** Requête Scryfall de la piste (sans l'identité ni la légalité, ajoutées par la recherche). */
  query: string;
}

/** Thèmes reconnus dans le texte du commandant. */
const THEMES: (DeckTheme & { sign: RegExp })[] = [
  { id: "tokens", label: "Jetons", sign: /\btokens?\b/i, query: "o:create o:token" },
  { id: "counters", label: "Marqueurs +1/+1", sign: /\+1\/\+1 counter/i, query: 'o:"+1/+1 counter"' },
  { id: "graveyard", label: "Cimetière", sign: /\byour graveyard\b/i, query: 'o:"from your graveyard"' },
  { id: "artifacts", label: "Artefacts", sign: /\bartifacts?\b/i, query: '(o:"artifact you control" or o:"artifacts you control")' },
  { id: "enchantments", label: "Enchantements", sign: /\benchantments?\b/i, query: '(o:"enchantment you control" or o:"enchantments you control" or o:"enchantment spell")' },
  { id: "spells", label: "Éphémères et rituels", sign: /\binstants? (?:or|and) sorcer|\bnoncreature spell/i, query: '(o:"instant or sorcery" or o:"noncreature spell")' },
  { id: "life", label: "Gain de points de vie", sign: /\bgains? [^.]*\blife\b|\blifelink\b/i, query: 'o:"whenever you gain life"' },
  { id: "sacrifice", label: "Sacrifice et morts", sign: /\bsacrifices?\b|\bdies\b/i, query: "o:whenever (o:dies or o:sacrifice)" },
  { id: "lands", label: "Terrains", sign: /\blandfall\b|\blands? [^.]*\benters?\b|\badditional lands?\b/i, query: '(o:landfall or o:"land you control enters" or o:"additional land")' },
  { id: "draw", label: "Pioche", sign: /\bwhenever you draw\b/i, query: 'o:"whenever you draw"' },
  { id: "equipment", label: "Équipements et auras", sign: /\bequip(?:ment|ped)\b|\bauras?\b/i, query: "(t:equipment or t:aura)" },
  { id: "attack", label: "Attaque", sign: /\bwhenever [^.]*\battacks?\b/i, query: '(o:"additional combat phase" or o:"attacking creatures" or o:"whenever you attack")' },
  { id: "blink", label: "Exil et retour", sign: /\bexile [^.]*\breturn\b/i, query: 'o:exile o:"to the battlefield under"' },
];

const creatureTypes = (card: CardData): string[] => (/\bCreature\b/.test(card.typeLine) ? ((card.typeLine.split("//")[0]!.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)) : []);

/** Pistes pour ce deck : thèmes du commandant, puis types de créature très présents (ou nommés par le commandant). */
export function deckThemes(deck: BuilderDeck): DeckTheme[] {
  const commanders = deck.entries.filter((e) => e.zone === "commander").map((e) => e.card);
  const text = commanders.map((c) => c.oracleText.replace(/\([^)]*\)/g, "")).join("\n");
  const themes: DeckTheme[] = THEMES.filter((t) => t.sign.test(text)).map(({ id, label, query }) => ({ id, label, query }));
  const counts = new Map<string, number>();
  for (const e of deck.entries) if (e.zone !== "maybe") for (const t of creatureTypes(e.card)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tribes = [...counts].filter(([t, n]) => t !== "Human" && (n >= 6 || new RegExp(`\\b${t}s?\\b`, "i").test(text))).sort((a, b) => b[1] - a[1]);
  for (const [t] of tribes.slice(0, 3)) themes.push({ id: `type-${t}`, label: `Type ${t}`, query: `(t:"${t}" or o:"${t}")` });
  return themes;
}

export interface ComboHint {
  cards: string[];
  /** Carte absente du deck ; `null` : combo complet. */
  missing: string | null;
  /** Force d'après Commander Spellbook : le combo monte la tranche du deck à 4 (R) ou 3 (S, P). */
  bracket: 3 | 4;
}

/** Combos de 2 ou 3 cartes complets dans le deck, ou à une carte près (Commander Spellbook). */
export function deckCombos(cards: Pick<CardData, "name">[]): ComboHint[] {
  const names = new Set(cards.flatMap((c) => [c.name, ...c.name.split(" // ")]));
  const found: ComboHint[] = [];
  for (const line of COMBOS) {
    const [tag, ...combo] = line.split("|");
    const absent = combo.filter((n) => !names.has(n));
    if (absent.length > 1) continue;
    found.push({ cards: combo, missing: absent[0] ?? null, bracket: tag === "R" ? 4 : 3 });
  }
  // Complets d'abord, puis ceux qui demandent le moins de cartes en tout.
  return found.sort((a, b) => Number(a.missing !== null) - Number(b.missing !== null) || a.cards.length - b.cards.length);
}

export const BASIC_LANDS: Record<ManaColor | "C", string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest", C: "Wastes" };

/** Terrains de base du deck, par couleur (toutes éditions confondues). */
export function basicCounts(deck: BuilderDeck): Record<ManaColor | "C", number> {
  const counts = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const e of deck.entries) {
    if (e.zone !== "main") continue;
    for (const [c, name] of Object.entries(BASIC_LANDS)) if (e.card.name === name) counts[c as ManaColor] += e.quantity;
  }
  return counts;
}

/**
 * Répartit `total` terrains de base selon les symboles de couleur des coûts du deck, au moins un par couleur
 * de l'identité s'il y a la place. Sans symbole, à parts égales ; commandant incolore : des Étendues (Wastes).
 */
export function splitBasics(deck: BuilderDeck, total: number): Record<ManaColor | "C", number> {
  const result = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const played = deck.entries.filter((e) => e.zone !== "maybe");
  const identity = identiteDuDeck(played.filter((e) => e.zone === "commander").map((e) => e.card), played.filter((e) => e.zone !== "commander").map((e) => ({ colorIdentity: e.card.colorIdentity, quantity: e.quantity })));
  const pips = deckComposition(played).pips;
  const hasCommander = played.some((e) => e.zone === "commander");
  const colors = MANA_COLORS.filter((c) => (hasCommander ? identity.has(c) : pips[c] > 0));
  const n = Math.max(0, Math.floor(total));
  if (colors.length === 0) return { ...result, C: n };
  // Un symbole de plus par couleur : une couleur sans coût garde une petite part.
  const weight = (c: ManaColor) => pips[c] + 1;
  const sum = colors.reduce((s, c) => s + weight(c), 0);
  const shares = colors.map((c) => ({ c, exact: (n * weight(c)) / sum }));
  for (const s of shares) result[s.c] = Math.floor(s.exact);
  let left = n - shares.reduce((s, x) => s + Math.floor(x.exact), 0);
  for (const s of [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) result[s.c]++;
  if (n >= colors.length) {
    for (const c of colors) {
      if (result[c] > 0) continue;
      const richest = colors.reduce((a, b) => (result[b] > result[a] ? b : a));
      result[richest]--;
      result[c]++;
    }
  }
  return result;
}

/** Terrains de base à mettre pour arriver à 100 cartes en gardant les autres. */
export function basicsToFill(deck: BuilderDeck): number {
  const now = Object.values(basicCounts(deck)).reduce((a, b) => a + b, 0);
  return Math.max(0, 100 - (deckCount(deck) - now));
}

/** Terrains de base proposés pour un deck qui n'en a pas encore : 37 terrains en tout, sans dépasser 100 cartes. */
export function basicsProposed(deck: BuilderDeck): number {
  const lands = deck.entries.reduce((n, e) => (e.zone === "main" && cardTypeGroup(e.card.typeLine) === "land" ? n + e.quantity : n), 0);
  const basics = Object.values(basicCounts(deck)).reduce((a, b) => a + b, 0);
  return Math.min(basicsToFill(deck), Math.max(0, 37 - (lands - basics)));
}

const logFactorial = (n: number): number => {
  let sum = 0;
  for (let i = 2; i <= n; i++) sum += Math.log(i);
  return sum;
};
const logChoose = (n: number, k: number): number => (k < 0 || k > n ? -Infinity : logFactorial(n) - logFactorial(k) - logFactorial(n - k));

/** Probabilité d'avoir au moins `wanted` cartes parmi `hits` en voyant `seen` cartes d'une bibliothèque de `size` (loi hypergéométrique). */
export function drawChance(size: number, hits: number, seen: number, wanted: number): number {
  if (wanted <= 0) return 1;
  const n = Math.min(seen, size);
  const k = Math.min(hits, size);
  let p = 0;
  for (let i = wanted; i <= Math.min(n, k); i++) p += Math.exp(logChoose(k, i) + logChoose(size - k, n - i) - logChoose(size, n));
  return Math.min(1, p);
}
