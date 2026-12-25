/**
 * Condition sur le mana dépensé pour lancer le sort (601.2h, 107.4) : Adamant, Opus, « if {W}{U} was spent to cast ~ ».
 *
 * Comme le kicker, ce lecteur retire la condition de la phrase (en tête, « … if … » en fin ou « … unless … »), laisse la suite aux autres
 * lecteurs ; les effets lus sont marqués `ifManaSpent` (contexte, `flushIf`). Ne consomme jamais la phrase, sauf « … deals N damage … instead ».
 */
import type { ManaSpentCond } from "../effects-types-condition.js";
import type { ManaOrigin } from "../mana.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", colorless: "C" };
const NB = "(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d+)";
const nombre = (w: string) => NUMBER_WORDS[w.toLowerCase()] ?? parseInt(w, 10);

/** « at least three red mana was spent to cast ~ », « five or more mana was spent to cast that spell », « {W}{U} was spent to cast ~ ». */
export function conditionManaDepense(t: string): ManaSpentCond | null {
  let m: RegExpExecArray | null;
  const event = /\bthat spell\b/i.test(t) ? ({ of: "event" } as const) : {};
  // « it » et « this creature » : la condition intervenante des déclencheurs, déjà lue par `si` (triggers-si.ts).
  const ref = "(?:~|this spell|that spell)";
  if ((m = new RegExp(`^(?:at least )?${NB} (white|blue|black|red|green|colorless) mana (?:was|were) spent to cast ${ref}$`, "i").exec(t))) return { ...event, color: COULEURS[m[2]!.toLowerCase()]!, min: nombre(m[1]!) };
  if ((m = new RegExp(`^(?:at least )?${NB} mana of the same color (?:was|were) spent to cast ${ref}$`, "i").exec(t))) return { ...event, sameColor: true, min: nombre(m[1]!) };
  if ((m = new RegExp(`^(?:at least ${NB}|${NB} or more) mana (?:was|were) spent to cast ${ref}$`, "i").exec(t))) return { ...event, min: nombre((m[1] ?? m[2])!) };
  if ((m = new RegExp(`^((?:\\{[WUBRGC]\\})+) was spent to cast ${ref}$`, "i").exec(t))) return { ...event, symbols: [...m[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("") };
  // Wumpus Aberration : « if {C} wasn't spent to cast it » (la condition niée).
  if ((m = new RegExp(`^((?:\\{[WUBRGC]\\})+) (?:wasn't|was not) spent to cast ${ref}$`, "i").exec(t))) return { ...event, symbols: [...m[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join(""), not: true };
  // Steel Exemplar : « two or more colors of mana were spent to cast it ».
  if ((m = new RegExp(`^(?:at least ${NB}|${NB} or more) colors of mana (?:was|were) spent to cast ${ref}$`, "i").exec(t))) return { ...event, colors: nombre((m[1] ?? m[2])!) };
  if (new RegExp(`^\\{S\\} was spent to cast ${ref}$`, "i").test(t)) return { ...event, snow: true };
  // « mana from a Treasure was spent to cast it », « three or more mana from creatures was spent to cast it », « … to activate this ability » (Smaug, Inga and Esika, Forsworn Paladin).
  if ((m = new RegExp(`^(?:(?:at least )?${NB} mana|${NB} or more mana|mana) from ${SORTE_SOURCE} (?:was|were) spent to (?:cast (?:${ref}|it|this creature)|(activate (?:this ability|it)))$`, "i").exec(t))) {
    const min = m[1] ?? m[2];
    return { ...(m[4] ? { of: "ability" as const } : event), from: origineDe(m[3]!), ...(min ? { min: nombre(min) } : {}) };
  }
  if (new RegExp(`^no mana was spent to cast ${ref}$`, "i").test(t)) return { ...event, none: true };
  return null;
}

/** « a Treasure », « an artifact source », « creatures », « a Desert » : la sorte de source d'un mana (`ManaOrigin`). */
export const SORTE_SOURCE = "(?:a |an )?(treasure|artifact(?: source)?|creature|desert|cave)s?";
export function origineDe(mot: string): ManaOrigin {
  return mot.toLowerCase().startsWith("artifact") ? "artifact" : (mot.toLowerCase() as ManaOrigin);
}

const maj = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function lireManaDepense(c: Lecture): boolean {
  const { result } = c;
  let s = c.s;
  let m: RegExpExecArray | null;
  let cond: ManaSpentCond | null = null;
  let corps = "";
  // Adamant — If at least three red mana was spent to cast ~, ~ deals 3 damage … (« Opus — » est déjà retiré du déclencheur).
  if ((m = /^(?:adamant — |opus — )?(?:then )?if (.+?), (.+)$/i.exec(s)) && (cond = conditionManaDepense(m[1]!))) corps = m[2]!;
  // « … if {R} was spent to cast ~ » (en fin de phrase).
  else if ((m = /^(.+?),? if (.+)$/i.exec(s)) && (cond = conditionManaDepense(m[2]!))) corps = m[1]!;
  // « Then discard a card unless five or more mana was spent to cast that spell » (Muse Seeker).
  else if ((m = /^(.+?) unless (.+)$/i.exec(s)) && (cond = conditionManaDepense(m[2]!))) {
    cond = { ...cond, not: true };
    corps = m[1]!;
  } else return false;
  const instead = /^instead,? (.+)$/i.exec(corps) ?? /^(.+?),? instead$/i.exec(corps);
  if (instead) {
    corps = instead[1]!;
    const from = result.effects.slice(c.previousStart, c.sentenceStart).every((e) => e.type === "shuffle") ? c.beforePreviousStart : c.previousStart;
    const neg: ManaSpentCond = { ...cond, ...(cond.not ? {} : { not: true as const }) };
    if (cond.not) delete neg.not;
    for (const e of result.effects.slice(from, c.sentenceStart)) e.ifManaSpent = neg;
    // « it deals 4 damage instead » : la même blessure, au même objectif, autrement dosée.
    const dmg = /^(?:it|~) deals (\d+) damage$/i.exec(corps);
    const last = result.effects.slice(from, c.sentenceStart).find((e) => e.type === "damage");
    if (dmg && last && last.type === "damage") {
      result.effects.push({ ...last, ifManaSpent: cond, amount: parseInt(dmg[1]!, 10) });
      return true;
    }
  }
  corps = corps.replace(/^it\b/i, "~");
  c.pendingManaSpent = { from: result.effects.length, cond };
  s = maj(corps);
  c.s = s;
  return false;
}
