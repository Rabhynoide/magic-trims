import { cardSharing, cloneState, editCard, isFrozenWrite, thawCards } from "./etat-copie.js";
import { romprLiensDExil } from "./liens-d-exil.js";
import { activeTurnControl, controlledToAct } from "./clock.js";
import { lancerObligatoire } from "./ia/coups.js";
import { type ActionEnvelope, type GameAction } from "./actions.js";
import { evaluateOutcome, playersChoosingOpeningHand, turnDriverId } from "./modes.js";
import { noLoseAtZeroLife } from "./statics.js";
import { ReplacementChoiceNeeded, runWithReplacementAnswers } from "./replacement.js";
import { type CardInstanceId, type GameState, type PlayerState } from "./types.js";
import { ActionError, type ActionResult } from "./reducer-types.js";
import { V } from "./reducer-variables.js";
import { getPlayer, removeFromZone } from "./reducer-zones.js";
import { activeNames, cardName, log, trueCardName } from "./reducer-divers.js";
import { placeUnderNewTriggers, promoteCastQueue, suiteDesCopies } from "./reducer-sorts.js";
import { checkStateBasedActions, offerRebound, settleLeftChoices } from "./reducer-joueurs.js";
import { pruneDamagePending } from "./reducer-combat.js";
import { flushTriggers } from "./reducer-declencheurs.js";
import { updatePriority } from "./reducer-instances.js";
import type { Handler } from "./reducer-types.js";
import { actions_partie } from "./reducer-actions-partie.js";
import { actions_combat } from "./reducer-actions-combat.js";
import { actions_jeu } from "./reducer-actions-jeu.js";
import { actions_lancer } from "./reducer-actions-lancer.js";
import { actions_divers } from "./reducer-actions-divers.js";
import { AUTO_PASS_LIMIT, nextAutoStep, progressKey } from "./auto-passage.js";
export { type ActionResult, ActionError } from "./reducer-types.js";
export { canSee, FINALITY, discardCard, discardCards, moveCardTo, millTop } from "./reducer-zones.js";
export { shuffleLibrary, shuffleZone, newInstance, addRevealed, announceReveal, emitUnattached, emitAttache, emit, emitMilled, emitEnters } from "./reducer-instances.js";
export { retargetSlotsToSelf, legalTargets, legalModes, abilityEffects, stackTargetSpecs, assignAbilityTargets, targetName, requiredBlocks, PROLIFERATE_PLAYER } from "./reducer-cibles.js";
export { dealDamage, creatureDamage, givePoison, replaceDestruction, changeLife, opponentsOf, createLandTokens, createNamedTokens, createIncubators, createRoleTokens } from "./reducer-degats.js";
export { applySpellEffects, startLateSurveil, confirmKey, counterTweakOptions, timeTravelRemoveKey, eachCounterKey, timeTravelObjects, digPicksCount, distributeKey, actingPermanent, clashResultKey, voteKey, discardPlayerKey, WORD_OPTION, villainChoosers, copyPerCreatureOptions, voteParticipants, NO_CREATURE_VOTE, noncreatureSpellTypes, keepKey, sacrificeKey, eachSearchKey, keepSeatKey, searchZones, orderKey, inChosenOrder, graveyardBottomRun, sacrificeOrder, CREATURE_TYPE_OPTION, digPickKey, digSacrificeKey } from "./reducer-effets.js";
import { terminerLeCombat, terminerLeTour } from "./fin-du-tour.js";
import { applySpellEffects, enResolution } from "./reducer-effets.js";
import { finishRestart } from "./reducer-restart.js";
export { commanderColors, controlsCommander, turnFaceUpByEffect, grantKeywords, loseKeywordsUntil, grantAbilityText, addDelayedAction, modalAtStack, exilePermissionHolds, copySpellOnStack, roomBase, changeDoor, unlockCost, meldInto } from "./reducer-sorts.js";
export { suggestPayment, giveControl } from "./reducer-pile.js";
export { payLife, energyToPay, gainEnergy, playerCounterCount, spendEnergy, secretNumberKey, sacrificePermanent, tapCard, untap, pairedPartner, phaseOut, noteAttached, releasePhased, COMBAT_STEPS, exchangeRelationHolds } from "./reducer-permanents.js";
export { faceTypeLine, flashTapNeeded, cardManaOptions, currentTypeLine, RESPONSE_STEPS, priorityStopsOf, wantsToRespond } from "./reducer-mana.js";
export { forcedAttackFor, forcedPlayerAttackFor, bestSingleAttack, attackRequirementsObeyed } from "./reducer-tour.js";
export { removeAttacker } from "./reducer-combat.js";
export { gameLosers, leaveGame } from "./reducer-joueurs.js";
export { addCounters, removeCounters, tokenCount, setCounter, copyDataWith, setClassLevel, copiable, grantCitysBlessing } from "./reducer-marqueurs.js";
export { handSizeDiscards, ventureInto, takeInitiative, transformPermanent, basculer, setDayNight, setMonarch, askOrderByChoice, drawCards, names, cardName, trueCardName, log, logGameEnd, plural, annoncerDes, planeswalk, defendingPlayerOf, attaquables, noterAttaque, arriverAttaquante, tokenReplacement, registerTokenData, copyTokenReplacement, copyTokenKind, playersWithMoreLands, prepare, unprepare } from "./reducer-divers.js";

