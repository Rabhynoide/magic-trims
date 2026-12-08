// Fichier Oracle d'un deck pour les tests quand le bulk Scryfall est inaccessible (fil sans réseau, 403) :
// les cartes viennent de `precon-oracle.json` (texte des préconstruits) et, pour celles qui n'y sont pas,
// d'un fichier de compléments recopié depuis le Prompt moteur collé par le user.
// Usage : npx tsx scripts/deck-oracle-hors-ligne.mts <noms.txt> <complements.json> <sortie.json>
//   noms.txt : un nom de carte par ligne (les cartes du prompt, dans l'ordre voulu).
//   complements.json : [{ name, typeLine, oracleText, manaCost?, power?, toughness?, loyalty? }], Oracle exact du prompt.
// Un complément l'emporte sur le préconstruit. Les cartes des préconstruits n'ont ni coût ni force / endurance :
// le test les fournit par `extra` quand il en a besoin. Le script s'arrête si une carte n'est trouvée nulle part.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [namesFile, complementsFile, out] = process.argv.slice(2);
if (!namesFile || !complementsFile || !out) throw new Error("Usage : npx tsx scripts/deck-oracle-hors-ligne.mts <noms.txt> <complements.json> <sortie.json>");

type Card = { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };
const precon = JSON.parse(readFileSync("packages/app/src/renderer/src/data/precon-oracle.json", "utf8")).cards as Record<string, { t: string; o?: string; n?: string; f?: unknown }>;
// Les clés « Nom affiché (Nom Oracle) » des cartes renommées sont aussi cherchées par leur nom Oracle (`n`).
const byName = new Map<string, { t: string; o?: string }>();
for (const [k, v] of Object.entries(precon)) {
  byName.set(k.toLowerCase(), v);
  if (v.n && !byName.has(v.n.toLowerCase())) byName.set(v.n.toLowerCase(), v);
}
const complements = existsSync(complementsFile) ? (JSON.parse(readFileSync(complementsFile, "utf8")) as Card[]) : [];
const extra = new Map(complements.map((c) => [c.name.toLowerCase(), c]));

const names = readFileSync(namesFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
const missing: string[] = [];
const cards: Card[] = [];
let fromPrompt = 0;
for (const name of names) {
  const c = extra.get(name.toLowerCase());
  if (c) {
    if (!c.typeLine || c.oracleText === undefined) throw new Error(`Complément incomplet (typeLine, oracleText) : ${name}`);
    cards.push(c);
    fromPrompt++;
    continue;
  }
  const p = byName.get(name.toLowerCase());
  if (!p) {
    missing.push(name);
    continue;
  }
  cards.push({ name, typeLine: p.t, oracleText: p.o ?? "" });
}
if (missing.length) throw new Error(`Cartes absentes des préconstruits et des compléments (les recopier depuis le prompt) : ${missing.join(", ")}`);
writeFileSync(out, JSON.stringify(cards, null, 1) + "\n");
console.log(`${cards.length} cartes écrites dans ${out} (${cards.length - fromPrompt} des préconstruits, ${fromPrompt} recopiées du prompt).`);
