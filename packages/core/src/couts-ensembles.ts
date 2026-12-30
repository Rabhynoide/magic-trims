/**
 * Coûts dont les objets se choisissent ensemble (118.3, 602.2b) : « Sacrifice a white creature, a blue creature, and a black creature » (un objet différent pour
 * chaque demande), « three artifact tokens with different names », « Discard two nonland cards with the same name » (201.2).
 *
 * Lecture : `lireCoutEnsemble` (`activated.ts`) ; contrôle à l'activation : `ensembleConvient` (`reducer-activation.ts`), aussi utilisé par le bot et l'interface.
 */
import { parsePermanentFilter, permanentLabel } from "./effects-filters.js";
import { matchesPermanent } from "./effects-match.js";
import type { PermanentFilter } from "./effects-types.js";
import { nomsDeCarte } from "./statics-noms.js";
import { stateOf } from "./statics.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

export interface EnsembleDeCout {
  /** Un objet différent pour chacun de ces filtres. */
  chacun?: PermanentFilter[];
  noms?: "tous-differents" | "le-meme" | /** Key to the Side-Door : le nom d'un permanent de ce filtre que tu contrôles. */ { de: PermanentFilter };
}

const noms = (g: GameState, c: CardInstance): string[] => {
  if (c.faceDown) return [];
  const actuel = c.zone === "battlefield" ? stateOf(g, c).name : undefined;
  return actuel ? [actuel] : nomsDeCarte(g, c);
};

/** Ces objets, choisis ensemble, paient-ils ce coût ? */
export function ensembleConvient(g: GameState, ensemble: EnsembleDeCout, objets: CardInstance[], joueur: PlayerId): boolean {
  const { chacun, noms: regle } = ensemble;
  if (chacun) {
    const placer = (i: number, pris: Set<string>): boolean =>
      i === chacun.length || objets.some((o) => !pris.has(o.instanceId) && matchesPermanent(g, o, chacun[i]!, joueur) && placer(i + 1, new Set(pris).add(o.instanceId)));
    if (!placer(0, new Set())) return false;
  }
  if (regle === undefined) return true;
  const listes = objets.map((o) => noms(g, o));
  if (regle === "tous-differents") return listes.every((l, i) => l.length > 0 && listes.slice(i + 1).every((k) => !k.some((n) => l.includes(n))));
  if (regle === "le-meme") return (listes[0] ?? []).some((n) => listes.every((l) => l.includes(n)));
  const voulus = g.players[joueur]!.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, regle.de, joueur)).flatMap((id) => noms(g, g.cards[id]!));
  return listes.every((l) => l.some((n) => voulus.includes(n)));
}

export function libelleEnsemble(ensemble: EnsembleDeCout): string {
  if (ensemble.chacun) return ensemble.chacun.map((f) => permanentLabel(f).replace(/ que tu contrôles$/, "")).join(", ");
  if (ensemble.noms === "tous-differents") return "de noms différents";
  return ensemble.noms === "le-meme" ? "du même nom" : "du nom d'un de tes permanents";
}

/** « a white creature, a blue creature, and a black creature » : les filtres, avec la source si elle en fait partie ; `null` si ce n'est pas une telle liste. */
export function lireListeASacrifier(texte: string): { chacun: PermanentFilter[]; soi: boolean } | null {
  const parts = texte.split(/, and |, /i).map((p) => p.trim());
  if (parts.length < 2) return null;
  const soi = parts.at(-1) === "~";
  const filtres = (soi ? parts.slice(0, -1) : parts).map((p) => (/^an? /i.test(p) ? parsePermanentFilter(p.replace(/^an? /i, "")) : null));
  if (filtres.some((f) => !f)) return null;
  return { chacun: filtres.map((f) => ({ ...f!, controller: "you" as const })), soi };
}
