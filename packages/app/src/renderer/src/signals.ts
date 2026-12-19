import { useSyncExternalStore } from "react";
import { SIGNAL_DURATION_MS, type SignalTarget } from "@magic-trims/core";

/** Signalement en cours : qui montre quoi, jusqu'à quand. */
export interface ActiveSignal {
  key: number;
  fromName: string;
  target: SignalTarget;
}

let next = 0;
let active: ActiveSignal[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Signalements (clic molette) reçus : chacun reste affiché `SIGNAL_DURATION_MS`, puis disparaît seul. */
export const signals = {
  add(fromName: string, target: SignalTarget, durationMs = SIGNAL_DURATION_MS) {
    const s: ActiveSignal = { key: next++, fromName, target };
    active = [...active, s];
    emit();
    setTimeout(() => {
      active = active.filter((a) => a !== s);
      emit();
    }, durationMs);
  },
  clear() {
    active = [];
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => active,
};

/** Qui montre cette carte ou ce joueur en ce moment (noms), ou `[]`. */
export function useSignaledBy(kind: SignalTarget["kind"], id: string | undefined): string[] {
  const all = useSyncExternalStore(signals.subscribe, signals.get);
  if (!id) return [];
  return all.filter((s) => s.target.kind === kind && s.target.id === id).map((s) => s.fromName);
}
