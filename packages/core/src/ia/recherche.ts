/**
 * Bot « recherche » (étape 3 de docs/etudes/bots.md) : il anticipe la suite de la partie au-delà de son coup.
 *
 * Recherche Monte-Carlo déterminisée, bornée dans le temps, à la racine :
 * 1. Les coups candidats sont ceux du bot évalué (`rootCandidates`), triés par leur note à un coup (`onePlyValue`) ;
 *    seuls les meilleurs (`arms`, le coup du bot simple toujours compris) sont approfondis.
 * 2. Chaque manche tire un monde plausible (`determinize` : les cartes cachées et le hasard à venir redistribués, le
 *    bot ne voit que ce que voit un joueur) et y joue chaque coup retenu, puis la suite de la partie : tous les
 *    joueurs, le bot compris, jouent avec la politique du bot simple (ou celle de `politique-suite.ts`, option `policy`) jusqu'à l'horizon (`horizonTurns` tours de
 *    plus : les réponses des adversaires, leur attaque, son tour suivant), ou jusqu'à la fin de la partie.
 *    Récompense : la part de victoire du bot à l'arrivée (`winShares`, 1 ou 0 si la partie est finie).
 *    Tous les coups d'une manche partagent le même monde (comparaison appariée : la chance du tirage s'annule).
 * 3. Les coups les moins bons sont écartés par moitiés (après 2, 4, 8… manches), pour concentrer le temps.
 *    Le coup gardé est celui de meilleure moyenne ; sans manche complète, celui de meilleure note à un coup.
 *
 * Les manches sont indépendantes : plusieurs threads peuvent chercher en même temps (graines différentes) et
 * additionner leurs résultats (`searchRoot` puis `decideFromStats`), ce que fait l'appli.
 *
 * Le bot passe par les mêmes actions que les joueurs : tout coup est vérifié par le moteur, sur chaque monde tiré
 * puis sur la vraie partie avant d'être joué.
 */
import type { GameAction } from "../actions.js";
import { chooseBotAction } from "../bot.js";
import { freezeState } from "../etat-copie.js";
import { evaluateOutcome } from "../modes.js";
import { applyAction, tryAction } from "../reducer.js";
import type { GameState, PlayerId } from "../types.js";
import { activationEpuisee, noterActivation, onePlyValue, rootCandidates } from "./bot-evalue.js";
import { determinize } from "./determinisation.js";
import { chooseRolloutAction } from "./politique-suite.js";
import { DEFAULT_WEIGHTS, winShares, type EvalWeights } from "./evaluation.js";

interface SearchOptions {
  weights?: EvalWeights;
  /** Temps de réflexion par décision, en millisecondes (défaut : 3 000). C'est le niveau de difficulté. */
  timeMs?: number;
  /**
   * Nombre de manches au plus (défaut : aucune limite, seul le temps compte). Avec `timeMs: Infinity`, la recherche fait
   * un nombre de calculs fixe : même coup quelle que soit la machine (mesures, `scripts/bots/duel.mts`).
   */
  maxRounds?: number;
  /** Coups légaux examinés à un coup (défaut : 24). */
  maxCandidates?: number;
  /** Coups approfondis par des manches (défaut : 6). */
  arms?: number;
  /** Tours joués au-delà du tour en cours dans chaque manche (défaut : 2). */
  horizonTurns?: number;
  /** Qui joue la suite : le bot simple pour tous (défaut), ou la politique moins naïve de `politique-suite.ts`. */
  policy?: "simple" | "suite";
  /** Actions au plus dans la suite d'un coup, par manche (défaut : 150). */
  rolloutActions?: number;
  /** Graine des tirages (défaut : tirée de la version de la partie) ; un thread de plus prend une autre graine. */
  seed?: number;
  /** Part du temps au plus consacrée aux notes à un coup (défaut : 0,35). */
  priorShare?: number;
}

/**
 * Les façons d'anticiper connues, pour les comparer en duel (`scripts/bots/duel.mts --anticipation NOM`). « simple » est celle des
 * bots de l'appli tant qu'un duel n'a pas montré mieux.
 */
export const ANTICIPATIONS: Record<string, Pick<SearchOptions, "policy">> = {
  simple: { policy: "simple" },
  suite: { policy: "suite" },
};

