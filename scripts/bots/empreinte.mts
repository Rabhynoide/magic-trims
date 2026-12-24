// Empreinte d'un fichier de replays : rejoue chaque partie et hache l'état complet (JSON) après chaque action.
// Sert à vérifier qu'un changement « sans effet sur les règles » (performance, découpage) laisse les parties identiques
// état par état, pas seulement le résultat final (#469).
//   npx tsx scripts/bots/empreinte.mts <replays.jsonl.gz> [--racine DOSSIER] > apres.txt
// --racine : un autre dépôt (par exemple `git worktree add /tmp/main origin/main`, avec un lien vers node_modules)
// pour l'empreinte « avant ». Deux sorties identiques (diff) = mêmes états à chaque action.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const args = process.argv.slice(2);
const at = args.indexOf("--racine");
const root = at >= 0 ? resolve(args[at + 1]!) : resolve(import.meta.dirname, "../..");
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--racine");
if (!file) {
  console.error("Usage : npx tsx scripts/bots/empreinte.mts <replays.jsonl.gz> [--racine DOSSIER]");
  process.exit(2);
}
const { applyAction } = (await import(`${root}/packages/core/src/reducer.ts`)) as typeof import("../../packages/core/src/reducer.ts");
const { createGame } = (await import(`${root}/packages/core/src/setup.ts`)) as typeof import("../../packages/core/src/setup.ts");
// MAGIC_PARTAGE=1 / verif / 0 : copie à l'écriture des cartes activée, en mode vérification, ou désactivée (#469).
const sharing = ((await import(`${root}/packages/core/src/etat-copie.ts`)) as { cardSharing?: { enabled: boolean; strict: boolean } }).cardSharing;
if (sharing && process.env.MAGIC_PARTAGE) Object.assign(sharing, { enabled: process.env.MAGIC_PARTAGE !== "0", strict: process.env.MAGIC_PARTAGE === "verif" });

const lines = gunzipSync(readFileSync(file)).toString("utf8").split("\n").filter(Boolean);
const header = JSON.parse(lines[0]!) as { decks: { name: string; deck: Parameters<typeof createGame>[0]["players"][number]["deck"] }[] };
const t0 = Date.now();
let count = 0;
for (const line of lines.slice(1)) {
  const game = JSON.parse(line) as { seed: number; ordre: number[]; actions: [string, Parameters<typeof applyAction>[1]["action"]][] };
  const decks = game.ordre.map((i) => header.decks[i]!);
  let g = createGame({ id: `sim-${game.seed}`, seed: game.seed, players: decks.map((d, i) => ({ id: `p${i + 1}`, name: d.name, deck: d.deck, priorityStops: [], autoMana: true })) });
  const hash = createHash("sha1");
  for (const [actorId, action] of game.actions) {
    const r = applyAction(g, { actorId, action });
    if (!r.ok) {
      hash.update(`refus:${r.error}`);
      continue;
    }
    g = r.state;
    count++;
    hash.update(JSON.stringify(g));
  }
  console.log(game.seed, hash.digest("hex"));
}
console.error(`${count} actions rejouées en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
