/**
 * Statiques qui changent le nombre de fois qu'une capacité se déclenche (603.2d) : « If <événement> causes a triggered ability of a permanent you control to
 * trigger, … an additional time », « If a triggered ability of <permanent> triggers, … », et celles qui l'empêchent (« Creatures entering don't cause abilities
 * to trigger »). Exécution : `extraTriggers` (reducer-instances.ts) et `declencheursEmpeches` (declencheurs-empeches.ts).
 */
import { parseStaticCondition } from "../statics-conditions.js";
import { parsePermanentGroup, parsePermanentSubject } from "../statics-filtres.js";
import type { PermFilter, StaticAbility } from "../statics-types.js";

type Doubleur = Extract<StaticAbility, { kind: "triggerDoubler" }>;

const EVENEMENTS: [RegExp, NonNullable<Doubleur["evenement"]>][] = [
  [/^you casting or copying an instant or sorcery spell$/i, "ephemereOuRituel"],
  [/^a player drawing a card$/i, "pioche"],
  [/^you gaining life$/i, "gainDeVie"],
  [/^a creature you control attacking$/i, "taCreatureAttaque"],
  [/^turning a face-down permanent face up$/i, "retourne"],
];

/** « a creature you control with power 2 or less », « another Wolf or battle you control », « a permanent you control but don't own ». */
function sources(texte: string): PermFilter[] | null {
  const parts = texte.split(/ or (?!less\b|greater\b)/i);
  const fin = / you control$/i.test(texte) ? " you control" : "";
  const lus = parts.map((p) => {
    const autre = /^another /i.test(p);
    const t = p.replace(/^(?:an?|another) /i, "").replace(/ you control$/i, "");
    const f = parsePermanentSubject(parts.length > 1 || fin ? `${t} you control` : t);
    return f && f.whose === "you" ? { ...f, ...(autre ? { others: true } : {}) } : null;
  });
  return lus.every((f) => !!f) ? (lus as PermFilter[]) : null;
}

export function lireDeclencheursEnPlus(ligne: string): StaticAbility[] | null {
  const l = ligne.replace(/\.$/, "").trim();
  let m: RegExpExecArray | null;
  // Torpor Orb, Doorkeeper Thrull, Hushbringer, Elesh Norn.
  if ((m = /^((?:permanents|creatures|artifacts)(?: and (?:creatures|artifacts))?) entering(?: the battlefield)?( or dying)? don't cause abilities (of permanents your opponents control )?to trigger$/i.exec(l))) {
    const types = m[1]!.toLowerCase().split(" and ").map((t) => t.replace(/s$/, ""));
    return [{ kind: "declencheursMuets", types: types.includes("permanent") ? [] : types, ...(m[2] ? { morts: true } : {}), ...(m[3] ? { adversaires: true } : {}) }];
  }
  if ((m = /^if (.+) causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.exec(l))) {
    const evenement = EVENEMENTS.find(([re]) => re.test(m![1]!))?.[1];
    if (evenement) return [{ kind: "triggerDoubler", evenement }];
    if (/^a creature you control being dealt damage$/i.test(m[1]!)) return [{ kind: "triggerDoubler", taCreatureBlessee: true }];
    // Gandalf the White : « a legendary permanent or an artifact entering or leaving the battlefield ».
    const bouge = /^(.+) entering or leaving the battlefield$/i.exec(m[1]!);
    const filtres = bouge?.[1]!.split(/ or /i).map((t) => parsePermanentGroup(t.replace(/^an? /i, ""), "all"));
    return filtres?.every((f): f is PermFilter => !!f) ? [{ kind: "triggerDoubler", entreOuPart: filtres }] : null;
  }
  // Sanctum of All : « … of another Shrine you control triggers while you control six or more Shrines, … ».
  if ((m = /^if a triggered ability of (.+?) triggers(?: while (.+?))?, that ability triggers an additional time$/i.exec(l))) {
    const filtres = sources(m[1]!);
    const when = m[2] ? parseStaticCondition(m[2]) : undefined;
    return filtres && when !== null ? [{ kind: "triggerDoubler", source: filtres, ...(when ? { when } : {}) }] : null;
  }
  return null;
}
