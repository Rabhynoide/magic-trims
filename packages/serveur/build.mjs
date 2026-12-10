/**
 * Construit le serveur en un seul fichier JavaScript (`dist/serveur.mjs`) pour l'image Docker :
 * le moteur, le serveur central, l'hôte et `ws` y sont regroupés, l'image n'a besoin que de Node.
 *   node packages/serveur/build.mjs
 */
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

await build({
  entryPoints: [here("./src/main.ts")],
  outfile: here("./dist/serveur.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  legalComments: "none",
  // Accélérateurs facultatifs de `ws` (modules natifs) : absents, `ws` s'en passe.
  external: ["bufferutil", "utf-8-validate"],
  // `ws` et d'autres modules CommonJS appellent `require` : on le fournit dans le module ESM.
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  logLevel: "info",
});
