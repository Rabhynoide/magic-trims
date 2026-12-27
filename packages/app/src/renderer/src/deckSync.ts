import { useCallback, useEffect, useRef, useState } from "react";
import { DECKS_CHANGED, deckTime, storage, type CentralSettings, type SavedDeck } from "./storage";
import { session } from "./session";

/**
 * Synchronisation des decks importés entre les PC du même compte Discord.
 * La copie locale reste la référence : hors ligne ou serveur injoignable, rien
 * ne change, et la synchro repart à la prochaine occasion (ouverture, retour
 * sur la fenêtre, modification d'un deck). Les appels réseau passent par le
 * processus principal.
 */

export type DeckSyncStatus = "off" | "syncing" | "ok" | "error";

const DEBOUNCE_MS = 3000;
const PERIOD_MS = 5 * 60_000;

/** Lance une synchronisation ; renvoie le nombre de decks reçus ou supprimés ici, ou une erreur. */
async function syncDecksNow(settings: CentralSettings): Promise<{ changed: number; uploaded: number; refused?: { name: string; error: string }[] } | { error: string; expired: boolean }> {
  const api = window.magic?.central;
  if (!api) return { error: "le serveur central n'est accessible que dans l'appli Windows.", expired: false };
  const before = storage.getDecks();
  const snapshot = new Map(before.map((d) => [d.id, deckTime(d)]));
  const r = await api.syncMyDecks(settings, {
    decks: before.map((d) => ({ id: d.id, name: d.name, text: d.text, deck: d.deck, updatedAt: deckTime(d) })),
    deletions: storage.getDeckDeletions(),
  });
  if (!r.ok) return { error: r.error, expired: r.status === 401 };

  // Les decks ont pu être modifiés pendant l'échange : ce qui a bougé depuis reste à la prochaine synchro.
  const current = storage.getDecks();
  const untouched = (id: string) => {
    const now = current.find((d) => d.id === id);
    return now ? snapshot.get(id) === deckTime(now) : !snapshot.has(id);
  };
  const byId = new Map(current.map((d) => [d.id, d]));
  let changed = 0;
  for (const d of r.value.download) {
    if (!untouched(d.id)) continue;
    const old = byId.get(d.id);
    byId.set(d.id, {
      id: d.id,
      name: d.name,
      text: d.text,
      deck: d.deck,
      importedAt: old?.importedAt ?? d.updatedAt,
      updatedAt: d.updatedAt,
      ...(old?.preconId ? { preconId: old.preconId } : {}),
    });
    changed++;
  }
  for (const id of r.value.remove) {
    if (untouched(id) && byId.delete(id)) changed++;
  }
  if (changed > 0 || r.value.settledDeletions.length > 0) {
    storage.applySyncedDecks([...byId.values()] as SavedDeck[], r.value.settledDeletions);
  }
  return { changed, uploaded: r.value.uploaded, refused: r.value.refused };
}

/** À appeler une fois (accueil) : garde les decks importés à jour entre les PC du compte connecté. */
export function useDeckSync(settings: CentralSettings | null): { status: DeckSyncStatus; error?: string; syncNow(): void } {
  const [status, setStatus] = useState<DeckSyncStatus>(settings ? "syncing" : "off");
  const [error, setError] = useState<string>();
  const running = useRef(false);
  const again = useRef(false);

  const syncNow = useCallback(() => {
    if (!settings) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setStatus("syncing");
    void syncDecksNow(settings)
      .then((r) => {
        if ("error" in r) {
          setError(r.error);
          setStatus("error");
          return;
        }
        const refus = r.refused?.[0];
        setError(refus && `Le serveur refuse « ${refus.name} »${r.refused!.length > 1 ? ` et ${r.refused!.length - 1} autre(s)` : ""} : ${refus.error}`);
        setStatus(refus ? "error" : "ok");
        if (r.changed > 0) session.toast(`${r.changed} deck${r.changed > 1 ? "s" : ""} mis à jour depuis tes autres PC.`, "info");
      })
      .finally(() => {
        running.current = false;
        if (again.current) {
          again.current = false;
          syncNow();
        }
      });
  }, [settings]);

  useEffect(() => {
    if (!settings) {
      setStatus("off");
      return;
    }
    syncNow();
    let timer: number | undefined;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(syncNow, DEBOUNCE_MS);
    };
    window.addEventListener(DECKS_CHANGED, onChange);
    window.addEventListener("focus", syncNow);
    const period = window.setInterval(syncNow, PERIOD_MS);
    return () => {
      window.removeEventListener(DECKS_CHANGED, onChange);
      window.removeEventListener("focus", syncNow);
      window.clearInterval(period);
      window.clearTimeout(timer);
    };
  }, [settings, syncNow]);

  return { status, ...(error !== undefined ? { error } : {}), syncNow };
}
