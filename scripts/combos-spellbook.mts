// Régénère packages/core/src/deck/combos.ts : combos de 2 et 3 cartes légaux en Commander, d'après Commander Spellbook (API publique).
//   npx tsx scripts/combos-spellbook.mts
// Garde les étiquettes de tranche R (Ruthless), S (Spicy) et P (Powerful) ; les autres (Oddball, Core, Exhibition) ne relèvent pas la tranche.
// Un combo à trois cartes qui contient déjà un combo à deux cartes de la liste est écarté (redondant).
// À relancer de temps en temps : le fichier est embarqué dans l'appli, il faut le commiter.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SORTIE = resolve(import.meta.dirname, "../packages/core/src/deck/combos.ts");
const GARDER = new Set(["R", "S", "P"]);
const FORCE = "RSP";
type Variante = { bracketTag: string; uses: { card: { name: string } }[] };

async function lire(n: number): Promise<Map<string, string>> {
  let url: string | null = `https://backend.commanderspellbook.com/variants/?limit=100&q=cards%3D${n}+legal%3Acommander+%28bracket%3Aruthless+OR+bracket%3Aspicy+OR+bracket%3Apowerful%29`;
  const combos = new Map<string, string>(); // « A|B|C » trié → étiquette la plus forte
  while (url) {
    const rep = await fetch(url);
    if (rep.status === 429 || rep.status >= 500) {
      // Limite de débit : attendre (Retry-After si présent) puis refaire la même page.
      await new Promise((r) => setTimeout(r, (Number(rep.headers.get("retry-after")) || 20) * 1000));
      continue;
    }
    if (!rep.ok) throw new Error(`Spellbook : HTTP ${rep.status}`);
    const page = (await rep.json()) as { next: string | null; results: Variante[] };
    for (const v of page.results) {
      if (!GARDER.has(v.bracketTag) || v.uses.length !== n) continue;
      const cle = v.uses.map((u) => u.card.name).sort().join("|");
      const avant = combos.get(cle);
      if (!avant || FORCE.indexOf(v.bracketTag) < FORCE.indexOf(avant)) combos.set(cle, v.bracketTag);
    }
    url = page.next;
    await new Promise((r) => setTimeout(r, 300));
  }
  return combos;
}

const deux = await lire(2);
const trois = await lire(3);
let redondants = 0;
for (const cle of [...trois.keys()]) {
  const [a, b, c] = cle.split("|");
  if ([[a, b], [a, c], [b, c]].some((p) => deux.has(p.join("|")))) {
    trois.delete(cle);
    redondants++;
  }
}
const lignes = [...deux, ...trois].sort().map(([cle, tag]) => `  ${JSON.stringify(`${tag}|${cle}`)},`);
writeFileSync(
  SORTIE,
  `// FICHIER GÉNÉRÉ par scripts/combos-spellbook.mts (Commander Spellbook, ${new Date().toISOString().slice(0, 10)}) : ne pas modifier à la main.
// « étiquette|carte A|carte B[|carte C] » : R = Ruthless (tranche 4), S = Spicy et P = Powerful (tranche 3).
export const COMBOS: readonly string[] = [
${lignes.join("\n")}
];
`,
);
console.log(`${deux.size} paires + ${trois.size} trios (${redondants} trios redondants écartés) dans ${SORTIE}`);
