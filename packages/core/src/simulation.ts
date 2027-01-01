/**
 * Parties de bots contre bots, sans interface, sans réseau et sans délai :
 * banc d'essai du moteur (plantages, actions refusées, vitesse) et source de
 * replays. Le moteur est déterministe : une partie = graine + decks + liste
 * des actions ; `replayGame` la rejoue à l'identique (avec la même version du
 * moteur).
 */
import type { GameAction } from "./actions.js";
import { chooseBotAction } from "./bot.js";
import { chooseEvaluatedAction } from "./ia/bot-evalue.js";
import { chooseSearchAction } from "./ia/recherche.js";
import { chooseTestAction } from "./ia/bot-test.js";
import { checkInvariants, deckBaseline } from "./invariants.js";
import { evaluateOutcome } from "./modes.js";
import { applyAction } from "./reducer.js";
import { createGame } from "./setup.js";
import type { ResolvedDeck } from "./deck/resolve.js";
import type { GameState, PlayerId } from "./types.js";

/** Version du format des replays (à incrémenter si leur structure change). */
export const REPLAY_FORMAT = 1;

export interface SimDeck {
  name: string;
  deck: ResolvedDeck;
}

interface SimOptions {
  /** Un deck par joueur (2 à 5). */
  decks: SimDeck[];
  seed: number;
  /** Arrêt de sécurité : nombre d'actions (par défaut 20 000). */
  maxActions?: number;
  /** Arrêt de sécurité : numéro de tour (par défaut 60). */
  maxTurns?: number;
  /**
   * Le bot de chaque joueur (même ordre que `decks`) : `simple` (défaut), `evalue` (recherche à un coup, `ia/bot-evalue.ts`)
   * ou `recherche` (manches jouées jusqu'à quelques tours plus loin, `ia/recherche.ts`).
   */
  bots?: BotKind[];
  /** Bot fourni par l'appelant, par joueur (même ordre que `decks`) : l'emporte sur `bots` (duel ancien bot contre nouveau, `scripts/bots/duel.mts`). */
  choosers?: (((g: GameState, botId: PlayerId) => GameAction | null) | undefined)[];
  /** Temps de réflexion par décision des bots `evalue` et `recherche`, en millisecondes (défaut : celui de chaque bot). */
  botTimeMs?: number;
  /** Temps de réflexion propre à chaque joueur (même ordre que `decks`), qui l'emporte sur `botTimeMs` : parties entre niveaux de difficulté différents (classement des bots). */
  botTimesMs?: (number | undefined)[];
  /** Vérifie les invariants de l'état (`invariants.ts`) après chaque action ; la partie s'arrête à la première incohérence (benchmark de bots ; ralentit un peu). */
  checkInvariants?: boolean;
  /** Relève dans `result.stats` les effets laissés à la main et les cartes vues / jouées (benchmark de bots). */
  collectStats?: boolean;
  /** Appelé après chaque action acceptée (pour repérer où une partie se fige : une partie lente mais qui avance n'est pas gelée, #670). */
  onProgress?: (actions: number, turn: number) => void;
}

export type BotKind = "simple" | "evalue" | "recherche" | "test";

type SimEnd = "victoire" | "nul" | "limite" | "blocage" | "plantage" | "gel" | "incoherence";

/** Relevés d'une partie (option `collectStats`). */
interface SimStats {
  /** Lignes du journal qui disent qu'un effet reste à la main (« À appliquer à la main pour … »), avec leur nombre. */
  manual: Record<string, number>;
  /** Noms des cartes de la partie sorties de la bibliothèque (hors jetons). */
  seen: string[];
  /** Noms des cartes lancées, jouées comme terrain ou dont une capacité a été activée. */
  played: string[];
}

interface SimRefusal {
  turn: number;
  playerId: PlayerId;
  action: string;
  error: string;
  /** Le bot a voulu agir alors qu'un autre joueur doit d'abord décider : attendu, sans gravité. */
  waiting: boolean;
}

export interface SimAction {
  actorId: PlayerId;
  action: GameAction;
}

export interface SimResult {
  seed: number;
  end: SimEnd;
  /** Indices (dans `decks`) des gagnants. */
  winners: number[];
  turns: number;
  /** Actions acceptées par le moteur. */
  actions: number;
  refusals: SimRefusal[];
  crash?: string;
  /** Pour un blocage ou une limite : où en était la partie. */
  detail?: string;
  /** Joueurs éliminés et leur raison, par indice de deck. */
  eliminated: Record<number, string>;
  /** Incohérences de l'état (fin `incoherence`) : la première est celle qui a arrêté la partie. */
  violations?: string[];
  stats?: SimStats;
}

interface SimGame {
  result: SimResult;
  /** Les actions acceptées, dans l'ordre : de quoi rejouer la partie. */
  replay: SimAction[];
  state: GameState;
}

const playerId = (i: number): PlayerId => `p${i + 1}`;

function newSimGame(decks: SimDeck[], seed: number): GameState {
  return createGame({
    id: `sim-${seed}`,
    seed,
    players: decks.map((d, i) => ({ id: playerId(i), name: d.name, deck: d.deck, priorityStops: [], autoMana: true })),
  });
}

