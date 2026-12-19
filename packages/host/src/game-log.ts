import { gunzipSync, gzipSync } from "node:zlib";
import type { GameLogFile } from "@magic-trims/core";

/** Au-delà, le journal est allégé (le serveur central refuse plus de 6 Mo en base64). */
const MAX_PACKED_BYTES = 4_000_000;

/** Journal JSON → gzip → base64, avec la même limite de taille que le serveur central. */
export function packGameLog(log: GameLogFile): string {
  const pack = (l: GameLogFile) => gzipSync(JSON.stringify(l), { level: 9 });
  let packed = pack(log);
  if (packed.length > MAX_PACKED_BYTES && log.finalState !== undefined) {
    const { finalState: _state, cardNames: _names, oracle: _oracle, ...rest } = log;
    log = { ...rest, truncated: [...(log.truncated ?? []), "état final et texte Oracle"] };
    packed = pack(log);
  }
  if (packed.length > MAX_PACKED_BYTES) {
    // Dernier recours : on garde la fin des actions, les plus proches du bug.
    let keep = log.actions.length;
    while (packed.length > MAX_PACKED_BYTES && keep > 100) {
      keep = Math.floor(keep / 2);
      // Sans toutes ses actions, la partie ne peut plus être revue : l'état de départ ne sert plus à rien.
      const { start: _start, ...rest } = log;
      packed = pack({
        ...rest,
        actions: log.actions.slice(-keep),
        truncated: [...(log.truncated ?? []), `actions (seules les ${keep} dernières sont gardées)`],
      });
    }
  }
  return packed.toString("base64");
}

/** Le contraire de `packGameLog`. */
export function unpackGameLog(packed: string): GameLogFile {
  return JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString("utf8")) as GameLogFile;
}
