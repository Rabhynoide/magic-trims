/**
 * Minuteur fiable pour le workflow « Forum Discord vers issues » : le cron de GitHub Actions est « au mieux »
 * et saute presque tous ses passages sur un dépôt peu actif. Le serveur (toujours allumé) lance donc lui-même
 * le workflow par l'API (`workflow_dispatch`). Jeton GitHub à permission « Actions : écriture » sur le dépôt, rien d'autre.
 */
import type { Journal } from "./journal.js";

export interface RelaisGithubOptions {
  jeton: string;
  /** `proprietaire/depot`. */
  depot: string;
  /** Fichier du workflow. */
  workflow: string;
  ref: string;
  intervalleMs: number;
  log: Journal;
  fetch?: typeof fetch;
}

export class RelaisGithub {
  private timer: NodeJS.Timeout | null = null;
  constructor(private readonly o: RelaisGithubOptions) {}

  /** Lance le workflow une fois ; ne lève jamais (échec journalisé). */
  async declencher(): Promise<boolean> {
    const { jeton, depot, workflow, ref, log } = this.o;
    try {
      const res = await (this.o.fetch ?? fetch)(`https://api.github.com/repos/${depot}/actions/workflows/${workflow}/dispatches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${jeton}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "MagicTrimsServeur",
          "content-type": "application/json",
        },
        body: JSON.stringify({ ref }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 204) return true;
      log("erreur", "Relais Discord : GitHub a refusé le lancement", { statut: res.status });
    } catch (err) {
      log("erreur", "Relais Discord : lancement impossible", { erreur: (err as Error).message });
    }
    return false;
  }

  demarrer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.declencher(), this.o.intervalleMs);
    this.timer.unref();
    void this.declencher();
  }

  arreter(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
