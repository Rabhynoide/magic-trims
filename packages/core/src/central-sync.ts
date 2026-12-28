import type { AccountDeck, CentralClient } from "./central.js";
import type { ResolvedDeck } from "./deck/resolve.js";

/**
 * Synchronisation des decks importés entre les appareils d'un même compte
 * (serveur central). Règle : la version la plus récente gagne ; une suppression
 * est une version comme une autre (elle gagne si elle est plus récente que la
 * dernière modification ailleurs). La copie locale reste la référence hors ligne.
 */

export interface SyncLocalDeck {
  id: string;
  name: string;
  text: string;
  deck: ResolvedDeck;
  /** Dernière modification locale (ms). */
  updatedAt: number;
}

export interface SyncLocalDeletion {
  id: string;
  deletedAt: number;
}

export interface DeckSyncResult {
  /** Decks à écrire (ou remplacer) sur cet appareil. */
  download: AccountDeck[];
  /** Decks supprimés ailleurs, à supprimer ici. */
  remove: string[];
  /** Suppressions locales prises en compte par le serveur : on peut les oublier. */
  settledDeletions: string[];
  uploaded: number;
  /** Decks que le serveur refuse (trop gros, illisibles) : ils restent sur cet appareil, les autres sont synchronisés. */
  refused: { name: string; error: string }[];
}

type Api = Pick<CentralClient, "listMyDecks" | "getMyDeck" | "putMyDeck" | "deleteMyDeck">;

/** Refus propres à un deck : contenu illisible, compte plein, envoi trop gros. */
const DECK_REFUSE = [400, 409, 413];

const statusOf = (err: unknown): number | null => (err instanceof Error && "status" in err ? (err as { status: number }).status : null);

export async function syncAccountDecks(
  api: Api,
  local: { decks: SyncLocalDeck[]; deletions: SyncLocalDeletion[] },
): Promise<DeckSyncResult> {
  const remote = new Map((await api.listMyDecks()).map((d) => [d.id, d]));
  const localIds = new Set(local.decks.map((d) => d.id));
  const result: DeckSyncResult = { download: [], remove: [], settledDeletions: [], uploaded: 0, refused: [] };
  const toDownload = new Set<string>();

  for (const d of local.decks) {
    const r = remote.get(d.id);
    if (r && r.updatedAt === d.updatedAt && !r.deleted) continue;
    if (r && r.updatedAt > d.updatedAt) {
      if (r.deleted) result.remove.push(d.id);
      else toDownload.add(d.id);
      continue;
    }
    // Absent du serveur, ou plus ancien : on envoie la version locale.
    let put: Awaited<ReturnType<Api["putMyDeck"]>>;
    try {
      put = await api.putMyDeck({ id: d.id, name: d.name, text: d.text, deck: d.deck, updatedAt: d.updatedAt });
    } catch (err) {
      if (!DECK_REFUSE.includes(statusOf(err) ?? 0)) throw err;
      result.refused.push({ name: d.name, error: err instanceof Error ? err.message : String(err) });
      continue;
    }
    if (put.applied) result.uploaded++;
    else if (put.updatedAt > d.updatedAt) toDownload.add(d.id); // un autre appareil a publié entre-temps
  }

  for (const del of local.deletions) {
    const r = remote.get(del.id);
    if (localIds.has(del.id)) {
      result.settledDeletions.push(del.id); // recréé depuis : la suppression ne compte plus
    } else if (!r || r.deleted) {
      result.settledDeletions.push(del.id);
    } else if (r.updatedAt > del.deletedAt) {
      toDownload.add(del.id); // modifié ailleurs après la suppression : il revient
      result.settledDeletions.push(del.id);
    } else {
      await api.deleteMyDeck(del.id, del.deletedAt);
      result.settledDeletions.push(del.id);
    }
  }

  const deleted = new Set(local.deletions.map((d) => d.id));
  for (const r of remote.values()) {
    if (!r.deleted && !localIds.has(r.id) && !deleted.has(r.id)) toDownload.add(r.id);
  }

  for (const id of toDownload) {
    try {
      result.download.push(await api.getMyDeck(id));
    } catch (err) {
      // Supprimé entre-temps : on le récupérera (ou non) à la prochaine synchro.
      if (statusOf(err) !== 404) throw err;
    }
  }
  return result;
}