/** Actions qui restent celles de leur auteur pendant un tour contrôlé : abandonner (le contrôleur ne peut pas faire abandonner le joueur contrôlé) et ses propres arrêts. */
const PERSONAL_ACTIONS = new Set<GameAction["type"]>(["concede", "setPriorityStops", "setAutoPass", "stayTapped"]);


/**
 * Le dernier essai à blanc réussi sur un état (`tryAction`, le bot essaie ses coups avant de jouer) : quand l'action
 * essayée est ensuite jouée pour de bon sur le même état, son résultat sert tel quel au lieu d'être recalculé. Le
 * réducteur est une fonction pure de l'état et de l'action : le résultat est le même. Il ne sert qu'une fois
 * (l'appelant peut ensuite modifier l'état reçu).
 */
const lastTry = new WeakMap<GameState, { key: string; result: ActionResult }>();

/** Le gel ne protège qu'en mode strict (une écriture lève une erreur) : toujours vrai pour un module ES. */
const STRICT_MODE = (function (this: unknown) {
  return this === undefined;
})();


/**
 * Le refus de l'action s'il se voit sans copier la partie, sinon `null` (l'essai complet décidera). Seulement sur un
 * état gelé (`freezeState`) : le réducteur y suit exactement le chemin qu'il suivrait sur une copie, et s'arrête à sa
 * première écriture ; un refus levé avant (timing, priorité, zone, restrictions, mana insuffisant…) est celui de
 * l'essai complet. Une écriture, une question posée à un joueur ou toute autre erreur : `null`.
 */
export function refusalWithoutCopy(state: GameState, envelope: ActionEnvelope): string | null {
  // Une réponse à une question rejoue l'action d'origine sur une copie : pas d'essai sans copie pour elle.
  if (!STRICT_MODE || V.dryState !== null || !Object.isFrozen(state) || envelope.action.type === "chooseReplacement") return null;
  V.dryState = state;
  try {
    const result = applyAction(state, envelope);
    return result.ok ? null : result.error;
  } catch {
    return null;
  } finally {
    V.dryState = null;
  }
}


/**
 * Comme `applyAction`, mais un succès est gardé pour l'application suivante de la même action au même état. Sur un
 * état gelé, un refus est d'abord cherché sans copier la partie (`refusalWithoutCopy`).
 */
export function tryAction(state: GameState, envelope: ActionEnvelope): ActionResult {
  const refusal = refusalWithoutCopy(state, envelope);
  if (refusal !== null) return { ok: false, error: refusal };
  const result = applyAction(state, envelope);
  if (result.ok) lastTry.set(state, { key: JSON.stringify(envelope), result });
  return result;
}

