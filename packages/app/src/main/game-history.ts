import { readFile, writeFile } from "node:fs/promises";
import { net } from "electron";
import { CentralClient, CentralError, type CentralConnection, type ReportGameInput } from "@magic-trims/core";

/**
 * Parties terminées que le serveur central n'a pas pu recevoir (hors ligne,
 * jeton expiré…). Elles attendent dans un fichier et repartent à la prochaine
 * ouverture de l'historique : une partie n'est jamais perdue pour ça.
 */

interface Pending {
  url: string;
  input: ReportGameInput;
}

/** Au-delà, les plus anciennes sont abandonnées pour ne pas remplir le disque. */
const MAX_PENDING = 20;

/** Erreurs qui ne se corrigeront pas en réessayant : le serveur a refusé l'envoi lui-même. */
const isFinal = (err: unknown) =>
  err instanceof CentralError && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 429;

export class PendingGames {
  constructor(private readonly path: string) {}

  private async read(): Promise<Pending[]> {
    try {
      const list: unknown = JSON.parse(await readFile(this.path, "utf8"));
      return Array.isArray(list) ? (list as Pending[]) : [];
    } catch {
      return [];
    }
  }

  private write(list: Pending[]): Promise<void> {
    return writeFile(this.path, JSON.stringify(list.slice(-MAX_PENDING)));
  }

  /** Envoie la partie ; si le serveur ne répond pas, la garde pour plus tard. Vrai si elle est enregistrée. */
  async report(conn: CentralConnection, input: ReportGameInput): Promise<boolean> {
    try {
      await new CentralClient({ url: conn.url, token: conn.token, fetch: (u, i) => net.fetch(u, i) }).reportGame(input);
      return true;
    } catch (err) {
      if (isFinal(err)) {
        console.warn("Partie refusée par le serveur central :", err instanceof Error ? err.message : err);
        return false;
      }
      await this.write([...(await this.read()), { url: conn.url, input }]);
      return false;
    }
  }

  /** Renvoie les parties en attente pour ce serveur. */
  async flush(conn: CentralConnection): Promise<void> {
    const list = await this.read();
    const mine = list.filter((p) => p.url === conn.url);
    if (mine.length === 0) return;
    const client = new CentralClient({ url: conn.url, token: conn.token, fetch: (u, i) => net.fetch(u, i) });
    const kept = list.filter((p) => p.url !== conn.url);
    for (const [i, p] of mine.entries()) {
      try {
        await client.reportGame(p.input);
      } catch (err) {
        if (!isFinal(err)) {
          // Serveur injoignable ou jeton expiré : on garde celle-ci et les suivantes.
          kept.push(...mine.slice(i));
          break;
        }
      }
    }
    await this.write(kept);
  }
}
