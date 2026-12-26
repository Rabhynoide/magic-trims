import { useEffect, useState } from "react";
import { creerRecherche, indexerBoosters, type DonneesBoosters, type IndexBoosters, type RechercheCartes } from "@magic-trims/core";
import { loadPrecons } from "../precons";

export interface DonneesCollection {
  index: IndexBoosters;
  recherche: RechercheCartes;
  /** Nom des éditions de préconstruits (« msc » → « Marvel's Spider-Man Commander… »), pour les éditions sans booster. */
  nomsPrecons: Map<string, string>;
}

let promesse: Promise<DonneesCollection> | null = null;

/**
 * Données de boosters (~2 Mo) : chargées à la première ouverture de la Collection seulement, dans un fichier
 * à part, pour ne pas alourdir le démarrage de l'appli ni la Partie libre.
 */
export function chargerDonnees(): Promise<DonneesCollection> {
  promesse ??= Promise.all([import("../../../../../core/src/progression/donnees/editions.json"), loadPrecons()]).then(([m, precons]) => {
    const index = indexerBoosters(m.default as unknown as DonneesBoosters);
    return { index, recherche: creerRecherche(index, precons.decks), nomsPrecons: new Map(precons.decks.map((d) => [d.set.toLowerCase(), d.setName])) };
  });
  promesse.catch(() => (promesse = null));
  return promesse;
}

export function useDonneesCollection(): { donnees: DonneesCollection | null; erreur: boolean } {
  const [donnees, setDonnees] = useState<DonneesCollection | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    let vivant = true;
    chargerDonnees().then(
      (d) => vivant && setDonnees(d),
      () => vivant && setErreur(true),
    );
    return () => {
      vivant = false;
    };
  }, []);
  return { donnees, erreur };
}
