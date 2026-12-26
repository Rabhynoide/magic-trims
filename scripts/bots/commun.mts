// Briques communes aux scripts de parties de bots (parties.mts, benchmark.mts) : version du moteur, lecture des decks, thread de partie.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import {
  ENGINE_VERSION, foldName, parseDeckList, toCardData,
  type BotKind, type ResolvedDeck, type ScryfallCard, type SimAction, type SimDeck, type SimResult,
} from "../../packages/core/src/index.ts";
import type { Reglages } from "./duel-bots.mts";
import { oracleCards } from "../photo-moteur/oracle-cache.mts";

export const root = resolve(import.meta.dirname, "../..");

/**
 * Fichier de résultat d'un benchmark (`benchmark.json`, `benchmark.jsonl`). Les anciens dossiers (avant le renommage « campagne » →
 * « benchmark ») s'appellent `campagne.json` / `campagne.jsonl` : ils restent lisibles et reprenables.
 */
export function fichierResultat(dossier: string, ext: "json" | "jsonl"): string {
  const ancien = join(dossier, `campagne.${ext}`), nouveau = join(dossier, `benchmark.${ext}`);
  return !existsSync(nouveau) && existsSync(ancien) ? ancien : nouveau;
}

/** Version du moteur de règles (`ENGINE_VERSION`, manuelle) : c'est elle qui compare deux replays ou deux benchmarks. */
export const engineVersion = (): string => String(ENGINE_VERSION);

/** Commit exact du code, en plus : identifie le code précis d'un replay (un replay ne se rejoue à l'identique qu'avec lui). */
export const engineCommit = (): string => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "inconnue";
  }
};

export interface Header { type: "entete"; format: number; moteur: string; commit?: string; date: string; decks: { name: string; deck: ResolvedDeck }[] }
export interface GameLine { type: "partie"; seed: number; ordre: number[]; resultat: SimResult; actions: [string, SimAction["action"]][]; /** Partie gelée (pas d'actions) : réglages pour la rejouer depuis la graine. */ cas?: { ia: BotKind; maxTours: number; maxActions: number } }

// --- Decks ---------------------------------------------------------------------------------------
export interface DeckSpec { name: string; commanders: { name: string; quantity: number }[]; mainboard: { name: string; quantity: number }[] }
interface PreconRow { name: string; set: string; edition: string; commanders: string[]; cards: string[] }

export const loadPrecons = (): PreconRow[] =>
  (JSON.parse(readFileSync(join(root, "packages/app/src/renderer/src/data/precons.json"), "utf8")) as { decks: PreconRow[] }).decks;

const preconSpec = (p: PreconRow): DeckSpec => ({ name: p.name, commanders: parseDeckList(p.commanders.join("\n")).mainboard, mainboard: parseDeckList(p.cards.join("\n")).mainboard });

/** Un préconstruit par nom (en préférant l'édition « classic »), sans doublon de nom. */
export function allPreconSpecs(): DeckSpec[] {
  const byName = new Map<string, PreconRow>();
  for (const p of loadPrecons()) {
    const old = byName.get(p.name);
    if (!old || (p.edition === "classic" && old.edition !== "classic")) byName.set(p.name, p);
  }
  return [...byName.values()].map(preconSpec);
}

/** Une liste Moxfield / Archidekt (fichier texte) : commandant(s) et reste du deck. */
export function listSpec(file: string): DeckSpec {
  const p = parseDeckList(readFileSync(file, "utf8"));
  return { name: file.replace(/^.*[\\/]/, "").replace(/\.\w+$/, ""), commanders: p.commanders, mainboard: p.mainboard };
}

/** Un argument de deck : `@liste.txt`, ou sous-chaîne du nom (ou du commandant) d'un préconstruit. */
export function specFromArg(a: string): DeckSpec {
  if (a.startsWith("@")) return listSpec(a.slice(1));
  const precons = loadPrecons();
  const q = foldName(a);
  const hits = precons.filter((p) => foldName(p.name).includes(q) || foldName(p.commanders.join(" ")).includes(q));
  const best = hits.find((p) => p.edition === "classic") ?? hits[0];
  if (!best) throw new Error(`Aucun préconstruit ne correspond à « ${a} ».`);
  if (new Set(hits.map((h) => h.name)).size > 1) console.warn(`« ${a} » correspond à plusieurs decks (${[...new Set(hits.map((h) => h.name))].join(", ")}) : ${best.name} retenu.`);
  return preconSpec(best);
}

/** Noms à chercher pour une ligne : le nom écrit, puis l'alias entre parenthèses (« Carte (Autre nom) », variantes des listes de préconstruits). */
const nameVariants = (name: string): string[] => {
  const alias = /^(.*?)\s*\((.+)\)$/.exec(name);
  return [foldName(name), ...(alias ? [foldName(alias[1]!), foldName(alias[2]!)] : [])];
};