/**
 * Comme `tryAction`, mais va au bout des questions d'ordre de remplacement (616.1) avec la réponse recommandée :
 * une action que le moteur annulerait après la question (paiement impossible, 733) est refusée, pour que le bot
 * ne la propose pas en boucle (#627).
 */
export function tryActionThrough(state: GameState, envelope: ActionEnvelope): ActionResult {
  let result = tryAction(state, envelope);
  for (let i = 0; i < 6 && result.ok && result.state.replacementChoice; i++) {
    const pending = result.state.replacementChoice;
    const base = cloneState(result.state);
    delete base.replacementChoice;
    const replay = applyActionWithAnswers(base, pending.envelope, [...pending.answers, pending.recommended]);
    if (!replay.ok) return { ok: false, error: replay.error };
    result = replay;
    if (!result.state.replacementChoice) break;
  }
  return result.ok && result.state.replacementChoice ? tryAction(state, envelope) : result;
}

/**
 * Applique une action à la partie. Ne modifie jamais `state` : retourne un
 * nouvel état, ou une erreur si l'action est refusée.
 */
export function applyAction(state: GameState, original: ActionEnvelope): ActionResult {
  return applyActionWith(state, original);
}

/** Table de gestionnaires en plus de celle du jeu : point d'extension des tests (aides de montage d'état, `test/preparation.ts`). */
type ExtraHandlers = Record<string, (g: GameState, actor: PlayerState, action: never) => void>;

function handlerFor(type: string, extra?: ExtraHandlers) {
  return (extra?.[type] ?? (Object.hasOwn(handlers, type) ? (handlers as ExtraHandlers)[type] : undefined));
}

export function applyActionWith(state: GameState, original: ActionEnvelope, extra?: ExtraHandlers): ActionResult {
  const result = applyActionShared(state, original, extra);
  if (!result.ok || V.dryState !== null) return result;
  const done = runAutoPasses(result.state, extra);
  return done.ok ? { ...done, state: revealFaceDownAtEnd(done.state) } : done;
}

/** 708.11 : à la fin de la partie, chaque joueur révèle ses cartes face cachée (au journal, une seule fois). */
function revealFaceDownAtEnd(state: GameState): GameState {
  const hidden = [...state.turnOrder.flatMap((id) => state.players[id]!.zones.battlefield), ...state.stack]
    .map((id) => state.cards[id])
    .filter((c) => c?.faceDown);
  if (hidden.length === 0 || evaluateOutcome(state, (id) => noLoseAtZeroLife(state, id)).winners === null) return state;
  const g = cloneState(state);
  for (const c of hidden) log(g, null, `Partie terminée : ${state.players[c!.controllerId]!.name} révèle ${trueCardName(g, c!)} (face cachée).`);
  return g;
}


/**
 * Passages automatiques des joueurs qui en ont demandé un (`auto-passage.ts`), faits aussitôt après l'action. Un passage refusé
 * (un choix est en attente) attend l'action suivante ; une avancée du joueur actif refusée ou sans effet (attaquants à déclarer,
 * cartes à défausser) met fin à son automatisme : il reprend la main.
 */
function runAutoPasses(state: GameState, extra?: ExtraHandlers): ActionResult {
  for (let i = 0; i < AUTO_PASS_LIMIT; i++) {
    const step = nextAutoStep(state);
    if (!step) break;
    const before = progressKey(state);
    const result = applyActionShared(state, step, extra);
    const advance = step.action.type === "passTurn" || step.action.type === "nextStep";
    if (result.ok && !(advance && progressKey(result.state) === before)) {
      state = result.state;
      continue;
    }
    if (!advance) break;
    const stop = applyActionShared(state, { actorId: step.actorId, action: { type: "setAutoPass", mode: null } }, extra);
    if (!stop.ok) break;
    state = stop.state;
  }
  return { ok: true, state };
}


