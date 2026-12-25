import type { CardData } from "../types.js";
import { producedColors } from "./composition.js";

/**
 * Rôles d'une carte dans un deck Commander (accélération, pioche, gestion…), estimés d'après son texte Oracle.
 * Sert seulement à ranger et à compter les cartes dans l'éditeur de deck : le moteur de jeu ne s'en sert pas,
 * et une carte mal classée se corrige avec une catégorie posée par le joueur.
 */
export const CARD_ROLES = [
  { id: "land", label: "Terrains", range: [35, 38], otag: null },
  { id: "ramp", label: "Accélération de mana", range: [8, 12], otag: "ramp" },
  { id: "draw", label: "Pioche", range: [8, 12], otag: "draw" },
  { id: "removal", label: "Gestion ciblée", range: [6, 10], otag: "spot-removal" },
  { id: "wipe", label: "Balayage", range: [2, 4], otag: "board-wipe" },
  { id: "counter", label: "Contresorts", range: null, otag: "counterspell" },
  { id: "tutor", label: "Recherche de cartes", range: null, otag: "tutor" },
  { id: "recursion", label: "Retour du cimetière", range: null, otag: "recursion" },
  { id: "protection", label: "Protection", range: null, otag: "protects-permanent" },
  { id: "graveyardHate", label: "Anti-cimetière", range: null, otag: "graveyard-hate" },
  { id: "sacrifice", label: "Moyens de sacrifier", range: null, otag: "sacrifice-outlet" },
  { id: "anthem", label: "Bonus à l'équipe", range: null, otag: "anthem" },
] as const satisfies readonly { id: string; label: string; range: readonly [number, number] | null; otag: string | null }[];

export type CardRole = (typeof CARD_ROLES)[number]["id"];

type RoleCard = Pick<CardData, "typeLine" | "oracleText">;

const REMOVAL =
  /\b(?:destroy|exile) (?:up to \w+ |another |any number of )?(?:other )?target (?!cards?\b|player|spell)(?![^.]*\bcards? from\b)(?![^.]*\bgraveyard\b)(?![^.,]*\byou (?:control|own)\b)|\bdeals? (?:\d+|x|that much) damage (?:divided as you choose among )?[^.]*\b(?:any target|target (?:[a-z/ -]* )?(?:creature|planeswalker|permanent))|\btarget (?:[a-z]+ )*creature[^.]* gets -\d|\breturn (?:up to \w+ )?target (?:[a-z, ]*)(?:creature|permanent|artifact|enchantment)[^.]* to (?:its|their) owner's hand|\bowner of target (?:nonland )?permanent (?:shuffles|puts)|\btarget (?:player|opponent) sacrifices (?:a|an) |\beach opponent sacrifices (?:a|an) (?:creature|nontoken)/i;
const WIPE =
  /\b(?:destroy|exile) (?:all|each) (?:other )?(?:[a-z, -]*)(?:creatures?|permanents?|artifacts?|enchantments?|planeswalkers?)\b|\ball creatures (?:get|have|gain) -|\beach creature gets -|\bdeals? (?:\d+|x|that much) damage to each (?:other )?(?:[a-z]+ )*creature\b|\breturn (?:all|each) (?:[a-z]+ )*(?:creatures?|permanents?)[^.]* to (?:its|their) owners?'? ?s?'? hands?|\beach player sacrifices (?:all|\w+) creatures\b/i;

/** Texte sans les rappels entre parenthèses (« ({T}: Add {G}.) », définitions des mots-clés). */
const sansRappels = (text: string) => text.replace(/\([^)]*\)/g, "");

/** Rôles de la carte ; vide pour une carte qui n'entre dans aucun (menace, synergie…). */
export function cardRoles(card: RoleCard): CardRole[] {
  const front = card.typeLine.split("//")[0] ?? "";
  if (/\bLand\b/.test(front)) return ["land"];
  const text = sansRappels(card.oracleText);
  const roles: CardRole[] = [];
  const landSearch = /search your library for [^.]*\b(?:lands?|plains|island|swamp|mountain|forest)\b[^.]*/i.exec(text)?.[0];
  if (
    producedColors({ typeLine: card.typeLine, oracleText: text }).length > 0 ||
    /\badds? (?:\{[^}]+\}|\w+ (?:additional )?(?:\w+ )?(?:mana|\{))/i.test(text) ||
    (landSearch && /battlefield/i.test(text)) ||
    /\bput (?:a|an|up to \w+|that|those) [^.]*\blands? cards? [^.]*onto the battlefield/i.test(text) ||
    /\bplay (?:an additional land|\w+ additional lands)/i.test(text) ||
    /\bcreate [^.]*\btreasure tokens?/i.test(text) ||
    /\bspells? (?:you cast )?(?:[^.]* )?costs? \{\d\} less to cast/i.test(text.replace(/^This spell costs[^.]*\./gim, ""))
  )
    roles.push("ramp");
  if (/\b(?:you )?(?:may )?draws? (?:a card|cards|\w+ cards|that many cards)/i.test(text.replace(/\b(?:each |target )?opponents? (?:may )?draws? [^.]*/gi, "")) || /\bput (?:\w+ of (?:them|those cards)|that card|those cards|it) into your hand/i.test(text) && !/search your library/i.test(text))
    roles.push("draw");
  const wipe = WIPE.test(text) || /\boverload\b/i.test(text);
  if (wipe) roles.push("wipe");
  if (REMOVAL.test(text)) roles.push("removal");
  if (/\bcounter (?:up to \w+ )?target (?:[a-z, ]* )?(?:spell|ability)/i.test(text)) roles.push("counter");
  if (/search your library for (?!(?:up to \w+ |a |an |\w+ )?(?:basic |snow )*(?:lands?|plains|island|swamp|mountain|forest)\b)/i.test(text)) roles.push("tutor");
  if (/\breturn [^.]*\bfrom (?:your|a|any) graveyard\b|\bput [^.]*\bfrom (?:your|a|any) graveyard (?:onto|into)|\b(?:in|cards in) your graveyard\b[^]*\breturn [^.]*\bto the battlefield|\b(?:cast|play) [^.]*\bfrom your graveyard\b/i.test(text)) roles.push("recursion");
  if (/\b(?:you control|target (?:creature|permanent)[^.]*|equipped creature[^.]*) (?:gains?|has|have) (?:[^.]*\b)?(?:hexproof|indestructible|shroud|protection from|ward)\b|\bphases? out\b/i.test(text)) roles.push("protection");
  if (/\bexile (?:all cards from |all |target player's |each opponent's |target )?(?:[a-z' ]*)\bgraveyards?\b|\bif a card would be put into (?:a|an opponent's) graveyard[^.]*exile/i.test(text)) roles.push("graveyardHate");
  if (/^(?:[^:\n]*, )?sacrifice (?:a|an|another) [^:\n]*:/im.test(text)) roles.push("sacrifice");
  if (/\bcreatures you control (?:[^.]* )?get \+/i.test(text)) roles.push("anthem");
  return roles;
}

export const roleLabel = (role: CardRole): string => CARD_ROLES.find((r) => r.id === role)!.label;

/** Nombre de cartes par rôle (une carte compte dans chacun de ses rôles). */
export function roleCounts(entries: { card: RoleCard; quantity: number }[]): Record<CardRole, number> {
  const counts = Object.fromEntries(CARD_ROLES.map((r) => [r.id, 0])) as Record<CardRole, number>;
  for (const { card, quantity } of entries) for (const role of cardRoles(card)) counts[role] += quantity;
  return counts;
}
