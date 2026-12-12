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

/** Texte sans rappels entre parenthèses, « this token » et le nom ramenés à « ~ », hors lignes de simples mots-clés. */
function corps(text: string, name: string, keywords: Set<string>): string[] {
  const nom = name.toLowerCase();
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .split("\n")
    .map((ligne) => ligne.replaceAll(nom, "~").replace(/\bthis (token|creature|permanent|artifact)\b/g, "~").replace(/\s+/g, " ").trim())
    .filter((ligne) => ligne && !ligne.split(/\s*,\s*/).every((mot) => keywords.has(mot.replace(/\s+\d+$/, ""))))
    .sort();
}

const cache = new Map<string, OfficialToken | null>();

/** Le jeton officiel qui correspond aux caractéristiques de `data` (jeton créé par le moteur), ou `undefined`. */
export function officialToken(data: CardData): OfficialToken | undefined {
  if (data.set !== "tok" || !/\bToken\b/.test(data.typeLine)) return undefined;
  if (cache.has(data.id)) return cache.get(data.id) ?? undefined;
  const motsCles = new Set(data.keywords.map((k) => k.toLowerCase()));
  const candidats = [...(parNom.get(data.name.toLowerCase()) ?? []), ...(parNom.get(`${data.name.toLowerCase()} role`) ?? [])];
  const types = typesTries(data.typeLine);
  const couleur = couleurs(data.colors);
  let best: OfficialToken | null = null;
  for (const t of candidats) {
    if (typesTries(t.t) !== types || t.c !== couleur) continue;
    if ((t.p || "") !== (data.power ?? "") || (t.d || "") !== (data.toughness ?? "")) continue;
    const theirs = new Set(t.k.map((k) => k.toLowerCase()));
    if (theirs.size !== motsCles.size || [...theirs].some((k) => !motsCles.has(k))) continue;
    const a = corps(data.oracleText, data.name, motsCles).join("\n");
    const b = corps(t.o, t.n, theirs).join("\n");
    if (a !== b) continue;
    best = t;
    break;
  }
  cache.set(data.id, best);
  return best ?? undefined;
}

/** Les images (petite, normale, grande) du jeton officiel qui correspond à `data`, ou `null`. */
export function tokenImages(data: CardData): CardImages | null {
  const t = officialToken(data);
  if (!t) return null;
  return {
    small: `${PREFIXE}small/front/${t.i}`,
    normal: `${PREFIXE}normal/front/${t.i}`,
    large: `${PREFIXE}large/front/${t.i}`,
  };
}