function applyActionShared(state: GameState, original: ActionEnvelope, extra?: ExtraHandlers): ActionResult {
  if (!cardSharing.enabled || V.dryState !== null) return applyActionOnce(state, original, extra);
  if (cardSharing.strict) {
    // Les tests modifient les états qu'ils tiennent (celui d'avant un refus compris) : on leur rend des cartes modifiables.
    try {
      const result = applyActionOnce(state, original, extra);
      if (result.ok) thawCards(result.state);
      return result;
    } finally {
      thawCards(state);
    }
  }
  try {
    return applyActionOnce(state, original, extra);
  } catch (err) {
    // Écriture oubliée sur une carte partagée (gelée) : l'état reçu n'a pas changé, on rejoue avec une copie complète.
    if (!isFrozenWrite(err)) throw err;
    cardSharing.fallbacks++;
    cardSharing.enabled = false;
    try {
      return applyActionOnce(state, original, extra);
    } finally {
      cardSharing.enabled = true;
    }
  }
}


function applyActionOnce(state: GameState, original: ActionEnvelope, extra?: ExtraHandlers): ActionResult {
  const tried = state === V.dryState ? undefined : lastTry.get(state);
  if (tried) {
    lastTry.delete(state);
    if (tried.key === JSON.stringify(original)) return tried.result;
  }
  // 104.1 : la partie s'arrête dès qu'il y a un gagnant (ou une égalité) : plus aucune action de jeu, pour personne.
  if (state !== V.dryState && evaluateOutcome(state, (id) => noLoseAtZeroLife(state, id)).winners !== null) {
    return { ok: false, error: "La partie est terminée." };
  }
  // 722 : pendant un tour contrôlé, le joueur contrôlé ne décide plus de rien ; son contrôleur agit pour lui quand c'est à lui de jouer.
  const control = activeTurnControl(state);
  if (control && original.actorId === control.controlledId && !PERSONAL_ACTIONS.has(original.action.type)) {
    return { ok: false, error: `${state.players[control.controllerId]!.name} contrôle ton tour : c'est lui qui prend tes décisions.` };
  }
  const acting = control && original.actorId === control.controllerId && !PERSONAL_ACTIONS.has(original.action.type) ? controlledToAct(state) : null;
  const envelope: ActionEnvelope = acting ? { ...original, actorId: acting } : original;
  // Règle 616.1 : la réponse du joueur concerné relance l'action qui lui a posé la question, avec sa réponse.
  if (envelope.action.type === "chooseReplacement") {
    const pending = state.replacementChoice;
    if (!pending) return { ok: false, error: "Aucun choix d'effet de remplacement n'est en attente." };
    if (pending.playerId !== envelope.actorId) return { ok: false, error: `En attente du choix de ${state.players[pending.playerId]?.name ?? "un joueur"}.` };
    const { optionId } = envelope.action;
    if (!pending.options.some((o) => o.id === optionId)) return { ok: false, error: "Cet effet ne fait pas partie des choix possibles." };
    const base = cloneState(state);
    delete base.replacementChoice;
    const replay = applyActionWithAnswers(base, pending.envelope, [...pending.answers, optionId], extra);
    if (replay.ok) return replay;
    // Pendant une résolution, l'action annulée (un passage de priorité) reposerait la même question sans fin (#1237) : la question reste
    // posée sans la réponse impossible (118.3), tant qu'il en reste une autre.
    const reste = pending.options.filter((o) => o.id !== optionId);
    if (pending.envelope.action.type === "passPriority" && reste.length > 0) {
      const waiting = cloneState(state);
      const refus = reste.find((o) => o.id === "no" || o.id === "non" || o.id === "0");
      waiting.replacementChoice = { ...pending, options: reste, recommended: reste.some((o) => o.id === pending.recommended) ? pending.recommended : (refus ?? reste.at(-1)!).id };
      waiting.version += 1;
      log(waiting, null, `${state.players[pending.playerId]?.name ?? "Un joueur"} ne peut pas choisir « ${pending.options.find((o) => o.id === optionId)!.label} » (${replay.error}).`);
      return { ok: true, state: waiting };
    }
    // 733 : l'action interrompue par la question se révèle illégale (paiement impossible découvert après la question, #505) :
    // la partie revient au moment d'avant l'action, sans question en attente, au lieu de rester bloquée.
    base.version += 1;
    log(base, null, `${state.players[pending.envelope.actorId]?.name ?? "Un joueur"} ne peut pas aller au bout de son action (${replay.error}) : elle est annulée.`);
    return { ok: true, state: base };
  }
  // « Cast the copies if able » (Spelltwine) : pas de renoncement tant qu'un lancer est possible (101.3).
  if (envelope.action.type === "declineCast" && state !== V.dryState && state.pendingCast?.must && state.pendingCast.cardId === envelope.action.cardId && state.pendingCast.playerId === envelope.actorId && lancerObligatoire(state, envelope.actorId)) {
    return { ok: false, error: `Tu dois lancer ${cardName(state, state.cards[state.pendingCast.cardId]!)} : c'est possible.` };
  }
  return applyActionWithAnswers(state, envelope, [], extra);
}


