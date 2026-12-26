/**
 * Génère les données de boosters du mode Progression
 * (packages/core/src/progression/donnees/editions.json).
 *
 *   npm run boosters:donnees          (option --refresh : retélécharge tout)
 *
 * Sources :
 *  - Scryfall (`/sets`) : liste des éditions, type, date, édition parente des
 *    éditions Commander ;
 *  - MTGJSON (`/api/v5/<CODE>.json`) : cartes et rareté de chaque édition, et
 *    composition réelle des boosters (feuilles de cartes avec poids, variantes de
 *    boosters avec leur poids). La composition est la fiche publiée de chaque
 *    produit : aucun format n'est écrit de mémoire.
 *
 * Choix de produit pour une édition : booster de jeu (« play », depuis 2024),
 * sinon booster de draft, sinon le booster « par défaut » des éditions anciennes
 * (aucun booster collector, aucun paquet à contenu fixe comme Jumpstart). Les feuilles foil sont lues
 * comme les autres : on garde la carte, sans la finition. Les cartes qui ne sont
 * pas des cartes de jeu (jetons, cartes d'illustration) sont retirées des feuilles ;
 * une feuille qui vient d'une autre édition (« La Liste ») est remplacée par une
 * carte d'une autre feuille du même booster.
 *
 * Les pages MTGJSON sont gardées en cache dans le dossier temporaire du système.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SORTIE = join(ROOT, "packages/core/src/progression/donnees/editions.json");
const PRECONS = join(ROOT, "packages/app/src/renderer/src/data/precons.json");
const CACHE = join(tmpdir(), "magic-trims-boosters");
const REFRESH = process.argv.includes("--refresh");
const UA = "MagicTrims/0.1 (booster data generator)";
const AUJOURDHUI = new Date().toISOString().slice(0, 10);

/** Types d'éditions de Scryfall qui peuvent avoir un booster. */
const TYPES = new Set(["core", "expansion", "masters", "draft_innovation", "funny", "starter"]);

/**
 * Éditions écartées, avec la raison. Tout le reste est décidé par les données :
 * une édition sans booster de jeu ni de draft (ni « par défaut ») n'entre pas.
 */
const EXCLUES: Record<string, string> = {
  mb1: "Mystery Booster : feuille spéciale, pas un vrai booster d'édition",
  fmb1: "Mystery Booster : feuille spéciale",
  mb2: "Mystery Booster 2 : feuille spéciale",
  mbc: "Mystery Booster Commander : feuille spéciale",
  cmb1: "Mystery Booster Playtest Cards",
  cmb2: "Mystery Booster Playtest Cards",
  plst: "La Liste : produit de réimpressions, pas une édition",
  ulst: "La Liste (Unfinity)",
  slx: "Universes Within : pas de booster",
  big: "The Big Score : cartes de bonus d'une autre édition",
  "4bb": "Doublon de la 4e édition (bordure noire étrangère)",
  fbb: "Doublon de la Révisée (bordure noire étrangère)",
  bchr: "Doublon de Chronicles (bordure noire étrangère)",
  rin: "Doublon de Renaissance (italien)",
  sum: "Summer Magic : pas un booster",
  s99: "Starter 1999 : deck d'initiation",
  s00: "Starter 2000 : deck d'initiation",
  tsb: "Time Spiral Timeshifted : ces cartes sortent dans les boosters de Time Spiral",
  clu: "Ravnica : Clue Edition : paquets de contenu fixe, pas un tirage",
  jmp: "Jumpstart : paquets à thème de contenu fixe",
  j22: "Jumpstart 2022 : paquets à thème de contenu fixe",
  j25: "Foundations Jumpstart : paquets à thème de contenu fixe",
  who: "Doctor Who : booster collector seulement",
  pip: "Fallout : booster collector seulement",
  h1r: "Modern Horizons 1 Timeshifts : pas de booster de jeu",
  h2r: "Modern Horizons 2 Timeshifts : pas de booster de jeu",
};

/** Ordre de préférence des produits d'une édition. */
const PRODUITS = ["play", "draft", "default"] as const;

interface SetScry {
  code: string;
  name: string;
  released_at: string;
  set_type: string;
  digital: boolean;
  parent_set_code?: string;
}
interface CarteMj {
  uuid: string;
  name: string;
  rarity: string;
  layout: string;
  colors?: string[];
  supertypes?: string[];
  types?: string[];
  number?: string;
  side?: string;
}
interface FeuilleMj {
  cards: Record<string, number>;
  allowDuplicates?: boolean;
  balanceColors?: boolean;
}
interface ProduitMj {
  boosters: { weight: number; contents: Record<string, number> }[];
  sheets: Record<string, FeuilleMj>;
}
interface EditionMj {
  code: string;
  name: string;
  releaseDate: string;
  parentCode?: string;
  cards: CarteMj[];
  booster?: Record<string, ProduitMj>;
}

