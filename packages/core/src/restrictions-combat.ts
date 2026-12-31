/**
 * Restrictions de combat données en mot-clé (508.1c, 509.1b) : la phrase Oracle elle-même, en minuscules, sert de mot-clé
 * (« can't be blocked by creatures with power 3 or greater », « can't be blocked except by walls », « can't block detectives »,
 * « can block only creatures with flying », « can't be blocked by more than one creature », « can't attack alone »).
 * Une Aura, un Équipement, un groupe ou un effet jusqu'à la fin du tour la donnent ; `combat.ts` la relit par `lireRestriction`.
 */
import { parseBlockerMatch } from "./statics-filtres.js";
import type { BlockerMatch } from "./statics-types.js";
import { NUMBER_WORDS } from "./text.js";

/** « Creatures with shadow can be blocked … » : le bloqueur ignore l'ombre de l'attaquant (702.28b, Heartwood Dryad, Aether Web). */
export const BLOCKS_SHADOW = "can block creatures with shadow as though they didn't have shadow";
/** Street Savvy : le bloqueur ignore les marcheurs de terrain (702.14c). */
export const BLOCKS_LANDWALK = "can block creatures with landwalk abilities as though they didn't have those abilities";
/** Sightless Brawler : « can't attack alone » (508.1c). */
export const CANT_ATTACK_ALONE = "can't attack alone";
/** Revoke Privileges : « can't attack, block, or crew Vehicles » (702.122a). */
export const CANT_CREW = "can't crew vehicles";

/** The Black Gate : « can't be blocked by creatures that player controls » (le joueur choisi suit le préfixe). */
export const CANT_BE_BLOCKED_BY_PLAYER_PREFIX = "can't be blocked by creatures of player:";

/** Become the Pilot : bloquable seulement si elle attaque son propriétaire ou un permanent qu'il contrôle. */
export const CANT_BE_BLOCKED_SAUF_PROPRIETAIRE = "can't be blocked unless it's attacking its owner or a permanent its owner controls";

type RestrictionCombat =
  /** Ne peut pas être bloquée par ces créatures (`except` : seulement par elles). */
  | { kind: "bloqueePar"; match: BlockerMatch; except: boolean }
  /** Ne peut pas bloquer ces créatures. */
  | { kind: "bloquePas"; match: BlockerMatch }
  /** Ne peut bloquer que ces créatures. */
  | { kind: "bloqueSeulement"; match: BlockerMatch }
  /** Au plus N bloqueurs. */
  | { kind: "maxBloqueurs"; n: number }
  /** Au moins N bloqueurs. */
  | { kind: "minBloqueurs"; n: number };

