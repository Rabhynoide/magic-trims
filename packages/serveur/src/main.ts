/**
 * Point d'entrée de l'image Docker (et `npm run serveur -w @magic-trims/serveur` pour l'essai local) :
 * lit la configuration dans les variables d'environnement, démarre le serveur et l'arrête proprement
 * sur SIGTERM (`docker stop`, mise à jour de la pile) ou SIGINT (Ctrl+C).
 */
import { createCardVerifier, ScryfallClient } from "@magic-trims/core";
import { ConfigError, configFromEnv } from "./config.js";
import { journalConsole } from "./journal.js";
import { preconsLivres } from "./precons.js";
import { donneesProgression } from "./progression.js";
import { scryfallDeFond } from "./traductions.js";
import { startServeur, type Serveur } from "./serveur.js";

const log = journalConsole();

let serveur: Serveur | null = null;
try {
  const config = configFromEnv();
  serveur = await startServeur({
    ...config,
    log,
    progression: donneesProgression(),
    // Le texte des cartes de chaque deck envoyé à une table est comparé à Scryfall (`/cards/collection`).
    cardVerifier: createCardVerifier(new ScryfallClient({ userAgent: `MagicTrimsServeur/${config.version}` })),
    ...(config.traductionsDeFond ? { traductions: { source: scryfallDeFond(config.version), precons: preconsLivres() } } : {}),
  });
} catch (err) {
  log("erreur", err instanceof ConfigError ? err.message : `Démarrage impossible : ${(err as Error).message}`);
  process.exit(1);
}

let stopping = false;
async function stop(signal: string, code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  log("info", "Arrêt demandé", { signal });
  // Docker attend 10 s par défaut avant de tuer le processus : on reste en dessous.
  const force = setTimeout(() => {
    log("erreur", "Arrêt trop long, sortie forcée");
    process.exit(code || 1);
  }, 8_000);
  force.unref();
  await serveur?.close().catch((err: unknown) => log("erreur", "Erreur à l'arrêt", { erreur: (err as Error).message }));
  process.exit(code);
}

process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
// Une erreur imprévue : on sauvegarde les tables et on sort ; Docker relance le conteneur (`restart: unless-stopped`),
// qui reprend les tables depuis le volume.
process.on("uncaughtException", (err) => {
  log("erreur", "Erreur imprévue", { erreur: err.stack ?? err.message });
  void stop("uncaughtException", 1);
});
process.on("unhandledRejection", (err) => {
  log("erreur", "Promesse rejetée sans traitement", { erreur: (err as Error)?.stack ?? String(err) });
});
