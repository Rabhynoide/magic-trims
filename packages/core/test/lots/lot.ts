/**
 * Tests générés des lots de cartes : un fichier `test/lots/<lot>.json` par lot (écrit par
 * `scripts/outils/tests-lot/generer.mts`), lu par `test/lots/<lot>.test.ts` (trois lignes, écrites aussi par le script).
 *
 * Pour chaque carte du lot, trois tests :
 * 1. **gérée** : `cardSupport` rend « full » sans phrase inconnue (une carte du lot ne doit jamais régresser) ;
 * 2. **lecture inchangée** : la lecture du moteur (effets de sort ou capacités de permanent) est celle du fichier ;
 *    un changement voulu se valide en régénérant le lot (`--maj`), et se relit dans le diff du JSON ;
 * 3. **fumée** : la carte est lancée, résolue, activée puis un tour de table est joué par les bots (`scenario.ts`),
 *    sans exception, sans incohérence de l'état, sans effet laissé à la main, et avec les mêmes faits (`lancee`, `activee`).
 */
import { describe, expect, it } from "vitest";
import { cardSupport } from "../../src/effects.js";
import { lectureDe, scenarioFumee, type FichierLot } from "./scenario.js";

export type { FichierLot };

const MAJ = (lot: string) => `si le changement est voulu : npx tsx scripts/outils/tests-lot/generer.mts --maj ${lot}`;

/** Limite d'un scénario de fumée : une carte qui enchaîne des copies de légendes joue ~900 actions (~4 s ici, plus en CI). */
const DELAI_FUMEE = 30_000;

/** Déclare les tests d'un lot. */
export function testerLot(f: FichierLot): void {
  describe(`Lot généré « ${f.lot} » : ${f.titre}`, () => {
    for (const { carte, lecture, fumee } of f.cartes) {
      describe(carte.name, () => {
        it("est gérée", () => {
          expect(cardSupport(carte), `${carte.name} n'est plus « full »`).toMatchObject({ level: "full", unknown: [] });
        });
        it("lecture inchangée", () => {
          expect(lectureDe(carte), `lecture de ${carte.name} changée (${MAJ(f.lot)})`).toEqual(lecture);
        });
        it("fumée : lancée, résolue, activée, un tour de table", () => {
          const r = scenarioFumee(carte);
          expect(r.erreurs, `${carte.name} : incohérence ou effet laissé à la main`).toEqual([]);
          expect(r.faits, `${carte.name} : faits du scénario changés (${MAJ(f.lot)})`).toEqual(fumee);
          // Anikthea (légende qui copie une légende du cimetière, 901 actions et ~4 s) dépassait la limite de 5 s en CI : mêmes vérifications, limite plus large.
        }, DELAI_FUMEE);
      });
    }
  });
}
