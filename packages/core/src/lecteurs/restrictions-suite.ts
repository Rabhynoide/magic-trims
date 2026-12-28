/**
 * Restrictions et obligations de combat sur l'objet déjà nommé
 *
 * Lecteur de `parseSpellEffects` (dans les derniers de `LECTEURS`, `lecteurs/index.ts`) : « That creature attacks this turn if able » (Bullwhip), « It can't be
 * blocked by creatures with power 3 or greater this turn » (Squeak By), « That creature gains haste until end of turn and can't be blocked by Walls this turn »
 * (Kick in the Door), « ~ can't block this combat » (Flummoxed Cyclops), « That token attacks this combat if able » (Howlsquad Heavy).
 * Effets produits : `pumpTarget`, `pumpSelf`, `pumpEvent` (+0/+0 et le mot-clé de restriction), `token.attacksIfAble`.
 */
import { ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, CANT_ATTACK, CANT_BE_BLOCKED, CANT_BE_BLOCKED_POWER_LE_2, CANT_BLOCK, CAN_ATTACK_DESPITE_DEFENDER, MUST_BE_BLOCKED, keywordList } from "../text.js";
import { knownKeyword } from "../effects-support.js";
import { restrictionKeyword } from "../restrictions-combat.js";
import type { Lecture } from "./contexte.js";

/** « can't be blocked by Walls this turn », « attacks this combat if able » : les mots-clés donnés et la durée. */
function restriction(texte: string): { keywords: string[]; combat: boolean } | null {
  const m = /^(.+?) this (turn|combat)( if able| as though (?:it|~) didn't have defender)?$/i.exec(texte) ?? /^(can't be blocked) this (turn|combat) (except by .+)$/i.exec(texte);
  if (!m) return null;
  const combat = m[2]!.toLowerCase() === "combat";
  const v = m[1]!.toLowerCase();
  const suite = m[3]?.trim().toLowerCase() ?? "";
  const rend = (...keywords: string[]) => ({ keywords, combat });
  if (suite === "if able") return v === "attacks" ? rend(ATTACKS_EACH_COMBAT) : v === "blocks" ? rend(BLOCKS_EACH_COMBAT) : v === "must be blocked" ? rend(MUST_BE_BLOCKED) : null;
  if (suite.startsWith("as though")) return v === "can attack" ? rend(CAN_ATTACK_DESPITE_DEFENDER) : null;
  if (v === "can't be blocked" && !suite) return rend(CANT_BE_BLOCKED);
  if (v === "can't block") return rend(CANT_BLOCK);
  if (v === "can't attack") return rend(CANT_ATTACK);
  if (v === "can't attack or block") return rend(CANT_ATTACK, CANT_BLOCK);
  if (v === CANT_BE_BLOCKED_POWER_LE_2) return rend(v);
  const k = restrictionKeyword(suite ? `${m[1]!} ${m[3]!}` : m[1]!);
  return k && /^can't be blocked/.test(k) ? rend(k) : null;
}

export function lireRestrictionsSuite(c: Lecture): boolean {
  const { result, s } = c;
  const prev = result.effects.at(-1);
  // Legion Warboss, Howlsquad Heavy : le jeton qui vient d'être créé (« gains haste until end of turn and attacks this combat if able »).
  const jeton = /^(?:that|the|those) tokens? (gains? haste until end of turn and )?attacks? this (turn|combat) if able$/i.exec(s);
  if (jeton && prev?.type === "token" && !prev.attacksIfAble) {
    if (jeton[1]) prev.gainsHaste ??= {};
    prev.attacksIfAble = jeton[2]!.toLowerCase() as "turn" | "combat";
    return true;
  }
  // « All creatures able to block it this turn do so » : la dernière cible.
  const cible = result.targets.length - 1;
  const cibleCreature = cible >= 0 && !!result.targets[cible]!.permanent?.types.includes("creature");
  if (/^all creatures able to block (?:it|that creature) this turn do so$/i.test(s) && cibleCreature) {
    result.effects.push({ type: "pumpTarget", target: cible, power: 0, toughness: 0, keywords: [ALL_MUST_BLOCK] });
    return true;
  }
  const m = /^(if it's a creature, )?(~|it|that creature) (?:gains ([a-z ,]+?) until end of turn and )?((?:can't|can attack|attacks|blocks|must) .*this (?:turn|combat).*)$/i.exec(s);
  const lue = m && restriction(m[4]!);
  if (!m || !lue) return false;
  const gagnes = m[3] ? keywordList(m[3]) : [];
  // Deux durées différentes ne tiennent pas dans un seul effet.
  if (!gagnes.every(knownKeyword) || (gagnes.length > 0 && lue.combat)) return false;
  const donne = { power: 0, toughness: 0, keywords: [...gagnes, ...lue.keywords], ...(lue.combat ? { duration: "endOfCombat" as const } : {}) };
  if (m[2] === "~") result.effects.push({ type: "pumpSelf", ...donne });
  // Searing Barb : « If it's a creature, it can't block this turn » : la cible (un joueur ou un planeswalker ne bloque pas).
  else if (cibleCreature || (m[1] && cible >= 0)) result.effects.push({ type: "pumpTarget", target: cible, ...donne });
  else if (m[1] || result.targets.length > 0) return false;
  // Roving Keep : « ~ gets +2/+0 … . It can attack this turn as though it didn't have defender » : la source.
  else if (prev?.type === "pumpSelf") result.effects.push({ type: "pumpSelf", ...donne });
  // Ma Chao, Sash and Waistcoat : « Whenever … attacks …, it can't be blocked this combat » : la créature de l'événement.
  // Tadeas : « untap it and it can't be blocked by creatures with greater power this combat » : le même objet.
  else if ((result.effects.length === 0 || (result.effects.length === 1 && prev?.type === "untapSelf" && prev.event)) && result.unknown.length === 0) result.effects.push({ type: "pumpEvent", ...donne });
  else return false;
  return true;
}