async function chercher(url: string, fichier: string): Promise<unknown> {
  const chemin = join(CACHE, fichier);
  if (!REFRESH && existsSync(chemin)) return JSON.parse(await readFile(chemin, "utf8"));
  for (let essai = 1; ; essai++) {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (r.ok) {
      const texte = await r.text();
      await mkdir(CACHE, { recursive: true });
      await writeFile(chemin, texte);
      return JSON.parse(texte);
    }
    if (essai >= 4) throw new Error(`${url} : ${r.status}`);
    await new Promise((res) => setTimeout(res, 1000 * essai));
  }
}

async function editionMj(code: string): Promise<EditionMj | null> {
  try {
    const d = (await chercher(`https://mtgjson.com/api/v5/${code.toUpperCase()}.json`, `mj-${code}.json`)) as { data: EditionMj };
    return d.data;
  } catch {
    return null;
  }
}

const NON_CARTES = new Set(["token", "double_faced_token", "emblem", "art_series", "planar", "scheme", "vanguard", "augment", "host"]);
function estCarteDeJeu(c: CarteMj): boolean {
  return !NON_CARTES.has(c.layout) && !(c.types ?? []).includes("Token") && c.rarity !== undefined;
}
function rareteCode(c: CarteMj): string {
  if ((c.supertypes ?? []).includes("Basic")) return "b";
  switch (c.rarity) {
    case "common": return "c";
    case "uncommon": return "u";
    case "rare": return "r";
    case "mythic": return "m";
    default: return "s";
  }
}
const ORDRE_COULEURS = "WUBRG";
const BASE32 = "0123456789abcdefghijklmnopqrstuv";
/** Numéro de collection de la carte dans son édition (une face de carte double partage le numéro de la carte). */
function numeroDe(c: CarteMj): string {
  const n = c.number ?? "";
  const sansEtoile = n.replace(/★$/, ""); // la version « premium » foil garde le même numéro
  return c.side ? sansEtoile.replace(/[a-z]$/, "") : sansEtoile;
}
function couleurs(c: CarteMj): string {
  return ORDRE_COULEURS.split("").filter((x) => (c.colors ?? []).includes(x)).join("");
}
function pgcd(a: number, b: number): number {
  return b === 0 ? a : pgcd(b, a % b);
}
function reduire(poids: number[]): number[] {
  const g = poids.reduce((a, b) => pgcd(a, b), 0) || 1;
  return poids.map((p) => p / g);
}

// -------------------------------------------------------------------------------------

const sets = ((await chercher("https://api.scryfall.com/sets", "scryfall-sets.json")) as { data: SetScry[] }).data;
const parSet = new Map(sets.map((s) => [s.code, s]));
const candidats = sets
  .filter((s) => TYPES.has(s.set_type) && !s.digital && !EXCLUES[s.code] && s.released_at <= AUJOURDHUI)
  .sort((a, b) => a.released_at.localeCompare(b.released_at) || a.code.localeCompare(b.code));

const noms: string[] = [];
const indexNom = new Map<string, number>();
function nomId(nom: string): number {
  let i = indexNom.get(nom);
  if (i === undefined) {
    i = noms.length;
    noms.push(nom);
    indexNom.set(nom, i);
  }
  return i;
}

type Carte = [nom: number, rarete: string, couleurs: string, numero: string];
interface FeuilleOut {
  /** [indexCarte, poids, …] à plat. */
  p: number[];
  /** Doublons permis dans la feuille. */
  d?: 1;
  /** Équilibre des couleurs (au moins une carte de chaque couleur si possible). */
  e?: 1;
}
interface EditionOut {
  code: string;
  nom: string;
  date: string;
  produit: string;
  /** Indices (dans `noms`) des cartes de l'édition qui sortent en booster. */
  n: number[];
  /** Numéro de collection de chaque carte (vide pour un terrain de base : toutes ses versions comptent pour une). */
  c: string[];
  /** Une lettre de rareté par carte : b terrain de base, c, u, r, m, s (autre). */
  r: string;
  /** Un caractère par carte : couleurs en bits (W=1, U=2, B=4, R=8, G=16), en base 32. */
  k: string;
  feuilles: Record<string, FeuilleOut>;
  /** [poids, { feuille: nombre }] */
  variantes: [number, Record<string, number>][];
}

