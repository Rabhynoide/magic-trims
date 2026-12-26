import { cleNomCarte, type IndexBoosters } from "./donnees.js";
import type { Rarete } from "./types.js";

/** Un préconstruit tel qu'écrit dans precons.json (lignes « 1 Sol Ring (c21) 263 »). */
export interface PreconPourRecherche {
  id: string;
  name: string;
  /** Code de l'édition Commander (« MKC »). */
  set: string;
  commanders: string[];
  cards: string[];
}

/** « 1 Sol Ring (c21) 263 » → « Sol Ring ». */
export function nomDansLigneDeDeck(ligne: string): string {
  return ligne.replace(/^\s*\d+x?\s+/, "").replace(/\s+\([A-Za-z0-9]+\)\s+\S+\s*$/, "").trim();
}

export interface OuTrouver {
  /** Éditions à boosters où la carte sort, de la plus ancienne à la plus récente. */
  editions: { code: string; nom: string; date: string; rarete: Rarete }[];
  /** Préconstruits qui contiennent la carte. */
  precons: { id: string; nom: string; edition: string }[];
  /**
   * Si la carte est exclusive d'un préconstruit : l'édition de booster dont les boosters peuvent la contenir
   * (avec la petite chance des réglages) et l'édition Commander d'où elle vient.
   */
  exclusiveDe: { editionBooster: string; editionPrecon: string; rarete: Rarete }[];
}

export interface RechercheCartes {
  ouTrouver(nom: string): OuTrouver;
}

export function creerRecherche(index: IndexBoosters, precons: PreconPourRecherche[]): RechercheCartes {
  const parCarte = new Map<string, { id: string; nom: string; edition: string }[]>();
  for (const p of precons) {
    for (const ligne of [...p.commanders, ...p.cards]) {
      const cle = cleNomCarte(nomDansLigneDeDeck(ligne));
      let l = parCarte.get(cle);
      if (!l) parCarte.set(cle, (l = []));
      if (!l.some((x) => x.id === p.id)) l.push({ id: p.id, nom: p.name, edition: p.set.toLowerCase() });
    }
  }
  const exclusives = new Map<string, OuTrouver["exclusiveDe"]>();
  for (const code of Object.keys(index.donnees.exclusives)) {
    for (const e of index.exclusivesDe(code)) {
      const cle = cleNomCarte(e.nom);
      let l = exclusives.get(cle);
      if (!l) exclusives.set(cle, (l = []));
      l.push({ editionBooster: code, editionPrecon: e.precon, rarete: e.rarete });
    }
  }
  return {
    ouTrouver(nom) {
      const cle = cleNomCarte(nom);
      return {
        // Une édition une seule fois, même si la carte y a des illustrations alternatives.
        editions: index
          .editionsDeLaCarte(nom)
          .filter((x, i, l) => l.findIndex((y) => y.edition.code === x.edition.code) === i)
          .map(({ edition, rarete }) => ({ code: edition.code, nom: edition.nom, date: edition.date, rarete })),
        precons: parCarte.get(cle) ?? [],
        exclusiveDe: exclusives.get(cle) ?? [],
      };
    },
  };
}
