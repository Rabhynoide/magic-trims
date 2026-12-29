/**
 * Suites « … can't … » d'un effet qui précède
 *
 * Lecteur de `parseSpellEffects` (dans les derniers de `LECTEURS`, une lecture existante ne change jamais). Deux sens de « can't » :
 * - une interdiction sur des permanents que la phrase d'avant désigne, sans les cibler : « Creatures dealt damage this way can't block this turn », « Other creatures
 *   that player controls can't block this turn », « A creature dealt damage this way can't be regenerated this turn », « The creature can't be regenerated » ;
 * - une action impossible : « If the player can't, … », « Each opponent who can't loses 3 life » : la suite ne vaut que pour les joueurs qui n'ont pas pu faire
 *   l'action de l'effet d'avant (118.12, 609.3 ; `EffectState.impossible`).
 * Effets produits : `grantAll` (`chez`, `sauf`, `objets: ["blesses"]`), `pumpTarget`, `exileIfDies`, `destroy…` (`noRegen`), et toute suite lue (`siImpossible`).
 */
import { resolutionCostOf } from "../activated.js";
import { parsePermanentFilter } from "../effects-filters.js";
import type { Effect, Who } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { CANT_ACTIVATE, CANT_ATTACK, CANT_BE_REGENERATED, CANT_BLOCK } from "../text.js";
import type { Lecture } from "./contexte.js";

/** Avant les lecteurs généraux, qui liraient la phrase en partie : « destroy … and it can't be regenerated », « exile two cards from your graveyard. If you can't, … ». */
export function lireObligationsEtRegeneration(c: Lecture): boolean {
  return lireObligatoire(c) || lireDetruireSansRegeneration(c);
}

