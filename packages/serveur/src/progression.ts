import { indexerBoosters, type DonneesBoosters, type PreconPourRecherche } from "@magic-trims/core";
import type { HandlerOptions } from "@magic-trims/central";
import editions from "../../core/src/progression/donnees/editions.json";
import precons from "../../app/src/renderer/src/data/precons.json";

/**
 * Données du mode Campagne livrées avec cette version du serveur (comme `precons.ts`) : boosters des 172 éditions
 * (esbuild les inclut dans l'image) et préconstruits officiels. Le serveur fait tous les tirages.
 */
export function donneesProgression(): NonNullable<HandlerOptions["progression"]> {
  const liste = (precons as unknown as { decks: PreconPourRecherche[] }).decks;
  return {
    index: indexerBoosters(editions as unknown as DonneesBoosters),
    precons: liste.map((d) => ({ id: d.id, name: d.name, set: d.set, commanders: d.commanders, cards: d.cards })),
  };
}
