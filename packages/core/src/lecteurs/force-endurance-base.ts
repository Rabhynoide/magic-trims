/**
 * Force et endurance de base (613.4b, couche 7b) : « [Until end of turn,] ~ / target X [loses all abilities and] has / becomes … base power and toughness N/N … »
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, après `lireAnimation` qui garde les formes plus précises).
 * Une seule grammaire sujet / verbe / objet / durée : le sujet (la source ou une cible), « loses all abilities », le nouveau type
 * (couleur, sous-types, « artifact creature », « in addition to its other types »), les valeurs, les mots-clés gagnés, la durée.
 * Effets produits : `setBasePT`, `animate`, `loseAllAbilities`, `pumpSelf`, `pumpTarget`
 */
import { COLORS, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import { keywordList } from "../text.js";
import type { Lecture } from "./contexte.js";

const COULEUR = "(?:white|blue|black|red|green|colorless)";

/** Force et endurance de base d'une source ou d'une cible, avec ce que le permanent devient et les mots-clés gagnés. */
export function lireForceEnduranceBase(c: Lecture): boolean {
  const { result, target } = c;
  let s = c.s.trim();
  let m: RegExpExecArray | null;
  if (!/base power/i.test(s)) return false;
  // Durée : « Until end of turn, … » / « … until end of turn » ; « until your next turn » ; sans durée dite : pour toujours (611.2a) seulement pour « becomes ».
  let duree: "eot" | "next" | null = null;
  if ((m = /^until (end of turn|your next turn), (.+)$/i.exec(s))) {
    duree = /next/i.test(m[1]!) ? "next" : "eot";
    s = m[2]!;
  } else if ((m = /^(.+?),? until (end of turn|your next turn)$/i.exec(s))) {
    duree = /next/i.test(m[2]!) ? "next" : "eot";
    s = m[1]!;
  }
  // « you may have X's base power and toughness become N/N » n'est pas lu ici : c'est un choix du joueur (« may ») que cette lecture ne sait pas demander.
  if (/^you may /i.test(s)) return false;
  let sujet: string;
  let corps: string;
  if ((m = /^(.+?) (loses?) all abilities and (?:has|have|becomes?|become|is|are) (.+)$/i.exec(s))) {
    sujet = m[1]!;
    corps = `loses all abilities and ${m[3]!}`;
  } else if ((m = /^(.+?) (?:has|have|becomes?|become|is|are) (.+)$/i.exec(s)) && /\b(?:base power|an? )/i.test(m[2]!)) {
    sujet = m[1]!;
    corps = m[2]!;
  } else return false;
  const perd = /^loses all abilities and /i.test(corps);
  corps = corps.replace(/^loses all abilities and /i, "");
  const r = new RegExp(`^(?:(an?) (?:(${COULEUR}(?: and ${COULEUR})?) )?((?:[A-Z][a-z]+ )*?)((?:artifact )?creature )?with )?base power(?: and toughness (\\d+|X)\\/(\\d+|X)| (\\d+))( in addition to its other types)?(?: until end of turn)?(.*)$`).exec(corps);
  if (!r) return false;
  const [, article, couleurs, sousTypes, creature, p, t, pSeule, enPlus, queue] = r;
  let perdTout = perd;
  const keywords: string[] = [];
  for (const item of (queue ?? "").trim().replace(/^,?\s*(?:and )?/i, "").split(/,? and |, /).map((x) => x.trim().replace(/ until end of turn$/i, "")).filter(Boolean)) {
    if (/^loses all abilities$/i.test(item)) perdTout = true;
    else {
      const kws = keywordList(item.replace(/^(?:gains?|has|have) /i, ""));
      if (kws.length === 0 || !kws.every(knownKeyword)) return false;
      keywords.push(...kws);
    }
  }
  const types = creature && /^artifact/i.test(creature) ? ["Artifact"] : undefined;
  const subtypes = sousTypes?.trim() ? sousTypes.trim().split(" ") : [];
  const devient = !!article;
  const soi = sujet === "~";
  // La force de base seule : la source, ou une créature ciblée (Symmetry Sage), jamais un groupe.
  if (pSeule !== undefined && (devient || perdTout || duree === "next")) return false;
  if ((p === "X" || t === "X") && (devient || soi)) return false;
  const nb = (v: string) => (v === "X" ? ("X" as const) : parseInt(v, 10));
  // Le sujet : la source, une cible (« up to one other target … », « another target … », « target … other than ~ »), ou un groupe (« creatures you control », « each unblocked creature »).
  let cible: number | undefined;
  let groupe: ReturnType<typeof parsePermanentFilter> = null;
  let autres = false;
  if (!soi) {
    const tm = /^(up to one )?(?:(?:other|another) )?target (.+?)(?: other than ~)?$/i.exec(sujet);
    const dernier = result.targets.length - 1;
    if (/^(?:that creature|it)$/i.test(sujet) && dernier >= 0 && result.targets[dernier]!.permanent?.types.includes("creature")) {
      cible = dernier;
    } else if (tm) {
      const filter = parsePermanentFilter(tm[2]!);
      if (!filter) return false;
      const another = /\b(?:other|another)\b/i.test(sujet);
      cible = target({ label: permanentLabel(filter), permanent: filter, ...(tm[1] ? { upTo: true } : {}), ...(another ? { another: true } : {}) });
    } else {
      const gm = /^(?:each |all )?(other )?(.+)$/i.exec(sujet);
      groupe = gm ? parsePermanentFilter(gm[2]!.replace(/^creatures$/i, "creature")) : null;
      if (!groupe || !groupe.types.includes("creature") || /\btarget (?:player|opponent)\b/i.test(sujet)) return false;
      autres = !!gm![1];
      if (autres && perdTout) return false;
    }
  }
  if (pSeule !== undefined && !soi && cible === undefined) return false;
  const suite = duree === "next" ? { duration: "untilYourNextTurn" as const } : {};
  if (!devient) {
    // « has base power and toughness 5/5 [and gains trample] until end of turn » : couche 7b (et couche 6 pour les mots-clés), jusqu'à la fin du tour.
    if (soi && (duree === "next" || perdTout)) return false;
    if (duree === null && !soi) return false;
    if (groupe && (keywords.length > 0 && duree === "next")) return false;
    if (cible !== undefined && perdTout) result.effects.push({ type: "loseAllAbilities", target: cible, ...suite });
    if (groupe && perdTout) result.effects.push({ type: "loseAllAbilities", filter: groupe, ...suite });
    if (soi) result.effects.push({ type: "setBasePT", selfPowerOnly: true, power: p !== undefined ? parseInt(p, 10) : parseInt(pSeule!, 10), ...(t !== undefined ? { toughness: parseInt(t, 10) } : {}) });
    else if (groupe) result.effects.push({ type: "setBasePT", filter: groupe, power: nb(p!), toughness: nb(t!), ...(autres ? { exceptSelf: true as const } : {}), ...suite });
    else if (pSeule !== undefined) result.effects.push({ type: "setBasePT", target: cible!, power: parseInt(pSeule, 10), forceSeule: true });
    else result.effects.push({ type: "setBasePT", target: cible!, power: nb(p!), toughness: nb(t!), ...suite });
    if (keywords.length > 0) {
      if (soi) result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords });
      else if (groupe) result.effects.push({ type: "grantAll", filter: groupe, keywords, ...(autres ? { others: true as const } : {}) });
      else result.effects.push({ type: "pumpTarget", target: cible!, power: 0, toughness: 0, keywords });
    }
    return true;
  }
  // « becomes a blue Frog with base power and toughness 1/1 » : types, couleurs, force et endurance de base (couches 4, 5 et 7b) ; sans durée : pour toujours.
  if (p === undefined || autres) return false;
  const colors = couleurs ? couleurs.split(" and ").map((w) => (w === "colorless" ? null : COLORS[w]!)).filter((x): x is string => !!x) : undefined;
  if (!types && !creature && subtypes.length === 0 && !colors) return false;
  result.effects.push({
    type: "animate",
    ...(soi ? { self: true as const } : groupe ? { filter: groupe } : { target: cible! }),
    keywords,
    power: parseInt(p, 10),
    toughness: parseInt(t!, 10),
    ...(types ? { types } : {}),
    ...(subtypes.length > 0 ? { subtypes } : {}),
    ...(subtypes.length > 0 && !enPlus ? { replaceCreatureTypes: true as const } : {}),
    ...(colors ? { colors } : {}),
    ...(perdTout ? { loseAbilities: true as const } : {}),
    ...(duree === "next" ? { duration: "untilYourNextTurn" as const } : duree === null ? { duration: "forever" as const } : {}),
  });
  return true;
}
