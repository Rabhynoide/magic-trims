/**
 * Couleurs et types de terrain (105, 305.6 et 305.7, 612, 702.16) : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Deux entrées, qui ne changent jamais une lecture existante :
 *   - `relireCouleurs` (texte entier) : la même chose dite autrement (`REECRITURES`), relue par tous les lecteurs ;
 *   - `lireCouleurs` (une phrase, avec les effets d'avant) : « target land becomes an Island », « target creature becomes black and gains fear »
 *     (grammaire commune `lireFormeEnPlus`), « target spell or permanent becomes red », protections au choix, « change the text of … », et la condition
 *     sur la couleur ou le type : « If that creature is black, … [instead] », « If that land is a Mountain, … [instead] ».
 * Effets produits en propre : `nommerCouleur`, `protectionAuChoix`, `changerMots` ; sinon `devientEnPlus`, `changerCouleur` et les effets de la phrase d'avant,
 * redits avec un autre nombre.
 */
import { COLORS, permanentLabel, parsePermanentFilter } from "../effects-filters.js";
import { parseSpellFilter, spellLabel } from "../effects-match.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import { lireFormeEnPlus } from "../forme-en-plus.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { sujetDe } from "./en-plus.js";

type Lu = { targets: TargetSpec[]; effects: Effect[] };
type Lire = (texte: string) => SpellEffects;

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const COULEUR = "white|blue|black|red|green";
const LISTE = `(?:${COULEUR})(?:(?:, |,? or |,? and\\/or )(?:${COULEUR}))*`;
const couleursDe = (texte: string): string[] => texte.toLowerCase().split(/,? or |,? and\/or |, /).map((mot) => COLORS[mot]!);

