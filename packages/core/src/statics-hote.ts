/**
 * Ce qu'une Aura (ou un Équipement) dit de son hôte : « Enchanted land is an Island », « Enchanted creature gets +1/+1, has flying and ward {2}, and is
 * goaded », « Enchanted land is a 2/2 blue Elemental creature with flying. It's still a land ». Dernier recours, après `parseStaticLine` et `parseTantQue`.
 *
 * La phrase est coupée en prédicats, lus un par un puis réunis dans un seul effet « attached » (chaque morceau joue dans sa couche, 613.1).
 * Un prédicat déjà connu passe par `parseStaticLine` ; ceux d'ici sont « is … » (types, couleurs, 205.1a et 305.7), « loses … » et les listes
 * qui mêlent mots-clés et capacités données en texte.
 */
import { isCreatureSubtype } from "./statics-couts.js";
import { parseCount } from "./statics-filtres.js";
import { predicats } from "./statics-tant-que.js";
import type { StaticAbility } from "./statics-types.js";

type Attachee = Extract<StaticAbility, { kind: "attached" }>;
type Morceau = Partial<Omit<Attachee, "kind">>;
type Lire = (ligne: string) => StaticAbility | null;

const LETTRES: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COULEUR = "white|blue|black|red|green|colorless";
const TERRAINS_DE_BASE = "Plains|Island|Swamp|Mountain|Forest";
const TYPES = /^(artifact|creature|enchantment|land)$/;
/** Mots-clés à nombre ou à coût : ce sont des capacités, données en texte (couche 6). */
const CAPACITE_EN_TEXTE = /^(?:(?:ward|equip|cycling) (?:\{[^}]+\})+|(?:afterlife|poisonous|annihilator|bushido|afflict|renown|frenzy|rampage) \d+)$/i;

const majuscule = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** « lifelink and ward {2} », « haste and "At the beginning of your upkeep, …" » : les mots-clés d'un côté, les capacités en texte de l'autre. */
function lireListe(liste: string, lire: Lire): Morceau | null {
  const cites: string[] = [];
  const masque = liste.trim().replace(/"([^"]*)"/g, (_, t: string) => `§${cites.push(t.replace(/[.,]?$/, ".")) - 1}`);
  const motsCles: string[] = [];
  const textes: string[] = [];
  for (const mot of masque.split(/, and |, | and /).map((x) => x.trim()).filter(Boolean)) {
    const q = /^§(\d+)$/.exec(mot);
    if (q) textes.push(cites[Number(q[1])]!.replace(/^\[([+−-]?(?:\d+|X))\]:/, "$1:"));
    else if (CAPACITE_EN_TEXTE.test(mot)) textes.push(majuscule(mot));
    else motsCles.push(mot);
  }
  let keywords: string[] = [];
  if (motsCles.length > 0) {
    const st = lire(`Enchanted creature has ${motsCles.length > 1 ? `${motsCles.slice(0, -1).join(", ")} and ${motsCles.at(-1)!}` : motsCles[0]!}`);
    if (!seulementMotsCles(st)) return null;
    keywords = st.keywords;
  }
  return { ...(keywords.length > 0 ? { keywords } : {}), ...(textes.length > 0 ? { grantText: textes } : {}) };
}

function seulementMotsCles(st: StaticAbility | null): st is Attachee {
  return st?.kind === "attached" && st.keywords.length > 0 && Object.keys(st).every((k) => ["kind", "keywords", "power", "toughness"].includes(k)) && !st.power && !st.toughness;
}

/** « is … » : types de carte, sous-types, couleurs, force et endurance de base. `encore` : « It's still a land » (205.1b). */
function lireEst(texte: string, lire: Lire, encore: boolean): Morceau | null {
  let m: RegExpExecArray | null;
  if (/^legendary$/.test(texte)) return { legendary: true };
  if (/^snow$/.test(texte)) return { addSupertypes: ["Snow"] };
  if (/^the chosen color$/.test(texte)) return { couleurChoisie: true };
  if (/^the chosen type$/.test(texte)) return { terrains: "choisi" };
  if ((m = new RegExp(`^(${COULEUR})$`).exec(texte))) return { setColors: m[1] === "colorless" ? [] : [LETTRES[m[1]!]!] };
  // 305.7 : « is an Island », « is a Mountain, Forest, and Plains ».
  if ((m = new RegExp(`^an? ((?:${TERRAINS_DE_BASE})(?:(?:, and |, | and )(?:${TERRAINS_DE_BASE}))*)$`).exec(texte))) return { terrains: m[1]!.split(/, and |, | and /) };
  m = new RegExp(`^an? (?:(\\d+)/(\\d+) )?(legendary )?((?:${COULEUR})(?: and (?:${COULEUR}))? )?([A-Za-z -]+?)(?: with (.+))?$`).exec(texte);
  if (!m) return /^an enchantment$/.test(texte) ? { remplaceTypes: ["Enchantment"] } : null;
  const types: string[] = [];
  const sousTypes: string[] = [];
  for (const mot of m[5]!.split(" ")) {
    if (TYPES.test(mot)) types.push(majuscule(mot));
    else if (/^[A-Z][a-z]+$/.test(mot)) sousTypes.push(mot);
    else return null;
  }
  const out: Morceau = {};
  if (m[1]) out.basePT = { power: parseInt(m[1], 10), toughness: parseInt(m[2]!, 10) };
  if (m[3]) out.legendary = true;
  if (m[4]) out.setColors = m[4].trim().split(" and ").filter((c) => c !== "colorless").map((c) => LETTRES[c]!);
  const avec = m[6] ?? "";
  const base = /^base power and toughness (\d+)\/(\d+)(?:,? and |, |$)/.exec(avec);
  if (base) {
    if (out.basePT) return null;
    out.basePT = { power: parseInt(base[1]!, 10), toughness: parseInt(base[2]!, 10) };
  }
  const reste = base ? avec.slice(base[0].length) : avec;
  if (reste) {
    const capacites = lireListe(reste, lire);
    if (!capacites) return null;
    Object.assign(out, capacites);
  }
  const deTerrain = sousTypes.filter((t) => new RegExp(`^(?:${TERRAINS_DE_BASE})$`).test(t));
  if (deTerrain.length > 0) {
    // Song of the Dryads : « is a colorless Forest land ».
    if (deTerrain.length !== sousTypes.length || types.join() !== "Land") return null;
    return { ...out, terrains: deTerrain, remplaceTypes: types };
  }
  if (encore) return types.includes("Creature") ? { ...out, addCardTypes: types, ...(sousTypes.length > 0 ? { addTypes: sousTypes } : {}) } : null;
  if (types.length === 0) {
    // « is a Demon Spirit », « is a Citizen with base power and toughness 1/1 » : seuls ses types de créature changent (205.1a).
    return sousTypes.every(isCreatureSubtype) ? { ...out, addTypes: sousTypes, remplaceTypesCreature: true } : null;
  }
  return { ...out, remplaceTypes: types, ...(sousTypes.length > 0 ? { addTypes: sousTypes } : {}) };
}

