// Banc des parties sans vainqueur (#456) : rejoue avec le code actuel les parties « limite » d'une ou plusieurs benchmarks
// (mêmes decks, même ordre, même graine, bot « test »), et compte celles qui se terminent maintenant.
//   npx tsx scripts/bots/banc-limites.mts <dossier de benchmark>[ …] [--fils N] [--max-tours 100] [--bilan] [--echantillon N]
// Les replays (`replays/*-limite.jsonl.gz`) portent les decks : aucun deck importé n'est nécessaire. Les actions enregistrées ne
// sont pas rejouées (le code a changé depuis) : seule la donne de départ est la même. --bilan : plateaux de fin des parties encore à la limite.
import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { creatureStats, isCreature, playBotGame, type SimDeck } from "../../packages/core/src/index.ts";
import { fichierResultat, newSlot, runGame, type GameLine, type Header } from "./commun.mts";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const dossiers = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const maxTurns = Number(opt("max-tours") ?? 100);
const bilan = args.includes("--bilan");

interface Cas { nom: string; decks: SimDeck[]; seed: number }
const cas: Cas[] = [];
// Tous les decks rencontrés dans les replays (ils portent leurs listes) : de quoi refaire n'importe quelle partie de benchmark.
const bibliotheque = new Map<string, SimDeck>();
const echantillon = opt("echantillon") === undefined ? 0 : Number(opt("echantillon"));
for (const d of dossiers) {
  const rep = join(d, "replays");
  for (const f of readdirSync(rep).filter((f) => f.endsWith(".jsonl.gz")).sort()) {
    const lignes = gunzipSync(readFileSync(join(rep, f))).toString("utf8").split("\n").filter(Boolean);
    const header = JSON.parse(lignes[0]!) as Header;
    for (const deck of header.decks) bibliotheque.set(deck.name, deck);
    if (echantillon || !f.endsWith("-limite.jsonl.gz")) continue;
    const partie = JSON.parse(lignes[1]!) as GameLine;
    cas.push({ nom: f.replace(/-limite\.jsonl\.gz$/, ""), decks: partie.ordre.map((i) => header.decks[i]!), seed: partie.seed });
  }
}
// --echantillon N : N parties de chaque benchmark, toutes fins confondues (une sur k de benchmark.jsonl), pour vérifier qu'un
// changement du bot ne rallonge pas les parties qui se terminaient déjà.
if (echantillon) for (const d of dossiers) {
  const lignes = readFileSync(fichierResultat(d, "jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { cle: string; deck: string; siege: number; adversaires: string[]; graine: number });
  const pas = Math.max(1, Math.floor(lignes.length / echantillon));
  for (let i = 0, pris = 0; i < lignes.length && pris < echantillon; i += pas) {
    const e = lignes[i]!;
    const noms = [...e.adversaires];
    noms.splice(e.siege - 1, 0, e.deck);
    const decks = noms.map((n) => bibliotheque.get(n));
    if (decks.some((x) => !x)) continue;
    cas.push({ nom: e.cle, decks: decks as SimDeck[], seed: e.graine });
    pris++;
  }
}
console.log(`${cas.length} parties ${echantillon ? "de l'échantillon" : "« limite »"} à rejouer (max ${maxTurns} tours).`);

const fils = Math.max(1, Math.min(Number(opt("fils") ?? availableParallelism()), cas.length));
const fins: Record<string, number> = {};
const restes: Cas[] = [];
const tours: number[] = [];
let suivant = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: fils }, async () => {
  let slot = newSlot();
  while (suivant < cas.length) {
    const c = cas[suivant++]!;
    const { result, frozen } = await runGame(slot, { decks: c.decks, seed: c.seed, maxActions: 20_000, maxTurns, bots: c.decks.map(() => "test") }, 120_000);
    if (frozen) slot = newSlot();
    fins[result.end] = (fins[result.end] ?? 0) + 1;
    if (result.end === "victoire") tours.push(result.turns);
    if (result.end === "limite") restes.push(c);
    console.log(`  ${c.nom.padEnd(45)} ${result.end}${result.end === "victoire" ? ` (tour ${result.turns})` : ""}`);
  }
  await slot.worker.terminate();
}));
const med = tours.sort((a, b) => a - b)[Math.floor(tours.length / 2)];
console.log(`\nFins : ${Object.entries(fins).map(([k, v]) => `${k} ${v}`).join(" · ")} sur ${cas.length} (${Math.round((Date.now() - t0) / 1000)} s ; tour médian des victoires ${med ?? "-"}).`);

if (bilan) for (const c of restes) {
  const { state } = playBotGame({ decks: c.decks, seed: c.seed, maxActions: 20_000, maxTurns, bots: c.decks.map(() => "test") });
  console.log(`\n${c.nom} :`);
  for (const id of state.turnOrder) {
    const pl = state.players[id]!;
    const cs = pl.zones.battlefield.map((x) => state.cards[x]!).filter((x) => isCreature(state, x));
    console.log(`  ${pl.name}${pl.life <= 0 || pl.hasConceded ? " (éliminé)" : ""} : ${pl.life} PV, ${cs.length} créatures (puissance ${cs.reduce((n, x) => n + Math.max(0, creatureStats(state, x).power), 0)}), ${pl.zones.battlefield.length} permanents, main ${pl.zones.hand.length}, bibliothèque ${pl.zones.library.length}`);
  }
}