const editions: EditionOut[] = [];
const ecartees: string[] = [];
const nomsEnBooster = new Set<string>();

for (const s of candidats) {
  const mj = await editionMj(s.code);
  if (!mj?.booster) {
    ecartees.push(`${s.code} (${s.name}) : pas de fiche de booster MTGJSON`);
    continue;
  }
  const produit = PRODUITS.find((p) => mj.booster![p]);
  if (!produit) {
    ecartees.push(`${s.code} (${s.name}) : seulement ${Object.keys(mj.booster).join(", ")}`);
    continue;
  }
  const bo = mj.booster[produit]!;
  const parUuid = new Map(mj.cards.map((c) => [c.uuid, c]));

  // Cartes de l'édition qui sortent en booster, indexées par nom (une face de carte double = le nom complet).
  const cartes: Carte[] = [];
  const idLocal = new Map<string, number>();
  function carteId(c: CarteMj): number {
    // Une illustration alternative (autre numéro) est une carte distincte ; les terrains de base restent regroupés.
    const rarete = rareteCode(c);
    const numero = rarete === "b" ? "" : numeroDe(c);
    const cle = `${c.name}|${numero}`;
    let i = idLocal.get(cle);
    if (i === undefined) {
      i = cartes.length;
      cartes.push([nomId(c.name), rarete, couleurs(c), numero]);
      idLocal.set(cle, i);
    }
    return i;
  }

  // Feuilles : poids agrégés par nom de carte.
  const brutes = new Map<string, { entrees: Map<number, number>; doublons: boolean; equilibre: boolean; horsEdition: boolean; videDeCartes: boolean }>();
  for (const [nomF, f] of Object.entries(bo.sheets)) {
    const entrees = new Map<number, number>();
    let hors = 0;
    let nonCartes = 0;
    for (const [uuid, poids] of Object.entries(f.cards)) {
      const c = parUuid.get(uuid);
      if (!c) {
        hors++;
        continue;
      }
      if (!estCarteDeJeu(c)) {
        nonCartes++;
        continue;
      }
      const i = carteId(c);
      entrees.set(i, (entrees.get(i) ?? 0) + poids);
    }
    brutes.set(nomF, {
      entrees,
      doublons: !!f.allowDuplicates,
      equilibre: !!f.balanceColors,
      horsEdition: entrees.size === 0 && hors > 0,
      videDeCartes: entrees.size === 0 && hors === 0 && nonCartes > 0,
    });
  }

  // Feuilles identiques fusionnées (une feuille foil a souvent les mêmes cartes que la feuille normale).
  const canon = new Map<string, string>();
  const alias = new Map<string, string>();
  const feuilles: Record<string, FeuilleOut> = {};
  for (const [nomF, b] of brutes) {
    if (b.entrees.size === 0) continue;
    const tri = [...b.entrees].sort((x, y) => x[0] - y[0]);
    const poids = reduire(tri.map((e) => e[1]));
    const p: number[] = [];
    tri.forEach((e, k) => p.push(e[0], poids[k]!));
    const cle = JSON.stringify([p, b.doublons, b.equilibre]);
    const deja = canon.get(cle);
    if (deja) {
      alias.set(nomF, deja);
      continue;
    }
    canon.set(cle, nomF);
    alias.set(nomF, nomF);
    const out: FeuilleOut = { p };
    if (b.doublons) out.d = 1;
    if (b.equilibre) out.e = 1;
    feuilles[nomF] = out;
  }

  // Variantes : on retire les feuilles sans carte de jeu ; une feuille d'une autre édition est remplacée par la feuille
  // la plus grosse du même booster (approximation notée dans la documentation).
  const variantes: [number, Record<string, number>][] = [];
  for (const v of bo.boosters) {
    const contenu: Record<string, number> = {};
    let aRemplacer = 0;
    for (const [nomF, n] of Object.entries(v.contents)) {
      const b = brutes.get(nomF);
      if (!b || b.videDeCartes) continue;
      if (b.horsEdition) {
        aRemplacer += n;
        continue;
      }
      const a = alias.get(nomF)!;
      contenu[a] = (contenu[a] ?? 0) + n;
    }
    if (aRemplacer > 0) {
      const base = Object.entries(contenu)
        .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
      if (base) contenu[base[0]] = base[1] + aRemplacer;
    }
    if (Object.keys(contenu).length > 0) variantes.push([v.weight, contenu]);
  }
  if (variantes.length === 0) {
    ecartees.push(`${s.code} (${s.name}) : aucune carte de jeu dans le booster ${produit}`);
    continue;
  }
  // Les variantes identiques s'additionnent ; les poids sont réduits.
  const fusion = new Map<string, [number, Record<string, number>]>();
  for (const [w, c] of variantes) {
    const cle = JSON.stringify(Object.entries(c).sort());
    const e = fusion.get(cle);
    if (e) e[0] += w;
    else fusion.set(cle, [w, c]);
  }
  const final = [...fusion.values()];
  const wr = reduire(final.map((e) => e[0]));
  const variantesOut = final.map((e, i) => [wr[i]!, e[1]] as [number, Record<string, number>]);

  // Feuilles gardées = celles que les variantes utilisent ; cartes gardées = celles que ces feuilles utilisent.
  const utiles = new Set(variantesOut.flatMap(([, c]) => Object.keys(c)));
  for (const f of Object.keys(feuilles)) if (!utiles.has(f)) delete feuilles[f];
  const servies = new Set<number>();
  for (const f of Object.values(feuilles)) for (let k = 0; k < f.p.length; k += 2) servies.add(f.p[k]!);
  const remap = new Map<number, number>();
  const cartesFinales: Carte[] = [];
  [...servies]
    .sort((a, b) => a - b)
    .forEach((i) => {
      remap.set(i, cartesFinales.length);
      cartesFinales.push(cartes[i]!);
    });
  for (const f of Object.values(feuilles)) for (let k = 0; k < f.p.length; k += 2) f.p[k] = remap.get(f.p[k]!)!;
  for (const c of cartesFinales) if (c[1] !== "b") nomsEnBooster.add(noms[c[0]]!);

  editions.push({
    code: s.code,
    nom: s.name,
    date: s.released_at,
    produit,
    n: cartesFinales.map((c) => c[0]),
    c: cartesFinales.map((c) => c[3]),
    r: cartesFinales.map((c) => c[1]).join(""),
    k: cartesFinales.map((c) => BASE32[[...c[2]].reduce((m, x) => m | (1 << ORDRE_COULEURS.indexOf(x)), 0)]).join(""),
    feuilles,
    variantes: variantesOut,
  });
}

