/**
 * Types et couleurs ajoutés (205.1b, 105.3) : « is a 4/4 blue Bird artifact creature with flying in addition to its other colors and types ».
 *
 * Une seule grammaire, commune aux effets (`lecteurs/en-plus.ts`), aux statiques (`statics-en-plus.ts`) et à l'exécution : la suite de
 * prédicats d'une phrase (« gets +2/+2, has flying, and is a white Angel in addition to its other colors and types »), sans le sujet ni la durée.
 */
import { COLORS, singularSubtypeName } from "./effects-filters.js";
import { RE_EN_PLUS } from "./motifs-phrases.js";
import { capacitesLisibles } from "./effects-helpers.js";
import { interditObjetKeyword } from "./interdits-objet.js";
import { knownKeyword } from "./effects-support.js";
import type { CountSpec } from "./statics-types.js";
import { ATTACKS_A_PLAYER, CANT_ACTIVATE, CANT_ATTACK, CANT_BLOCK, keywordList, TERRAINS_DE_BASE } from "./text.js";
import { parsePermanentAbilities } from "./triggers.js";

/** « quantité » : le X défini par « where X is … » (`devientEnPlus.xDe`). */
export type ValeurDeBase = number | "X" | "quantité";

/** Ce que l'objet devient (couches 4, 5, 6, 7b et 7c). */
export interface FormeEnPlus {
  /** Types de carte ajoutés (« Artifact », « Creature »), couche 4. */
  types?: string[];
  /** Sous-types ajoutés, couche 4. */
  subtypes?: string[];
  legendary?: true;
  /** « in addition to its other colors » : couleurs ajoutées (105.3). */
  addColors?: string[];
  /** Sans « other colors » : les couleurs remplacent les siennes (vide : incolore). */
  setColors?: string[];
  /** Force et endurance de base, couche 7b. */
  base?: { power: ValeurDeBase; toughness: ValeurDeBase } | /** Myth Realized : « gains "This creature's power and toughness are each equal to …" » (recalculé en continu). */ { compte: CountSpec; /** La force seule. */ forceSeule?: true };
  /** « gets +2/+2 », couche 7c. */
  bonus?: { power: number; toughness: number };
  keywords?: string[];
  /** Capacités données, en texte (« Equip {2} », « When this creature dies, … »). */
  abilities?: string[];
  perdTout?: true;
  /** « … artifact named Everflame, Heroes' Legacy » (couche 3). */
  nom?: string;
  /** Dancing Sword : « it isn't an Equipment » (couche 4). */
  sansSousTypes?: string[];
  /** « … and loses all other card types and abilities » (Vraska, Betrayal's Sting : « becomes a Treasure artifact with "…" ») : ses types de carte sont remplacés, pas ajoutés (205.1a), couche 4. */
  remplace?: true;
  /** « is an Island », « loses all land types and abilities » (vide) : ces types de terrain remplacent les siens (305.7), couche 4. */
  terrain?: string[];
  /** « becomes the color of your choice », « becomes a Plains or an Island » : choisi à la résolution par le contrôleur de l'effet (608.2d) ; les types de terrain proposés. */
  auChoix?: "couleur" | string[];
  /** Neurok Transmuter : « isn't an artifact » : types de carte retirés, couche 4. */
  sansTypes?: string[];
}

const COULEUR = "white|blue|black|red|green|colorless";
const TYPES = new Set(["artifact", "creature", "enchantment", "land"]);
const SUITE_DE_PREDICAT = "gets?|gains?|has|have|is|are|isn't|becomes?|loses?|it's|they're|can't|attacks";
const UN_TERRAIN = "(?:an? )?(Plains|Islands?|Swamps?|Mountains?|Forests?)";
const leTerrain = (t: string): string => (t === "Plains" ? t : t.replace(/s$/, ""));

const lettres = (texte: string): string[] => texte.split(/,? and |, | /).filter((w) => w && w !== "colorless").map((w) => COLORS[w]!);

