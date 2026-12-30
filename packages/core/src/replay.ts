import type { ActionEnvelope } from "./actions.js";
import { ENGINE_VERSION } from "./engine-version.js";
import type { GameLogFile } from "./history.js";
import { applyAction } from "./reducer.js";
import type { GameState } from "./types.js";

/**
 * Revoir une partie depuis son journal (historique du groupe, journal d'une partie contre des bots, rapport de bug).
 * Le moteur est déterministe : l'état de départ noté par l'hôte (`GameLogFile.start`) et les actions acceptées, dans
 * l'ordre, redonnent chaque étape de la partie. Une partie jouée avec une autre version du moteur peut s'écarter de
 * l'original : le replay s'arrête alors à la première action que le moteur refuse.
 */

/** De quoi revoir une partie. */
export interface ReplaySource {
  start: GameState;
  actions: ActionEnvelope[];
  /** Version du moteur qui a joué la partie. */
  engine: number;
}

/** Ce qu'il faut pour revoir la partie d'un journal, ou la raison pour laquelle on ne peut pas. */
export function replaySource(log: GameLogFile): ReplaySource | { error: string } {
  if (!log || typeof log !== "object" || log.format !== 1 || !Array.isArray(log.actions)) return { error: "Ce fichier n'est pas un journal de partie." };
  const start = log.start;
  if (!start || typeof start !== "object" || !start.state || typeof start.state !== "object") {
    return { error: "Cette partie a été enregistrée avant l'arrivée du replay : elle ne peut pas être revue." };
  }
  if (log.truncated?.some((t) => t.startsWith("actions"))) {
    return { error: "Le journal de cette partie a été raccourci (partie trop longue) : elle ne peut pas être revue." };
  }
  const actions = log.actions.filter((a) => a.refused === undefined).map((a) => ({ actorId: a.actorId, action: a.action }) as ActionEnvelope);
  return { start: start.state as GameState, actions, engine: typeof start.engine === "number" ? start.engine : 0 };
}

/** Un état gardé tous les `KEY_EVERY` actions : revenir en arrière rejoue au plus `KEY_EVERY - 1` actions. */
const KEY_EVERY = 40;

/**
 * Lecteur de replay. `prepare` rejoue la partie par morceaux (pour garder l'interface fluide) et note un état clé
 * régulièrement ; `stateAt(i)` donne l'état après les `i` premières actions (0 : la mise en place).
 */
export class GameReplay {
  readonly source: ReplaySource;
  /** Nombre d'actions déjà rejouées (les étapes 0 à `ready` sont consultables). */
  ready = 0;
  /** Le moteur a refusé une action : le replay s'arrête juste avant (`at` = étape atteinte). */
  stopped: { at: number; error: string } | null = null;
  /** Numéro du tour après chaque étape (index = étape). */
  readonly turns: number[] = [];
  /** Longueur du journal après chaque étape : une étape « visible » ajoute une ligne au journal. */
  readonly logLengths: number[] = [];
  private readonly keys: GameState[] = [];
  private head: GameState;
  private cache: { at: number; state: GameState };

  constructor(source: ReplaySource) {
    this.source = source;
    this.head = structuredClone(source.start);
    // Avant le moteur 337, on pouvait agir avant de déclarer attaquants ou bloqueurs (508.1, 509.1) : ces parties se revoient telles quelles.
    if (source.engine < 337) this.head.declarationLibre = true;
    this.keys.push(this.head);
    this.cache = { at: 0, state: this.head };
    this.turns.push(this.head.turn.number);
    this.logLengths.push(this.head.log.length);
  }

  get total(): number {
    return this.source.actions.length;
  }

  /** Vrai quand toute la partie est rejouée (ou arrêtée sur une action refusée). */
  get done(): boolean {
    return this.stopped !== null || this.ready >= this.total;
  }

  /** La partie vient d'une autre version du moteur que celle de l'appli. */
  get otherEngine(): boolean {
    return this.source.engine !== ENGINE_VERSION;
  }

  /** Rejoue des actions pendant au plus `budgetMs` millisecondes (au moins une). Renvoie `done`. */
  prepare(budgetMs = 30): boolean {
    const until = Date.now() + budgetMs;
    while (!this.done) {
      const envelope = this.source.actions[this.ready]!;
      let error: string | null = null;
      try {
        const r = applyAction(this.head, envelope);
        if (r.ok) this.head = r.state;
        else error = r.error ?? "action refusée";
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      if (error !== null) {
        this.stopped = { at: this.ready, error };
        break;
      }
      this.ready++;
      this.turns.push(this.head.turn.number);
      this.logLengths.push(this.head.log.length);
      if (this.ready % KEY_EVERY === 0) this.keys.push(this.head);
      if (Date.now() >= until) break;
    }
    return this.done;
  }

  /** L'état après les `step` premières actions (borné aux étapes déjà rejouées). */
  stateAt(step: number): GameState {
    const target = Math.max(0, Math.min(Math.floor(step), this.ready));
    if (target === this.ready) return this.head;
    let { at, state } = this.cache;
    if (at > target || target - at >= KEY_EVERY) {
      const k = Math.floor(target / KEY_EVERY);
      at = k * KEY_EVERY;
      state = this.keys[k]!;
    }
    while (at < target) {
      const r = applyAction(state, this.source.actions[at]!);
      if (!r.ok) break;
      state = r.state;
      at++;
    }
    this.cache = { at, state };
    return state;
  }

  /** Étape suivante qui change quelque chose de visible (une ligne de journal), ou la dernière étape rejouée. */
  nextVisible(step: number): number {
    for (let i = step + 1; i <= this.ready; i++) if (this.logLengths[i]! !== this.logLengths[i - 1]!) return i;
    return this.ready;
  }

  /** Étape visible précédente. */
  previousVisible(step: number): number {
    for (let i = Math.min(step, this.ready) - 1; i > 0; i--) if (this.logLengths[i]! !== this.logLengths[i - 1]!) return i;
    return 0;
  }

  /** Première étape du tour suivant (ou la dernière étape rejouée). */
  nextTurn(step: number): number {
    const turn = this.turns[Math.min(step, this.ready)]!;
    for (let i = step + 1; i <= this.ready; i++) if (this.turns[i]! !== turn) return i;
    return this.ready;
  }

  /** Première étape du tour en cours, ou du tour précédent si l'on y est déjà. */
  previousTurn(step: number): number {
    let i = Math.min(step, this.ready);
    const startOf = (j: number) => {
      while (j > 0 && this.turns[j - 1] === this.turns[j]) j--;
      return j;
    };
    const first = startOf(i);
    if (first < i) return first;
    i = first - 1;
    return i <= 0 ? 0 : startOf(i);
  }
}