/** Les résultats d'une recherche, par coup candidat (même ordre pour une même partie et les mêmes options). */
export interface RootStats {
  candidates: GameAction[];
  /** Note à un coup de chaque candidat (`null` : refusé ou pas examiné faute de temps). */
  prior: (number | null)[];
  /** Somme des récompenses et nombre de manches jouées, par candidat. */
  sum: number[];
  visits: number[];
  rounds: number;
}

/** Pour les tests et le banc d'essai : ce que la dernière recherche a fait. */
let lastSearch: { candidates: number; arms: number; rounds: number; ms: number } | null = null;

/** La suite de la partie jouée par le bot simple pour tous, jusqu'au tour `untilTurn` (ou `max` actions), puis la part du bot. */
function rollout(g: GameState, botId: PlayerId, untilTurn: number, max: number, w: EvalWeights, choose = chooseBotAction): number {
  for (let n = 0; n < max; n++) {
    if (g.turn.number >= untilTurn) break;
    if (evaluateOutcome(g).winners) break;
    let moved = false;
    for (const id of g.turnOrder) {
      const action = choose(g, id);
      if (!action) continue;
      const r = applyAction(g, { actorId: id, action });
      if (!r.ok) continue;
      g = r.state;
      moved = true;
      break;
    }
    if (!moved) break;
  }
  return winShares(g, w)[botId] ?? 0;
}

/**
 * Les coups distincts : deux coups qui ne diffèrent que par des exemplaires de la même carte en main (deux Forêts)
 * sont un seul coup, examiné une fois. Ailleurs, deux exemplaires peuvent différer (engagés, marqueurs, mal de l'invocation).
 */