// Cartes exclusives des préconstruits : cartes des éditions Commander dont l'édition parente a des boosters, et qui
// ne sortent dans aucun booster de la liste.
const precons = JSON.parse(await readFile(PRECONS, "utf8")) as { decks: { set: string }[] };
const codesPrecons = [...new Set(precons.decks.map((d) => d.set.toLowerCase()))].sort();
const codesEditions = new Set(editions.map((e) => e.code));
const exclusives: Record<string, [nom: number, rarete: string, edition: string, numero: string][]> = {};
const parentsDesPrecons: Record<string, string> = {};
for (const code of codesPrecons) {
  if (codesEditions.has(code)) continue; // l'édition a son propre booster
  const parent = parSet.get(code)?.parent_set_code?.toLowerCase();
  if (!parent || !codesEditions.has(parent)) continue;
  parentsDesPrecons[code] = parent;
  const mj = await editionMj(code);
  if (!mj) continue;
  const vus = new Set<string>();
  for (const c of mj.cards) {
    if (!estCarteDeJeu(c) || (c.supertypes ?? []).includes("Basic") || nomsEnBooster.has(c.name) || vus.has(c.name)) continue;
    vus.add(c.name);
    (exclusives[parent] ??= []).push([nomId(c.name), rareteCode(c), code, numeroDe(c)]);
  }
}
for (const l of Object.values(exclusives)) l.sort((a, b) => a[0] - b[0]);

const fichier = {
  version: 1,
  genere: AUJOURDHUI,
  source: "Scryfall (éditions) et MTGJSON (cartes, raretés, composition des boosters)",
  noms,
  editions,
  exclusives,
  parentsDesPrecons,
};
await mkdir(dirname(SORTIE), { recursive: true });
await writeFile(SORTIE, JSON.stringify(fichier) + "\n");

const taille = JSON.stringify(fichier).length;
console.log(`${editions.length} éditions, ${noms.length} noms, ${taille} octets.`);
console.log(`Éditions écartées (${ecartees.length}) :\n  ${ecartees.join("\n  ")}`);
console.log(`Exclusives de préconstruits : ${Object.values(exclusives).reduce((n, l) => n + l.length, 0)} cartes dans ${Object.keys(exclusives).length} éditions.`);
