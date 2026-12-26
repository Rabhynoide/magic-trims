import type { DonneesBoosters, EditionBooster, Rarete } from "./types.js";

/** Données prêtes à l'emploi : index par code d'édition et par nom de carte. */
export interface IndexBoosters {
  donnees: DonneesBoosters;
  edition(code: string): EditionBooster | undefined;
  /** Éditions où une carte sort en booster (par nom exact, voir `cleNomCarte`), de la plus ancienne à la plus récente. */
  editionsDeLaCarte(nom: string): { edition: EditionBooster; rarete: Rarete; numero: string }[];
  /** Cartes exclusives de préconstruits rattachées à une édition de booster, [nom, rareté, édition Commander]. */
  exclusivesDe(code: string): { nom: string; rarete: Rarete; precon: string; numero: string }[];
}

/** Clé de comparaison d'un nom de carte : minuscules, face avant seulement (« Fire // Ice » → « fire »). */
export function cleNomCarte(nom: string): string {
  return (nom.split(" // ")[0] ?? nom).trim().toLowerCase();
}

const TERRAINS_DE_BASE = /^(snow-covered )?(plains|island|swamp|mountain|forest)$|^wastes$/i;

/** Un terrain de base est gratuit : jamais en collection, jamais un doublon. */
export function estTerrainDeBase(nom: string): boolean {
  return TERRAINS_DE_BASE.test((nom.split(" // ")[0] ?? nom).trim());
}

export function indexerBoosters(donnees: DonneesBoosters): IndexBoosters {
  if (donnees.version !== 1) throw new Error(`Données de boosters en version ${donnees.version} : version 1 attendue`);
  const parCode = new Map<string, EditionBooster>();
  const parCarte = new Map<string, { edition: EditionBooster; rarete: Rarete; numero: string }[]>();
  for (const e of donnees.editions) {
    parCode.set(e.code, e);
    e.n.forEach((idNom, i) => {
      const rarete = (e.r[i] ?? "s") as Rarete;
      if (rarete === "b") return; // terrains de base : gratuits, jamais « à trouver »
      const cle = cleNomCarte(donnees.noms[idNom] ?? "");
      let l = parCarte.get(cle);
      if (!l) parCarte.set(cle, (l = []));
      l.push({ edition: e, rarete, numero: e.c[i] ?? "" });
    });
  }
  return {
    donnees,
    edition: (code) => parCode.get(code.toLowerCase()),
    editionsDeLaCarte: (nom) => parCarte.get(cleNomCarte(nom)) ?? [],
    exclusivesDe: (code) =>
      (donnees.exclusives[code.toLowerCase()] ?? []).map(([n, r, precon, numero]) => ({ nom: donnees.noms[n] ?? "", rarete: r as Rarete, precon, numero })),
  };
}
