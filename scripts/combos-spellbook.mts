// Régénère packages/core/src/deck/combos-deux-cartes.ts : combos à deux cartes légaux en Commander, d'après Commander Spellbook (API publique).
//   npx tsx scripts/combos-spellbook.mts
// Garde les étiquettes de tranche R (Ruthless), S (Spicy) et P (Powerful) ; les autres (Oddball, Core, Exhibition) ne relèvent pas la tranche.
// À relancer de temps en temps : le fichier est embarqué dans l'appli, il faut le commiter.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SORTIE = resolve(import.meta.dirname, "../packages/core/src/deck/combos-deux-cartes.ts");
const GARDER = new Set(["R", "S", "P"]);
type Variante = { bracketTag: string; uses: { card: { name: string } }[] };

let url: string | null = "https://backend.commanderspellbook.com/variants/?limit=100&q=cards%3D2+legal%3Acommander";
const paires = new Map<string, string>();
const ordre = "RSP";
while (url) {
  const rep = await fetch(url);
  if (!rep.ok) throw new Error(`Spellbook : HTTP ${rep.status}`);
  const page = (await rep.json()) as { next: string | null; results: Variante[] };
  for (const v of page.results) {
    if (!GARDER.has(v.bracketTag) || v.uses.length !== 2) continue;
    const [a, b] = v.uses.map((u) => u.card.name).sort();
    const cle = `${a}\t${b}`;
    const avant = paires.get(cle);
    // Une même paire peut avoir plusieurs variantes : on garde la plus forte.
    if (!avant || ordre.indexOf(v.bracketTag) < ordre.indexOf(avant)) paires.set(cle, v.bracketTag);
  }
  url = page.next;
}
const lignes = [...paires].sort().map(([cle, tag]) => `  ${JSON.stringify([...cle.split("\t"), tag])},`);
writeFileSync(
  SORTIE,
  `// FICHIER GÉNÉRÉ par scripts/combos-spellbook.mts (Commander Spellbook, ${new Date().toISOString().slice(0, 10)}) : ne pas modifier à la main.
// [carte A, carte B, étiquette] : R = Ruthless (tranche 4+), S = Spicy et P = Powerful (tranche 3).
export const COMBOS_DEUX_CARTES: readonly (readonly [string, string, "R" | "S" | "P"])[] = [
${lignes.join("\n")}
];
`,
);
console.log(`${paires.size} paires écrites dans ${SORTIE}`);