/** « flying, haste, and "…" », « indestructible, haste, and § » : mots-clés et capacités données. */
function lireCapacites(liste: string, textes: string[], out: FormeEnPlus): boolean {
  const mots: string[] = [];
  for (const mot of liste.split(/, and |, | and /).map((x) => x.trim()).filter(Boolean)) {
    const q = /^§(\d+)$/.exec(mot);
    const cda = q ? /^This (?:creature|permanent)('s power and toughness are each equal to .+?)\.$/i.exec(textes[Number(q[1])]!) : null;
    if (cda) {
      const lu = parsePermanentAbilities(`~${cda[1]!}.`, "~", "Creature").statics.find((x) => x.kind === "ptEquals");
      if (lu?.kind !== "ptEquals" || lu.only) return false;
      out.base = { compte: lu.count };
    } else if (q) (out.abilities ??= []).push(textes[Number(q[1])]!);
    else if (/^(?:equip|ward|cycling) (?:\{[^}]+\})+$|^(?:annihilator|bushido|toxic|afflict) \d+$/i.test(mot)) (out.abilities ??= []).push(mot.charAt(0).toUpperCase() + mot.slice(1));
    else mots.push(mot);
  }
  if (mots.length > 0) {
    const kws = keywordList(mots.join(", "));
    if (kws.length === 0 || !kws.every(knownKeyword)) return false;
    out.keywords = [...(out.keywords ?? []), ...kws];
  }
  return true;
}