function lirePredicat(p: string, lire: Lire, encore: boolean): Morceau | null {
  let m: RegExpExecArray | null;
  if (/^loses all (?:other )?abilities$/i.test(p)) return { loseAll: true };
  // Ses autres types : déjà retirés par « is a … artifact » (205.1a).
  if (/^loses all other card types$/i.test(p)) return {};
  if (/^loses all other card types and abilities$/i.test(p)) return { loseAll: true };
  if (/^loses all land types and abilities$/i.test(p)) return { terrains: [], loseAll: true };
  if ((m = /^loses (flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible)$/i.exec(p))) return { lose: [m[1]!.toLowerCase()] };
  const st = /^loses |^doesn't untap/i.test(p) ? null : lire(`Enchanted creature ${p}`);
  if (st) {
    if (st.kind !== "attached" || st.ifHost || st.ifCreature || st.viaEquipement || st.keepsAttached) return null;
    const { kind: _, power, toughness, keywords, ...autres } = st;
    return { ...autres, ...(power || toughness ? { power, toughness } : {}), ...(keywords.length > 0 ? { keywords } : {}) };
  }
  if ((m = /^is (.+)$/i.exec(p))) return lireEst(m[1]!, lire, encore);
  if ((m = /^has (.+)$/i.exec(p))) return lireListe(m[1]!, lire);
  return null;
}

/** Réunit les morceaux ; `null` si deux d'entre eux disent la même chose (deux forces de base, deux types). */
function reunir(morceaux: Morceau[]): Attachee | null {
  const out: Attachee = { kind: "attached", keywords: [], power: 0, toughness: 0 };
  for (const m of morceaux) {
    for (const [cle, v] of Object.entries(m) as [keyof Morceau, unknown][]) {
      if (cle === "keywords") out.keywords = [...out.keywords, ...(v as string[])];
      else if (cle === "grantText") out.grantText = [...(out.grantText ?? []), ...(v as string[])];
      else if (cle === "lose") out.lose = [...(out.lose ?? []), ...(v as string[])];
      else if (cle === "loseAll") out.loseAll = true;
      else if (cle === "power" || cle === "toughness") {
        if (out[cle] || (out.perCount && !m.perCount)) return null;
        out[cle] = v as number;
      } else if (cle in out) return null;
      else Object.assign(out, { [cle]: v });
    }
  }
  return out;
}

export function parseStatiqueHote(ligne: string, lire: Lire): StaticAbility[] | null {
  let l = ligne.trim().replace(/\.(?="?$)/, "").replace(/\.$/, "");
  const attache = /\. this effect doesn't remove (this aura|~|auras)$/i.exec(l);
  if (attache) l = l.slice(0, attache.index);
  const encore = /(?:\. it's| that's) still a land$/i.exec(l);
  if (encore) l = l.slice(0, encore.index);
  const sujet = new RegExp(`^(?:enchanted|equipped) (?:creature|permanent|land|artifact|planeswalker|${TERRAINS_DE_BASE}) (?=(?:gets|has|is|loses|can|can't|attacks|blocks|must|assigns) )`, "i").exec(l);
  if (!sujet) return null;
  // Aettir and Priwen : force et endurance de base recomptées sans cesse (613.4b).
  const compte = /^has base power and toughness X\/X, where X is (.+)$/i.exec(l.slice(sujet[0].length));
  const x = compte && parseCount(compte[1]!);
  if (x) return [{ kind: "attached", keywords: [], power: 0, toughness: 0, basePTCompte: x }];
  // « …. It has defender and loses all other abilities » : une seconde phrase sur le même objet.
  const corps = l.slice(sujet[0].length).replace(/([^."])\. It (?=(?:has|loses|gets|is|can't) )/g, "$1 and ").replace(/^gains? /i, "has ");
  if (/\b(?:unless|as long as|if|during|except|until)\b/i.test(corps.replace(/"[^"]*"/g, ""))) return null;
  const lus = predicats(corps).map((p) => lirePredicat(p, lire, !!encore));
  if (!lus.every((x): x is Morceau => !!x)) return null;
  const st = reunir(lus);
  if (!st || (Object.keys(st).length === 4 && st.keywords.length === 0 && !st.power && !st.toughness)) return null;
  return [{ ...st, ...(attache ? { keepsAttached: /^auras/i.test(attache[1]!) ? ("auras" as const) : ("self" as const) } : {}) }];
}
