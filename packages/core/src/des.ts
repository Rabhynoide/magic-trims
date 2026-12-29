/**
 * Lancer de dés (706) : un seul point d'entrée pour tout lancer d'un joueur, avec les remplacements et les modificateurs qui s'y appliquent.
 *
 * - 614.1a : un dé de plus pour tout le lancer, le plus faible ignoré (`extraDie` : Wyll, Barbarian Class) ; « the next time target player would roll … you choose
 *   one of those rolls to ignore » (`PlayerState.desEnPlus` : Bamboozling Beeble). 706.6 : un dé ignoré n'a jamais été lancé.
 * - 706.2a : modificateurs facultatifs d'un permanent (« After you roll a die, you may pay 1 life. If you do, increase or decrease the result by 1 » : `modifieDe`).
 * - `annoncerDes` émet ensuite un événement par dé gardé (« Whenever you roll … »).
 */
import { askReplacementChoice } from "./replacement.js";
import { editCard } from "./etat-copie.js";
import { cardName, log, plural } from "./reducer-divers.js";
import { lifeLocked, payLife } from "./reducer-permanents.js";
import { removeCounters } from "./reducer-marqueurs.js";
import { nextRandom } from "./rng.js";
import { staticsOf } from "./statics-acces.js";
import { extraDiceFor } from "./statics-restrictions.js";
import type { GameState, PlayerState } from "./types.js";

export interface Lancer {
  /** Les résultats gardés, modificateurs des permanents compris (706.2). */
  resultats: number[];
  /** Les résultats naturels gardés, dans le même ordre. */
  naturels: number[];
  /** Note pour le journal : les dés ignorés. */
  note: string;
}

/** Lance `n` dés à `faces` faces pour ce joueur. `garder` : « ignore all but the highest roll », « ignore the lower roll ». */
export function lancerDes(g: GameState, joueur: PlayerState, faces: number, n: number, sourceName: string, garder?: "max"): Lancer {
  if (n <= 0) return { resultats: [], naturels: [], note: "" };
  const extra = extraDiceFor(g, joueur.id);
  const choisis = (joueur.desEnPlus ?? []).filter((d) => d.turn === g.turn.number);
  if (joueur.desEnPlus) delete joueur.desEnPlus;
  const tires: number[] = [];
  for (let i = 0; i < n + extra + choisis.length; i++) {
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    tires.push(1 + Math.floor(r.value * faces));
  }
  const gardes = [...tires];
  for (let i = 0; i < extra; i++) gardes.splice(gardes.indexOf(Math.min(...gardes)), 1);
  for (const { par, sourceName: nom } of choisis) {
    // Le contrôleur de l'effet choisit le dé ignoré ; conseillé : le plus haut d'un adversaire, le plus bas du sien.
    const vise = par === joueur.id ? Math.min(...gardes) : Math.max(...gardes);
    const pris = new Set(gardes).size === 1 ? String(gardes[0]) : askReplacementChoice(par, `${nom} : quel résultat de ${joueur.name} ignorer ?`, [...new Set(gardes)].map((r) => ({ id: String(r), label: String(r) })), String(vise));
    gardes.splice(gardes.indexOf(Number(pris)), 1);
  }
  const ignores = extra + choisis.length;
  let note = ignores === 0 ? "" : ` (${tires.join(", ")} : ${plural(ignores, extra > 0 && choisis.length === 0 ? "plus faible ignoré" : "dé ignoré", extra > 0 && choisis.length === 0 ? "plus faibles ignorés" : "dés ignorés")})`;
  if (garder === "max" && gardes.length > 1) {
    note = ` (${tires.join(", ")} : seul le plus haut compte)`;
    gardes.splice(0, gardes.length, Math.max(...gardes));
  }
  const resultats = gardes.map((r) => modifier(g, joueur, r, sourceName));
  return { resultats, naturels: gardes, note };
}

/** 706.2a : « After you roll a die, you may … . If you do, increase or decrease the result by 1. » : proposé pour chaque dé, tant que le coût peut être payé. */
function modifier(g: GameState, joueur: PlayerState, naturel: number, sourceName: string): number {
  let resultat = naturel;
  for (const id of [...joueur.zones.battlefield]) {
    for (const s of staticsOf(g, g.cards[id]!)) {
      if (s.kind !== "modifieDe") continue;
      const carte = g.cards[id]!;
      if (carte.zone !== "battlefield" || (s.uneFois && carte.deModifie?.turn === g.turn.number && carte.deModifie.moves === (carte.moves ?? 0))) continue;
      const genre = s.marqueur;
      if (genre ? (carte.counters[genre] ?? 0) < 1 : joueur.life < (s.pv ?? 0) || lifeLocked(g, joueur.id)) continue;
      const cout = genre ? `retirer un marqueur ${genre}` : `payer ${s.pv} PV`;
      const choix = askReplacementChoice(joueur.id, `${cardName(g, carte)} : ${sourceName} donne ${resultat}. ${cout.charAt(0).toUpperCase()}${cout.slice(1)} pour changer ce résultat de 1 ?`, [{ id: "non", label: `Garder ${resultat}` }, { id: "plus", label: `Passer à ${resultat + 1}` }, { id: "moins", label: `Passer à ${resultat - 1}` }], "non");
      if (choix === "non") continue;
      if (genre) removeCounters(g, carte, genre, 1);
      else payLife(g, joueur, s.pv!);
      if (s.uneFois) editCard(g, id).deModifie = { turn: g.turn.number, moves: carte.moves ?? 0 };
      resultat += choix === "plus" ? 1 : -1;
      log(g, null, `${joueur.name} change le résultat du dé en ${resultat} (${cardName(g, g.cards[id]!)}).`);
    }
  }
  return resultat;
}
