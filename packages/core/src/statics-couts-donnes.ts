/**
 * Coûts alternatifs donnés par un permanent (118.9) : « [Once each turn, | Once during each of your turns, | As long as …, ]you may pay <coût> rather than pay
 * <le coût de mana des sorts … | le coût de recyclage, de power-up ou d'écho …> ». Le coût et ce qu'il remplace sont lus à part.
 * Sorts : `castAltGrant` (`grantedAltCosts`, choisi en lançant le sort). Capacités à mot-clé : `coutZero` (demandé au moment de payer).
 */
import { NUMBER_WORDS } from "./text.js";
import { isActivePlayer } from "./modes.js";
import { parseStaticCondition, staticConditionHolds } from "./statics-conditions.js";
import { staticsOfKind } from "./statics-acces.js";
import type { StaticAbility } from "./statics-types.js";
import type { GameState, PlayerId } from "./types.js";

type Donne = Extract<StaticAbility, { kind: "castAltGrant" }>;

/** Types de carte des sorts de permanent (110.4b). */
const PERMANENTS = ["artifact", "creature", "enchantment", "planeswalker", "battle"];

/** « spells you cast », « permanent spells you cast », « Rune spells you cast », « a spell you cast from exile ». */
function sortsVises(texte: string): Pick<Donne, "zones" | "spellTypes" | "spellSubtype"> | null {
  const m = /^(?:an? )?(?:(.+?) )?spells? you cast( from (exile|your hand))?$/i.exec(texte);
  if (!m) return null;
  const zones: Donne["zones"] = !m[2] ? "any" : /exile/i.test(m[3]!) ? ["exile"] : ["hand"];
  if (!m[1]) return { zones };
  if (/^permanent$/i.test(m[1])) return { zones, spellTypes: PERMANENTS };
  if (/^(?:artifact|creature|enchantment|instant|sorcery|planeswalker)$/i.test(m[1])) return { zones, spellTypes: [m[1].toLowerCase()] };
  // Un sous-type (majuscule dans l'Oracle) : « Rune », « Samurai ».
  return /^[A-Z][a-z]+$/.test(m[1]) ? { zones, spellSubtype: m[1] } : null;
}

export function parseCoutDonne(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  // New Perspectives : « As long as you have seven or more cards in hand, you may pay {0} rather than pay cycling costs. »
  const tant = /^as long as (.+?), (you may pay .+)$/i.exec(l);
  if (tant) {
    const when = parseStaticCondition(tant[1]!);
    const lu = when ? parseCoutDonne(tant[2]!) : null;
    return when && lu?.kind === "coutZero" ? { ...lu, when } : null;
  }
  // Gavi, Nest Warden : « … the cycling cost of the first card you cycle each turn. » ; Advancing the Spirit ; Thick-Skinned Goblin (écho).
  if (/^you may pay \{0\} rather than pay cycling costs$/i.test(l)) return { kind: "coutZero", motCle: "cycling" };
  if (/^you may pay \{0\} rather than pay the cycling cost of the first card you cycle each turn$/i.test(l)) return { kind: "coutZero", motCle: "cycling", premier: true };
  if (/^you may pay \{0\} rather than pay the echo cost for permanents you control$/i.test(l)) return { kind: "coutZero", motCle: "echo" };
  if ((m = /^you may pay \{0\} rather than pay the power-up cost of the first power-up ability you activate (during each of your turns|each turn)$/i.exec(l))) {
    return { kind: "coutZero", motCle: "powerUp", premier: true, ...(/your turns/i.test(m[1]!) ? { tonTour: true as const } : {}) };
  }
  if ((m = /^(once each turn, |once during each of your turns, )?you may pay ((?:\{[^}]+\})+|\w+ \{E\}) rather than pay the mana cost for (.+?)(, where X is that spell's mana value)?$/i.exec(l))) {
    const vises = sortsVises(m[3]!);
    if (!vises) return null;
    const frequence = m[1] ? { oncePerTurn: true, ...(/each turn/i.test(m[1]) ? { anyTurn: true } : {}) } : {};
    const energie = /^(\w+) \{E\}$/i.exec(m[2]!);
    if (energie) {
      const n = NUMBER_WORDS[energie[1]!.toLowerCase()];
      return n ? { kind: "castAltGrant", cost: "energy", energy: n, ...vises, ...frequence } : null;
    }
    // Kentaro, the Smiling Cat : {X}, X étant la valeur de mana du sort.
    if (m[4]) return m[2] === "{X}" ? { kind: "castAltGrant", cost: "mana", ...vises, ...frequence } : null;
    if (/\{[XE]\}/i.test(m[2]!)) return null;
    return { kind: "castAltGrant", ...(m[2] === "{0}" ? { cost: "free" as const } : { cost: "mana" as const, mana: m[2]! }), ...vises, ...frequence };
  }
  return null;
}

/** Ce joueur peut-il payer {0} à la place de ce coût (recyclage, power-up, écho) ? `dejaFaites` : capacités de ce mot-clé déjà activées ce tour. */
export function coutZeroPermis(g: GameState, playerId: PlayerId, motCle: "cycling" | "powerUp" | "echo", dejaFaites = 0): boolean {
  return (g.players[playerId]?.zones.battlefield ?? []).some((id) => {
    const source = g.cards[id]!;
    return staticsOfKind(g, source, "coutZero").some((s) => s.motCle === motCle && (!s.premier || dejaFaites === 0) && (!s.tonTour || isActivePlayer(g, playerId)) && (!s.when || staticConditionHolds(g, s.when, source)));
  });
}
