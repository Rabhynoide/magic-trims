// Thread de réflexion d'un bot (voir bot-pool.ts) : reçoit une partie et rend un coup (bot évalué) ou les
// résultats d'une recherche (bot « recherche », plusieurs threads additionnés). Rien ici ne touche à la vraie partie.
import { parentPort } from "node:worker_threads";
import { chooseEvaluatedAction, JUGEMENT_MOYEN, searchRoot, type GameState, type PlayerId } from "@magic-trims/core";

export interface BotJob {
  id: number;
  kind: "evalue" | "recherche";
  game: GameState;
  botId: PlayerId;
  timeMs: number;
  seed: number;
}

parentPort!.on("message", (job: BotJob) => {
  try {
    if (job.kind === "evalue") {
      parentPort!.postMessage({ id: job.id, action: chooseEvaluatedAction(job.game, job.botId, { timeMs: job.timeMs, weights: JUGEMENT_MOYEN }) });
    } else {
      parentPort!.postMessage({ id: job.id, stats: searchRoot(job.game, job.botId, { timeMs: job.timeMs, seed: job.seed }) });
    }
  } catch (err) {
    parentPort!.postMessage({ id: job.id, error: err instanceof Error ? (err.stack ?? err.message) : String(err) });
  }
});