/** Applique l'action ; si un effet de remplacement demande un choix (616.1), l'état garde la question et l'action attend. */
function applyActionWithAnswers(state: GameState, envelope: ActionEnvelope, answers: string[], extra?: ExtraHandlers): ActionResult {
  try {
    return runWithReplacementAnswers(answers, () => applyActionBody(state, envelope, extra));
  } catch (err) {
    if (!(err instanceof ReplacementChoiceNeeded)) throw err;
    // 800.4a : un joueur parti ne peut plus répondre (ses objets ont quitté la partie) : l'option recommandée est prise, sinon la partie reste bloquée.
    if (state.players[err.playerId]?.hasConceded && err.options.some((o) => o.id === err.recommended)) return applyActionWithAnswers(state, envelope, [...answers, err.recommended], extra);
    const waiting = cloneState(state);
    waiting.replacementChoice = { playerId: err.playerId, what: err.what, options: err.options, recommended: err.recommended, ...(err.kind === "choice" ? { kind: "choice" as const } : {}), ...(err.secret ? { secret: true } : {}), envelope, answers };
    waiting.version += 1;
    return { ok: true, state: waiting };
  }
}


function applyActionBody(state: GameState, envelope: ActionEnvelope, extra?: ExtraHandlers): ActionResult {
  // Essai sans copie (`refusalWithoutCopy`) : le réducteur lit l'état gelé lui-même, et s'arrête à sa première écriture.
  const draft = state === V.dryState ? state : cloneState(state);
  try {
    const actor = getPlayer(draft, envelope.actorId);
    if (actor.hasConceded && envelope.action.type !== "concede") {
      throw new ActionError(actor.lostReason ? "Tu as perdu cette partie." : "Tu as abandonné cette partie.");
    }
    if (!handlerFor(envelope.action.type, extra)) throw new ActionError("Action inconnue.");
    const choosingHands = playersChoosingOpeningHand(draft).length > 0;
    if (choosingHands && !OPENING_HAND_ACTIONS.has(envelope.action.type)) {
      throw new ActionError("La partie commence quand tout le monde a gardé sa main de départ.");
    }
    // 603.3 / 608.2g : les capacités déclenchées pendant une résolution qui fait lancer un sort (Guff Rewrites History, cascade…)
    // ne vont sur la pile, et leur ordre ne se choisit (603.3b), qu'à la fin de la résolution, quand un joueur recevrait la priorité :
    // pendant le lancer en attente, l'ordre attend (le lancer d'abord, puis l'ordre de toutes les capacités).
    const castFirst = !!draft.pendingCast && PENDING_CAST_ACTIONS.has(envelope.action.type);
    // Même chose pour le mana « any combination » en attente (Culling Ritual) : il se choisit pendant la résolution, avant l'ordre des capacités
    // déclenchées par ce qu'elle a détruit (sinon interblocage : l'ordre attend le mana, le mana attend l'ordre).
    const manaFirst = !!draft.pendingMana && MANA_CHOICE_ACTIONS.has(envelope.action.type);
    if (draft.triggerOrder?.length && !TRIGGER_ORDER_ACTIONS.has(envelope.action.type) && !castFirst && !manaFirst) {
      const waiting = draft.triggerOrder.map((o) => draft.players[o.playerId]!.name).join(", ");
      throw new ActionError(`En attente de l'ordre des capacités déclenchées de ${waiting}.`);
    }
    // 903.9a : le choix de zone de commandement est une action d'état, faite quand un joueur recevrait la priorité (704.3) :
    // pendant un lancer en attente de la résolution (608.2g), il attend la fin de celle-ci (sinon interblocage, #875).
    if (draft.commanderChoices?.length && !COMMANDER_CHOICE_ACTIONS.has(envelope.action.type) && !castFirst) {
      const waiting = [...new Set(draft.commanderChoices.map((c) => draft.players[draft.cards[c.cardId]!.ownerId]!.name))].join(", ");
      throw new ActionError(`En attente du choix de ${waiting} pour son commandant (zone de commandement).`);
    }
    if (draft.nameTypeChoice && !NAME_TYPE_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du choix de ${draft.players[draft.nameTypeChoice.playerId]!.name} (nom et type de créature pour ${cardName(draft, draft.cards[draft.nameTypeChoice.cardId]!)}).`);
    }
    if (draft.replacementChoice && !REPLACEMENT_CHOICE_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du choix de ${draft.players[draft.replacementChoice.playerId]!.name} pour l'ordre des effets de remplacement.`);
    }
    if (draft.pendingCast && !PENDING_CAST_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du lancer gratuit de ${draft.players[draft.pendingCast.playerId]!.name} (${cardName(draft, draft.cards[draft.pendingCast.cardId]!)}).`);
    }
    // 608.2g : plusieurs cartes à lancer pendant la même résolution par le même joueur (Jace, Architect of Thought −8) : il choisit l'ordre.
    if (draft.pendingCast && envelope.action.type === "castSpell" && envelope.action.cardId !== draft.pendingCast.cardId) {
      const pending = draft.pendingCast;
      const picked = envelope.action.cardId;
      const mine = (id: CardInstanceId) => (draft.cards[id]?.castPermission?.caster ?? pending.playerId) === envelope.actorId;
      if (pending.playerId === envelope.actorId && pending.queue?.includes(picked) && mine(picked)) {
        draft.pendingCast = { ...pending, cardId: picked, queue: [pending.cardId, ...pending.queue.filter((id) => id !== picked)] };
      }
    }
    if (draft.pendingCast && envelope.action.type === "castSpell" && (envelope.action.cardId !== draft.pendingCast.cardId || envelope.actorId !== draft.pendingCast.playerId)) {
      throw new ActionError("Lance d'abord la carte offerte par la capacité qui se résout, ou renonce-y.");
    }
    if (draft.pendingMana && !MANA_CHOICE_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du choix de mana de ${draft.players[draft.pendingMana.playerId]!.name} (${draft.pendingMana.sourceName}).`);
    }
    if (draft.legendChoices?.length && !LEGEND_CHOICE_ACTIONS.has(envelope.action.type)) {
      const waiting = [...new Set(draft.legendChoices.map((c) => draft.players[c.playerId]!.name))].join(", ");
      throw new ActionError(`En attente du choix de ${waiting} pour la règle des légendes.`);
    }
    // Miracle (702.94a) : la révélation se fait tout de suite ; toute autre action du joueur y renonce.
    if (actor.miracleOffer && envelope.action.type !== "revealMiracle") delete actor.miracleOffer;
    const offered = draft.pendingCast;
    handlerFor(envelope.action.type, extra)!(draft, actor, envelope.action as never);
    // 608.2g : le sort lancé pendant la résolution est devenu l'objet du dessus avant que les capacités déclenchées pendant cette
    // résolution ne soient mises sur la pile (603.3) : il passe sous celles qui y sont arrivées depuis l'offre.
    if (offered?.stackBefore && envelope.action.type === "castSpell" && envelope.action.cardId === offered.cardId) placeUnderNewTriggers(draft, offered.cardId, offered.stackBefore);
    // I Am Duskmourn : « If you do, abandon this scheme » : la fin de la même résolution, une fois le sort lancé.
    if (offered?.onCast && envelope.action.type === "castSpell" && envelope.action.cardId === offered.cardId && draft.cards[offered.cardId]?.zone === "stack") {
      const src = draft.cards[offered.onCast.sourceId];
      if (src) applySpellEffects(draft, src, offered.onCast.effects, [], []);
    }
    if (draft.commanderChoices) {
      // Un choix devient sans objet si la carte a changé de zone entre-temps, ou si son propriétaire a abandonné.
      draft.commanderChoices = draft.commanderChoices.filter((c) => {
        const card = draft.cards[c.cardId];
        return card && card.zone === c.zone && !draft.players[card.ownerId]!.hasConceded;
      });
      if (draft.commanderChoices.length === 0) delete draft.commanderChoices;
    }
    if (draft.triggerOrder) {
      draft.triggerOrder = draft.triggerOrder.filter((o) => !draft.players[o.playerId]!.hasConceded);
      if (draft.triggerOrder.length === 0) delete draft.triggerOrder;
    }
    if (choosingHands && playersChoosingOpeningHand(draft).length === 0) {
      finishRestart(draft);
      log(draft, null, "Tout le monde a gardé sa main : la partie commence.");
      log(draft, null, `Tour ${draft.turn.number} : c'est à ${activeNames(draft)}.`);
    }
    // Un lancer gratuit en attente reste valable tant que la carte est en exil, dans la main (« from your hand ») ou au cimetière avec sa permission (Torrential Gearhulk).
    // 800.4h : un choix que les règles confient au joueur parti (ordre des remplacements, 616.1) revient au joueur suivant dans l'ordre du tour ;
    // un choix secret (cartes de sa main) n'a plus d'objet.
    if (draft.replacementChoice && draft.players[draft.replacementChoice.playerId]!.hasConceded) {
      const gone = draft.replacementChoice.playerId;
      const at = draft.turnOrder.indexOf(gone);
      const next = [...draft.turnOrder.slice(at + 1), ...draft.turnOrder.slice(0, at)].find((id) => !draft.players[id]!.hasConceded);
      if (draft.replacementChoice.secret || !next) delete draft.replacementChoice;
      else {
        draft.replacementChoice = { ...draft.replacementChoice, playerId: next };
        log(draft, null, `${draft.players[gone]!.name} a quitté la partie : ${draft.players[next]!.name} fait son choix (« ${draft.replacementChoice.what} ») à sa place (800.4h).`);
      }
    }
    const pendingZone = draft.pendingCast ? draft.cards[draft.pendingCast.cardId]?.zone : undefined;
    if (draft.pendingCast && (draft.players[draft.pendingCast.playerId]!.hasConceded || (pendingZone !== "exile" && !(pendingZone === "hand" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromHand) && !(pendingZone === "library" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromLibrary) && !(pendingZone === "command" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromCommand) && !(pendingZone === "graveyard" && draft.cards[draft.pendingCast.cardId]?.castPermission)))) {
      const done = draft.pendingCast;
      delete draft.pendingCast;
      if (!draft.players[done.playerId]!.hasConceded) {
        // Le sort proposé vient d'être lancé : sa valeur de mana (X = 0, 202.3e) et son rang sont déduits de ce qui reste permis.
        const cast = draft.cards[done.cardId];
        // The Ur-Sphinx : une seule carte par joueur ; les autres cartes de ce propriétaire ne sont plus proposées.
        const ecartees = done.unParProprietaire && cast?.zone === "stack" ? (done.queue ?? []).filter((id) => draft.cards[id]?.ownerId === cast.ownerId) : [];
        for (const id of ecartees) if (draft.cards[id]?.castPermission) delete editCard(draft, id).castPermission;
        promoteCastQueue(draft, done.playerId, done.queue?.filter((id) => !ecartees.includes(id)), done.stackBefore, {
          ...(done.unParProprietaire ? { unParProprietaire: true } : {}),
          ...(done.totalMv !== undefined ? { totalMv: done.totalMv - (cast?.zone === "stack" ? (draft.cardData[cast.cardId]?.manaValue ?? 0) : 0) } : {}),
          ...(done.left !== undefined ? { left: done.left - (cast?.zone === "stack" ? 1 : 0) } : {}),
          ...(done.must ? { must: true } : {}),
        });
      }
      suiteDesCopies(draft, done, draft.cards[done.cardId]?.zone === "stack" ? done.cardId : undefined);
    }
    // 704.5e : les copies de cartes qui n'ont pas été lancées cessent d'exister à la fin de la résolution.
    if (offered && !draft.pendingCast) {
      for (const c of Object.values(draft.cards)) {
        if (!(c.castPermission?.copy || (c.spellCopy && c.isToken)) || c.zone !== "exile") continue;
        removeFromZone(draft, c);
        delete draft.cards[c.instanceId];
      }
    }
    if (!draft.pendingCast) offerRebound(draft);
    pruneDamagePending(draft);
    // 704.3 : pas d'action d'état au milieu d'une résolution (sauf si un joueur abandonne : 800.4a).
    const tourFini = !!draft.finDuTour && !enResolution(draft) && terminerLeTour(draft);
    if (draft.finDuCombat && !draft.finDuTour && !enResolution(draft)) terminerLeCombat(draft);
    if (!enResolution(draft) || envelope.action.type === "concede") checkStateBasedActions(draft);
    // Un joueur qui vient de perdre retire ses attaquants du combat (800.4a) : la répartition qui les attendait tombe.
    while (pruneDamagePending(draft)) checkStateBasedActions(draft);
    settleLeftChoices(draft);
    // 724.1f : ce qui s'est déclenché pendant la fin du tour va sur la pile au nettoyage, suivi d'une nouvelle étape de nettoyage.
    if (flushTriggers(draft) && tourFini) draft.turn.cleanupAgain = true;
    if (draft.sourcesDExilParties) romprLiensDExil(draft);
    if (envelope.action.type !== "passPriority") updatePriority(state, draft, actor);
    // Des capacités déclenchées à la résolution : le joueur actif reçoit la priorité.
    else if (draft.stack.length > 0 && !draft.priority) draft.priority = { playerId: turnDriverId(draft), passed: [] };
    // La pile s'est vidée sans résolution (800.4a : les sorts et capacités d'un joueur qui vient de perdre cessent d'exister) : plus
    // rien à passer, le tour reprend (sinon la priorité suivante « résolvait » une pile vide).
    else if (draft.stack.length === 0 && draft.priority && !draft.priority.pending) draft.priority = null;
    draft.version += 1;
    return { ok: true, state: draft };
  } catch (err) {
    if (err instanceof ActionError) return { ok: false, error: err.message };
    throw err;
  }
}


