/**
 * Chrono de réflexion (option de partie, désactivée par défaut).
 *
 * Les règles de Magic ne fixent aucun temps de réflexion hors tournoi : c'est
 * une option entre amis. L'hôte fait autorité : il compte le temps, prévient
 * tout le monde, et à l'échéance joue à la place du joueur attendu l'action
 * la plus neutre (passer la priorité, ne pas attaquer ni bloquer, garder sa
 * main…), jamais une action qui révélerait ou ferait gagner quoi que ce soit.
 */
import { blocageAFaire } from "./combat-choisi.js";
import { attaqueImposee } from "./reducer-attaque-choisie.js";
import { requiredBlocks } from "./reducer-cibles.js";
import type { GameAction } from "./actions.js";
import { lancerObligatoire } from "./ia/coups.js";
import { damageToAssign, defaultNameType, waitingForDamage, mustDeclareBlockers, stackDecision, waitingForBlockers } from "./bot.js";
import { areTeammates, isActivePlayer, playersChoosingOpeningHand, turnDriverId } from "./modes.js";
import { handSizeDiscards } from "./reducer.js";
import type { GameState, PlayerId } from "./types.js";

/** Valeurs acceptées pour le chrono, en secondes (0 : pas de chrono). */
const MIN_TURN_TIMER_SECONDS = 10;
const MAX_TURN_TIMER_SECONDS = 600;
/** Le chrono prévient les joueurs quand il reste ce temps (secondes). */
export const TURN_TIMER_WARNING_SECONDS = 10;

/** Le chrono de réflexion tel que le client le reçoit. */
export interface ClockState {
  /** Durée accordée pour une décision, en millisecondes. */
  totalMs: number;
  /** Temps restant au moment de l'envoi, en millisecondes (le client compte à partir de sa réception). */
  remainingMs: number;
  /** Joueurs que la partie attend. */
  waiting: PlayerId[];
}

export function isValidTurnTimer(seconds: unknown): seconds is number {
  return (
    typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    (seconds === 0 || (seconds >= MIN_TURN_TIMER_SECONDS && seconds <= MAX_TURN_TIMER_SECONDS))
  );
}

/**
 * Ce que le moteur ferait à la place d'un joueur dont le temps est écoulé,
 * ou `null` si la partie n'attend rien de lui pour l'instant.
 */
export function timeoutAction(g: GameState, playerId: PlayerId): GameAction | null {
  const control = activeTurnControl(g);
  if (!control) return ownTimeoutAction(g, playerId);
  // Tour contrôlé (722) : le joueur contrôlé n'est jamais attendu, son contrôleur décide pour lui.
  if (playerId === control.controlledId) return null;
  if (playerId === control.controllerId) return ownTimeoutAction(g, playerId) ?? ownTimeoutAction(g, control.controlledId);
  return ownTimeoutAction(g, playerId);
}

/** Le tour en cours est-il contrôlé par un autre joueur (722, Mindslaver) ? Rien si l'un des deux a quitté la partie. */
export function activeTurnControl(g: GameState): { controllerId: PlayerId; controlledId: PlayerId } | null {
  const c = g.turnControl;
  if (!c || g.players[c.controllerId]?.hasConceded || g.players[c.controlledId]?.hasConceded) return null;
  return c;
}

/**
 * Le joueur au nom duquel le contrôleur doit agir maintenant : le joueur contrôlé, quand c'est à lui de jouer
 * et que son contrôleur n'a rien à décider pour lui-même ; sinon `null`.
 */
export function controlledToAct(g: GameState): PlayerId | null {
  if (essaiPour !== undefined) return essaiPour;
  const c = activeTurnControl(g);
  if (!c || attendu(g, c.controllerId, null)) return null;
  return attendu(g, c.controlledId, c.controlledId) ? c.controlledId : null;
}

/**
 * Réponse de `controlledToAct` pendant qu'on cherche ce que la partie attend d'un joueur : la recherche essaie des actions
 * (capacité facultative, paiement), et chaque essai repose la même question, sans fin.
 */
let essaiPour: PlayerId | null | undefined;

/** La partie attend-elle quelque chose de ce joueur ? Les actions essayées le sont en son nom (`agit` : le joueur contrôlé, ou `null` pour le contrôleur). */
function attendu(g: GameState, playerId: PlayerId, agit: PlayerId | null): boolean {
  essaiPour = agit;
  try {
    return ownTimeoutAction(g, playerId) !== null;
  } finally {
    essaiPour = undefined;
  }
}

