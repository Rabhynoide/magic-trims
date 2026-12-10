// Lot 0 du chantier « parties en ligne » (docs/etudes/parties-en-ligne.md) : CPU et mémoire du moteur côté serveur,
// pour dimensionner le conteneur Docker (serveur central + 2 tables au plus, bots pilotés en local).
//
// Des bots jouent d'abord des parties (hors mesure : sur le serveur, ce sont les applis qui font réfléchir les bots),
// puis chaque partie est rejouée action par action en mesurant ce que fera le serveur pour chaque action reçue,
// comme `GameHost.action` (packages/host/src/game-host.ts) :
//   1. `applyAction` ;
//   2. une vue par joueur (`viewFor`, couches calculées une fois) et sa mise en JSON, cartes déjà envoyées retirées ;
//   3. la sauvegarde de l'état (`JSON.stringify`, regroupée toutes les 500 ms dans l'hôte : ici, à chaque action = majorant).
// Puis la mémoire : tas retenu par une table en cours (état de partie), mesuré avec le ramasse-miettes forcé.
//
//   node --expose-gc --import tsx scripts/bots/mesure-serveur.mts [--decks "Blame Game,Creative Energy,Timey,Landing"] [--parties 4] [--graine 1] [--bot simple]
//   (--json fichier : écrit aussi les chiffres bruts)
import { writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { cpus, totalmem } from "node:os";
import { parseArgs } from "node:util";
import {
  applyAction, ENGINE_VERSION, playBotGame, replayGame, viewFor,
  type BotKind, type GameState, type SimAction, type SimDeck,
} from "../../packages/core/src/index.ts";
import { withLayerScope } from "../../packages/core/src/layers.ts";
import { loadDecks, specFromArg } from "./commun.mts";

const { values: opt } = parseArgs({
  options: {
    decks: { type: "string", default: "Blame Game,Creative Energy,Timey,Landing" },
    parties: { type: "string", default: "4" },
    graine: { type: "string", default: "1" },
    bot: { type: "string", default: "simple" },
    json: { type: "string" },
  },
});
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) console.warn("Sans --expose-gc : la mémoire par table ne sera pas mesurée.");

const ms = (ns: bigint) => Number(ns) / 1e6;
const now = () => process.hrtime.bigint();
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! : 0;
};
const mo = (b: number) => (b / 1024 / 1024).toFixed(1);
const heap = () => { gc?.(); gc?.(); return process.memoryUsage().heapUsed; };

const heap0 = heap();
// Socle du processus (Node + tsx + moteur chargé), avant la lecture du bulk Scryfall qui gonfle ensuite le RSS.
const rss0 = process.memoryUsage().rss;
const heapSocle = heap0;
const { decks } = await loadDecks(opt.decks!.split(",").map(specFromArg));
const heapDecks = heap() - heap0;
const kind = opt.bot as BotKind;
const n = Number(opt.parties);
const seed0 = Number(opt.graine);

interface PerAction { type: string; apply: number; vues: number; json: number; sauvegarde: number; octets: number; journal: number; compresse: number; deflate: number; etat: number }
interface Partie { seed: number; tours: number; fin: string; joueurs: number; botMs: number; actions: PerAction[]; tasTable: number; tasPic: number }
const parties: Partie[] = [];

for (let i = 0; i < n; i++) {
  const seed = seed0 + i;
  // Rotation des decks pour varier les sièges.
  const order: SimDeck[] = decks.map((_, k) => decks[(k + i) % decks.length]!);
  const t0 = now();
  const { result, replay } = playBotGame({ decks: order, seed, bots: order.map(() => kind) });
  const botMs = ms(now() - t0);
  const ids = order.map((_, k) => `p${k + 1}`);
  const mesure = rejouer(order, seed, replay, ids);
  parties.push({ seed, tours: result.turns, fin: result.end, joueurs: order.length, botMs, ...mesure });
  const tot = mesure.actions.reduce((s, a) => s + a.apply + a.vues + a.json + a.sauvegarde, 0);
  console.log(`Partie ${i + 1}/${n} (graine ${seed}) : ${result.end}, ${result.turns} tours, ${replay.length} actions, serveur ${tot.toFixed(0)} ms (bots hors mesure : ${botMs.toFixed(0)} ms)`);
}