/** Fait jouer une partie entre bots, jusqu'à la fin, à un blocage, à un plantage ou à la limite. */
export function playBotGame(options: SimOptions): SimGame {
  const { decks, seed } = options;
  const maxActions = options.maxActions ?? 20_000;
  const maxTurns = options.maxTurns ?? 60;
  let g = newSimGame(decks, seed);
  const replay: SimAction[] = [];
  const refusals: SimRefusal[] = [];
  const result: SimResult = { seed, end: "limite", winners: [], turns: 0, actions: 0, refusals, eliminated: {} };
  const ids = decks.map((_, i) => playerId(i));
  const baseline = options.checkInvariants ? deckBaseline(g) : undefined;
  // Une action refusée n'est pas redemandée tant que l'état ne change pas.
  let refusedAt = new Map<PlayerId, number>();

  for (;;) {
    result.turns = g.turn.number;
    const outcome = evaluateOutcome(g);
    if (outcome.winners) {
      result.end = outcome.winners.length === 0 ? "nul" : "victoire";
      result.winners = outcome.winners.map((id) => ids.indexOf(id));
      break;
    }
    if (replay.length >= maxActions || g.turn.number > maxTurns) {
      result.end = "limite";
      result.detail = where(g);
      break;
    }
    let played = false;
    // Attaquants déclarés : le bot test interroge les autres joueurs avant que le joueur actif quitte l'étape (#1167).
    const combat = (g.turn.step === "declareAttackers" || g.turn.step === "declareBlockers") && !!g.combat && Object.keys(g.combat.attackers).length > 0;
    const actif = g.turn.activePlayerId;
    const ordre = combat && options.bots?.includes("test") ? [...ids.filter((id) => id !== actif), actif] : ids;
    for (const id of ordre) {
      if (refusedAt.get(id) === g.version) continue;
      let action: GameAction | null;
      try {
        const kind = options.bots?.[ids.indexOf(id)] ?? "simple";
        const timeMs = options.botTimesMs?.[ids.indexOf(id)] ?? options.botTimeMs;
        const chooser = options.choosers?.[ids.indexOf(id)];
        action =
          chooser ? chooser(g, id)
          : kind === "evalue" ? chooseEvaluatedAction(g, id, { timeMs })
          : kind === "recherche" ? chooseSearchAction(g, id, { timeMs })
          : kind === "test" ? chooseTestAction(g, id)
          : chooseBotAction(g, id);
      } catch (err) {
        result.end = "plantage";
        result.crash = `chooseBotAction(${id}) : ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
        return finish(result, g, replay, ids, options.collectStats);
      }
      if (!action) continue;
      let r;
      try {
        r = applyAction(g, { actorId: id, action });
      } catch (err) {
        result.end = "plantage";
        result.crash = `${action.type} par ${id} : ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
        return finish(result, g, replay, ids, options.collectStats);
      }
      if (!r.ok) {
        const waiting = decks.some((d, k) => ids[k] !== id && r.error.startsWith(`${d.name} doit`));
        refusals.push({ turn: g.turn.number, playerId: id, action: action.type, error: r.error, waiting });
        refusedAt.set(id, g.version);
        continue;
      }
      g = r.state;
      replay.push({ actorId: id, action });
      options.onProgress?.(replay.length, g.turn.number);
      refusedAt = new Map();
      played = true;
      if (baseline) {
        const violations = checkInvariants(g, baseline);
        if (violations.length) {
          result.end = "incoherence";
          result.violations = violations.slice(0, 10);
          result.detail = `après l'action ${replay.length} (${action.type} par ${id}, tour ${g.turn.number}) : ${violations[0]}`;
          return finish(result, g, replay, ids, options.collectStats);
        }
      }
      break;
    }
    if (!played) {
      result.end = "blocage";
      result.detail = where(g);
      break;
    }
  }
  return finish(result, g, replay, ids, options.collectStats);
}

function where(g: GameState): string {
  return `tour ${g.turn.number}, étape ${g.turn.step}, joueur actif ${g.turn.activePlayerId}, priorité ${g.priority?.playerId ?? "personne"}, pile ${g.stack.length}`;
}

function relever(g: GameState, replay: SimAction[]): SimStats {
  const name = (id: string) => g.cardData[g.cards[id]?.cardId ?? ""]?.name;
  const manual: Record<string, number> = {};
  for (const e of g.log) {
    if (/à la main/i.test(e.message)) {
      const k = e.message.trim().slice(0, 240);
      manual[k] = (manual[k] ?? 0) + 1;
    }
  }
  const played = new Set<string>();
  for (const { action } of replay) {
    if (action.type === "playLand" || action.type === "castSpell" || action.type === "castMorph" || action.type === "activateAbility") {
      const n = name(action.cardId);
      if (n) played.add(n);
    }
  }
  const seen = new Set<string>(played);
  for (const c of Object.values(g.cards)) {
    if (c.isToken || c.ability || c.zone === "library" || c.zone === "command") continue;
    const n = g.cardData[c.cardId]?.name;
    if (n) seen.add(n);
  }
  return { manual, seen: [...seen], played: [...played] };
}

function finish(result: SimResult, g: GameState, replay: SimAction[], ids: PlayerId[], stats?: boolean): SimGame {
  if (stats) result.stats = relever(g, replay);
  result.actions = replay.length;
  result.turns = g.turn.number;
  const { eliminated } = evaluateOutcome(g);
  for (const [id, reason] of Object.entries(eliminated)) result.eliminated[ids.indexOf(id)] = reason;
  return { result, replay, state: g };
}

/** Rejoue une partie enregistrée ; lève une erreur si le moteur refuse une action (version du moteur différente). */
export function replayGame(decks: SimDeck[], seed: number, actions: SimAction[]): GameState {
  let g = newSimGame(decks, seed);
  actions.forEach((a, i) => {
    const r = applyAction(g, a);
    if (!r.ok) throw new Error(`Replay : action ${i + 1} (${a.action.type}) refusée : ${r.error}`);
    g = r.state;
  });
  return g;
}
