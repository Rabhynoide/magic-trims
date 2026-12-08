/// <reference types="electron-vite/node" />
/**
 * Réflexion des bots hors du fil principal : des threads (`worker_threads`) reçoivent la partie et cherchent le
 * coup ; le fil principal (fenêtre, serveur de la partie, connexions des amis) reste libre. Le bot « recherche »
 * (niveaux Difficile et Expert) cherche sur tous les threads à la fois, chacun avec ses propres tirages, et les
 * résultats sont additionnés (`pickFromStats`).
 */
import { availableParallelism } from "node:os";
import type { Worker } from "node:worker_threads";
import {
  BOT_LEVELS,
  checkedChoice,
  chooseBotAction,
  pickFromStats,
  type BotLevel,
  type GameAction,
  type GameState,
  type PlayerId,
  type RootStats,
} from "@magic-trims/core";
import type { BotThinker } from "@magic-trims/host";
import createBotWorker from "./bot-worker?nodeWorker";
import type { BotJob } from "./bot-worker.js";

type Reply = { id: number; action?: GameAction | null; stats?: RootStats | null; error?: string };

/** Marge laissée à un thread au-delà du temps de réflexion avant de l'abandonner (et de le remplacer). */
const GRACE_MS = 15_000;

export function createBotPool(): { think: BotThinker; close(): Promise<void> } {
  // Un cœur reste au fil principal ; au plus 4 threads (au-delà, peu de gain pour la mémoire prise).
  const size = Math.max(1, Math.min(4, availableParallelism() - 1));
  const workers: (Worker | null)[] = new Array(size).fill(null);
  let nextId = 1;

  const worker = (i: number): Worker => (workers[i] ??= createBotWorker({}));

  const run = (i: number, job: Omit<BotJob, "id">): Promise<Reply> =>
    new Promise((resolve) => {
      const w = worker(i);
      const id = nextId++;
      const done = (reply: Reply) => {
        clearTimeout(timer);
        w.off("message", onMessage);
        w.off("error", onError);
        resolve(reply);
      };
      const onMessage = (m: Reply) => m.id === id && done(m);
      const onError = (err: Error) => {
        workers[i] = null;
        done({ id, error: err.message });
      };
      const timer = setTimeout(() => {
        workers[i] = null;
        void w.terminate();
        done({ id, error: "thread du bot sans réponse" });
      }, job.timeMs + GRACE_MS);
      w.on("message", onMessage);
      w.on("error", onError);
      w.postMessage({ ...job, id });
    });

  const think: BotThinker = async (game: GameState, botId: PlayerId, level: BotLevel) => {
    const { kind, timeMs } = BOT_LEVELS[level];
    const baseline = chooseBotAction(game, botId);
    if (!baseline || kind === "simple") return baseline;
    const seed = (game.version * 7919 + 17) >>> 0;
    if (kind === "evalue") {
      const r = await run(0, { kind, game, botId, timeMs, seed });
      if (r.error) console.warn("Réflexion du bot :", r.error);
      return checkedChoice(game, botId, baseline, r.action ?? null);
    }
    const replies = await Promise.all(workers.map((_, i) => run(i, { kind, game, botId, timeMs, seed: (seed + i * 1_000_003) >>> 0 })));
    const stats = replies.flatMap((r) => (r.stats ? [r.stats] : []));
    for (const r of replies) if (r.error) console.warn("Réflexion du bot :", r.error);
    return checkedChoice(game, botId, baseline, pickFromStats(stats));
  };

  return {
    think,
    async close() {
      await Promise.all(workers.map((w) => w?.terminate()));
      workers.fill(null);
    },
  };
}
