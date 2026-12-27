import { useEffect, useState } from "react";
import { nomDansLigneDeDeck, type CardData, type DonneesBoosters } from "@magic-trims/core";
import { carteVitrine } from "./logique";

/**
 * Cartes dont l'illustration habille les boosters de la boutique et les éditions de la Collection : une par édition affichée (et une
 * seconde de la plus récente pour le booster au hasard, clé « hasard »). Une seule demande groupée, et
 * seulement pour les éditions pas encore connues : Scryfall est interrogé à petit débit.
 */
export function useArtsEditions(
  donnees: DonneesBoosters | null,
  codes: string[],
  /** Carte à prendre pour une édition sans booster (préconstruits, promos), par code. */
  secours?: ReadonlyMap<string, { nom: string; numero: string }>,
): Map<string, CardData> {
  const [arts, setArts] = useState<Map<string, CardData>>(new Map());
  const cle = codes.join(",");
  useEffect(() => {
    if (!donnees || !window.magic) return;
    const recente = [...donnees.editions].sort((a, b) => b.date.localeCompare(a.date))[0];
    const demandes = cle
      .split(",")
      .filter((code) => code && !arts.has(code))
      .flatMap((code) => {
        const hasard = code === "hasard";
        const edition = hasard ? recente : donnees.editions.find((e) => e.code === code);
        const carte = edition ? carteVitrine(donnees, edition, hasard ? 1 : 0) : secours?.get(code);
        return carte ? [{ code, ligne: `1 ${nomDansLigneDeDeck(carte.nom)} (${(edition?.code ?? code).toUpperCase()}) ${carte.numero}` }] : [];
      });
    if (demandes.length === 0) return;
    let vivant = true;
    // Petit délai : une recherche en cours de frappe ne lance pas une demande par lettre.
    const attente = setTimeout(() => {
      void window.magic!.resolveCards(demandes.map((d) => d.ligne)).then(
        (cartes) => vivant && setArts((m) => new Map([...m, ...cartes.flatMap((c, i) => (c ? [[demandes[i]!.code, c] as const] : []))])),
        () => undefined,
      );
    }, 250);
    return () => {
      vivant = false;
      clearTimeout(attente);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donnees, cle]);
  return arts;
}
