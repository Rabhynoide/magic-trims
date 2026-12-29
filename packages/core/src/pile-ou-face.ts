/**
 * Pile ou face (705) : un seul point d'entrée pour tout tirage d'un joueur, avec les remplacements qui s'y appliquent.
 *
 * - Krark's Thumb (614.1a) : « If you would flip a coin, instead flip two coins and ignore one. » Chaque effet double les pièces
 *   (deux Pouces : quatre pièces, trois ignorées) ; le joueur choisit, après les avoir vues, la pièce qu'il garde (choix posé
 *   avec `askReplacementChoice` quand les pièces ne donnent pas toutes le même résultat).
 * - Événement `coinFlip` (« Whenever you win a coin flip ») émis pour un tirage gagné ou perdu (705.2) ; un tirage qui ne regarde
 *   que pile ou face (Rakdos, the Showstopper) n'a ni gagnant ni perdant et n'émet rien.
 */
import { askReplacementChoice } from "./replacement.js";
import { emit } from "./reducer-instances.js";
import { log } from "./reducer-divers.js";
import { nextRandom } from "./rng.js";
import { staticsOf } from "./statics-acces.js";
import type { GameState, PlayerId } from "./types.js";

/** Nombre d'effets « flip two coins and ignore one » qui s'appliquent aux tirages de ce joueur (ses permanents). */
export function extraCoinsFor(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "extraCoin") n++;
  return n;
}

export interface FlipOptions {
  /** 705.2 : le tirage ne regarde que pile ou face, personne ne gagne ni ne perd (`true` = face « pile »). */
  headsTails?: boolean;
  /** Le résultat que le joueur préfère, proposé par défaut (bots, chrono) quand il peut choisir sa pièce. */
  prefer?: boolean;
  /** Libellé du tirage pour le journal et la question (« pour Mirror March »). */
  label?: string;
  /** Ne pas écrire le résultat au journal (l'appelant l'écrit lui-même). */
  silent?: boolean;
  /** Une autre pièce du même lancer (« flip five coins ») : un seul événement « tu lances une ou plusieurs pièces ». */
  suite?: boolean;
}

/** Edgar, King of Figaro (705.3) : ce lancer est-il le premier du tour, donc gagné d'avance ? Note aussi que le joueur a lancé une pièce ce tour. */
function gagneDAvance(g: GameState, playerId: PlayerId, suite: boolean): boolean {
  const player = g.players[playerId];
  if (!player) return false;
  if (!suite) {
    const premier = player.piecesDuTour?.turn !== g.turn.number;
    const gagnees = premier && player.zones.battlefield.some((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "piecesGagnees"));
    player.piecesDuTour = { turn: g.turn.number, gagnees };
    emit(g, { type: "action", action: "hasard", playerId });
  }
  return !!player.piecesDuTour?.gagnees;
}

/** Un tirage de `playerId` : `true` = gagné (ou « pile » pour un tirage `headsTails`). */
export function flipCoin(g: GameState, playerId: PlayerId, opts: FlipOptions = {}): boolean {
  const player = g.players[playerId];
  const gagnee = gagneDAvance(g, playerId, !!opts.suite);
  const coins = 2 ** extraCoinsFor(g, playerId);
  const results: boolean[] = [];
  for (let i = 0; i < coins; i++) {
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    results.push(gagnee || r.value < 0.5);
  }
  const win = opts.headsTails ? "pile" : "gagné";
  const lose = opts.headsTails ? "face" : "perdu";
  let result = results[0]!;
  if (results.some((r) => r !== result)) {
    // Les pièces diffèrent : le joueur garde celle qu'il veut (les autres sont ignorées).
    const prefer = opts.prefer ?? true;
    const answer = askReplacementChoice(
      playerId,
      `Krark's Thumb : ${coins} pièces lancées${opts.label ? ` ${opts.label}` : ""} (${results.filter((r) => r).length} ${win}, ${results.filter((r) => !r).length} ${lose}). Laquelle garder ?`,
      [
        { id: "win", label: opts.headsTails ? "Garder pile" : "Garder une pièce gagnée" },
        { id: "lose", label: opts.headsTails ? "Garder face" : "Garder une pièce perdue" },
      ],
      prefer ? "win" : "lose",
    );
    result = answer === "win";
  }
  if (!opts.silent && player) {
    const coinsNote = `${coins > 1 ? ` (${coins} pièces, une gardée)` : ""}${gagnee ? " (premier lancer du tour, gagné d'avance)" : ""}`;
    log(g, null, opts.headsTails ? `${player.name} tire à pile ou face${opts.label ? ` ${opts.label}` : ""}${coinsNote} : ${result ? "pile" : "face"}.` : `${player.name} tire à pile ou face${opts.label ? ` ${opts.label}` : ""}${coinsNote} et ${result ? "gagne" : "perd"}.`);
  }
  if (!opts.headsTails) emit(g, { type: "coinFlip", playerId, won: result });
  return result;
}
