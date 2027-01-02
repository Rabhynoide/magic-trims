import { existsSync, readFileSync, statSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/** Durée attendue d'un fichier de test : sa taille, ou 6 000 par carte d'un lot généré (mesuré sur la CI : 0,9 s par carte, 150 s par Mo de test). */
function poids(fichier: string): number {
  const donnees = fichier.replace(/\.test\.ts$/, ".json");
  if (/[\\/]lots[\\/]/.test(fichier) && existsSync(donnees)) return (JSON.parse(readFileSync(donnees, "utf8")) as { cartes: unknown[] }).cartes.length * 6000;
  return statSync(fichier).size;
}

/** `--shard` : parties de durée égale (le plus long d'abord, dans la partie la moins chargée), au lieu d'un même nombre de fichiers. */
class PartiesEquilibrees extends BaseSequencer {
  override async shard(fichiers: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const charges = Array.from({ length: count }, () => 0);
    const tries = fichiers.map((f) => ({ f, p: poids(f.moduleId) })).sort((a, b) => b.p - a.p || (a.f.moduleId < b.f.moduleId ? -1 : 1));
    return tries.filter(({ p }) => {
      const partie = charges.indexOf(Math.min(...charges));
      charges[partie]! += p;
      return partie === index - 1;
    }).map(({ f }) => f);
  }
}

// Les fichiers de test partagent les modules du moteur (caches purs) : sans isolation,
// le moteur n'est chargé qu'une fois par worker au lieu d'une fois par fichier.
export default defineConfig({
  test: {
    isolate: false,
    // Marge pour les serveurs de CI lents (un test de fumée a déjà dépassé 5 s).
    testTimeout: 20000,
    setupFiles: ["./test/partage-cartes.setup.ts"],
    sequence: { sequencer: PartiesEquilibrees },
  },
});