function ownTimeoutAction(g: GameState, playerId: PlayerId): GameAction | null {
  const me = g.players[playerId];
  if (!me || me.hasConceded || me.lostReason) return null;

  // Mains de départ : on garde ; après un mulligan, les dernières cartes au-dessous.
  if (me.mulliganBottom > 0) return { type: "bottomMulligan", cardIds: me.zones.hand.slice(-me.mulliganBottom) };
  if (me.handKept === false) return { type: "keepHand" };
  if (playersChoosingOpeningHand(g).length > 0) return null;

  // Commandant : à défaut de réponse, il retourne dans la zone de commandement.
  // Exigé avant tout autre choix, même le mana en attente d'un autre joueur (sinon interblocage, #720).
  // Pendant un lancer en attente, le choix attend la fin de la résolution (903.9a, 704.3, #875).
  const choice = g.pendingCast ? undefined : g.commanderChoices?.find((c) => g.cards[c.cardId]?.ownerId === playerId);
  if (choice) return { type: "commanderZone", cardId: choice.cardId, accept: true };
  if (g.commanderChoices?.length && !g.pendingCast) return null;

  // Mana « any combination » : à défaut de réponse, la première couleur permise (après le choix du commandant, #669).
  if (g.pendingMana?.playerId === playerId) return { type: "chooseMana", mana: Array(g.pendingMana.count).fill(g.pendingMana.allowed[0]!) };
  if (g.pendingMana) return null;

  if (g.nameTypeChoice?.playerId === playerId) return defaultNameType(g);
  if (g.nameTypeChoice) return null;
  // Ordre des effets de remplacement (avant un lancer en attente : la question du coût d'un lancer le précède) : à défaut de réponse, l'ordre le plus favorable au joueur.
  if (g.replacementChoice?.playerId === playerId) return { type: "chooseReplacement", optionId: g.replacementChoice.recommended };
  if (g.replacementChoice) return null;

  // Lancer gratuit (cascade, suspension) : à défaut de réponse, le joueur y renonce (sauf un lancer obligatoire, Spelltwine).
  if (g.pendingCast?.playerId === playerId) return lancerObligatoire(g, playerId) ?? { type: "declineCast", cardId: g.pendingCast.cardId };
  if (g.pendingCast) return null;

  // Capacités déclenchées simultanées (603.3b) : à défaut de réponse, l'ordre actuel. Sans ce choix ici, le serveur en ligne ne
  // demandait rien au bot (ou au contrôleur du tour) qui n'avait pas la priorité, et la partie restait bloquée (#1088).
  const order = g.triggerOrder?.find((o) => o.playerId === playerId);
  if (order) return { type: "orderTriggers", ids: [...order.ids] };
  if (g.triggerOrder?.length) return null;

  // Règle des légendes : à défaut de réponse, la plus récente est gardée.
  const legend = g.legendChoices?.find((c) => c.playerId === playerId);
  if (legend) return { type: "keepLegend", cardId: legend.ids[legend.ids.length - 1]! };
  if (g.legendChoices?.length) return null;

  const decision = stackDecision(g, playerId);
  if (decision) return decision;

  if (g.priority) {
    const holder = g.priority.playerId;
    const holds = holder === playerId || (g.settings.sharedTurns && areTeammates(g, holder, playerId));
    return holds ? { type: "passPriority" } : null;
  }

  if (mustDeclareBlockers(g, playerId)) {
    // Les blocages obligatoires (509.1c) : une déclaration vide serait refusée.
    const pour = blocageAFaire(g, playerId)!;
    return { type: "declareBlockers", blocks: requiredBlocks(g, pour).blocks, ...(pour !== playerId ? { pour } : {}) };
  }
  // 510.1c-d : la répartition des blessures attendue de ce joueur : à défaut de réponse, celle que le moteur propose.
  const aRepartir = g.turn.step === "combatDamage" ? damageToAssign(g, playerId) : undefined;
  if (aRepartir) return aRepartir;
  if (!isActivePlayer(g, playerId)) {
    // 800.4j : le joueur actif est parti pendant son tour, le suivant fait avancer les étapes à sa place (comme dans `bot.ts`).
    if (!g.players[g.turn.activePlayerId]!.hasConceded || turnDriverId(g) !== playerId) return null;
    if (g.turn.step === "declareBlockers" && waitingForBlockers(g)) return null;
    if (g.turn.step === "combatDamage" && waitingForDamage(g)) return null;
    return g.turn.step === "cleanup" ? { type: "passTurn" } : { type: "nextStep" };
  }
  if (g.turn.step === "combatDamage" && waitingForDamage(g)) return null;
  if (Object.values(g.players).some((p) => !p.hasConceded && p.mulliganBottom > 0)) return null;
  if (g.turn.step === "declareBlockers" && waitingForBlockers(g)) return null;

  if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared) {
    return { type: "declareAttackers", attackers: attaqueImposee(g, me) ?? [] };
  }
  if (g.turn.step === "cleanup") {
    const excess = handSizeDiscards(g, playerId);
    if (excess > 0) return { type: "discardToHandSize", cardIds: me.zones.hand.slice(-excess) };
  }
  // Le joueur actif qui n'agit plus : il passe son tour.
  return { type: "passTurn" };
}

/** Les joueurs que la partie attend (les bots jouent seuls : ils ne comptent pas). */
export function playersOnClock(g: GameState, isBot: (id: PlayerId) => boolean): PlayerId[] {
  return g.turnOrder.filter((id) => !isBot(id) && timeoutAction(g, id) !== null);
}
