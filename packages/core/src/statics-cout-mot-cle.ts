/**
 * Mots-clés qui donnent un autre coût de lancement, avec une condition ou un permanent à renvoyer (118.9) :
 * sournoiserie (sneak, 702.190), chaos (mayhem, 702.187), course libre (freerunning, 702.173), lancer de toile (web-slinging, 702.188).
 *
 * Lus sur la carte (« Sneak {1}{B} », « Freerunning—Return a blue creature you control to its owner's hand »), ou donnés par un permanent
 * (« Assassin spells you cast have freerunning {B}{B} », statique `grantAltKeyword`). Payés par `castSpell` (`castAlt`, `altPay`).
 */
import type { AltPart } from "./effects-types-sorts.js";
import { lireMorceau } from "./morceaux-cout.js";
import type { StaticAbility } from "./statics-types.js";
import { staticsOf } from "./statics-acces.js";
import { isActivePlayer } from "./modes.js";
import { typeLineHasCreatureType } from "./statics-couts.js";
import type { AltKeyword } from "./statics-lecture-mots-cles-cout.js";
import type { CardData, CardInstance, GameState, PlayerId } from "./types.js";

export type { AltKeyword };
export const ALT_KEYWORDS: readonly AltKeyword[] = ["sneak", "mayhem", "freerunning", "web-slinging"];

/** Nom affiché (menu, journal, erreurs). */
export const ALT_KEYWORD_FR: Record<AltKeyword, string> = { sneak: "sournoiserie (sneak)", mayhem: "chaos (mayhem)", freerunning: "course libre (freerunning)", "web-slinging": "lancer de toile (web-slinging)" };

/** Titre dans la fiche de la carte. */
export const ALT_KEYWORD_TITRE: Record<AltKeyword, string> = { sneak: "Sournoiserie", mayhem: "Chaos", freerunning: "Course libre", "web-slinging": "Lancer de toile" };

export interface AltKeywordCost {
  mana: string;
  /** Ce qu'il faut payer d'autre : la créature renvoyée en main (sneak, web-slinging, Escape Detection). */
  parts: AltPart[];
}

export function isAltKeyword(kind: string | undefined): kind is AltKeyword {
  return !!kind && (ALT_KEYWORDS as readonly string[]).includes(kind);
}

/** 702.190a : un attaquant non bloqué ; 702.188a : une créature engagée. */
function partsOf(kind: AltKeyword): AltPart[] {
  if (kind === "sneak") return [{ kind: "bounce", count: 1, filter: { types: ["creature"], notTypes: [], controller: "you", state: "unblocked" } }];
  if (kind === "web-slinging") return [{ kind: "bounce", count: 1, filter: { types: ["creature"], notTypes: [], controller: "you", state: "tapped" } }];
  return [];
}

/** Le coût imprimé sur la carte, ou `null`. */
export function printedAltKeyword(oracleText: string, kind: AltKeyword): AltKeywordCost | null {
  const m = new RegExp(`^${kind}(?: ((?:\\{[^}]+\\})+)|\\s*[—–]\\s*([^(\\n]+?)\\.?)\\s*(?:\\(.*\\))?$`, "im").exec(oracleText);
  if (!m) return null;
  if (m[1]) return { mana: m[1], parts: partsOf(kind) };
  const autre = lireMorceau(m[2]!);
  return autre?.k === "part" && !autre.mvX ? { mana: "{0}", parts: [...partsOf(kind), autre.part] } : null;
}

/** 702.187c : « Mayhem » sans coût, sur un terrain (Oscorp Industries). */
export function hasPlainMayhem(data: CardData | undefined, faceIndex = 0): boolean {
  return /^Mayhem\s*(?:\(.*\))?$/m.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
}

/** 702.187b : la carte est dans le cimetière de ce joueur, qui l'a défaussée ce tour (400.7 : le même objet). */
export function discardedThisTurn(g: GameState, card: CardInstance, playerId: PlayerId): boolean {
  return card.zone === "graveyard" && card.ownerId === playerId && card.graveyardCause?.kind === "discard" && card.graveyardCause.turn === g.turn.number;
}

type Grant = Extract<StaticAbility, { kind: "grantAltKeyword" }>;

function grantFits(s: Grant, card: CardInstance, data: CardData, faceIndex: number): boolean {
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  if (/\bLand\b/.test(typeLine)) return false;
  if (s.graveyard && card.zone !== "graveyard") return false;
  if (s.type && !new RegExp(`\\b${s.type}\\b`, "i").test(typeLine)) return false;
  if (s.subtype && !typeLineHasCreatureType(typeLine, face?.oracleText ?? data.oracleText, s.subtype)) return false;
  return !s.colored || data.colors.length > 0;
}

/** Tous les coûts de ce mot-clé que ce joueur peut payer pour cette carte : l'imprimé, puis ceux que donnent ses permanents (702.34e par analogie : un seul est choisi). */
export function altKeywordCosts(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, kind: AltKeyword): AltKeywordCost[] {
  const data = g.cardData[card.cardId];
  if (!data) return [];
  const out: AltKeywordCost[] = [];
  const printed = printedAltKeyword(data.faces?.[faceIndex]?.oracleText ?? data.oracleText, kind);
  if (printed) out.push(printed);
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) {
      if (s.kind !== "grantAltKeyword" || s.keyword !== kind || !grantFits(s, card, data, faceIndex)) continue;
      const mana = s.cost ?? data.faces?.[faceIndex]?.manaCost ?? data.manaCost;
      if (mana && !out.some((o) => o.mana === mana)) out.push({ mana, parts: partsOf(kind) });
    }
  }
  return out;
}

/** La carte peut-elle se lancer depuis le cimetière pour ce mot-clé ? Mayhem (702.187b) ; Ninja Teen (« You may cast creature spells from your graveyard using their sneak abilities »). */
export function altKeywordFromGraveyard(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, kind: AltKeyword): boolean {
  if (card.zone !== "graveyard" || card.ownerId !== playerId) return false;
  if (kind === "mayhem") return discardedThisTurn(g, card, playerId);
  const typeLine = g.cardData[card.cardId]?.faces?.[faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "";
  return g.players[playerId]!.zones.battlefield.some((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "graveyardAltKeyword" && s.keyword === kind && new RegExp(`\\b${s.type}\\b`, "i").test(typeLine)));
}

/** Pourquoi ce mot-clé ne peut pas servir maintenant, ou `null`. */
export function altKeywordError(g: GameState, playerId: PlayerId, card: CardInstance, kind: AltKeyword): string | null {
  switch (kind) {
    case "sneak":
      return isActivePlayer(g, playerId) && g.turn.step === "declareBlockers" ? null : "Sournoiserie : seulement pendant ton étape de déclaration des bloqueurs (702.190a).";
    case "mayhem":
      return discardedThisTurn(g, card, playerId) ? null : "Chaos : il faut avoir défaussé cette carte ce tour-ci (702.187b).";
    case "freerunning": {
      const dealt = g.players[playerId]!.combatDamageTypes;
      return dealt?.turn === g.turn.number && dealt.freerunning ? null : "Course libre : aucun de tes Assassins ni commandants n'a infligé de blessures de combat à un joueur ce tour (702.173a).";
    }
    case "web-slinging":
      return null;
  }
}