/** Les mots qui gardent leur minuscule dans la description d'un groupe de créatures ; les autres sont des types de créature. */
const MOTS = new Set(
  ("creature creatures artifact artifacts enchantment enchantments token tokens land lands with without power toughness or and and/or greater less counter counters on them it a an that are have " +
    "white blue black red green colorless multicolored monocolored legendary nonlegendary nontoken noncreature nonartifact nonwhite nonblue nonblack nonred nongreen snow enchanted equipped modified attacking tapped untapped commander " +
    "flying reach trample haste vigilance menace deathtouch lifelink first double strike defender hexproof indestructible shadow horsemanship fear intimidate the monarch controls").split(" "),
);
const majuscules = (t: string): string => t.toLowerCase().replace(/[a-z][a-z/'-]*/g, (w) => (MOTS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

const lues = new Map<string, RestrictionCombat | null>();

/** Ce que dit un mot-clé de restriction, ou `null` si ce n'en est pas un. */
export function lireRestriction(keyword: string): RestrictionCombat | null {
  if (!keyword.startsWith("can")) return null;
  let r = lues.get(keyword);
  if (r === undefined) lues.set(keyword, (r = lire(keyword)));
  return r;
}

function lire(k: string): RestrictionCombat | null {
  let m: RegExpExecArray | null;
  if ((m = /^can't be blocked by more than (\w+) creatures?$/.exec(k))) return NUMBER_WORDS[m[1]!] ? { kind: "maxBloqueurs", n: NUMBER_WORDS[m[1]!]! } : null;
  if ((m = /^can't be blocked except by (\w+) or more creatures$/.exec(k))) return NUMBER_WORDS[m[1]!] ? { kind: "minBloqueurs", n: NUMBER_WORDS[m[1]!]! } : null;
  if ((m = /^can't be blocked (except )?by ([^#]+)$/.exec(k))) {
    const match = parseBlockerMatch(majuscules(m[2]!));
    return match && { kind: "bloqueePar", match, except: !!m[1] };
  }
  if ((m = /^can't block ([^#]+)$/.exec(k)) && !/^this\b/.test(m[1]!)) {
    const match = parseBlockerMatch(majuscules(m[1]!));
    return match && { kind: "bloquePas", match };
  }
  if ((m = /^can block only (.+)$/.exec(k))) {
    const match = parseBlockerMatch(majuscules(m[1]!));
    return match && { kind: "bloqueSeulement", match };
  }
  return null;
}

/** Un mot de la description qui n'est ni du vocabulaire ni un type écrit avec sa majuscule : on renonce (« creatures of that color »). */
const inconnu = (t: string): boolean => (t.match(/[A-Za-z][A-Za-z/'-]*/g) ?? []).some((w) => !MOTS.has(w.toLowerCase()) && !/^(?:[Nn]on-)?[A-Z]/.test(w));

/** Le mot-clé d'une phrase de restriction (« can't be blocked except by Walls »), ou `null` si la description des créatures n'est pas lue. */
export function restrictionKeyword(phrase: string): string | null {
  const t = phrase.trim().replace(/\.$/, "").replace(/ each combat$/i, "");
  if (/^can't attack alone$/i.test(t)) return CANT_ATTACK_ALONE;
  if (/^can block creatures with shadow as though (?:it had shadow|~ had shadow|this creature had shadow|they didn't have shadow)$/i.test(t)) return BLOCKS_SHADOW;
  if (/^can block creatures with landwalk abilities as though they didn't have those abilities$/i.test(t)) return BLOCKS_LANDWALK;
  const desc = /^can(?:'t be blocked (?:except )?by|'t block| block only) (.+)$/i.exec(t)?.[1];
  if (!desc) return null;
  const nombre = /^more than \w+ creatures?$|^\w+ or more creatures$/i.test(desc);
  if (!nombre && inconnu(desc)) return null;
  const k = t.toLowerCase();
  return lireRestriction(k) ? k : null;
}

/** Ce mot-clé est-il une restriction ou une permission de combat de ce module ? */
export const estRestriction = (k: string): boolean => k.startsWith(CANT_BE_BLOCKED_BY_PLAYER_PREFIX) || k === CANT_ATTACK_ALONE || k === CANT_BE_BLOCKED_SAUF_PROPRIETAIRE || k === BLOCKS_SHADOW || k === BLOCKS_LANDWALK || k === CANT_CREW || lireRestriction(k) !== null;

const TYPES_FR: Record<string, string> = {
  "creatures with flying": "les créatures avec le vol",
  "creatures with flying or reach": "les créatures avec le vol ou la portée",
  "creatures with defender": "les créatures avec le défenseur",
  "creature tokens": "les jetons de créature",
  tokens: "les jetons",
  "legendary creatures": "les créatures légendaires",
  "artifact creatures": "les créatures-artefacts",
  "white creatures": "les créatures blanches",
  "blue creatures": "les créatures bleues",
  "black creatures": "les créatures noires",
  "red creatures": "les créatures rouges",
  "green creatures": "les créatures vertes",
};

/** Le groupe de créatures en français (les types de créature gardent leur nom anglais). */
function groupeFr(desc: string): string {
  if (TYPES_FR[desc]) return TYPES_FR[desc]!;
  const st = /^creatures with (power|toughness) (\d+) or (greater|less)$/.exec(desc);
  if (st) return `les créatures ${st[1] === "power" ? "de force" : "d'endurance"} ${st[2]} ou ${st[3] === "greater" ? "plus" : "moins"}`;
  const parts = desc.split(/ and\/or | or (?!greater|less|reach)/);
  if (parts.length > 1 && parts.every((p) => TYPES_FR[p])) return parts.map((p) => TYPES_FR[p]!).join(" ou ");
  return majuscules(desc);
}

/** Libellé français d'une restriction, ou `null`. */
export function restrictionFr(k: string): string | null {
  if (k.startsWith(CANT_BE_BLOCKED_BY_PLAYER_PREFIX)) return "Ne peut pas être bloquée par les créatures du joueur choisi";
  if (k === CANT_ATTACK_ALONE) return "Ne peut pas attaquer seule";
  if (k === CANT_BE_BLOCKED_SAUF_PROPRIETAIRE) return "Ne peut pas être bloquée, sauf si elle attaque son propriétaire";
  if (k === CANT_CREW) return "Ne peut pas piloter de véhicule";
  if (k === BLOCKS_SHADOW) return "Peut bloquer les créatures avec l'ombre";
  if (k === BLOCKS_LANDWALK) return "Peut bloquer malgré les traversées de terrain";
  const r = lireRestriction(k);
  if (!r) return null;
  if (r.kind === "maxBloqueurs") return `Ne peut pas être bloquée par plus de ${r.n} créature${r.n > 1 ? "s" : ""}`;
  if (r.kind === "minBloqueurs") return `Ne peut être bloquée que par ${r.n} créatures ou plus`;
  const g = groupeFr(k.replace(/^can(?:'t be blocked (?:except )?by|'t block| block only) /, ""));
  if (r.kind === "bloqueePar") return r.except ? `Ne peut être bloquée que par ${g}` : `Ne peut pas être bloquée par ${g}`;
  return r.kind === "bloquePas" ? `Ne peut pas bloquer ${g}` : `Ne peut bloquer que ${g}`;
}
