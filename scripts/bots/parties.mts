// Parties de bots contre bots, sans interface ni délai (étape 1 de docs/etudes/bots.md).
//   npm run bots -- --decks Sheoldred,Zedruu --parties 200
//   npm run bots -- --rejouer <fichier.jsonl.gz> --partie 3        (rejoue un replay et affiche la fin du journal)
// Decks : sous-chaîne du nom d'un préconstruit (packages/app/src/renderer/src/data/precons.json), ou `@liste.txt`
// (liste Moxfield / Archidekt…). Les cartes viennent du bulk Oracle de Scryfall en cache (scripts/photo-moteur/oracle-cache.mts).
// Options : --parties N (10) · --graine S (aléatoire ; la partie i prend S+i) · --sortie DOSSIER (défaut : <tmp>/magic-trims-parties, hors dépôt)
//           --max-actions N (20000) · --max-tours N (60) · --tourner (tourne les decks d'une partie à l'autre : place de départ équilibrée)
//           --fils N (un par cœur) : parties jouées en même temps, chacune dans un thread
//           --ia evalue,simple : le bot de chaque deck (simple par défaut ; evalue = recherche à un coup ; recherche = manches jouées
//           quelques tours plus loin, packages/core/src/ia/) · --temps-ia MS : temps de réflexion par décision de ces bots
//           --ia-alterner : les bots tournent d'une partie à l'autre (mêmes decks, bots échangés) ; le résumé compte alors les victoires par bot
// Sortie : un résumé court sur la sortie standard ; replays dans <sortie>/parties-<date>.jsonl.gz (ligne 1 : en-tête avec decks et version,
// puis une ligne par partie : graine, résultat, actions). Code de sortie 1 s'il y a un plantage ou un gel. --delai S (60) = silence maximal d'une partie avant de la déclarer gelée.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  foldName, parseDeckList, playBotGame, REPLAY_FORMAT, replayGame, toCardData,
  type BotKind, type ResolvedDeck, type ScryfallCard, type SimAction, type SimDeck, type SimResult,
} from "../../packages/core/src/index.ts";
import { oracleCards } from "../photo-moteur/oracle-cache.mts";

const root = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const num = (name: string, dflt: number): number => {
  const v = opt(name);
  if (v === undefined) return dflt;
  if (!Number.isFinite(Number(v))) throw new Error(`--${name} attend un nombre.`);
  return Number(v);
};

const engineVersion = (): string => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "inconnue";
  }
};

interface Header { type: "entete"; format: number; moteur: string; date: string; decks: { name: string; deck: ResolvedDeck }[] }
interface GameLine { type: "partie"; seed: number; ordre: number[]; resultat: SimResult; actions: [string, SimAction["action"]][] }

// --- Mode replay -------------------------------------------------------------------------------
const replayFile = opt("rejouer");
if (replayFile) {
  const lines = gunzipSync(readFileSync(replayFile)).toString("utf8").split("\n").filter(Boolean);
  const header = JSON.parse(lines[0]!) as Header;
  const n = num("partie", 1);
  const game = JSON.parse(lines[n]!) as GameLine;
  if (header.moteur !== engineVersion()) console.warn(`Attention : replay enregistré avec le moteur ${header.moteur}, moteur actuel ${engineVersion()}.`);
  const decks = game.ordre.map((i) => header.decks[i]!);
  const g = replayGame(decks, game.seed, game.actions.map(([actorId, action]) => ({ actorId, action })));
  console.log(`Partie ${n} rejouée (graine ${game.seed}, ${game.actions.length} actions, tour ${g.turn.number}). Fin du journal :`);
  for (const e of g.log.slice(-Number(opt("lignes") ?? 25))) console.log(`  ${e.message}`);
  process.exit(0);
}

