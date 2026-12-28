/**
 * Capacités à mot-clé qu'une créature a réellement, pour les icônes de la table (affichage seulement) :
 * imprimées, données ou perdues comprises (couches 613). Sur une face cachée (708.2), seules les capacités
 * données par un effet existent : la liste ne révèle rien de la carte.
 */
import { hasKeyword, printedRulesText, type CombatKeyword } from "./combat.js";
import { grantedTo } from "./statics-mots-cles.js";
import type { CardInstance, GameState } from "./types.js";

/** Dans l'ordre d'affichage : celles du combat d'abord. */
export const KEYWORD_BADGES = [
  "flying",
  "double strike",
  "first strike",
  "deathtouch",
  "trample",
  "lifelink",
  "menace",
  "reach",
  "vigilance",
  "indestructible",
  "hexproof",
  "shroud",
  "protection",
  "haste",
  "defender",
] as const;

export type KeywordBadgeId = (typeof KEYWORD_BADGES)[number];

export interface KeywordBadge {
  id: KeywordBadgeId;
  /** Protection ou défense talismanique partielle : « black », « multicolored », « everything »… (en anglais). */
  from?: string[];
}

/** L'icône qui représente un mot-clé donné par un effet (« protection from red » : protection). */
export function keywordBadgeId(keyword: string): KeywordBadgeId | null {
  const k = keyword.toLowerCase();
  if (k.startsWith("protection from ")) return "protection";
  if (k.startsWith("hexproof from ")) return "hexproof";
  return (KEYWORD_BADGES as readonly string[]).includes(k) ? (k as KeywordBadgeId) : null;
}

const capitalize = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1)) as CombatKeyword;

/** Les qualités citées par les lignes « Protection from … » ou « Hexproof from … », et un mot-clé nu s'il y en a un. */
function readQualities(text: string, granted: string[], keyword: "protection" | "hexproof"): { from: string[]; bare: boolean } {
  const from = new Set<string>();
  let bare = false;
  const lines = text.split("\n").map((l) => l.replace(/\([^)]*\)/g, "").trim());
  // Une phrase (avec un point) cite le mot-clé sans le donner.
  const parts = [...lines.filter((l) => !l.includes(".")).flatMap((l) => l.split(/[,;]\s*(?=(?:[a-z]+ ?){1,3}(?:from |$|[,;]))/i)), ...granted];
  for (const part of parts) {
    const p = part.trim().toLowerCase();
    if (p === keyword) bare = true;
    if (!p.startsWith(`${keyword} from `)) continue;
    for (const q of p.slice(keyword.length + 6).split(/,? and (?:from )?|, (?:from )?/)) if (q.trim()) from.add(q.trim());
  }
  return { from: [...from], bare };
}

export function keywordBadges(g: GameState, card: CardInstance): KeywordBadge[] {
  const text = printedRulesText(g, card);
  const granted = grantedTo(g, card).keywords;
  const out: KeywordBadge[] = [];
  for (const id of KEYWORD_BADGES) {
    if (id === "protection") {
      const { from } = readQualities(text, granted, "protection");
      if (from.length > 0) out.push({ id, from });
    } else if (id === "hexproof") {
      // « Hexproof from black » n'est pas la défense talismanique entière (702.11d), même si Scryfall liste « Hexproof ».
      const { from, bare } = readQualities(text, granted, "hexproof");
      if (from.length > 0 && !bare) out.push({ id, from });
      else if (hasKeyword(g, card, "Hexproof")) out.push({ id });
    } else if (hasKeyword(g, card, capitalize(id))) {
      // La double initiative comprend l'initiative (702.4) : une seule icône.
      if (id === "first strike" && out.some((b) => b.id === "double strike")) continue;
      out.push({ id });
    }
  }
  return out;
}
