/**
 * Lien de blocage d'un filtre de permanents (509.1g, 509.1h) : « creature blocking or blocked by ~ », « creatures blocking it »,
 * « creature it's blocking », « creatures that blocked or were blocked by it this turn », « creature that blocked this turn ».
 * Le filtre garde le lien (`PermanentFilter.face`) ; `resoudreTypes` le remplace par les objets concernés (`ids`), au ciblage comme à la résolution.
 * Les blocages déjà finis sont lus dans le journal du tour (`noteFait`, fait « bloque »).
 */
import { blockedBy, blockersOf, formerlyBlockedBy } from "./combat.js";
import type { PermanentFilter, Target } from "./effects-types.js";
import { faitCorrespond } from "./statics-conditions-tour.js";
import type { CardInstance, CardInstanceId, FaitDuTour, GameState } from "./types.js";

export interface LienDeBlocage {
  /** `bloque` : la créature bloque l'autre ; `bloquee` : elle est bloquée par l'autre ; `deux` : l'un ou l'autre. */
  rel: "bloque" | "bloquee" | "deux";
  /** L'autre créature : la source, « it » (cible, sinon événement, sinon source), le permanent auquel la source est attachée, une créature qui correspond, n'importe laquelle. */
  de: "source" | "it" | "hote" | "quiconque" | { filtre: PermanentFilter };
  /** Pas seulement maintenant : pendant ce tour ou ce combat, même si le blocage est fini. */
  quand?: "tour" | "combat";
}

const REF = "it|~|that creature|enchanted creature|equipped creature|an? .+?";

/** Sépare « creature blocking or blocked by ~ » en description (« creature ») et lien ; `null` si le texte n'a pas de lien. */
export function lireLienDeBlocage(texte: string, lireFiltre: (t: string) => PermanentFilter | null): { reste: string; lien: LienDeBlocage } | null {
  const t = texte.trim();
  let m: RegExpExecArray | null;
  let rel: LienDeBlocage["rel"];
  let ref: string | undefined;
  let quand: LienDeBlocage["quand"];
  if ((m = new RegExp(`^(.+?) that (blocked or (?:was|were) blocked by|blocked or (?:was|were) blocked(?= this)|blocked|(?:was|were) blocked by)(?: (${REF}))? this (turn|combat)$`, "i").exec(t))) {
    rel = / or /i.test(m[2]!) ? "deux" : /^blocked$/i.test(m[2]!) ? "bloque" : "bloquee";
    ref = m[3];
    quand = m[4]!.toLowerCase() === "turn" ? "tour" : "combat";
  } else if ((m = new RegExp(`^(.+?) (?:that's |that are )?(blocking or blocked by|blocking or being blocked by|blocking|(?<!un)blocked by) (${REF})$`, "i").exec(t))) {
    rel = / or /i.test(m[2]!) ? "deux" : /^blocking/i.test(m[2]!) ? "bloque" : "bloquee";
    ref = m[3]!;
  } else if ((m = /^(.+?) (?:(~|equipped creature|enchanted creature|that creature) is|(it)'s) blocking$/i.exec(t))) {
    rel = "bloquee";
    ref = m[2] ?? m[3]!;
  } else if ((m = /^(.+?) (~|it|that creature) blocked this (turn|combat)$/i.exec(t))) {
    rel = "bloquee";
    ref = m[2]!;
    quand = m[3]!.toLowerCase() === "turn" ? "tour" : "combat";
  } else return null;
  const reste = m[1]!;
  let de: LienDeBlocage["de"];
  if (!ref) de = "quiconque";
  else if (ref === "~") de = "source";
  else if (/^(?:it|that creature)$/i.test(ref)) de = "it";
  else if (/^(?:enchanted|equipped) creature$/i.test(ref)) de = "hote";
  else {
    const filtre = lireFiltre(ref.replace(/^an? /i, ""));
    // Le journal ne garde que les types et les couleurs de l'autre créature.
    if (!quand || !filtre || filtre.face) return null;
    if (Object.keys(filtre).some((k) => !["types", "notTypes", "subtype", "anySubtype", "notSubtype", "legendary", "colors"].includes(k))) return null;
    de = { filtre };
  }
  return { reste, lien: { rel, de, ...(quand ? { quand } : {}) } };
}

/** Les créatures qui ont ce lien avec l'autre créature, vues de `source` (permanent, sort ou capacité sur la pile). */
export function objetsLies(g: GameState, lien: LienDeBlocage, source: CardInstance | undefined, targets?: Target[]): CardInstanceId[] {
  const permanent = source?.ability ? g.cards[source.ability.sourceId] : source;
  const combat = g.combat;
  const ids = new Set<CardInstanceId>();
  const faits = (): FaitDuTour[] => (g.journalTour?.turn === g.turn.number ? g.journalTour.faits.filter((f) => f.k === "bloque" && (lien.quand !== "combat" || f.combat === (g.turn.combats ?? 0))) : []);
  if (lien.de === "quiconque" || typeof lien.de === "object") {
    const filtre = typeof lien.de === "object" ? lien.de.filtre : undefined;
    for (const f of faits()) {
      if (lien.rel !== "bloquee" && (!filtre || faitCorrespond(f.face!, filtre))) ids.add(f.id!);
      if (lien.rel !== "bloque" && (!filtre || faitCorrespond(f, filtre))) ids.add(f.face!.id!);
    }
    return [...ids];
  }
  const cible = targets?.find((t) => t.kind === "card" && g.cards[t.id]?.zone !== "stack");
  const autre =
    lien.de === "source" ? permanent?.instanceId : lien.de === "hote" ? (permanent?.zone === "battlefield" ? permanent.attachedTo : permanent?.lastKnown?.attachedTo) : (cible?.id ?? source?.ability?.eventCardId ?? permanent?.instanceId);
  if (!autre) return [];
  if (lien.quand) {
    for (const f of faits()) {
      if (lien.rel !== "bloquee" && f.face!.id === autre) ids.add(f.id!);
      if (lien.rel !== "bloque" && f.id === autre) ids.add(f.face!.id!);
    }
    return [...ids];
  }
  // 608.2h : si l'autre créature a quitté le combat, le blocage qu'elle avait.
  if (lien.rel !== "bloquee") for (const id of blockersOf(combat, autre)) ids.add(id);
  if (lien.rel !== "bloque") for (const id of [...blockedBy(combat, autre), ...(combat?.blockers[autre] ? [] : formerlyBlockedBy(combat, autre))]) if (combat?.attackers[id]) ids.add(id);
  return [...ids];
}

/** Libellé français du lien (« qui bloque ou est bloquée par cette carte »). */
export function libelleLien(lien: LienDeBlocage): string {
  const autre = lien.de === "source" ? "cette carte" : lien.de === "hote" ? "la créature attachée" : lien.de === "quiconque" ? "" : lien.de === "it" ? "cette créature" : `une créature ${lien.de.filtre.subtype ?? (lien.de.filtre.legendary ? "légendaire" : "")}`.trim();
  const fin = lien.quand === "tour" ? " ce tour" : lien.quand === "combat" ? " à ce combat" : "";
  const [bloque, bloquee] = lien.quand ? ["a bloqué", "a été bloquée par"] : ["bloque", "est bloquée par"];
  const texte = lien.rel === "bloque" ? `${bloque} ${autre}` : lien.rel === "bloquee" ? `${bloquee} ${autre}` : `${bloque} ou ${bloquee} ${autre}`;
  return ` qui ${texte.trim()}${fin}`;
}