// --- Decks ---------------------------------------------------------------------------------------
const deckArgs = (opt("decks") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (deckArgs.length < 2 || deckArgs.length > 5) {
  console.error("Usage : npm run bots -- --decks <deck1>,<deck2>[,…] [--parties N] [--graine S] [--sortie DOSSIER] (2 à 5 decks)");
  process.exit(2);
}
const preconFile = join(root, "packages/app/src/renderer/src/data/precons.json");
const precons = (JSON.parse(readFileSync(preconFile, "utf8")) as { decks: { name: string; set: string; edition: string; commanders: string[]; cards: string[] }[] }).decks;

const specs = deckArgs.map((a) => {
  if (a.startsWith("@")) {
    const p = parseDeckList(readFileSync(a.slice(1), "utf8"));
    return { name: a.slice(1).replace(/^.*[\\/]/, "").replace(/\.\w+$/, ""), commanders: p.commanders, mainboard: p.mainboard };
  }
  const q = foldName(a);
  const hits = precons.filter((p) => foldName(p.name).includes(q) || foldName(p.commanders.join(" ")).includes(q));
  const best = hits.find((p) => p.edition === "classic") ?? hits[0];
  if (!best) throw new Error(`Aucun préconstruit ne correspond à « ${a} ».`);
  if (new Set(hits.map((h) => h.name)).size > 1) console.warn(`« ${a} » correspond à plusieurs decks (${[...new Set(hits.map((h) => h.name))].join(", ")}) : ${best.name} retenu.`);
  return { name: best.name, commanders: parseDeckList(best.commanders.join("\n")).mainboard, mainboard: parseDeckList(best.cards.join("\n")).mainboard };
});
const parsed = specs;

const wanted = new Set<string>();
/** Noms à chercher pour une ligne : le nom écrit, puis l'alias entre parenthèses (« Carte (Autre nom) », variantes des listes de préconstruits). */
const nameVariants = (name: string): string[] => {
  const alias = /^(.*?)\s*\((.+)\)$/.exec(name);
  return [foldName(name), ...(alias ? [foldName(alias[1]!), foldName(alias[2]!)] : [])];
};
for (const p of parsed) for (const e of [...p.commanders, ...p.mainboard]) for (const k of nameVariants(e.name)) wanted.add(k);
const found = new Map<string, ScryfallCard>();
for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l) as ScryfallCard & { layout?: string };
  if (r.layout === "art_series" || r.layout === "token" || r.layout === "double_faced_token" || r.layout === "emblem") continue;
  const key = foldName(r.name);
  const front = key.split(" // ")[0]!;
  for (const k of new Set([key, front])) if (wanted.has(k) && !found.has(k)) found.set(k, r);
}
const decks: SimDeck[] = parsed.map((p, i) => {
  const get = (name: string) => {
    const raw = nameVariants(name).map((k) => found.get(k)).find((r) => r);
    if (!raw) throw new Error(`Carte introuvable dans le bulk Oracle : ${name} (deck ${specs[i]!.name}).`);
    return toCardData(raw);
  };
  const deck: ResolvedDeck = {
    commanders: p.commanders.map((e) => get(e.name)),
    cards: p.mainboard.map((e) => ({ card: get(e.name), quantity: e.quantity })),
  };
  return { name: specs[i]!.name, deck };
});

