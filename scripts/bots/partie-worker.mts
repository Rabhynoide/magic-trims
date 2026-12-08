// Thread de parties de bots (voir parties.mts) : reçoit les parties une à une, envoie la progression puis le résultat de chacune.
import { parentPort } from "node:worker_threads";
import { playBotGame, type BotKind, type SimDeck } from "../../packages/core/src/index.ts";

parentPort!.on("message", ({ decks, seed, maxActions, maxTurns, bots, botTimeMs }: { decks: SimDeck[]; seed: number; maxActions: number; maxTurns: number; bots?: BotKind[]; botTimeMs?: number }) => {
  const { result, replay } = playBotGame({
    decks, seed, maxActions, maxTurns, bots, botTimeMs,
    onProgress: (actions, turn) => parentPort!.postMessage({ progress: { actions, turn } }),
  });
  parentPort!.postMessage({ done: { result, replay } });
});