/** Les prédicats d'une phrase dont l'un dit « in addition to its other … » ; `null` si un morceau n'est pas compris. */
export function lireFormeEnPlus(texte: string, /** « for as long as … » (`lecteurs/tant-que.ts`) : aucun morceau n'a besoin de dire « in addition to its other … ». */ libre = false): FormeEnPlus | null {
  if (!libre && !RE_EN_PLUS.test(texte)) return null;
  const textes: string[] = [];
  const masque = texte.replace(/"([^"]*)"/g, (_, t: string) => `§${textes.push(t.replace(/~/g, "this permanent").replace(/[.,]?$/, ".")) - 1}`).replace(/\.$/, "");
  const out: FormeEnPlus = {};
  let formes = 0;
  for (const brut of masque.split(new RegExp(`,? and (?:it |they |he |she )?(?=(?:${SUITE_DE_PREDICAT}) )|, (?:it |they )?(?=(?:${SUITE_DE_PREDICAT}) )`, "i"))) {
    const p = brut.trim().replace(/^(?:it's|they're) /i, "is ");
    let m: RegExpExecArray | null;
    if ((m = /^gets? ([+-]\d+)\/([+-]\d+)$/i.exec(p))) out.bonus = { power: Number(m[1]), toughness: Number(m[2]) };
    else if (/^loses? all (?:other )?abilities$/i.test(p) || /^has no abilities$/i.test(p)) out.perdTout = true;
    else if ((m = /^ha(?:s|ve) base power and toughness (\d+|X)\/(\d+|X)$/i.exec(p))) out.base = { power: nombreOuX(m[1]!), toughness: nombreOuX(m[2]!) };
    else if ((m = new RegExp(`^(?:is|are|becomes?) (${COULEUR})$`).exec(p))) out.setColors = lettres(m[1]!);
    else if (libre && /^(?:is|are|becomes?) all colors$/.test(p)) out.setColors = Object.values(COLORS);
    else if (libre && /^becomes? the color of your choice$/.test(p)) out.auChoix = "couleur";
    else if (libre && /^loses all land types and abilities$/i.test(p)) out.terrain = [];
    else if (libre && (m = new RegExp(`^(?:is|are|becomes?) ${UN_TERRAIN}$`).exec(p))) out.terrain = [leTerrain(m[1]!)];
    else if (libre && (m = new RegExp(`^becomes? ${UN_TERRAIN} or ${UN_TERRAIN}$`).exec(p))) out.auChoix = [leTerrain(m[1]!), leTerrain(m[2]!)];
    else if (libre && /^gains? all basic land types$/.test(p)) out.subtypes = [...TERRAINS_DE_BASE];
    else if (libre && (m = /^isn't an (artifact|enchantment)$/.exec(p))) out.sansTypes = [m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1)];
    else if (libre && /^can't have its activated abilities activated$/i.test(p)) (out.keywords ??= []).push(CANT_ACTIVATE);
    else if (libre && (m = /^can't (attack or block|attack|block)$/i.exec(p))) (out.keywords ??= []).push(...m[1]!.toLowerCase().split(" or ").map((v) => (v === "attack" ? CANT_ATTACK : CANT_BLOCK)));
    // Hydro-Man : « becomes a land and gains … » : son type de carte est remplacé (205.1a), il garde ses capacités.
    else if (libre && (m = /^becomes an? (land|artifact|enchantment)$/i.exec(p))) {
      out.types = [m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()];
      out.remplace = true;
    }
    // Ertai's Familiar, Nahiri : « can't phase out », « attacks a player each combat if able ».
    else if (libre && /^can't /i.test(p) && !/^can't be the target/i.test(p) && interditObjetKeyword(p)) (out.keywords ??= []).push(interditObjetKeyword(p)!);
    else if (libre && /^attacks a player each combat if able$/i.test(p)) (out.keywords ??= []).push(ATTACKS_A_PLAYER);
    else if ((m = /^(?:gains?|ha(?:s|ve)) (.+)$/i.exec(p))) {
      if (!lireCapacites(m[1]!, textes, out)) return null;
    } else if ((m = /^(?:is|are|becomes?) (.+)$/i.exec(p)) && RE_EN_PLUS.test(m[1]!)) {
      if (++formes > 1 || !lireForme(m[1]!, textes, out)) return null;
    } else return null;
  }
  if (formes === 0 && !libre) return null;
  if (out.abilities && !capacitesLisibles(out.abilities)) return null;
  return out;
}

const nombreOuX = (v: string): number | "X" => (/^X$/i.test(v) ? "X" : parseInt(v, 10));

function lireForme(texte: string, textes: string[], out: FormeEnPlus): boolean {
  const plus = RE_EN_PLUS.exec(texte)!;
  // « with base power and toughness 4/4 », « with flying » : avant ou après « in addition to its other types ».
  let s = (texte.slice(0, plus.index) + texte.slice(plus.index + plus[0].length)).replace(/\s+/g, " ").trim();
  const autresCouleurs = /colors/i.test(plus[0]);
  const avec = / with (.+)$/.exec(s);
  if (avec) {
    s = s.slice(0, avec.index);
    const base = /^base power and toughness (\d+|X)\/(\d+|X)(?:,? and |, |$)?/.exec(avec[1]!);
    if (base) out.base = { power: nombreOuX(base[1]!), toughness: nombreOuX(base[2]!) };
    const reste = base ? avec[1]!.slice(base[0].length) : avec[1]!;
    if (reste && !lireCapacites(reste, textes, out)) return false;
  }
  const m = new RegExp(`^(?:an? )?(?:(\\d+|X)/(\\d+|X) ?)?(legendary )?((?:(?:${COULEUR})(?:,? and |, | |$))*)(.*)$`).exec(s);
  if (!m) return false;
  if (m[1]) out.base = { power: nombreOuX(m[1]), toughness: nombreOuX(m[2]!) };
  if (m[3]) out.legendary = true;
  if (m[4]) {
    if (autresCouleurs && !/colorless/.test(m[4])) out.addColors = lettres(m[4].trim());
    else out.setColors = lettres(m[4].trim());
  }
  for (const mot of m[5]!.split(/,? and |, | /).filter(Boolean)) {
    const seul = mot.toLowerCase().replace(/s$/, "");
    if (TYPES.has(seul)) (out.types ??= []).push(seul.charAt(0).toUpperCase() + seul.slice(1));
    else if (/^[A-Z][a-z]+$/.test(mot)) (out.subtypes ??= []).push(singularSubtypeName(mot));
    else return false;
  }
  return !!(out.types || out.subtypes || out.addColors || out.setColors || out.base || out.legendary);
}