function rejouer(order: SimDeck[], seed: number, replay: SimAction[], ids: string[]) {
  // État de départ identique à `playBotGame` (createGame avec la même graine), obtenu par un replay vide.
  const hBefore = heap();
  let g: GameState = replayGame(order, seed, []);
  const sent = new Map(ids.map((id) => [id, new Set<string>()]));
  const actions: PerAction[] = [];
  let tasPic = 0;
  replay.forEach((a, idx) => {
    let t = now();
    const r = applyAction(g, a);
    const apply = ms(now() - t);
    if (!r.ok) throw new Error(`Action ${idx + 1} refusée au replay : ${r.error}`);
    g = r.state;
    let vues = 0, json = 0, octets = 0, journal = 0, compresse = 0, deflate = 0;
    withLayerScope(g, () => {
      for (const id of ids) {
        t = now();
        const view = viewFor(g, id);
        const s = sent.get(id)!;
        const fresh: typeof view.cardData = {};
        for (const [cid, data] of Object.entries(view.cardData)) if (!s.has(cid)) { fresh[cid] = data; s.add(cid); }
        view.cardData = fresh;
        view.log = view.log.slice(-150); // LOG_WINDOW de game-host.ts
        vues += ms(now() - t);
        t = now();
        const msg = JSON.stringify({ type: "state", view });
        json += ms(now() - t);
        octets += Buffer.byteLength(msg);
        journal += Buffer.byteLength(JSON.stringify(view.log));
        // Compression WebSocket « permessage-deflate » (désactivée aujourd'hui dans server.ts) : taille et coût, hors total.
        t = now();
        compresse += deflateRawSync(msg).length;
        deflate += ms(now() - t);
      }
    });
    t = now();
    const snap = JSON.stringify(g);
    const sauvegarde = ms(now() - t);
    actions.push({ type: a.action.type, apply, vues, json, sauvegarde, octets, journal, compresse, deflate, etat: snap.length });
    // Mémoire retenue en cours de partie : échantillonnée (le GC forcé coûte cher).
    if (gc && idx % 200 === 199) tasPic = Math.max(tasPic, heap() - hBefore);
  });
  const tasTable = heap() - hBefore;
  void g;
  return { actions, tasTable, tasPic: Math.max(tasPic, tasTable) };
}

// --- Synthèse ------------------------------------------------------------------------------------
const all = parties.flatMap((p) => p.actions);
const total = (a: PerAction) => a.apply + a.vues + a.json + a.sauvegarde;
const col = (f: (a: PerAction) => number) => {
  const xs = all.map(f);
  return { moy: xs.reduce((s, x) => s + x, 0) / xs.length, p50: pct(xs, 50), p95: pct(xs, 95), p99: pct(xs, 99), max: Math.max(...xs) };
};
const ligne = (nom: string, f: (a: PerAction) => number) => {
  const c = col(f);
  return `| ${nom} | ${c.moy.toFixed(2)} | ${c.p50.toFixed(2)} | ${c.p95.toFixed(2)} | ${c.p99.toFixed(2)} | ${c.max.toFixed(1)} |`;
};
const lents = [...all].sort((a, b) => total(b) - total(a)).slice(0, 5);
const parType = new Map<string, number[]>();
for (const a of all) (parType.get(a.type) ?? parType.set(a.type, []).get(a.type)!).push(total(a));
const cpuPartie = parties.map((p) => p.actions.reduce((s, a) => s + total(a), 0));
const nbActions = parties.map((p) => p.actions.length);
const octetsPartie = parties.map((p) => p.actions.reduce((s, a) => s + a.octets, 0));

