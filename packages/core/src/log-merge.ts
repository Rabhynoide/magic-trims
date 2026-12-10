import type { LogEntry } from "./types.js";

/**
 * Journal complet côté client : l'hôte n'envoie que les dernières entrées à
 * chaque mise à jour ; on garde les plus anciennes reçues avant, tant qu'elles
 * appartiennent à la même partie (numéros qui se suivent et texte identique
 * sur le recouvrement). Une nouvelle partie repart de son propre journal.
 */
export function mergeLog(previous: readonly LogEntry[], incoming: readonly LogEntry[]): LogEntry[] {
  if (incoming.length === 0) return [...previous];
  if (previous.length === 0) return [...incoming];
  const first = incoming[0]!.seq;
  if (previous[0]!.seq >= first) return [...incoming];
  const same = previous.find((e) => e.seq === first);
  const contiguous = same ? same.message === incoming[0]!.message : previous.at(-1)!.seq === first - 1;
  if (!contiguous) return [...incoming];
  return [...previous.filter((e) => e.seq < first), ...incoming];
}
