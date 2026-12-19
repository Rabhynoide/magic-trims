import { useSyncExternalStore } from "react";
import { GameReplay, replaySource, type GameLogFile } from "@magic-trims/core";

/** Partie en cours de visionnage (écran « Revoir une partie »). */
export interface ReplayOpen {
  replay: GameReplay;
  /** Numéro d'ouverture (une nouvelle ouverture repart du début). */
  id: number;
  /** Titre affiché (date et joueurs). */
  title: string;
}

/** Ouvre et ferme l'écran de replay ; rien n'est envoyé à aucun serveur. */
class ReplayStore {
  state: ReplayOpen | null = null;
  private listeners = new Set<() => void>();
  private seq = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(state: ReplayOpen | null) {
    this.state = state;
    for (const l of this.listeners) l();
  }

  /** Ouvre la partie d'un journal ; renvoie le message d'erreur si elle ne peut pas être revue. */
  open(log: GameLogFile, title: string): string | null {
    const source = replaySource(log);
    if ("error" in source) return source.error;
    this.set({ replay: new GameReplay(source), id: ++this.seq, title });
    return null;
  }

  close() {
    this.set(null);
  }
}

export const replayStore = new ReplayStore();

export function useReplay(): ReplayOpen | null {
  return useSyncExternalStore(replayStore.subscribe, () => replayStore.state);
}

/** « Partie du 18/12/2026 22:40 · Alice, Bruno ». */
export function replayTitle(summary: { endedAt: number; players: { name: string }[] } | undefined): string {
  if (!summary) return "Partie";
  const date = new Date(summary.endedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  return `Partie du ${date} · ${summary.players.map((p) => p.name).join(", ")}`;
}
