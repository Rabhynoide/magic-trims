// Thread d'une partie de bots (voir parties.mts) : joue la partie et envoie la progression puis le résultat.
import { parentPort, workerData } from "node:worker_threads";
import { playBotGame, type SimDeck } from "../../packages/core/src/index.ts";

const { decks, seed, maxActions, maxTurns } = workerData as { decks: SimDeck[]; seed: number; maxActions: number; maxTurns: number };
const { result, replay } = playBotGame({
  decks, seed, maxActions, maxTurns,
  onProgress: (actions, turn) => parentPort!.postMessage({ progress: { actions, turn } }),
});
parentPort!.postMessage({ done: { result, replay } });
