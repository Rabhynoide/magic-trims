import type { CardData, CardImages } from "@magic-trims/core";
import tokenList from "./data/token-images.json";

/**
 * Vrais visuels des jetons : le moteur crée un jeton avec ses seules caractéristiques (nom, types, couleurs, force/endurance,
 * mots-clés, texte) ; on retrouve ici le jeton officiel Scryfall qui lui correspond (données : `scripts/tokens-images.mjs`).
 * Sans correspondance exacte, `null` : l'interface garde son visuel générique.
 */
interface OfficialToken {
  /** Nom. */ n: string;
  /** Ligne de types (sans « Token »). */ t: string;
  /** Couleurs, dans l'ordre WUBRG. */ c: string;
  /** Force. */ p: string;
  /** Endurance. */ d: string;
  /** Mots-clés (Scryfall). */ k: string[];
  /** Texte Oracle. */ o: string;
  /** Fin de l'URL de l'image « normal ». */ i: string;
}

const PREFIXE = "https://cards.scryfall.io/";
const ORDRE_COULEURS = "WUBRG";

const tokens = tokenList as OfficialToken[];
const parNom = new Map<string, OfficialToken[]>();
for (const t of tokens) {
  const key = t.n.toLowerCase();
  const list = parNom.get(key);
  if (list) list.push(t);
  else parNom.set(key, [t]);
}

const typesTries = (typeLine: string) =>
  typeLine
    .replace(/\bToken\b/g, "")
    .split(/\s+/)
    .filter((w) => w && w !== "—")
    .sort()
    .join(" ");

const couleurs = (colors: string[]) => [...colors].sort((a, b) => ORDRE_COULEURS.indexOf(a) - ORDRE_COULEURS.indexOf(b)).join("");

/** Mot-clé sans sa valeur : « Toxic 1 » → « toxic », « Ward {2} » → « ward », « Protection from black » → « protection ». */
const racine = (mot: string) => mot.toLowerCase().replace(/^protection from .*/, "protection").replace(/(?:\s+(?:\d+|x|\{[^}]*\}))+$/, "").trim();

/** Mots-clés comparables : Scryfall ajoute « Landwalk » à « Islandwalk », « Forestwalk »… */
function racines(keywords: string[]): Set<string> {
  const set = new Set(keywords.map(racine));
  if ([...set].some((k) => k !== "landwalk" && k.endsWith("walk"))) set.delete("landwalk");
  return set;
}

/**
 * Texte sans rappels entre parenthèses, « this token » et le nom ramenés à « ~ ». Les lignes de simples mots-clés sont
 * rendues à part, mot par mot et avec leur valeur (peu importe qu'elles tiennent sur une ou plusieurs lignes).
 */
function corps(text: string, name: string, keywords: Set<string>): string {
  const nom = name.toLowerCase();
  const lignes: string[] = [];
  const mots: string[] = [];
  for (const brute of text.toLowerCase().replace(/\([^)]*\)/g, "").split("\n")) {
    const ligne = brute.replaceAll(nom, "~").replace(/\bthis (token|creature|permanent|artifact)\b/g, "~").replace(/\s+/g, " ").trim();
    if (!ligne) continue;
    const items = ligne.split(/\s*,\s*/);
    if (items.every((mot) => keywords.has(racine(mot)))) mots.push(...items);
    else lignes.push(ligne);
  }
  return [...mots.sort(), "|", ...lignes.sort()].join("\n");
}

/** Force et endurance : la carte officielle d'un jeton de taille variable porte « * ». */
const taille = (officielle: string, voulue: string) => officielle === voulue || (officielle.includes("*") && voulue !== "");

const cache = new Map<string, OfficialToken | null>();
const cle = (data: CardData) => `${data.id}|${data.name}|${data.typeLine}`;

/** Les jetons officiels du même nom, des mêmes types et des mêmes couleurs que `data` (jeton créé par le moteur). */
function candidats(data: CardData): OfficialToken[] {
  if (data.set !== "tok" || !/\bToken\b/.test(data.typeLine)) return [];
  const nom = data.name.toLowerCase();
  const types = typesTries(data.typeLine);
  const couleur = couleurs(data.colors);
  return [...(parNom.get(nom) ?? []), ...(parNom.get(`${nom} role`) ?? [])].filter((t) => typesTries(t.t) === types && couleurs([...t.c]) === couleur);
}

/** Le jeton officiel qui correspond aux caractéristiques de `data` (jeton créé par le moteur), ou `undefined`. */
export function officialToken(data: CardData): OfficialToken | undefined {
  if (cache.has(cle(data))) return cache.get(cle(data)) ?? undefined;
  const motsCles = racines(data.keywords);
  const texte = corps(data.oracleText, data.name, motsCles);
  const force = data.power ?? "";
  const endurance = data.toughness ?? "";
  const bons = candidats(data).filter((t) => {
    if (!taille(t.p || "", force) || !taille(t.d || "", endurance)) return false;
    const theirs = racines(t.k);
    if (theirs.size !== motsCles.size || [...theirs].some((k) => !motsCles.has(k))) return false;
    return corps(t.o, t.n, theirs) === texte;
  });
  // La taille imprimée exacte avant la taille variable « * ».
  const best = bons.find((t) => (t.p || "") === force && (t.d || "") === endurance) ?? bons[0] ?? null;
  cache.set(cle(data), best);
  return best ?? undefined;
}

const enImages = (t: OfficialToken): CardImages => ({
  small: `${PREFIXE}small/front/${t.i}`,
  normal: `${PREFIXE}normal/front/${t.i}`,
  large: `${PREFIXE}large/front/${t.i}`,
});

/** Les images (petite, normale, grande) du jeton officiel qui correspond à `data`, ou `null`. */
export function tokenImages(data: CardData): CardImages | null {
  const t = officialToken(data);
  return t ? enImages(t) : null;
}

/**
 * Images pour la seule illustration (vignette du champ de bataille, sans texte ni force imprimés) : sans jeton officiel
 * exact, celle d'un jeton du même nom, des mêmes types et des mêmes couleurs.
 */
export function tokenArtImages(data: CardData): CardImages | null {
  const t = officialToken(data) ?? candidats(data)[0];
  return t ? enImages(t) : null;
}

/**
 * L'Armée amassée (701.47a) est un jeton « Army » qui gagne un type de créature ; son jeton officiel porte les deux
 * (« Zombie Army »). `typeLine` : la ligne de types actuelle du permanent, si elle diffère de l'imprimée.
 */
export function donneesImageJeton(data: CardData, typeLine: string | undefined): CardData {
  if (data.set !== "tok" || data.name !== "Army" || !typeLine) return data;
  const types = (typeLine.split("—")[1] ?? "").trim().split(/\s+/);
  for (const type of types) {
    if (type === "Army" || !parNom.has(`${type.toLowerCase()} army`)) continue;
    return { ...data, name: `${type} Army`, typeLine: `Token Creature — ${type} Army` };
  }
  return data;
}