function distinct(g: GameState, actions: GameAction[]): GameAction[] {
  const seen = new Set<string>();
  return actions.filter((a) => {
    const key = JSON.stringify(a, (_k, v: unknown) => {
      const c = typeof v === "string" ? g.cards[v] : undefined;
      return c && c.zone === "hand" && !c.faceDown ? `main:${c.ownerId}:${c.cardId}:${c.faceIndex}` : v;
    });
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** La recherche d'un thread : notes à un coup, puis manches jusqu'à l'échéance. */
export function searchRoot(g: GameState, botId: PlayerId, options: SearchOptions = {}): RootStats | null {
  const t0 = Date.now();
  const baseline = chooseBotAction(g, botId);
  if (!baseline) return null;
  const w = options.weights ?? DEFAULT_WEIGHTS;
  const timeMs = options.timeMs ?? 3000;
  const deadline = t0 + timeMs;
  const baseSeed = (options.seed ?? g.version * 7919 + 17) >>> 0;
  // Les candidats et leurs notes à un coup viennent d'un monde fixé par la partie (pas par la graine du thread) :
  // tous les threads examinent la même liste, dans le même ordre.
  const world0 = determinize(g, botId, g.version * 7919 + 17);
  freezeState(world0);
  const candidates = distinct(world0, rootCandidates(g, world0, botId, baseline, options.maxCandidates ?? 24));
  const stats: RootStats = { candidates, prior: candidates.map(() => null), sum: candidates.map(() => 0), visits: candidates.map(() => 0), rounds: 0 };
  if (candidates.length <= 1) return stats;
  const priorDeadline = t0 + timeMs * (options.priorShare ?? 0.35);
  candidates.forEach((a, i) => {
    if (i > 0 && Date.now() > priorDeadline) return;
    stats.prior[i] = onePlyValue(world0, botId, a, 60, w);
  });
  // Les meilleurs à un coup ; le coup du bot simple en est toujours.
  const order = candidates.map((_, i) => i).filter((i) => i === 0 || stats.prior[i] !== null);
  order.sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : stats.prior[b]! - stats.prior[a]!));
  let arms = order.slice(0, Math.max(1, options.arms ?? 6));
  if (arms.length <= 1) return stats;
  const untilTurn = g.turn.number + (options.horizonTurns ?? 2);
  const choose = options.policy === "suite" ? chooseRolloutAction : chooseBotAction;
  const maxActions = options.rolloutActions ?? 150;
  let nextCut = 2;
  const maxRounds = options.maxRounds ?? Infinity;
  for (let round = 0; round < maxRounds && Date.now() < deadline; round++) {
    const world = determinize(g, botId, (baseSeed + round * 104_729) >>> 0);
    freezeState(world);
    const results: [number, number][] = [];
    let complete = true;
    for (const i of arms) {
      if (Date.now() > deadline) { complete = false; break; }
      const r = applyAction(world, { actorId: botId, action: candidates[i]! });
      // Refusé dans ce monde (une carte cachée tirée autrement) : le coup ne vaut rien ici.
      results.push([i, r.ok ? rollout(r.state, botId, untilTurn, maxActions, w, choose) : 0]);
    }
    // Une manche inachevée n'est pas comptée : les coups ne seraient plus comparés sur les mêmes mondes.
    if (!complete) break;
    for (const [i, v] of results) {
      stats.sum[i]! += v;
      stats.visits[i]!++;
    }
    stats.rounds++;
    if (stats.rounds === nextCut && arms.length > 2) {
      arms = [...arms].sort((a, b) => stats.sum[b]! / stats.visits[b]! - stats.sum[a]! / stats.visits[a]!).slice(0, Math.ceil(arms.length / 2));
      nextCut *= 2;
    }
  }
  lastSearch = { candidates: candidates.length, arms: Math.min(order.length, options.arms ?? 6), rounds: stats.rounds, ms: Date.now() - t0 };
  return stats;
}

/**
 * Le coup retenu d'après les résultats d'un ou plusieurs threads : la meilleure moyenne parmi les coups les plus
 * joués (au moins la moitié des manches du plus joué), sinon la meilleure note à un coup ; à égalité, le premier
 * (le coup du bot simple). `exclu` écarte des coups ; le premier reste toujours possible.
 */
export function pickFromStats(all: RootStats[], exclu: (a: GameAction) => boolean = () => false): GameAction | null {
  const first = all[0];
  if (!first || first.candidates.length === 0) return null;
  const n = first.candidates.length;
  const sum = new Array<number>(n).fill(0);
  const visits = new Array<number>(n).fill(0);
  for (const s of all) {
    if (s.candidates.length !== n) continue;
    s.sum.forEach((v, i) => (sum[i]! += v));
    s.visits.forEach((v, i) => (visits[i]! += v));
  }
  const permis = first.candidates.map((a, i) => i === 0 || !exclu(a));
  const most = Math.max(...visits.filter((_, i) => permis[i]));
  let best = 0;
  if (most > 0) {
    let bestMean = -Infinity;
    for (let i = 0; i < n; i++) {
      if (!permis[i] || visits[i]! * 2 < most) continue;
      const mean = sum[i]! / visits[i]!;
      if (mean > bestMean + 1e-9) { bestMean = mean; best = i; }
    }
  } else {
    let bestPrior = -Infinity;
    first.prior.forEach((p, i) => {
      if (permis[i] && p !== null && p > bestPrior + 1e-9) { bestPrior = p; best = i; }
    });
  }
  return first.candidates[best]!;
}

/** Le coup du bot « recherche » (un seul thread), ou `null` s'il n'a rien à faire. */
export function chooseSearchAction(g: GameState, botId: PlayerId, options: SearchOptions = {}): GameAction | null {
  const stats = searchRoot(g, botId, options);
  if (!stats) return null;
  return decideFromStats(g, botId, stats.candidates[0]!, [stats]);
}

/**
 * La décision du bot « recherche », prise à un seul endroit (le fil principal de l'appli) d'après les résultats de tous les threads :
 * c'est là que se comptent les activations du tour (`MAX_ACTIVATIONS_PAR_TOUR`). Les threads, eux, examinent tous la même liste.
 */
export function decideFromStats(g: GameState, botId: PlayerId, baseline: GameAction, all: RootStats[]): GameAction {
  const chosen = checkedChoice(g, botId, baseline, pickFromStats(all, (a) => activationEpuisee(g, botId, a)));
  noterActivation(g, botId, chosen);
  return chosen;
}

/** Le coup choisi s'il vaut sur la vraie partie, sinon celui du bot simple (premier candidat). */
export function checkedChoice(g: GameState, botId: PlayerId, baseline: GameAction, choice: GameAction | null): GameAction {
  if (!choice || choice === baseline) return baseline;
  return tryAction(g, { actorId: botId, action: choice }).ok ? choice : baseline;
}
