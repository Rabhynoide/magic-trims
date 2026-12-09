import { defineConfig } from "vitest/config";

// Les fichiers de test partagent les modules du moteur (caches purs) : sans isolation,
// le moteur n'est chargé qu'une fois par worker au lieu d'une fois par fichier.
export default defineConfig({
  test: {
    isolate: false,
    setupFiles: ["./test/partage-cartes.setup.ts"],
  },
});
