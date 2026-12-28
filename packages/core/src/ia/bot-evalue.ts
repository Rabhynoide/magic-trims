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
  // Main de départ (103.5) : la règle du bot simple. Sur un horizon de quelques tours, garder vaut presque toujours mieux que
  // repartir, même sans terrain (#1087).
  if (g.players[botId]?.handKept === false && !g.players[botId]!.mulliganBottom) return [baseline];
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

/**
 * Activations d'une même capacité par le bot dans un tour, au plus. Une capacité devenue gratuite (Mobilized District) ou qui se
 * rembourse (Aethergeode Miner et ses jetons d'énergie) reste sinon « le meilleur coup » sans fin, et la partie n'avance plus.
 */
export const MAX_ACTIVATIONS_PAR_TOUR = 10;
/** Ce que ce thread a déjà fait jouer pendant le tour en cours, par partie et par bot (une mémoire par thread : la borne est large). */
const activations = new Map<string, { turn: number; version: number; count: Map<string, number> }>();

function activationsDuTour(g: GameState, botId: PlayerId): Map<string, number> {
  const key = `${g.id}|${botId}`;
  let seen = activations.get(key);
  // Autre tour, ou partie recommencée (la version ne fait que monter dans une partie).
  if (!seen || seen.turn !== g.turn.number || seen.version > g.version) {
    if (activations.size > 200) activations.clear();
    activations.set(key, (seen = { turn: g.turn.number, version: g.version, count: new Map() }));
  }
  seen.version = g.version;
  return seen.count;
}
const cleActivation = (a: GameAction): string | null => (a.type === "activateAbility" ? `${a.cardId}|${a.index}` : null);

/** Vrai si le bot a déjà activé cette capacité autant de fois que permis pendant ce tour. */
export function activationEpuisee(g: GameState, botId: PlayerId, a: GameAction): boolean {
  const key = cleActivation(a);
  return key !== null && (activationsDuTour(g, botId).get(key) ?? 0) >= MAX_ACTIVATIONS_PAR_TOUR;
}

/** Retient le coup que le bot va jouer (à appeler une fois par décision, là où elle est prise). */
export function noterActivation(g: GameState, botId: PlayerId, a: GameAction): void {
  const key = cleActivation(a);
  if (key === null) return;
  const done = activationsDuTour(g, botId);
  done.set(key, (done.get(key) ?? 0) + 1);
}

/** Le coup du bot évalué, ou `null` s'il n'a rien à faire. */
export function chooseEvaluatedAction(g: GameState, botId: PlayerId, options: EvalBotOptions = {}): GameAction | null {
  const baseline = chooseBotAction(g, botId);
  if (!baseline) return null;
  const weights = options.weights ?? DEFAULT_WEIGHTS;
  const world = determinize(g, botId, options.seed ?? g.version * 7919 + 17);
  freezeState(world);
  const candidates = rootCandidates(g, world, botId, baseline, options.maxCandidates ?? 24).filter((a) => a === baseline || !activationEpuisee(g, botId, a));
  if (candidates.length <= 1) return baseline;
  const deadline = Date.now() + (options.timeMs ?? 2000);
  const settleActions = options.settleActions ?? 60;
  // Seconde phase principale, pile vide : un autre coup que celui du bot simple doit rendre la position meilleure que rester sur
  // place. Sinon, quand avancer paraît mauvais (l'étape de fin à venir, qui arrivera de toute façon) ou qu'un terrain de trop en
  // main vaut plus que posé, le bot enchaîne sans fin des coups gratuits qui ne changent rien (équiper {0} d'une créature à l'autre).
  const standing = world.turn.step === "main2" && world.stack.length === 0 ? evaluatePosition(world, botId, weights) : -Infinity;
  let best = baseline;
  let bestValue = -Infinity;
  for (const action of candidates) {
    if (Date.now() > deadline && bestValue > -Infinity) break;
    const value = onePlyValue(world, botId, action, settleActions, weights);
    if (value === null || (action !== baseline && value <= standing + 1e-9)) continue;
    // Le coup du bot simple, examiné en premier, n'est remplacé que par un coup strictement meilleur.
    if (value > bestValue + 1e-9) {
      bestValue = value;
      best = action;
    }
  }
  // Un coup trouvé sur la partie déterminisée qui ne vaut pas sur la vraie (cartes cachées tirées autrement) : le coup du bot simple.
  const chosen = best === baseline || tryAction(g, { actorId: botId, action: best }).ok ? best : baseline;
  noterActivation(g, botId, chosen);
  return chosen;
}
