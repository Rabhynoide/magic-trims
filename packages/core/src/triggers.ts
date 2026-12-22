/**
 * Capacités déclenchées des permanents (« When… », « Whenever… », « At the
 * beginning of… »), lues dans le texte Oracle.
 *
 * Le moteur note les événements de la partie (une carte arrive ou meurt, un
 * joueur pioche, gagne ou perd des PV, une étape commence, un terrain est
 * joué). Après chaque action, les capacités qui se déclenchent vont sur la
 * pile, dans l'ordre du tour à partir du joueur actif. Une capacité dont le
 * moteur ne comprend pas tout l'effet ne se déclenche pas : elle reste à
 * gérer à la main (et la carte porte sa pastille).
 */
import { installTriggerTextCheck } from "./effects-trigger.js";
import { keywordReminderLines } from "./text.js";
import { parsePermanentAbilities } from "./triggers-permanents.js";

export { type TriggerEvent, type TriggerCondition, type CastFilter } from "./triggers-types.js";
export { colorsOfCost, manaValueOfCost, type TriggeredAbility, type PermanentAbilities } from "./triggers-lancer.js";
export { parseTriggerCondition, parseTriggerConditions } from "./triggers-lecture-conditions.js";
export { type Unless, parseWard, simpleKeywordTriggers } from "./triggers-corps.js";
export { parsePermanentAbilities } from "./triggers-permanents.js";
export { sagaChapters, abilitiesOf, type LayeredAbilities, abilitiesWithLayers, abilitiesOfCard, stackAbilityEffects, stackTrigger } from "./triggers-acces.js";
export { conditionMatches, repeatedTeamStep, controlsOwnCommander, ifStateHolds, triggerConditionHolds } from "./triggers-conditions.js";

export { keywordReminderLines };


installTriggerTextCheck((text) => {
  const read = parsePermanentAbilities(text, "~", "Emblem");
  return read.triggers.length === 1 && read.activated.length === 0 && read.statics.length === 0 && read.unknown.length === 0 && read.triggers[0]!.effects.unknown.length === 0;
}, (text) => {
  // Seuls les effets statiques que l'emblème applique depuis la zone de commandement : `flashAllowed`, `extraEnterCounters`,
  // obligations d'attaque (`combatDuties`), taxe d'attaque (`attackTaxFor`), « can't attack you » (`attackRestriction`), seigneurs (couches, `buildWorld`).
  const read = parsePermanentAbilities(text, "~", "Emblem");
  const s = read.statics[0];
  return read.triggers.length === 0 && read.activated.length === 0 && read.unknown.length === 0 && read.statics.length === 1 && !!s &&
    (["flashFor", "othersEnterWithCounters", "groupDuty", "attackTax", "cantAttackYou"].includes(s.kind) || (s.kind === "anthem" && !s.fromGraveyard && !s.player && !s.perCount && !s.condition && !s.when));
});