// --- Parties ---------------------------------------------------------------------------------------
const parties = num("parties", 10);
const baseSeed = num("graine", (Math.random() * 2 ** 31) >>> 0);
const maxActions = num("max-actions", 20_000);
const maxTurns = num("max-tours", 60);
const timeoutMs = num("delai", 60) * 1000;
const rotate = args.includes("--tourner");
const iaArg = (opt("ia") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (iaArg.some((k) => k !== "simple" && k !== "evalue" && k !== "recherche")) throw new Error("--ia attend une liste de « simple », « evalue » ou « recherche ».");
const botTimeMs = opt("temps-ia") === undefined ? undefined : num("temps-ia", 0);
const ia: BotKind[] = decks.map((_, k) => (iaArg[k] as BotKind | undefined) ?? "simple");
const rotateIa = args.includes("--ia-alterner");
/** Le bot de chaque place pour la partie i (les bots suivent les decks, ou tournent avec --ia-alterner). */
const botsFor = (i: number, ordre: number[]): BotKind[] => ordre.map((k) => ia[(k + (rotateIa ? i : 0)) % ia.length]!);
const outDir = opt("sortie") ?? join(tmpdir(), "magic-trims-parties");
mkdirSync(outDir, { recursive: true });

const header: Header = { type: "entete", format: REPLAY_FORMAT, moteur: engineVersion(), date: new Date().toISOString(), decks };
const outLines: string[] = [JSON.stringify(header)];
const wins = decks.map(() => 0);
const ends: Record<string, number> = {};
const crashes: { seed: number; crash: string }[] = [];
const refusals = new Map<string, { count: number; first: string }>();
let waitingRefusals = 0;
const frozen: { seed: number; detail: string }[] = [];
const blocked: { seed: number; detail: string }[] = [];
let totalActions = 0, totalTurns = 0;
const botWins = new Map<BotKind, number>();
/**
 * Les parties tournent dans des threads (`--fils N`, par défaut un par cœur, au plus le nombre de parties) : plusieurs
 * à la fois, et un gel du moteur (boucle sans fin) est repéré au bout de `--delai` secondes sans bloquer le script
 * (le thread gelé est arrêté et remplacé). Les résultats sont repris dans l'ordre des parties : même sortie qu'en série.
 */
interface Slot { worker: Worker }
const newSlot = (): Slot => ({ worker: new Worker(new URL("./partie-worker.mts", import.meta.url), { execArgv: ["--import", "tsx"] }) });
async function runGame(slot: Slot, gameDecks: SimDeck[], seed: number, bots: BotKind[]): Promise<{ result: SimResult; replay: SimAction[]; frozen: boolean }> {
  let progress = { actions: 0, turn: 1 };
  return await new Promise((res, rej) => {
    const { worker } = slot;
    const cleanup = () => { clearTimeout(timer); worker.off("message", onMessage); worker.off("error", onError); };
    const timer = setTimeout(() => {
      cleanup();
      void worker.terminate();
      res({
        result: { seed, end: "gel", winners: [], turns: progress.turn, actions: progress.actions, refusals: [], eliminated: {}, detail: `aucune réponse depuis ${timeoutMs / 1000} s, après ~${progress.actions} actions (tour ${progress.turn}) ; rejouer avec la même graine` },
        replay: [],
        frozen: true,
      });
    }, timeoutMs);
    const onMessage = (m: { progress?: typeof progress; done?: { result: SimResult; replay: SimAction[] } }) => {
      if (m.progress) { progress = m.progress; timer.refresh(); }
      if (m.done) { cleanup(); res({ ...m.done, frozen: false }); }
    };
    const onError = (e: Error) => { cleanup(); rej(e); };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.postMessage({ decks: gameDecks, seed, maxActions, maxTurns, bots, botTimeMs });
  });
}
const threads = Math.max(1, Math.min(num("fils", availableParallelism()), parties));
const games = Array.from({ length: parties }, (_, i) => ({
  seed: (baseSeed + i) >>> 0,
  ordre: decks.map((_, k) => (k + (rotate ? i : 0)) % decks.length),
}));
const outcomes: { result: SimResult; replay: SimAction[] }[] = new Array(parties);
const t0 = performance.now();
let next = 0;
await Promise.all(Array.from({ length: threads }, async () => {
  let slot = newSlot();
  while (next < parties) {
    const i = next++;
    const { seed, ordre } = games[i]!;
    const { frozen, ...outcome } = await runGame(slot, ordre.map((k) => decks[k]!), seed, botsFor(i, ordre));
    outcomes[i] = outcome;
    if (frozen) slot = newSlot();
  }
  await slot.worker.terminate();
}));
for (let i = 0; i < parties; i++) {
  const { seed, ordre } = games[i]!;
  const { result, replay } = outcomes[i]!;
  for (const w of result.winners) botWins.set(botsFor(i, ordre)[w]!, (botWins.get(botsFor(i, ordre)[w]!) ?? 0) + 1);
  result.winners = result.winners.map((w) => ordre[w]!);
  ends[result.end] = (ends[result.end] ?? 0) + 1;
  for (const w of result.winners) wins[w]!++;
  totalActions += result.actions;
  totalTurns += result.turns;
  if (result.detail && result.end === "blocage") blocked.push({ seed, detail: result.detail });
  for (const r of result.refusals) {
    if (r.waiting) { waitingRefusals++; continue; }
    const key = `${r.action} : ${r.error}`;
    const e = refusals.get(key) ?? { count: 0, first: `graine ${seed}, tour ${r.turn}, ${decks[ordre[Number(r.playerId.slice(1)) - 1]!]!.name}` };
    e.count++;
    refusals.set(key, e);
  }
  if (result.end === "gel") frozen.push({ seed, detail: result.detail ?? "" });
  if (result.crash) crashes.push({ seed, crash: result.crash });
  const line: GameLine = { type: "partie", seed, ordre, resultat: result, actions: replay.map((a) => [a.actorId, a.action]) };
  outLines.push(JSON.stringify(line));
}
const secs = (performance.now() - t0) / 1000;
const file = join(outDir, `parties-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${baseSeed}.jsonl.gz`);
writeFileSync(file, gzipSync(outLines.join("\n") + "\n"));

// --- Résumé court ----------------------------------------------------------------------------------
const out: string[] = [];
out.push(`${parties} parties à ${decks.length} bots en ${secs.toFixed(1)} s sur ${threads} thread${threads > 1 ? "s" : ""} (moteur ${header.moteur}, graine ${baseSeed}${rotate ? ", decks tournants" : ""})`);
out.push(`Victoires : ${decks.map((d, i) => `${d.name} ${wins[i]}`).join(" · ")}`);
if (new Set(ia).size > 1) out.push(`Victoires par bot : ${[...new Set(ia)].map((k) => `${k} ${botWins.get(k) ?? 0}`).join(" · ")}${rotateIa ? " (bots alternés)" : ""}`);
out.push(`Fins : ${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join(" · ")} · durée moyenne ${(totalTurns / parties).toFixed(1)} tours, ${Math.round(totalActions / parties)} actions`);
out.push(`Vitesse : ${Math.round(totalActions / secs)} actions/s au total${threads > 1 ? `, ${Math.round(totalActions / secs / threads)} par thread` : ""}`);
for (const b of blocked.slice(0, 3)) out.push(`  blocage, graine ${b.seed} : ${b.detail}`);
out.push(`Plantages : ${crashes.length}${frozen.length ? ` · gels : ${frozen.length}` : ""}`);
for (const f of frozen.slice(0, 3)) out.push(`  gel, graine ${f.seed} : ${f.detail}`);
for (const c of crashes.slice(0, 3)) out.push(`  graine ${c.seed} : ${c.crash.split("\n").slice(0, 3).join(" / ").slice(0, 300)}`);
const sorted = [...refusals.entries()].sort((a, b) => b[1].count - a[1].count);
out.push(`Actions refusées par le moteur : ${sorted.reduce((s, [, v]) => s + v.count, 0)} (${sorted.length} sortes) ; ${waitingRefusals} autres « un adversaire doit d'abord décider » ignorées`);
for (const [k, v] of sorted.slice(0, 5)) out.push(`  ×${v.count} ${k.slice(0, 160)} (1re : ${v.first})`);
out.push(`Replays : ${file}`);
console.log(out.join("\n"));
process.exit(crashes.length || frozen.length ? 1 : 0);