/** Les actions permises pendant le choix des mains de départ. */
const OPENING_HAND_ACTIONS = new Set<GameAction["type"]>([
  "mulligan",
  "bottomMulligan",
  "keepHand",
  "forceKeep",
  "concede",
  "setPriorityStops",
  "rollDie",
]);


/** Les actions permises tant que des capacités déclenchées attendent leur ordre (règle 603.3b). */
const TRIGGER_ORDER_ACTIONS = new Set<GameAction["type"]>(["orderTriggers", "commanderZone", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const PENDING_CAST_ACTIONS = new Set<GameAction["type"]>(["castSpell", "declineCast", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const REPLACEMENT_CHOICE_ACTIONS = new Set<GameAction["type"]>(["chooseReplacement", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const NAME_TYPE_ACTIONS = new Set<GameAction["type"]>(["chooseNameType", "keepLegend", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const MANA_CHOICE_ACTIONS = new Set<GameAction["type"]>(["chooseMana", "commanderZone", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const LEGEND_CHOICE_ACTIONS = new Set<GameAction["type"]>(["keepLegend", "chooseNameType", "commanderZone", "orderTriggers", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

const COMMANDER_CHOICE_ACTIONS = new Set<GameAction["type"]>(["commanderZone", "orderTriggers", "concede", "setPriorityStops", "setAutoPass", "rollDie"]);

export const handlers: { [T in GameAction["type"]]: Handler<T> } = {
  ...actions_partie,
  ...actions_combat,
  ...actions_jeu,
  ...actions_lancer,
  ...actions_divers,
};
