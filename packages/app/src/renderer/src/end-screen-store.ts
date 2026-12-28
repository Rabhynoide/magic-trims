import { useSyncExternalStore } from "react";

/** Partie dont le bilan de fin est rangé (« Voir la table ») : la barre propose alors « Voir le bilan ». */
let fermee: string | null = null;
const listeners = new Set<() => void>();

function poser(id: string | null) {
  if (fermee === id) return;
  fermee = id;
  for (const l of listeners) l();
}

export const bilanDeFin = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  fermer: (gameId: string) => poser(gameId),
  rouvrir: () => poser(null),
};

export function useBilanFerme(gameId: string): boolean {
  return useSyncExternalStore(bilanDeFin.subscribe, () => fermee === gameId);
}
