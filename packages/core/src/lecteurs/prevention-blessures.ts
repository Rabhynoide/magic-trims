/**
 * Prévention des blessures : tournures réécrites et remplacements « instead » d'une blessure
 *
 * Lecteurs de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : `lireBlessuresAuLieu` (avant les conditions de
 * tête) et `lirePreventionBlessures` (après `lirePreventionFinTour`, à qui il rend la phrase réécrite dans la forme déjà lue).
 * Effets produits : `preventDamage`, `damage`, `noUntap`.
 */
import { parsePermanentFilter } from "../effects-filters.js";
import type { Effect } from "../effects-types.js";
import { damageTarget } from "../effects-helpers.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";
import { lirePreventionFinTour } from "./prevention-fin-tour.js";

type Prevention = Extract<Effect, { type: "preventDamage" }>;
type Blessures = Extract<Effect, { type: "damage" }>;

/** « [Mot de capacité —] If C, … » : la suite d'une blessure lue à la phrase d'avant, qu'elle remplace (608.2e) ou rend impossible à prévenir (615.12). */
export function lireBlessuresAuLieu(c: Lecture): boolean {
  const { s, result } = c;
  // Demonfire : « If a creature dealt damage this way would die this turn, exile it instead. » peut s'intercaler.
  const avant = result.effects.filter((e) => e.type !== "exileIfDies").at(-1);
  if (avant?.type !== "damage" || c.sentenceStart !== result.effects.length) return false;
  let m: RegExpExecArray | null;
  // Banefire : « If X is 5 or more, ~ can't be countered and the damage can't be prevented. » ; Demonfire : « Hellbent — If you have no cards in hand, … ».
  // La moitié « can't be countered » est lue sur la pile (`cantBeCountered`).
  if ((m = /^(?:[A-Z][a-z]+ — )?if (.+?), (?:~|this spell) can't be countered and the damage can't be prevented$/i.exec(s))) {
    const x = /^X is (\d+) or more$/i.exec(m[1]!);
    const cond = x ? null : parseStaticCondition(m[1]!);
    if (!x && !cond) return false;
    avant.unpreventableIf = x ? { xAtLeast: parseInt(x[1]!, 10) } : { cond: cond! };
    return true;
  }
  // Arrow Storm (Raid), Lightning Surge (Threshold) : « If C, instead ~ deals N damage to that permanent or player and the damage can't be prevented. »
  if ((m = /^(?:[A-Z][a-z]+ — )?if (.+?), instead ~ deals (\d+) damage to that (?:permanent or player|creature or player|creature|player)( and the damage can't be prevented)?$/i.exec(s)) && typeof avant.target === "number" && !avant.ifCond && result.effects.at(-1) === avant) {
    const cond = parseStaticCondition(m[1]!);
    if (!cond) return false;
    const plus: Blessures = { ...avant, amount: parseInt(m[2]!, 10), ifCond: cond, ...(m[3] ? { unpreventable: true } : {}) };
    avant.ifCond = { kind: "not", cond };
    result.effects.push(plus);
    return true;
  }
  return false;
}

/** Relit la phrase réécrite par `lirePreventionFinTour` ; rend la prévention ajoutée, ou `null` (rien n'est ajouté). */
function relire(c: Lecture, s: string): Prevention | null {
  const { result } = c;
  const effets = result.effects.length;
  const cibles = result.targets.length;
  const lu = result.effects;
  if (lirePreventionFinTour({ ...c, s }) && lu.length === effets + 1 && lu[effets]!.type === "preventDamage") return lu[effets] as Prevention;
  result.effects.length = effets;
  result.targets.length = cibles;
  return null;
}

/** Les tournures de prévention qui se ramènent à « Prevent all damage that would be dealt to X by Y this turn » (615.1). */
export function lirePreventionBlessures(c: Lecture): boolean {
  const { result, target } = c;
  let { s } = c;
  let m: RegExpExecArray | null;
  const prev = result.effects.at(-1);

  // Channel Harm : « If damage is prevented this way, you may have ~ deal that much damage to target creature. » (la condition de tête est déjà retirée).
  if (c.pendingPrevented && (m = /^you may have ~ deal that much damage to (target .+)$/i.exec(s))) {
    const spec = damageTarget(m[1]!);
    if (!spec) return false;
    result.effects.push({ type: "damage", target: target(spec), amount: "event", peut: true });
    return true;
  }
  // Lava Burst : ces blessures, infligées à une créature, ne sont ni prévenues ni redirigées (615.12, 614.9).
  if (/^if ~ would deal damage to a creature, that damage can't be prevented or dealt instead to another permanent or player$/i.test(s) && prev?.type === "damage") {
    prev.surCreature = true;
    return true;
  }
  // Samite Alchemist : « Tap that creature. It doesn't untap during your next untap step. » (une créature que vous contrôlez : votre étape est la sienne).
  if (/^(?:it|that creature) doesn't untap during your next untap step$/i.test(s) && prev?.type === "tap" && typeof prev.target === "number" && result.targets[prev.target]?.permanent?.controller === "you") {
    result.effects.push({ type: "noUntap", on: { target: prev.target } });
    return true;
  }
  // Elvish Healer : « Prevent the next 1 damage … to any target this turn. If it's a green creature, prevent the next 2 damage instead. »
  if ((m = /^if it's a (white|blue|black|red|green) creature, prevent the next (\d+) damage instead$/i.exec(s)) && prev?.type === "preventDamage" && prev.to?.target !== undefined && prev.next !== undefined && !prev.ifTargetIs) {
    const est = { target: prev.to.target, color: { white: "W", blue: "U", black: "B", red: "R", green: "G" }[m[1]!.toLowerCase() as "white"], cardType: "creature" };
    result.effects.push({ ...prev, next: parseInt(m[2]!, 10), ifTargetIs: est });
    prev.ifTargetIs = { ...est, not: true };
    return true;
  }

  if (!/^(?:prevent all|the next time) /i.test(s)) return false;
  // Ria Ivor, Suppressor Skyguard : « … this combat » : la prévention prend fin avec la phase de combat.
  const combat = /\bthis combat\b/i.test(s) && !/\bthis turn\b/i.test(s);
  if (combat) s = s.replace(/\bthis combat\b/i, "this turn");
  // Dark Sphere : « prevent half that damage, rounded down » ; Forcefield : « prevent all but 1 of that damage ».
  let part: Prevention["part"];
  if ((m = /^(the next time .+?), prevent (?:(half) that damage, rounded down|all but (\d+) of that damage)$/i.exec(s))) {
    part = m[2] ? { half: true } : { allBut: parseInt(m[3]!, 10) };
    s = `${m[1]!}, prevent that damage`;
  }
  s = s.replace(/\bto one or more players\b/i, "to players");
  // Inspire Awe : « … this turn except combat damage that would be dealt by enchanted creatures and enchantment creatures ».
  if ((m = /^(prevent all combat damage) that would be dealt this turn except combat damage that would be dealt by (.+? creatures) and (.+? creatures)$/i.exec(s))) {
    const filtres = [parsePermanentFilter(m[2]!), parsePermanentFilter(m[3]!)];
    if (!filtres[0] || !filtres[1]) return false;
    result.effects.push({ type: "preventDamage", combat: true, by: { creatures: { exceptFilter: { types: ["creature"], notTypes: [], anyOf: [filtres[0], filtres[1]] } } } });
    return true;
  }
  // Soul Parry : « Prevent all damage one or two target creatures would deal this turn. » : la seconde cible est facultative.
  if ((m = /^prevent all (combat |noncombat )?damage (?:that )?one or two target (.+?)s would deal this turn$/i.exec(s))) {
    for (let i = 0; i < 2; i++) {
      const lu = relire(c, `Prevent all ${m[1] ?? ""}damage that would be dealt by target ${m[2]!} this turn`);
      if (!lu) return false;
      const spec = result.targets.at(-1)!;
      spec.distinct = true;
      if (i === 1) spec.upTo = true;
    }
    return true;
  }
  // Serene Sunset, Chameleon Blur, Haze Frog, Frontline Strategist : « Prevent all [combat] damage [that] SOURCE would deal [to X] this turn. »
  if ((m = /^prevent all (combat |noncombat )?damage (?:that )?(.+?) would deal(?: to (.+?))? this turn$/i.exec(s))) {
    s = `Prevent all ${m[1] ?? ""}damage that would be dealt${m[3] ? ` to ${m[3]}` : ""} by ${m[2]!.replace(/^this creature$/i, "~")} this turn`;
  }
  if (s === c.s) return false;
  const lu = relire(c, s);
  if (!lu) return false;
  if (part) lu.part = part;
  if (combat) lu.duration = "endOfCombat";
  return true;
}