/**
 * Résout les decks dans le bulk Oracle de Scryfall en cache. Avec `tolerant`, un deck dont une carte est introuvable est
 * écarté (renvoyé dans `ignores` avec la raison) au lieu d'arrêter le script.
 */
export async function loadDecks(specs: DeckSpec[], tolerant = false): Promise<{ decks: SimDeck[]; ignores: { name: string; raison: string }[] }> {
  const wanted = new Set<string>();
  for (const p of specs) for (const e of [...p.commanders, ...p.mainboard]) for (const k of nameVariants(e.name)) wanted.add(k);
  const found = new Map<string, ScryfallCard>();
  for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l) as ScryfallCard & { layout?: string };
    if (r.layout === "art_series" || r.layout === "token" || r.layout === "double_faced_token" || r.layout === "emblem") continue;
    const key = foldName(r.name);
    const front = key.split(" // ")[0]!;
    for (const k of new Set([key, front])) if (wanted.has(k) && !found.has(k)) found.set(k, r);
  }
  const decks: SimDeck[] = [];
  const ignores: { name: string; raison: string }[] = [];
  for (const p of specs) {
    try {
      const get = (name: string) => {
        const raw = nameVariants(name).map((k) => found.get(k)).find((r) => r);
        if (!raw) throw new Error(`Carte introuvable dans le bulk Oracle : ${name} (deck ${p.name}).`);
        return toCardData(raw);
      };
      const deck: ResolvedDeck = {
        commanders: p.commanders.map((e) => get(e.name)),
        cards: p.mainboard.map((e) => ({ card: get(e.name), quantity: e.quantity })),
      };
      decks.push({ name: p.name, deck });
    } catch (e) {
      if (!tolerant) throw e;
      ignores.push({ name: p.name, raison: e instanceof Error ? e.message : String(e) });
    }
  }
  return { decks, ignores };
}

// --- Threads de parties ----------------------------------------------------------------------------
export interface PartieDemande {
  decks: SimDeck[]; seed: number; maxActions: number; maxTurns: number; bots?: BotKind[]; botTimeMs?: number; botTimesMs?: (number | undefined)[];
  checkInvariants?: boolean; collectStats?: boolean;
  /** Duel ancien bot contre nouveau (duel.mts) : dossier de l'ancien bot et places du nouveau. */
  duel?: Reglages & { ancien: string; nouveau: boolean[] };
}
export interface Slot { worker: Worker }
export const newSlot = (): Slot => ({ worker: new Worker(new URL("./partie-worker.mts", import.meta.url), { execArgv: ["--import", "tsx"] }) });

/** Joue une partie dans le thread du slot ; au bout de `timeoutMs` de silence, la partie est déclarée gelée et le thread arrêté (le slot est alors à remplacer). */
export async function runGame(slot: Slot, req: PartieDemande, timeoutMs: number, dureeMaxMs = Infinity): Promise<{ result: SimResult; replay: SimAction[]; frozen: boolean }> {
  let progress = { actions: 0, turn: 1 };
  return await new Promise((res, rej) => {
    const { worker } = slot;
    const cleanup = () => { clearTimeout(timer); clearTimeout(plafond); worker.off("message", onMessage); worker.off("error", onError); };
    const timer = setTimeout(() => {
      cleanup();
      void worker.terminate();
      res({
        result: { seed: req.seed, end: "gel", winners: [], turns: progress.turn, actions: progress.actions, refusals: [], eliminated: {}, detail: `aucune réponse depuis ${timeoutMs / 1000} s, après ~${progress.actions} actions (tour ${progress.turn}) ; rejouer avec la même graine` },
        replay: [],
        frozen: true,
      });
    }, timeoutMs);
    // Durée maximale d'une partie, même si elle progresse (actions très lentes) : déclarée gelée, graine à rejouer.
    const plafond = setTimeout(() => {
      cleanup();
      void worker.terminate();
      res({
        result: { seed: req.seed, end: "gel", winners: [], turns: progress.turn, actions: progress.actions, refusals: [], eliminated: {}, detail: `durée maximale de ${Math.round(dureeMaxMs / 1000)} s dépassée, après ~${progress.actions} actions (tour ${progress.turn}) ; rejouer avec la même graine` },
        replay: [],
        frozen: true,
      });
    }, dureeMaxMs === Infinity ? 2 ** 31 - 1 : dureeMaxMs);
    const onMessage = (m: { progress?: typeof progress; done?: { result: SimResult; replay: SimAction[] } }) => {
      if (m.progress) { progress = m.progress; timer.refresh(); }
      if (m.done) { cleanup(); res({ ...m.done, frozen: false }); }
    };
    const onError = (e: Error) => { cleanup(); rej(e); };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.postMessage(req);
  });
}
