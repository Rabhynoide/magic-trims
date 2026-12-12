/**
 * Bot « évalué » (étape 2 de docs/etudes/bots.md) : un premier usage de la note et de la liste des coups.
 *
 * À chaque décision qui offre plusieurs coups, il joue chacun sur une copie déterminisée de la partie (il ne voit
 * pas les cartes cachées, voir `determinize`), laisse la suite immédiate se dérouler avec la politique du bot
 * simple pour tous les joueurs (le sort ou la capacité se résout, les choix de résolution se font, le combat
 * commencé va à son terme), puis note la position obtenue (`evaluatePosition`) et garde le meilleur coup.
 * C'est une recherche à un coup ; l'étape 3 la remplacera par une recherche plus profonde (MCTS).
 *
 * Avancer le tour (`nextStep`, `passTurn`) se note sans suite : la décision d'attaquer se prend plus tard, à
 * l'étape des attaquants. En cas d'égalité, le coup du bot simple est gardé.
 */
import type { GameAction } from "../actions.js";
import { chooseBotAction } from "../bot.js";
import { applyAction, tryAction } from "../reducer.js";
import { freezeState } from "../etat-copie.js";
import type { GameState, PlayerId } from "../types.js";
import { legalActions } from "./coups.js";
import { determinize } from "./determinisation.js";
import { DEFAULT_WEIGHTS, evaluatePosition, type EvalWeights } from "./evaluation.js";

interface EvalBotOptions {
  weights?: EvalWeights;
  /** Nombre maximal de coups examinés par décision (défaut : 24). */
  maxCandidates?: number;
  /** Actions au plus dans la suite d'un coup (défaut : 60). */
  settleActions?: number;
  /** Temps maximal de réflexion par décision, en millisecondes (défaut : 2 000). */
  timeMs?: number;
  /** Graine de la déterminisation (défaut : version de la partie). */
  seed?: number;
}

export const COMBAT_STEPS = new Set(["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"]);

/** Une décision est-elle en attente (pile, choix d'un joueur) ? */
export function busy(g: GameState): boolean {
  return (
    g.stack.length > 0 ||
    !!g.pendingCast ||
    !!g.replacementChoice ||
    !!g.pendingMana ||
    !!g.nameTypeChoice ||
    !!g.commanderChoices?.length ||
    !!g.legendChoices?.length ||
    !!g.triggerOrder?.length
  );
}

/**
 * Laisse jouer le bot simple jusqu'à ce que la pile soit vide et le combat en cours fini (ou `max` actions). `throughCombat` :
 * depuis la première phase principale, jusqu'à la fin du combat qui suit (le reste de la phase principale compris).
 */
export function settle(g: GameState, max: number, inCombat: boolean, throughCombat = false): GameState {
  const ids = g.turnOrder;
  for (let n = 0; n < max; n++) {
    const combat = (inCombat || throughCombat) && COMBAT_STEPS.has(g.turn.step);
    const beforeCombat = throughCombat && g.turn.step === "main1";
    if (!busy(g) && !combat && !beforeCombat) return g;
    let moved = false;
    for (const id of ids) {
      const action = chooseBotAction(g, id);
      if (!action) continue;
      const r = applyAction(g, { actorId: id, action });
      if (!r.ok) continue;
      g = r.state;
      moved = true;
      break;
    }
    if (!moved) return g;
  }
  return g;
}

/** Les coups examinés à une décision : le coup du bot simple d'abord, puis les autres coups légaux (sur la partie déterminisée). */
export function rootCandidates(g: GameState, world: GameState, botId: PlayerId, baseline: GameAction, max: number): GameAction[] {
  const { actions } = legalActions(world, botId, { limit: max });
  if (actions.length <= 1) return [baseline];
  const key = (a: GameAction) => JSON.stringify(a);
  // Avancer le tour n'est examiné que sous la forme choisie par le bot simple : `passTurn` noté sans suite paraîtrait
  // aussi bon que `nextStep` (ou meilleur, le combat se terminant) alors qu'il saute la seconde phase principale.
  // Pile vide pendant son tour hors des phases principales (entretien, pioche, combat) : la note ne voit pas le mana
  // dépensé trop tôt (il manquera en phase principale), donc seuls les coups du combat lui-même y sont examinés.
  const offMain = g.stack.length === 0 && g.turn.activePlayerId === botId && g.turn.step !== "main1" && g.turn.step !== "main2";
  const spendsMana = (a: GameAction) => a.type === "castSpell" || a.type === "activateAbility";
  return [baseline, ...actions.filter((a) => key(a) !== key(baseline) && !isAdvance(a) && !(offMain && spendsMana(a)))].slice(0, max);
}

/** Avancer le tour (la décision d'attaquer se prend plus tard). */
const isAdvance = (a: GameAction): boolean => a.type === "nextStep" || a.type === "passTurn";

/** La note d'un coup à un coup d'horizon : le coup, sa suite immédiate jouée par le bot simple, puis la note ; `null` si refusé. */
export function onePlyValue(world: GameState, botId: PlayerId, action: GameAction, settleActions: number, weights: EvalWeights): number | null {
  const r = applyAction(world, { actorId: botId, action });
  if (!r.ok) return null;
  // Première phase principale de son tour : chaque coup (avancer compris) se note après le combat qui suit, joué par le bot
  // simple. Un Véhicule animé ou une créature équipée ne vaut que par l'attaque qu'il permet : la note voit les blessures
  // infligées et le mana qui manque ensuite, pas une créature qui disparaît au nettoyage (`endOfTurnView`).
  const throughCombat = world.turn.step === "main1" && world.turn.activePlayerId === botId && world.stack.length === 0;
  if (throughCombat) return evaluatePosition(settle(r.state, settleActions * 3, false, true), botId, weights);
  const after = isAdvance(action) ? r.state : settle(r.state, settleActions, COMBAT_STEPS.has(r.state.turn.step));
  return evaluatePosition(after, botId, weights);
}

/** Le coup du bot évalué, ou `null` s'il n'a rien à faire. */
export function chooseEvaluatedAction(g: GameState, botId: PlayerId, options: EvalBotOptions = {}): GameAction | null {
  const baseline = chooseBotAction(g, botId);
  if (!baseline) return null;
  const weights = options.weights ?? DEFAULT_WEIGHTS;
  const world = determinize(g, botId, options.seed ?? g.version * 7919 + 17);
  freezeState(world);
  const candidates = rootCandidates(g, world, botId, baseline, options.maxCandidates ?? 24);
  if (candidates.length <= 1) return baseline;
  const deadline = Date.now() + (options.timeMs ?? 2000);
  const settleActions = options.settleActions ?? 60;
  let best = baseline;
  let bestValue = -Infinity;
  for (const action of candidates) {
    if (Date.now() > deadline && bestValue > -Infinity) break;
    const value = onePlyValue(world, botId, action, settleActions, weights);
    if (value === null) continue;
    // Le coup du bot simple, examiné en premier, n'est remplacé que par un coup strictement meilleur.
    if (value > bestValue + 1e-9) {
      bestValue = value;
      best = action;
    }
  }
  // Un coup trouvé sur la partie déterminisée qui ne vaut pas sur la vraie (cartes cachées tirées autrement) : le coup du bot simple.
  return best === baseline || tryAction(g, { actorId: botId, action: best }).ok ? best : baseline;
}
