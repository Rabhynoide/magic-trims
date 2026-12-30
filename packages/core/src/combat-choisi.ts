/**
 * « You choose which creatures attack / block this turn and how those creatures block » (Master Warcraft, Berserker's Frenzy, Brutal Hordechief,
 * Odric) : quel joueur fait les choix du joueur actif (508.1a) ou d'un défenseur (509.1a) à sa place. Lecture seule ; le choix des attaquants
 * se pose dans `reducer-attaque-choisie.ts`.
 */
import type { CombatState } from "./combat.js";
import { areTeammates, isActivePlayer, teamOf } from "./modes.js";
import type { GameState, PlayerId } from "./types.js";

/** Un effet « you choose which creatures … » en cours, dans l'ordre de résolution : le dernier l'emporte. */
export interface ChoixDuCombat {
  par: PlayerId;
  turn: number;
  /** « this combat » : seulement cette phase de combat (`turn.combats`). */
  combat?: number;
  /** « You choose which creatures attack ». */
  attaques?: true;
  /** « You choose which creatures block … and how » : les créatures de tous les joueurs, ou de ses adversaires. */
  blocages?: "tous" | "adversaires";
  /** « Creatures your opponents control block this turn if able » : aussi celles qui arrivent plus tard. */
  obliges?: true;
}

const adversaire = (g: GameState, a: PlayerId, b: PlayerId): boolean => a !== b && !areTeammates(g, a, b);

function enCours(g: GameState): ChoixDuCombat[] {
  return (g.choixDuCombat ?? []).filter((c) => c.turn === g.turn.number && (c.combat === undefined || c.combat === (g.turn.combats ?? 0)) && !!g.players[c.par] && !g.players[c.par]!.hasConceded);
}

/** Le joueur qui choisit les attaquants à la place du joueur actif, s'il y en a un autre. */
export function quiChoisitLesAttaques(g: GameState): PlayerId | undefined {
  const par = enCours(g).filter((c) => c.attaques).at(-1)?.par;
  return par !== undefined && !isActivePlayer(g, par) ? par : undefined;
}

/** Le joueur qui déclare les bloqueurs de ce défenseur : lui, sauf effet contraire. */
export function quiDeclareLesBlocages(g: GameState, defenseur: PlayerId): PlayerId {
  return enCours(g).filter((c) => c.blocages === "tous" || (c.blocages === "adversaires" && adversaire(g, c.par, defenseur))).at(-1)?.par ?? defenseur;
}

/** Brutal Hordechief : les créatures de ce joueur doivent-elles bloquer ce tour ? */
export function doiventBloquer(g: GameState, controleur: PlayerId): boolean {
  return !!g.choixDuCombat && enCours(g).some((c) => c.obliges && adversaire(g, c.par, controleur));
}

/** Les défenseurs (et coéquipiers en tours partagés) dont la déclaration de bloqueurs est encore attendue. */
function defenseursEnAttente(g: GameState, combat: CombatState): PlayerId[] {
  const attaques = new Set(Object.entries(combat.attackers).filter(([id]) => g.cards[id]?.zone === "battlefield").flatMap(([, d]) => (g.settings.sharedTurns ? teamOf(g, d) : [d])));
  return g.turnOrder.filter((id) => attaques.has(id) && !combat.blocksDeclared.includes(id) && !g.players[id]!.hasConceded);
}

/** Le défenseur dont ce joueur doit déclarer les bloqueurs maintenant : lui d'abord, sinon un joueur dont il choisit les blocages. */
export function blocageAFaire(g: GameState, joueur: PlayerId): PlayerId | undefined {
  if (!g.combat || g.turn.step !== "declareBlockers") return undefined;
  const siens = defenseursEnAttente(g, g.combat).filter((d) => quiDeclareLesBlocages(g, d) === joueur);
  return siens.includes(joueur) ? joueur : siens[0];
}

/** Défenseur → joueur qui déclare ses bloqueurs, quand ce n'est pas lui (pour l'interface). */
export function blocagesDelegues(g: GameState): Record<PlayerId, PlayerId> | undefined {
  if (!g.combat || g.turn.step !== "declareBlockers" || !g.choixDuCombat) return undefined;
  const out = defenseursEnAttente(g, g.combat).flatMap((d) => { const par = quiDeclareLesBlocages(g, d); return par === d ? [] : [[d, par] as const]; });
  return out.length > 0 ? Object.fromEntries(out) : undefined;
}
