/**
 * Données de boosters du mode Progression (fichier `donnees/editions.json`, généré par
 * `npm run boosters:donnees` à partir de Scryfall et de MTGJSON).
 *
 * Le fichier est volumineux : il n'est PAS importé par `core`. Le serveur et l'appli l'importent
 * eux-mêmes (`import editions from ".../progression/donnees/editions.json"`) et le passent à
 * `indexerBoosters`.
 */

/** b = terrain de base, c = commune, u = peu commune, r = rare, m = mythique, s = autre (spéciale, bonus). */
export type Rarete = "b" | "c" | "u" | "r" | "m" | "s";

export interface FeuilleBooster {
  /** [indexCarte, poids, indexCarte, poids, …] à plat ; les indices sont ceux de `n` de l'édition. */
  p: number[];
  /** Doublons permis dans une même feuille d'un même booster. */
  d?: 1;
  /** Équilibre des couleurs : au moins une carte de chaque couleur présente dans la feuille, si le nombre tiré le permet. */
  e?: 1;
}

export interface EditionBooster {
  /** Code Scryfall, en minuscules (« mkm »). */
  code: string;
  nom: string;
  /** Date de sortie, AAAA-MM-JJ. */
  date: string;
  /** Produit lu : « play » (depuis 2024), « draft » ou « default » (éditions anciennes). */
  produit: string;
  /** Indices (dans `noms`) des cartes de l'édition qui sortent en booster. */
  n: number[];
  /** Numéro de collection de chaque carte dans l'édition (vide pour un terrain de base : toutes ses versions sont une carte). Une illustration alternative a son propre numéro et sa propre entrée. */
  c: string[];
  /** Une lettre de rareté par carte (voir `Rarete`). */
  r: string;
  /** Un caractère par carte : couleurs en bits (W=1, U=2, B=4, R=8, G=16), en base 32. */
  k: string;
  feuilles: Record<string, FeuilleBooster>;
  /** [poids, { feuille: nombre de cartes }] : les boosters possibles. */
  variantes: [number, Record<string, number>][];
}

export interface DonneesBoosters {
  version: number;
  genere: string;
  source: string;
  /** Noms Oracle anglais des cartes (carte à deux faces : « Face A // Face B »). */
  noms: string[];
  editions: EditionBooster[];
  /** Par édition de booster : cartes exclusives des préconstruits qui s'y rattachent, [nom, rareté, code de l'édition Commander, numéro de collection]. */
  exclusives: Record<string, [number, string, string, string][]>;
  /** Édition Commander (« mkc ») → édition de booster parente (« mkm »), pour les éditions de préconstruits qui en ont une. */
  parentsDesPrecons: Record<string, string>;
}

/** Une carte sortie d'un booster. */
export interface CarteTiree {
  nom: string;
  rarete: Rarete;
  /** Édition d'où vient la carte (celle du booster ; pour une exclusive, l'édition Commander du préconstruit). */
  edition: string;
  /** Numéro de collection dans l'édition : (édition, numéro) identifie la carte ; vide pour un terrain de base. */
  numero: string;
  /** Présente seulement si la carte est une exclusive de préconstruit remplaçant une carte du booster. */
  exclusivePrecon?: true;
}

export interface BoosterTire {
  /** Édition du booster. */
  edition: string;
  cartes: CarteTiree[];
}
