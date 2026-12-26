// Thread de parties de bots (voir commun.mts) : reçoit les parties une à une, envoie la progression puis le résultat de chacune.
import { parentPort } from "node:worker_threads";
import { playBotGame } from "../../packages/core/src/index.ts";
import { cardSharing } from "../../packages/core/src/etat-copie.ts";
import type { PartieDemande } from "./commun.mts";
import { botAncien, botNouveau } from "./duel-bots.mts";

// MAGIC_PARTAGE=verif : copie à l'écriture des cartes en mode vérification (une écriture oubliée ou une lecture périmée
// fait planter la partie au lieu d'être rattrapée) ; MAGIC_PARTAGE=0 : copie complète des cartes à chaque action (#469).
if (process.env.MAGIC_PARTAGE === "verif") Object.assign(cardSharing, { enabled: true, strict: true });
if (process.env.MAGIC_PARTAGE === "0") cardSharing.enabled = false;

parentPort!.on("message", async (req: PartieDemande) => {
  let choosers;
  if (req.duel) {
    const ancien = await botAncien(req.duel.ancien, req.duel), nouveau = botNouveau(req.duel);
    choosers = req.duel.nouveau.map((n) => (n ? nouveau : ancien));
  }
  // Progression envoyée au plus une fois par seconde, mais dès la première action après un silence : le délai de gel
  // (`--delai`) compte le temps d'une action, pas celui de 25 (#670 : 800 Trésors rendent chaque action lente sans figer).
  let sent = 0;
  const { result, replay } = playBotGame({
    ...req,
    choosers,
    onProgress: (actions, turn) => {
      const now = Date.now();
      if (now - sent < 1000) return;
      sent = now;
      parentPort!.postMessage({ progress: { actions, turn } });
    },
  });
  parentPort!.postMessage({ done: { result, replay } });
});
