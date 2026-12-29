import { NUM } from "../text.js";
/**
 * « Remove … counters from … » (122.1) : lecture commune, en trois parties lues à part
 *
 * Lecteur de `parseSpellEffects` (dans les derniers de `LECTEURS`, une lecture existante ne change jamais) : combien (« all », « up to three », « X », « that many »),
 * quelle sorte de marqueur (absente : n'importe laquelle, au choix) et d'où (`SourceDeMarqueurs` : la source, « it », le permanent enchanté, une cible, un groupe,
 * « from among … »). Avec `ouMettre` : « put a plague counter on ~ or remove a plague counter from it », « for each kind of counter on target permanent, … ».
 * Et les suites sur les marqueurs de la source : « Then if it has no oil counters on it, sacrifice it », « Then if there are seven or more time counters on it, remove
 * those counters and it deals 20 damage to you » (la condition est vérifiée une fois, avant le retrait).
 * Les coûts « you may remove … . If you do / When you do, … » sont des `mayPayCost` (`resolutionCostOf`). Exécution : `spell-exec/retrait-marqueurs.ts`.
 * Effets produits : `retirerMarqueurs`, `mayPayCost`.
 */
import { resolutionCostOf } from "../activated.js";
import { amount, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { Amount, Effect, TargetSpec } from "../effects-types.js";
import type { SourceDeMarqueurs } from "../effects-types-effets-10.js";
import { parseSpellEffects } from "../effects.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";

const SORTE = "[+-]\\d\\/[+-]\\d|(?!or\\b|and\\b|loyalty or\\b)[a-z]+";
const maj = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

type Combien = Pick<Extract<Effect, { type: "retirerMarqueurs" }>, "nombre" | "jusqua">;

function combien(q: string, x: Amount | undefined): Combien | null {
  const t = q.toLowerCase();
  if (t === "all") return { nombre: "tous" };
  if (t === "any number of") return { nombre: "tous", jusqua: true };
  if (t === "that many") return { nombre: "event" };
  if (t === "twice x") return { nombre: x ?? "X", fois: 2 } as Combien;
  const m = new RegExp(`^(up to )?${NUM}$`, "i").exec(t);
  if (!m) return null;
  const n = amount(m[2]!);
  return { nombre: n === "X" ? (x ?? "X") : n, ...(m[1] ? { jusqua: true as const } : {}) };
}

/** « target creature », « another target permanent or opponent », « up to one target permanent », « target permanent or suspended card » : la cible, ou `null`. */
function cibleMarquee(t: string): TargetSpec | null {
  const m = /^(up to one )?(another |other )?target (.+?)$/i.exec(t);
  if (!m) return null;
  let quoi = m[3]!;
  const adversaire = /,? or opponent$/i.test(quoi);
  const suspendue = /,? or suspended card$/i.test(quoi);
  quoi = quoi.replace(/,? or (?:opponent|suspended card)$/i, "");
  // « artifact, creature, planeswalker[, or opponent] »
  if (adversaire && /,/.test(quoi)) quoi = quoi.replace(/, ([a-z]+)$/i, ", or $1");
  const filter = parsePermanentFilter(quoi);
  if (!filter) return null;
  return {
    label: `${permanentLabel(filter)}${adversaire ? " ou adversaire" : suspendue ? " ou carte suspendue" : ""}`,
    permanent: filter,
    ...(adversaire ? { player: true, opponent: true } : {}),
    ...(suspendue ? { suspended: true } : {}),
    ...(m[1] ? { upTo: true } : {}),
    ...(m[2] ? { another: true } : {}),
  };
}

/** D'où viennent les marqueurs ; une cible n'est ajoutée que si elle est lue. */
function origine(c: Lecture, texte: string): SourceDeMarqueurs | null {
  const { result } = c;
  const t = texte.trim().replace(/^the creature$/i, "that creature");
  const derniere = result.targets.length - 1;
  if (/^~$/.test(t)) return "source";
  if (/^(?:it|him|her|that (?:creature|permanent|planeswalker|artifact))$/i.test(t)) {
    if (derniere >= 0) return result.targets[derniere]!.permanent && !result.targets[derniere]!.anyNumber ? { cible: derniere } : null;
    return "event";
  }
  if (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact|planeswalker)$/i.test(t)) return "hote";
  const spec = cibleMarquee(t);
  if (spec) return { cible: c.target(spec) };
  let m: RegExpExecArray | null;
  if ((m = /^(?:from )?among (.+)$/i.exec(t))) {
    const filter = /^all permanents$/i.test(m[1]!) ? parsePermanentFilter("permanent") : parsePermanentFilter(m[1]!);
    return filter && { parmi: filter };
  }
  const deJoueur = /^(?:all |each )?(.+?) (?:that player|they) controls?$/i.exec(t);
  if (deJoueur) {
    const filter = parsePermanentFilter(deJoueur[1]!);
    return filter && !filter.controller && derniere < 0 ? { groupe: filter, deLEvenement: true } : null;
  }
  if (/\b(?:target|it|them|those|that)\b/i.test(t) || !/^(?:all|each) /i.test(t)) return null;
  const autres = /^(?:all|each) other /i.test(t);
  const filter = parsePermanentFilter(t.replace(/^(?:all|each) (?:other )?/i, ""));
  return filter && { groupe: filter, ...(autres ? { autres: true as const } : {}) };
}