/** Le texte redit comme les lecteurs l'attendent. */
const REECRITURES: [RegExp, string][] = [
  // Mot de capacité (207.2c).
  [/^Radiance — /, ""],
  // Wash Out, Root Greevil.
  [/^((?:Destroy|Return) all [a-z]+s) of the color of your choice\b/i, "Choose a color. $1 of the chosen color"],
  // Kabira Evangel (« you may » est lu par le déclencheur).
  [/^choose a color\. If you do, (.+? you control) gain protection from the chosen color until end of turn\.?$/i, "$1 gain protection from the color of your choice until end of turn."],
  // Rude Awakening, Thelonite Druid, Jolrael : des terrains animés en groupe gardent leurs types (205.1b).
  [/^(?:Until end of turn, )?((?!up to|any|target|X)[^.]+?) become (\d+\/\d+ (?:[a-z]+ )*(?:[A-Z][a-z]+ )*creatures(?: with [a-z, ]+?)?)(?: that are still lands| until end of turn\. They're still lands)\.?$/i, "Until end of turn, all $1 become $2."],
  // Puca's Eye.
  [/^Draw a card, then choose a color\. ~ becomes the chosen color\.?$/i, "Draw a card. Choose a color. ~ becomes the chosen color."],
  // Lithomantic Barrage.
  [new RegExp(`\\bIt deals (\\d+) damage instead if that target is (${LISTE})\\.?$`, "i"), "If that permanent is $2, it deals $1 damage instead."],
  // Mondo Gecko.
  [/^Until end of turn, ~ becomes the color of your choice and gains hexproof from that color\.?$/i, "Choose a color. ~ becomes the chosen color until end of turn. ~ gains hexproof from the chosen color until end of turn."],
];

export function relireCouleurs(texte: string, lire: Lire): SpellEffects | null {
  if (/•/.test(texte)) return null;
  const reecrit = REECRITURES.reduce((t, [re, vers]) => t.replace(re, vers), texte.trim());
  if (reecrit === texte.trim()) return null;
  const lu = lire(reecrit);
  return lu.unknown.length === 0 && lu.effects.length > 0 ? lu : null;
}

/** « target spell or permanent », « target spell », « target instant or sorcery spell » : un sort, avec ou sans les permanents. */
function cibleSort(texte: string): TargetSpec | null {
  const m = /^target (?:(.+? spell|spell)|spell or (permanent))$/i.exec(texte);
  if (!m) return null;
  if (m[2]) return { label: "sort ou permanent", permanent: { types: [], notTypes: [] }, spell: { types: [], notTypes: [] } };
  const spell = /^spell$/i.test(m[1]!) ? { types: [], notTypes: [] } : parseSpellFilter(m[1]!.replace(/ spell$/i, ""));
  return spell ? { label: spellLabel(spell), spell } : null;
}

/** « SUJET becomes red and gains haste [until end of turn] ». */
function lireDevient(c: Lecture, phrase: string, autres: () => readonly Lecteur[]): boolean {
  const { result } = c;
  let s = phrase.replace(/^one or more target creatures become\b/i, "any number of target creatures become");
  let duree: "forever" | undefined = "forever";
  let m: RegExpExecArray | null;
  if ((m = /^until end of turn, (.+)$/i.exec(s)) || (m = /^(.+) until end of turn$/i.exec(s))) {
    duree = undefined;
    s = m[1]!;
  }
  if (!/\b(?:becomes?|is|are|gains? all basic land types)\b/i.test(s.replace(/"[^"]*"/g, "")) || !(m = /^(.+?) (?=(?:gets?|gains?|becomes?|loses?) )(.+)$/i.exec(s)) || /\buntil\b|\bfor as long as\b/i.test(m[2]!)) return false;
  const sort = cibleSort(m[1]!);
  const forme = lireFormeEnPlus(m[2]!, true);
  if (!forme || !(forme.setColors || forme.terrain?.length || forme.auChoix || forme.sansTypes || forme.subtypes)) return false;
  if (sort) {
    if (Object.keys(forme).some((k) => k !== "setColors" && k !== "auChoix") || Array.isArray(forme.auChoix)) return false;
    result.effects.push({ type: "changerCouleur", target: c.target(sort), colors: forme.setColors ?? [], ...(forme.auChoix ? { auChoix: true as const } : {}), ...(duree ? { duration: duree } : {}) });
    return true;
  }
  // Un bonus sans durée n'existe pas sur un objet (`addPtBoost` finit avec le tour).
  if (forme.bonus && duree) return false;
  // « Any number of target creatures » est lu au singulier par `cibles-en-nombre.ts` ; ici au moins une (« one or more », 601.2c).
  const plusieurs = /^any number of target creatures$/i.test(m[1]!);
  const effets = result.effects.length;
  if (plusieurs) {
    const permanent = parsePermanentFilter("creature")!;
    const target = c.target({ label: permanentLabel(permanent), permanent, anyNumber: true, distinct: true, ...(/^one or more\b/i.test(phrase) ? { auMoinsUne: true as const } : {}) });
    result.effects.push({ type: "devientEnPlus", forme, target, each: true, ...(duree ? { duration: duree } : {}) });
    return true;
  }
  const sujet = sujetDe(c, m[1]!.replace(/^all /i, ""), autres);
  if (!sujet) return false;
  result.effects.splice(effets);
  result.effects.push({ type: "devientEnPlus", forme, ...sujet, ...(duree ? { duration: duree } : {}) });
  return true;
}

function lireProtection(c: Lecture, phrase: string, autres: () => readonly Lecteur[]): boolean {
  const { result } = c;
  const m = /^(.+?) gains? protection from (?:(artifacts|colorless) or from the color of your choice|(the color of your choice)|the color of its (controller)'s choice|each of (?:that (?:creature|permanent)'s) (colors)) until end of turn$/i.exec(phrase);
  if (!m) return false;
  const plus = { ...(m[2] ? { aussi: m[2].toLowerCase() as "artifacts" | "colorless" } : {}), ...(m[4] ? { par: "controleur" as const } : {}) };
  let couleursDuRang: { couleursDe?: number } = {};
  if (m[5]) {
    const rang = result.targets.length - 1;
    if (rang < 0 || !result.targets[rang]!.permanent || result.targets[rang]!.anyNumber) return false;
    couleursDuRang = { couleursDe: rang };
  }
  if (/^you$/i.test(m[1]!)) {
    result.effects.push({ type: "protectionAuChoix", toi: true, ...plus, ...couleursDuRang });
    return true;
  }
  const effets = result.effects.length;
  const sujet = sujetDe(c, m[1]!, autres);
  if (!sujet || sujet.sauf || sujet.player !== undefined) return false;
  result.effects.splice(effets);
  result.effects.push({ type: "protectionAuChoix", ...sujet, ...plus, ...couleursDuRang });
  return true;
}

/** L'effet d'avant, redit avec un autre nombre : « it deals 6 damage instead », « it gets -4/-4 until end of turn instead », « put two +1/+1 counters on ~ instead ». */
function redire(corps: string, avant: Effect[]): Effect[] | null {
  let m: RegExpExecArray | null;
  if (avant.length !== 1) return null;
  const [e] = structuredClone(avant);
  if ((m = /^(?:~|it|he|she) deals (\d+) damage(?: to (?:it|that (?:creature|permanent)))?$/i.exec(corps)) && e!.type === "damage" && typeof e!.amount === "number") return [{ ...e!, amount: parseInt(m[1]!, 10) }];
  if ((m = /^(?:it|that creature|those creatures) gets? ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(corps)) && (e!.type === "pumpTarget" || e!.type === "grantAll") && !(e!.keywords?.length)) return [{ ...e!, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  return null;
}

const TYPES_DE_CARTE = new Set(["creature", "artifact", "enchantment", "planeswalker", "land"]);

/** « If that land is a Mountain, … », « If that creature is black or red, … instead ». */
function lireCondition(c: Lecture, phrase: string, lire: (texte: string) => Lu | null, avant: () => Effect[]): boolean {
  const { result } = c;
  const m = new RegExp(`^(?:then )?if (that (?:creature|permanent|land)|it|enchanted creature)(?: is|'s) (?:(${LISTE})|an? (Plains|Island|Swamp|Mountain|Forest|Desert)|(an? [A-Z][a-z]+(?:(?:, [A-Z][a-z]+)*,? or [A-Z][a-z]+)?)), (.+)$`, "i").exec(phrase);
  if (!m) return false;
  // Purifying Dragon, Turtle Van : « If that creature is a Zombie », « … is a Mutant, Ninja, or Turtle » : un type de créature de la dernière cible.
  const sousTypes = m[4]?.replace(/^an? /i, "").split(/,? or |, /);
  // Topple the Statue, Shields Up! : « If it's an artifact / a creature » : un type de carte. Un autre mot en minuscules (« a token ») n'est pas lu.
  if (sousTypes?.some((s) => !/^[A-Z]/.test(s) && !TYPES_DE_CARTE.has(s))) return false;
  const deType = (s: string): PermanentFilter => (TYPES_DE_CARTE.has(s) ? { types: [s as PermanentFilter["types"][number]], notTypes: [] } : { types: [], notTypes: [], subtype: s });
  const remplace = /\binstead\b/i.test(m[5]!);
  const corps = m[5]!.replace(/^instead,? | instead$| instead(?= until )/i, "").trim();
  if (/\binstead\b/i.test(corps)) return false;
  // Ether Well : « you may … instead » : refusé, la phrase d'avant a lieu (`ephemeres-et-rituels.ts`).
  if (remplace && /^you may\b/i.test(corps)) return false;
  const rang = result.targets.length - 1;
  const derniere = result.targets[rang];
  if (m[4] && rang < 0) return false;
  const surEvenement = !!m[3] || (rang < 0 && /^that/i.test(m[1]!));
  // « If that creature is red, … » : la dernière cible, si c'est un permanent seul.
  if (!surEvenement && (rang < 0 || !derniere!.permanent || derniere!.anyNumber || derniere!.perOpponent || /^enchanted/i.test(m[1]!))) return false;
  // « that land » : l'objet de l'événement, jamais une cible de la phrase d'avant.
  if (surEvenement && derniere?.permanent?.types.includes("land")) return false;
  const cond = (not: boolean): { ifEventEst?: Effect["ifEventEst"]; ifTargetIs?: Effect["ifTargetIs"] } =>
    surEvenement
      ? { ifEventEst: { ...(m[3] ? { sousType: m[3] } : { couleurs: couleursDe(m[2]!) }), ...(not ? { not: true as const } : {}) } }
      : { ifTargetIs: { target: rang, filtre: sousTypes ? (sousTypes.length === 1 ? deType(sousTypes[0]!) : { types: [], notTypes: [], anyOf: sousTypes.map(deType) }) : { types: [], notTypes: [], colors: couleursDe(m[2]!) }, ...(not ? { not: true } : {}) } };
  // « double the number of +1/+1 counters on it » : sur la cible, dit en toutes lettres.
  if (sousTypes && /^double the number of (\S+) counters on it$/i.test(corps) && !remplace) {
    result.effects.push({ type: "doubleCounters", target: rang, single: true, kind: /of (\S+) counters/i.exec(corps)![1]!, ...cond(false) } as Effect);
    return true;
  }
  const precedents = avant();
  if (remplace && (precedents.length === 0 || precedents.some((e) => e.ifTargetIs || e.ifEventEst))) return false;
  const redits = remplace ? redire(corps, precedents) : null;
  const cible = /^(exile|destroy|tap|untap) (?:it|that (?:creature|permanent))$/i.exec(corps)?.[1]?.toLowerCase();
  const surLaCible = /^put (?:it|that (?:creature|permanent)) on (top|the bottom) of its owner's library$/i.exec(corps);
  // Le compilateur renonce à vérifier un littéral contre toute l'union `Effect`.
  const geste = (e: { type: string; target: number; position?: "top" | "bottom" }): Effect => e as unknown as Effect;
  const lu: Lu | null = redits
    ? { targets: result.targets.slice(), effects: redits }
    : !surEvenement && cible
      ? { targets: result.targets.slice(), effects: [geste({ type: cible === "untap" ? "untapTarget" : cible, target: rang })] }
      : !surEvenement && surLaCible
        ? { targets: result.targets.slice(), effects: [geste({ type: "permanentToLibrary", target: rang, position: /top/i.test(surLaCible[1]!) ? "top" : "bottom" })] }
        : lire(cap(corps));
  if (!lu || lu.effects.length === 0 || lu.effects.some((e) => e.ifTargetIs || e.ifEventEst)) return false;
  // Une phrase relue seule ne doit pas parler de l'objet de l'événement à la place de la cible.
  if (!surEvenement && /"event/i.test(JSON.stringify(lu.effects))) return false;
  if (remplace) for (const e of precedents) Object.assign(e, cond(true));
  result.targets.push(...lu.targets.slice(result.targets.length));
  result.effects.push(...lu.effects.map((e): Effect => Object.assign(structuredClone(e), cond(false))));
  return true;
}

/** Remplace le seul filtre « les créatures » (types demandés) de ces effets par le même, restreint ; `null` s'il n'y en a pas exactement un par effet. */
function restreindre(effets: Effect[], type: string, plus: Partial<PermanentFilter>): Effect[] | null {
  const restreints = effets.map((e) => {
    const copie = structuredClone(e) as Effect & { filter?: PermanentFilter; permanents?: PermanentFilter[]; players?: unknown };
    const f = copie.filter ?? (copie.permanents?.length === 1 && !copie.players ? copie.permanents[0] : undefined);
    if (!f || f.types.length !== 1 || f.types[0] !== type) return null;
    Object.assign(f, plus);
    return copie as Effect;
  });
  return restreints.length > 0 && restreints.every((e): e is Effect => !!e) ? restreints : null;
}

/** Radiance (« target creature and each other creature that shares a color with it ») et « each creature of the chosen color » : la phrase dite de tous, puis restreinte. */
function lireGroupeDeCouleur(c: Lecture, phrase: string, lire: (texte: string) => Lu | null): boolean {
  const { result } = c;
  // Incite Hysteria : la capacité donnée empêche de bloquer jusqu'à la fin du tour.
  const dite = phrase.replace(/^until end of turn, (.+?) gain "(?:~|this (?:creature|permanent)) can't block\."?"$/i, "$1 can't block this turn");
  const irradie = /\btarget (creature|enchantment) and each other \1 that shares a color with it\b/i.exec(dite);
  const precedent = result.effects.at(-1) as { filter?: PermanentFilter } | undefined;
  const memes = /^those creatures\b/i.test(dite) && precedent?.filter?.couleurPartagee !== undefined;
  const choisie = /\b(?:each|all) (creature)s? of the chosen color\b/i.exec(dite);
  if (!irradie && !memes && !choisie) return false;
  if (choisie && !result.effects.some((e) => e.type === "nommerCouleur")) return false;
  const type = (irradie?.[1] ?? choisie?.[1] ?? "creature").toLowerCase();
  const apres = /\bdeals? (?:\d+|X) damage to $/i.test(dite.slice(0, (irradie ?? choisie)?.index ?? 0)) ? `each ${type}` : `all ${type}s`;
  const lu = lire(cap(irradie ? dite.replace(irradie[0], () => apres) : choisie ? dite.replace(choisie[0], () => apres) : dite.replace(/^those creatures/i, "all creatures")).replace(/^All creatures can't/, "Creatures can't"));
  if (!lu || lu.targets.length > result.targets.length) return false;
  const rang = memes ? precedent!.filter!.couleurPartagee! : result.targets.length;
  const effets = restreindre(lu.effects, type, choisie ? { couleurChoisie: true } : { couleurPartagee: rang });
  if (!effets) return false;
  if (irradie) {
    const permanent = parsePermanentFilter(type)!;
    c.target({ label: permanentLabel(permanent), permanent });
  }
  result.effects.push(...effets);
  return true;
}

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). `avant` : les effets de la phrase précédente. */
export function lireCouleurs(c: Lecture, phrase: string, autres: () => readonly Lecteur[], lire: (texte: string) => Lu | null, avant: () => Effect[]): boolean {
  if (/•/.test(phrase)) return false;
  const { result } = c;
  // Ghostfire : la couleur imprimée le dit déjà (604.3 : une capacité qui définit une caractéristique).
  if (/^~ is (?:colorless|all colors)$/i.test(phrase) && c.index === 0) return true;
  if (/^choose a color$/i.test(phrase) && c.sentences.slice(c.index + 1).some((t) => /\bthe chosen color\b/i.test(t))) {
    result.effects.push({ type: "nommerCouleur", ...(c.sentences.slice(c.index + 1).some((t) => /\b(?:destroy|exile|return|damage)\b/i.test(t)) ? { contre: true as const } : {}) });
    return true;
  }
  // Mondo Gecko : « ~ becomes the chosen color until end of turn » (la couleur choisie par la phrase d'avant).
  const devient = /^~ becomes the chosen color( until end of turn)?$/i.exec(phrase);
  if (devient && result.effects.at(-1)?.type === "nommerCouleur") {
    result.effects.push({ type: "changerCouleur", soi: true, auChoix: "choisie", colors: [], ...(devient[1] ? {} : { duration: "forever" as const }) });
    return true;
  }
  const mots = /^change the text of target permanent by replacing all instances of one color word with another or one basic land type with another( until end of turn)?$/i.exec(phrase);
  if (mots) {
    result.effects.push({ type: "changerMots", target: c.target({ label: "permanent", permanent: { types: [], notTypes: [] } }), ...(mots[1] ? {} : { duration: "forever" as const }) });
    return true;
  }
  return lireGroupeDeCouleur(c, phrase, lire) || lireProtection(c, phrase, autres) || lireDevient(c, phrase, autres) || lireCondition(c, phrase, lire, avant);
}