export function lireInterdictionsSuite(c: Lecture): boolean {
  if (lireExtreme(c)) return true;
  if (!/can't/i.test(c.s) || /["•]/.test(c.s)) return false;
  return lireRegeneration(c) || lireGroupe(c) || lireSiImpossible(c);
}

/** « Exile two cards from your graveyard. If you can't, … » (Egon), « Pay {E}{E}. If you can't, … » (Greenbelt Rampager) : une action obligatoire, payée comme un coût pendant la résolution. */
function lireObligatoire(c: Lecture): boolean {
  if (c.result.targets.length > 0 || !/^(?:exile .+ from your graveyard|pay (?:\{E\})+)$/i.test(c.s) || !/^if you can't, /i.test((c.sentences[c.index + 1] ?? "").trim())) return false;
  const cost = resolutionCostOf(c.s);
  if (!cost) return false;
  c.result.effects.push({ type: "mayPayCost", cost, obligatoire: true });
  return true;
}

/** Knight of the Mists : « destroy target Knight and it can't be regenerated ». */
function lireDetruireSansRegeneration(c: Lecture): boolean {
  const { result, s } = c;
  const ensemble = /^(destroy .+?),? and (?:it|they) can't be regenerated$/i.exec(s);
  if (!ensemble || /\bcan't\b/i.test(ensemble[1]!)) return false;
  const lu = parseSpellEffects(`${ensemble[1]!}.`, c.cardName);
  const e = lu.effects[0];
  if (lu.unknown.length > 0 || lu.effects.length !== 1 || result.targets.length > 0 || (e?.type !== "destroy" && e?.type !== "destroyAll" && e?.type !== "destroyEvent" && e?.type !== "destroySelf")) return false;
  result.targets.push(...lu.targets);
  result.effects.push({ ...e, noRegen: true });
  return true;
}

/** « Creatures destroyed this way can't be regenerated », « The creature can't be regenerated », « If it's a creature, it can't be regenerated this turn, and if it would die …, exile it instead ». */
function lireRegeneration(c: Lecture): boolean {
  const { result, s } = c;
  if (/^(?:the|that) creature can't be regenerated$|^(?:it|creatures destroyed this way) can't be regenerated$/i.test(s)) {
    // La destruction la plus récente ; deux branches d'un même sort (Kirtar's Wrath : « instead destroy all creatures, then create … ») : la seconde.
    const avant = [...result.effects].reverse().find((e) => e.type === "destroy" || e.type === "destroyAll" || e.type === "destroyEvent" || e.type === "destroySelf");
    if (!avant || !("type" in avant) || (!/^creatures destroyed/i.test(s) && avant !== result.effects.at(-1))) return false;
    (avant as Extract<Effect, { type: "destroy" }>).noRegen = true;
    return true;
  }
  if (/^(?:if it's a creature, )?it can't be regenerated this turn, and if it would die this turn, exile it instead$/i.test(s)) {
    const i = result.targets.length - 1;
    if (i < 0 || !result.targets[i]!.permanent) return false;
    result.effects.push({ type: "pumpTarget", target: i, power: 0, toughness: 0, keywords: [CANT_BE_REGENERATED] }, { type: "exileIfDies", target: i });
    return true;
  }
  return false;
}

/** Porphyry Nodes, Drop of Honey : « Destroy the creature with the least power. [It can't be regenerated.] If two or more creatures are tied for least power, you choose one of them. » */
function lireExtreme(c: Lecture): boolean {
  const { result, s } = c;
  let m = /^destroy the (creature) with the (least|greatest) (power|toughness)$/i.exec(s);
  if (m) {
    result.effects.push({ type: "detruireExtreme", filter: parsePermanentFilter(m[1]!)!, stat: m[3]!.toLowerCase() as "power" | "toughness", ...(/least/i.test(m[2]!) ? { min: true as const } : {}) });
    return true;
  }
  const avant = result.effects.at(-1);
  if (avant?.type !== "detruireExtreme") return false;
  m = /^if two or more creatures are tied for (least|greatest) (power|toughness), you choose one of them$/i.exec(s);
  return !!m && (m[1]!.toLowerCase() === "least") === !!avant.min && m[2]!.toLowerCase() === avant.stat;
}

function motsCles(v: string): string[] {
  return /regenerated/i.test(v) ? [CANT_BE_REGENERATED] : /or block$/i.test(v) ? [CANT_ATTACK, CANT_BLOCK] : /attack/i.test(v) ? [CANT_ATTACK] : [CANT_BLOCK];
}

/** Un groupe désigné par l'effet d'avant, ou par un filtre, ne peut pas attaquer, bloquer ou être régénéré, pour un tour ou jusqu'à ton prochain tour (groupe fixé à la résolution, 611.2c). */
function lireGroupe(c: Lecture): boolean {
  const { result } = c;
  const s = c.s.replace(/^until your next turn, (.+)$/i, "$1 until your next turn");
  const muets = s.replace(/ and their activated abilities can't be activated(?= until your next turn$)/i, "");
  const m = /^(.+?) (can't (?:attack or block|attack|block|be regenerated)) (this turn|until your next turn)$/i.exec(muets);
  if (!m) return false;
  const sujet = m[1]!;
  const commun = { power: 0, toughness: 0, keywords: [...motsCles(m[2]!), ...(muets !== s ? [CANT_ACTIVATE] : [])], ...(/next/i.test(m[3]!) ? { duration: "untilYourNextTurn" as const } : {}) };
  if (/^(?:a creature|creatures|each creature) dealt damage this way$/i.test(sujet)) {
    if (!result.effects.some((e) => e.type === "damage" || e.type === "damageGroup" || e.type === "damageDivided")) return false;
    result.effects.push({ type: "grantAll", filter: { types: ["creature"], notTypes: [], objets: ["blesses"] }, ...commun });
    return true;
  }
  const derniere = result.targets.length - 1;
  // Mythos of Vadrok : « those permanents » : les cibles, en nombre libre.
  if (/^those (?:permanents|creatures)$/i.test(sujet)) {
    if (derniere < 0 || !result.targets[derniere]!.permanent || !result.targets[derniere]!.anyNumber) return false;
    result.effects.push({ type: "pumpTarget", target: derniere, each: true, ...commun });
    return true;
  }
  // « [other] creatures that player controls », « creatures controlled by that player or by that planeswalker's controller ».
  const chezLui = /^(other )?(creatures) (?:that player controls|controlled by that player or by that planeswalker's controller)$/i.exec(sujet);
  if (chezLui) {
    const cible = result.targets[derniere];
    const qui: Who = !cible ? "event" : cible.permanent ? { controllerOf: derniere } : { target: derniere };
    if (cible && !cible.permanent && !cible.player) return false;
    if (chezLui[1] && !cible?.permanent) return false;
    result.effects.push({ type: "grantAll", filter: parsePermanentFilter(chezLui[2]!)!, chez: qui, ...(chezLui[1] ? { sauf: derniere } : {}), ...commun });
    return true;
  }
  if (/\b(?:it|its|that|those|they|them|target|this way|who|enchanted|equipped)\b/i.test(sujet.replace(/ with toughness greater than its power$/i, "")) || /^(?:~|an?|another|up to|two|three)\b/i.test(sujet)) return false;
  const filter = parsePermanentFilter(sujet.replace(/^each /i, ""));
  if (!filter || !filter.types.includes("creature")) return false;
  result.effects.push({ type: "grantAll", filter, ...commun });
  return true;
}

/** Les effets qui notent les joueurs qui n'ont pas pu faire l'action demandée (`EffectState.impossible`). */
const NOTENT = new Set<Effect["type"]>(["sacrifice", "sacrificeMany", "discardPlayers", "returnChoose"]);

function lireSiImpossible(c: Lecture): boolean {
  const { result } = c;
  const paye = result.effects.at(-1)?.type === "mayPayCost" && (result.effects.at(-1) as Extract<Effect, { type: "mayPayCost" }>).obligatoire;
  if (!paye && !result.effects.some((e) => NOTENT.has(e.type))) return false;
  const lire = (texte: string) => {
    const lu = parseSpellEffects(`${texte.charAt(0).toUpperCase()}${texte.slice(1)}.`, c.cardName);
    return lu.unknown.length === 0 && lu.targets.length === 0 && !lu.modes && lu.effects.length > 0 ? lu.effects : null;
  };
  /** Doom Foretold : « they discard a card, they lose 2 life, you draw a card, …, then you sacrifice ~ » : lue entière, sinon proposition par proposition. */
  const lireTout = (texte: string) => {
    const entiere = lire(texte);
    if (entiere) return entiere;
    const morceaux = texte.split(/, then |, (?:and )?(?=(?:that player|you|each opponent|~) )| and (?=(?:you|draw|sacrifice|return|that player) )/i).map((x) => lire(x.replace(/^you (?=sacrifice )/i, "")));
    return morceaux.length > 1 && morceaux.every((x): x is Effect[] => !!x) ? morceaux.flat() : null;
  };
  let m = /^if (?:you|the player|that player|they) can't(?: sacrifice an? \w+)?, (.+)$/i.exec(c.s);
  if (m) {
    // « they » est le joueur de l'effet d'avant : celui de l'événement, sauf s'il est ciblé.
    if (result.targets.length > 0) return false;
    const effets = lireTout(m[1]!.replace(/(^|, |\band )they (discard|lose|sacrifice|mill|draw|gain)s? /gi, (_x, tete: string, v: string) => `${tete}that player ${v}s `));
    if (!effets) return false;
    result.effects.push(...effets.map((e) => ({ ...e, ...(paye ? { ifPaid: false as const } : { siImpossible: true as const }) }) as unknown as Effect));
    return true;
  }
  // « Each opponent who can't loses 3 life » : la phrase des adversaires, pour ceux-là seulement.
  m = /^each (opponent|player) who can't (.+)$/i.exec(c.s);
  if (!m) return false;
  const effets = lire(`each ${m[1]!} ${m[2]!}`);
  const attendu: Who = /opponent/i.test(m[1]!) ? "opponents" : "all";
  if (!effets || !effets.every((e) => "who" in e && e.who === attendu)) return false;
  result.effects.push(...effets.map((e) => ({ ...e, who: attendu === "all" ? "impossibles" : "adversairesImpossibles" }) as Effect));
  return true;
}