/** La suite « remove those counters / remove them [all] » reprend la sorte de la condition. */
const reprendre = (t: string, sorte: string): string =>
  t.replace(/\bremove (?:those counters|all of them|them all|them)(?: from (?:it|~|him|her))?(?=,| and\b|\.|$)/i, `remove all ${sorte} counters from ~`);
/** « it » d'une suite sur la source, dit « ~ ». */
const deLaSource = (t: string): string =>
  t
    .replace(/\b(sacrifice|exile|transform|untap|tap|destroy|flip) (?:it|him|her)\b/gi, "$1 ~")
    .replace(/\b(?:it|he|she) deals\b/gi, "~ deals")
    .replace(/\b(from|on) (?:it|him|her)\b/gi, "$1 ~")
    .replace(/(^|and |, )(?:it|he|she) (gets|gains|can't)\b/gi, "$1~ $2");

export function lireRetraitMarqueurs(c: Lecture): boolean {
  if (/["•]/.test(c.s)) return false;
  return lireSuiteDeMarqueurs(c) || lireOuMettre(c) || lireRetrait(c);
}

function lireRetrait(c: Lecture): boolean {
  const { result } = c;
  const s = c.s.replace(/^then /i, "");
  const m = new RegExp(`^(you may )?remove (all|any number of|that many|twice X|(?:up to )?${NUM}) (?:(${SORTE}) )?counters? from (.+?)(?:, where X is (.+))?$`, "i").exec(s);
  if (!m) return false;
  const libre = /^(?:any number|up to)/i.test(m[2]!);
  const suite = (c.sentences[c.index + 1] ?? "").trim();
  if (m[1] && !libre) {
    // « You may remove a counter from it. If you do, … » : payé, ou non, pendant la résolution (608.2d).
    if (!/^(?:if|when) you (?:do|don't), /i.test(suite) || result.targets.length > 0) return false;
    const cost = resolutionCostOf(s.replace(/^you may /i, ""));
    if (!cost) return false;
    result.effects.push({ type: "mayPayCost", cost });
    return true;
  }
  const avant = result.targets.length;
  const x = m[6] ? quantityOf(m[6], result.targets.length - 1) : undefined;
  if (x === null) return false;
  const n = combien(m[2]!, x);
  // Enchanted River's Grasp : « tap enchanted creature and remove all counters from it » : « it » est l'hôte.
  const deLHote = /^it$/i.test(m[5]!.trim()) && result.effects.at(-1)?.type === "tapAttached";
  const de = n && (deLHote ? "hote" : origine(c, m[5]!));
  // Nazar : « you may remove three feeding counters from it. If you do, … » : tout ou rien, comme un coût (608.2d, 118.12).
  const exact = n && typeof n.nombre === "number" && n.nombre > 1 && !n.jusqua && /^(?:if|when) you (?:do|don't), /i.test(suite);
  if (!n || !de) {
    result.targets.length = avant;
    return false;
  }
  result.effects.push({ type: "retirerMarqueurs", de, ...n, ...(exact ? { exact: true as const } : {}), ...(m[4] ? { sorte: m[4].toLowerCase() } : {}) });
  return true;
}

function lireOuMettre(c: Lecture): boolean {
  const { result } = c;
  let m: RegExpExecArray | null;
  const pousser = (de: SourceDeMarqueurs | null, plus: { sorte?: string; chaqueSorte?: true }): boolean => {
    if (!de) return false;
    result.effects.push({ type: "retirerMarqueurs", de, nombre: 1, ouMettre: true, ...plus });
    return true;
  };
  // Quarry Hauler, Dramatist's Puppet.
  if ((m = /^for each kind of counter on (target .+), put another counter of that kind on it or remove one from it$/i.exec(c.s))) return pousser(origine(c, m[1]!), { chaqueSorte: true });
  // Plague Boiler, Sigurd, Immard : « … or remove one from it ».
  if ((m = new RegExp(`^put an? (${SORTE}) counter on (.+?) or remove (?:one|an? (${SORTE}) counter) from (?:it|~|him|her)$`, "i").exec(c.s)) && (!m[3] || m[3].toLowerCase() === m[1]!.toLowerCase())) return pousser(origine(c, m[2]!), { sorte: m[1]!.toLowerCase() });
  return false;
}

/** « Then if it has no / N or more K counters on it, … » : la suite est lue seule, dite de la source, et porte la condition. */
function lireSuiteDeMarqueurs(c: Lecture): boolean {
  const { result } = c;
  const m = new RegExp(`^(?:then )?if (?:(?:it|~|he|she) has (no|${NUM} or more) (${SORTE}) counters on (?:it|~|him|her)|there are (no|${NUM} or more) (${SORTE}) counters on (?:it|~|him|her)), (.+)$`, "i").exec(c.s);
  if (!m) return false;
  // « it » n'est la source que si la phrase d'avant parle d'elle.
  const avant = result.effects.at(-1);
  const deSoi = !!avant && (avant.type === "counterSelf" || (avant.type === "retirerMarqueurs" && avant.de === "source") || (avant.type === "draw" && result.effects.at(-2)?.type === "counterSelf"));
  if (!deSoi && !/^(?:then )?if ~ has |on ~, /i.test(c.s)) return false;
  if (result.targets.length > 0) return false;
  const sorte = (m[3] ?? m[6])!.toLowerCase();
  const borne = (m[1] ?? m[4])!;
  const corps = deLaSource(reprendre(m[7]!, sorte));
  const lu = parseSpellEffects(`${maj(corps)}.`, c.cardName);
  if (lu.unknown.length > 0 || lu.targets.length > 0 || lu.modes || lu.effects.length === 0) return false;
  // Une condition déjà tenue pour une autre sorte de marqueur ne se relit pas dans la même résolution.
  if (lu.effects.some((e) => e.ifSelfCounters || e.ifSelfNoCounters) || result.effects.some((e) => e.ifSelfCounters)) return false;
  if (/^no$/i.test(borne)) {
    // La source sacrifiée d'abord n'a plus de marqueurs : la suite garde la condition vraie.
    for (const e of lu.effects) result.effects.push({ ...e, ifSelfNoCounters: sorte });
    return true;
  }
  const n = amount((m[2] ?? m[5])!);
  if (typeof n !== "number") return false;
  for (const e of lu.effects) result.effects.push({ ...e, ifSelfCounters: { kind: sorte, atLeast: n } });
  return true;
}
