// Écrit les chiffres affichés sur l'accueil de l'appli (cartes gérées / cartes légales en Commander) :
//   node scripts/photo-moteur/stats.mjs <photo apres.json> [date du bulk AAAA-MM-JJ]
// À lancer après `mesure.mjs` (la photo « après » est dans <tmp>/photo-moteur/apres.json) quand le total « Commander full » change.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [photo, date] = process.argv.slice(2);
if (!photo) { console.error("Usage : node scripts/photo-moteur/stats.mjs <apres.json> [date]"); process.exit(1); }
const root = resolve(import.meta.dirname, "../..");
const cartes = Object.values(JSON.parse(readFileSync(photo, "utf8"))).filter((x) => x.c);
const moteur = Number(/ENGINE_VERSION = (\d+)/.exec(readFileSync(`${root}/packages/core/src/engine-version.ts`, "utf8"))?.[1]);
const stats = { moteur, gerees: cartes.filter((x) => x.l === "full").length, legales: cartes.length, ...(date ? { date } : {}) };
writeFileSync(`${root}/packages/app/src/renderer/src/data/stats-cartes.json`, JSON.stringify(stats, null, 2) + "\n");
console.log(stats);
