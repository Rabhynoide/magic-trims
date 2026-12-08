// Thread de parties de bots (voir commun.mts) : reçoit les parties une à une, envoie la progression puis le résultat de chacune.
import { parentPort } from "node:worker_threads";
import { playBotGame } from "../../packages/core/src/index.ts";
import type { PartieDemande } from "./commun.mts";

parentPort!.on("message", (req: PartieDemande) => {
  const { result, replay } = playBotGame({
    ...req,
    onProgress: (actions, turn) => parentPort!.postMessage({ progress: { actions, turn } }),
  });
  parentPort!.postMessage({ done: { result, replay } });
});