const out: string[] = [];
out.push(`Moteur ${ENGINE_VERSION}, Node ${process.version}, ${cpus()[0]?.model ?? "?"} (${cpus().length} cœurs, ${mo(totalmem())} Mo)`);
out.push(`${parties.length} parties, ${decks.length} joueurs, bots « ${kind} », ${all.length} actions acceptées.\n`);
out.push("CPU du serveur par action reçue (ms) :\n");
out.push("| Étape | moyenne | médiane | p95 | p99 | max |", "|---|---|---|---|---|---|");
out.push(ligne("applyAction", (a) => a.apply));
out.push(ligne(`vues (${decks.length} joueurs)`, (a) => a.vues));
out.push(ligne("JSON des vues", (a) => a.json));
out.push(ligne("sauvegarde (JSON de l'état)", (a) => a.sauvegarde));
out.push(ligne("**total**", total));
out.push("");
out.push(`Par partie : ${nbActions.join(", ")} actions ; CPU serveur ${cpuPartie.map((x) => (x / 1000).toFixed(1)).join(", ")} s ; envoyé ${octetsPartie.map((x) => mo(x)).join(", ")} Mo.`);
out.push(`Bots (hors serveur, pour comparaison) : ${parties.map((p) => (p.botMs / 1000).toFixed(1)).join(", ")} s par partie.`);
out.push(`Compression permessage-deflate (hors total) : ${(col((a) => a.deflate).moy).toFixed(2)} ms par action pour tous les joueurs, messages réduits à ${(100 * all.reduce((s, a) => s + a.compresse, 0) / all.reduce((s, a) => s + a.octets, 0)).toFixed(0)} % ; journal = ${(100 * all.reduce((s, a) => s + a.journal, 0) / all.reduce((s, a) => s + a.octets, 0)).toFixed(0)} % des octets envoyés.`);
out.push(`Message « state » : moyenne ${(col((a) => a.octets).moy / decks.length / 1024).toFixed(1)} Ko par joueur ; état sauvegardé : médiane ${(col((a) => a.etat).p50 / 1024).toFixed(0)} Ko, max ${(col((a) => a.etat).max / 1024).toFixed(0)} Ko.`);
out.push("Actions les plus coûteuses (ms total) : " + lents.map((a) => `${a.type} ${total(a).toFixed(1)}`).join(", "));
out.push("Coût moyen par type (ms, ≥ 20 occurrences) : " + [...parType].filter(([, xs]) => xs.length >= 20)
  .map(([t, xs]) => [t, xs.reduce((s, x) => s + x, 0) / xs.length] as const).sort((a, b) => b[1] - a[1]).slice(0, 8)
  .map(([t, m]) => `${t} ${m.toFixed(2)}`).join(", "));
if (gc) {
  out.push("");
  out.push(`Mémoire : tas des decks chargés (${decks.length} decks résolus) ${mo(heapDecks)} Mo ; tas retenu par une table en fin de partie ${parties.map((p) => mo(p.tasTable)).join(", ")} Mo, pic échantillonné ${parties.map((p) => mo(p.tasPic)).join(", ")} Mo.`);
}
const mem = process.memoryUsage();
out.push(`Socle du processus (Node + tsx + moteur, avant la lecture du bulk) : RSS ${mo(rss0)} Mo, tas ${mo(heapSocle)} Mo.`);
out.push(`Processus en fin de mesure (gonflé par la lecture du bulk de 160 Mo) : RSS ${mo(mem.rss)} Mo, tas ${mo(mem.heapUsed)} / ${mo(mem.heapTotal)} Mo.`);
console.log("\n" + out.join("\n"));
if (opt.json) writeFileSync(opt.json, JSON.stringify({ moteur: ENGINE_VERSION, node: process.version, cpu: cpus()[0]?.model, parties }, null, 1));
