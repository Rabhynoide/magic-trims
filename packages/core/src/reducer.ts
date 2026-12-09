import { cloneState } from "./etat-copie.js";
import { activeTurnControl, controlledToAct } from "./clock.js";
import { MANUAL_ACTIONS, type ActionEnvelope, type GameAction, type ManaSource } from "./actions.js";
import { counterKey, counterLabel } from "./counters.js";
import { classLevelText, isClassText, PROTECTION_COLOR_OF_CHOICE, ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED, mustBeBlockedBySubtype, DETAINED, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, CANT_BE_REGENERATED } from "./text.js";
import { nextRandom, shuffleInPlace } from "./rng.js";
import { reduceGenericCost, subtractManaCost } from "./activated.js";
import { eliminationReason, isActivePlayer, lifeSharers, areTeammates, teamOf, playersChoosingOpeningHand, turnDriverId } from "./modes.js";
import { type CostSymbol, type ManaPool, MANA_LABELS, emptyPool, formatMana, manaRestrictionLabel, isManaType, manaOptionsDetailed, type ManaOption, type ManaRestriction, grantedManaAbility, manaTapEffect, manaTapSourceFits, type ManaTapEffect, MANA_TYPES, parseManaCost, payFromPool, type ManaNeed, type ManaType } from "./mana.js";
import { parseSpellEffects, cardSupport, isLegalTarget, targetSetError, expandTargetSpecs, parseToken, specAt, matchesPermanent, matchesCardInHand, resolveAmount, type Amount, type AdditionalCost, spellEffectsOf, flattenModes, modesAtCast, modesCost, modesMax, modesTargeted, auraTarget, permanentLabel, type Effect, type ExchangeRelation, type SpellEffects, type Target, type TargetSpec, type Who, type VillainWho, type VillainFacing, type TokenSpec, graveyardLabel, type CopyExcept, type DigPick, typeLineMatches, printedAdditionalCost } from "./effects.js";
import { parsePermanentFilter } from "./effects-filters.js";
import { abilitiesOf, abilitiesOfCard, colorsOfCost, manaValueOfCost, triggerConditionHolds, ifStateHolds, conditionMatches, parsePermanentAbilities, sagaChapters, stackAbilityEffects, stackTrigger, type TriggeredAbility, type TriggerEvent, type TriggerCondition } from "./triggers.js";
import { type GraveyardReplace, hasReadAhead, playsTopRevealed, impendingInfo, graveyardCounterCost, hasSuspend, isSuspended, unlockReduction, counterRemovalLocked, spellTypeLineFor, activeDamageRedirects, redirectApplies, chosenSourceMatches, goadersOf, staticConditionHolds, attackTaxPerCreature, attackTaxFor, cantGainLife, drawsLimitedToOne, countersForbiddenOn, playersCantGetCounters, noLoseAtZeroLife, extraTurnSkippedBy, lifeLossMultiplier, cantPlayLands, landsFromGraveyard, flashAllowed, selfFlashCost, castWhenError, castTimingRestriction, consumeFlashGrant, castRestriction, doesntUntap, untapDuringOthers, entersTapped, entersTappedByOthers, extraEnterCounters, enterAsByOthers, entersTappedStatic, entersInstead, entersWithCounters, morphInfo, faceUpCost, suspendInfo, kickerInfo, kickConditionHolds, flashbackCost, disturbCost, escapeGranted, escapeCost, canAttackAsThoughHaste, abilitiesAsThoughHaste, looksAtTop, topPlayOption, graveyardPlayOption, landPlaysAllowed, entersUntappedChoice, hasNoMaxHandSize, maxHandSizeOf, maxOneCreature, maxOneAttacksPlayer, mayStayTapped, loyaltyActivationsAllowed, modifyDamage, skipsDrawStep, staticsOf, staticsOfData, cardTypeLine, lostPrintedAbilities, isCreatureSubtype, type DamageSource, evokeOptions, type EvokeCost, chooseTypeOf, choosePlayersOf, searchHijacker, chooseOptionsOf, foretellCost, foretellCostFor, plotCost, miracleCostFor, grantedAltCosts, grantedSpellKeywords, mayExert, hasEnlist, spliceCost, prototypeInfo, aftermathFace, isChangeling, madnessCost, casualtyPower, keywordAltCost, mutateTarget, colorsAmongPermanents, costReductions, selfCostReduction, striveExtraCost, mostCommonCreatureType, hasCreatureType, typeLineHasCreatureType, sharesCreatureType, cantBeCountered, legendRuleApplies, grantedTo, enterAsCopyOf, crewCost, crewPower, abilityCostReduction, combatDuties, countValue, sourceLastKnown , rawStaticsOf } from "./statics.js";
import { DUNGEON_TEXTS, INITIATIVE_TEXT, VENTURE_DUNGEONS, dungeonRooms, roomTriggerText } from "./dungeons.js";
import { addContinuousEffect, withEffectSource, withLayerScope, parseTypeLine, characteristics, characteristicsBeforePT, effectiveControllers, endEffectsUntilTurnOf, endTurnEffects, grantedAbilityTexts, forgetEffectsOn, layeredAbilityLines, nextTimestamp, pruneContinuousEffects, textBoxOf } from "./layers.js";
import type { ReplaceWho } from "./life-draw-replace.js";
import { askReplacementChoice, ReplacementChoiceNeeded, resolveReplacements, runWithReplacementAnswers, type Replacement } from "./replacement.js";
import { hasUmbraArmor, blockRestriction, cantAttackAlone, cantBlockAlone, maxBlockersOf, minBlockersOf, protectedFromObject, canAttack, defenderBlocksAttack, canBlock, cantAttack, cantAttackPlayer, cantBlock, colorsOf, creatureStats, hasKeyword, hasLethalDamage, isCreature, lethalDamage, type CombatState } from "./combat.js";
import { MAX_HAND_SIZE, STEP_LABELS, STEP_PHRASES, TURN_STEPS, isTurnStep, stepIndex, type TurnStep } from "./turn.js";
import {
  HIDDEN_ORDERED_ZONES,
  PUBLIC_ZONES,
  type CardData,
  type CardInstance,
  type CardInstanceId,
  type CastRecord,
  type EffectDuration,
  type FaceDownAs,
  type GameState,
  type DrawShield,
  type PlayerId,
  type PendingAdvance,
  type PlayerState,
  type PriorityStops,
  type Zone,
} from "./types.js";
import { applyRetraitEffect } from "./spell-exec/retrait.js";
import { applyBibliothequeEffect } from "./spell-exec/bibliotheque.js";
import { applyLancerJouerEffect } from "./spell-exec/lancer-jouer.js";
import { applyCopiesEffect } from "./spell-exec/copies.js";
import { applyJetonsMarqueursEffect } from "./spell-exec/jetons-marqueurs.js";
import { applyManaEffect } from "./spell-exec/mana.js";
import { applyBlessuresVieEffect } from "./spell-exec/blessures-vie.js";
import { applyModificationsEffect } from "./spell-exec/modifications.js";
import { applyTourCombatEffect } from "./spell-exec/tour-combat.js";
import { countThisWay, makeEffectContext, type EffectContext, type MoveRecord } from "./spell-exec/context.js";

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };

/** Erreur de validation d'une action ; son message est affiché au joueur. */
export class ActionError extends Error {}

/** Actions qui restent celles de leur auteur pendant un tour contrôlé : abandonner (le contrôleur ne peut pas faire abandonner le joueur contrôlé) et ses propres arrêts. */
const PERSONAL_ACTIONS = new Set<GameAction["type"]>(["concede", "setPriorityStops", "stayTapped"]);

/**
 * Le dernier essai à blanc réussi sur un état (`tryAction`, le bot essaie ses coups avant de jouer) : quand l'action
 * essayée est ensuite jouée pour de bon sur le même état, son résultat sert tel quel au lieu d'être recalculé. Le
 * réducteur est une fonction pure de l'état et de l'action : le résultat est le même. Il ne sert qu'une fois
 * (l'appelant peut ensuite modifier l'état reçu).
 */
const lastTry = new WeakMap<GameState, { key: string; result: ActionResult }>();

/** L'état gelé sur lequel le réducteur essaie une action sans copie (`refusalWithoutCopy`). */
let dryState: GameState | null = null;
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
  if (!STRICT_MODE || dryState !== null || !Object.isFrozen(state) || envelope.action.type === "chooseReplacement") return null;
  dryState = state;
  try {
    const result = applyAction(state, envelope);
    return result.ok ? null : result.error;
  } catch {
    return null;
  } finally {
    dryState = null;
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
 * Applique une action à la partie. Ne modifie jamais `state` : retourne un
 * nouvel état, ou une erreur si l'action est refusée.
 */
export function applyAction(state: GameState, original: ActionEnvelope): ActionResult {
  const tried = state === dryState ? undefined : lastTry.get(state);
  if (tried) {
    lastTry.delete(state);
    if (tried.key === JSON.stringify(original)) return tried.result;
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
    return applyActionWithAnswers(base, pending.envelope, [...pending.answers, optionId]);
  }
  return applyActionWithAnswers(state, envelope, []);
}

/** Applique l'action ; si un effet de remplacement demande un choix (616.1), l'état garde la question et l'action attend. */
function applyActionWithAnswers(state: GameState, envelope: ActionEnvelope, answers: string[]): ActionResult {
  try {
    return runWithReplacementAnswers(answers, () => applyActionBody(state, envelope));
  } catch (err) {
    if (!(err instanceof ReplacementChoiceNeeded)) throw err;
    const waiting = cloneState(state);
    waiting.replacementChoice = { playerId: err.playerId, what: err.what, options: err.options, recommended: err.recommended, ...(err.kind === "choice" ? { kind: "choice" as const } : {}), ...(err.secret ? { secret: true } : {}), envelope, answers };
    waiting.version += 1;
    return { ok: true, state: waiting };
  }
}

function applyActionBody(state: GameState, envelope: ActionEnvelope): ActionResult {
  // Essai sans copie (`refusalWithoutCopy`) : le réducteur lit l'état gelé lui-même, et s'arrête à sa première écriture.
  const draft = state === dryState ? state : cloneState(state);
  try {
    const actor = getPlayer(draft, envelope.actorId);
    if (actor.hasConceded && envelope.action.type !== "concede") {
      throw new ActionError(actor.lostReason ? "Tu as perdu cette partie." : "Tu as abandonné cette partie.");
    }
    if (draft.settings.autoOnly && MANUAL_ACTIONS.has(envelope.action.type)) {
      throw new ActionError("Tous les decks sont gérés automatiquement : le jeu manuel est désactivé pour cette partie.");
    }
    const choosingHands = playersChoosingOpeningHand(draft).length > 0;
    if (choosingHands && !OPENING_HAND_ACTIONS.has(envelope.action.type)) {
      throw new ActionError("La partie commence quand tout le monde a gardé sa main de départ.");
    }
    if (draft.triggerOrder?.length && !TRIGGER_ORDER_ACTIONS.has(envelope.action.type)) {
      const waiting = draft.triggerOrder.map((o) => draft.players[o.playerId]!.name).join(", ");
      throw new ActionError(`En attente de l'ordre des capacités déclenchées de ${waiting}.`);
    }
    if (draft.commanderChoices?.length && !COMMANDER_CHOICE_ACTIONS.has(envelope.action.type)) {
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
    handlers[envelope.action.type](draft, actor, envelope.action as never);
    // 608.2g : le sort lancé pendant la résolution est devenu l'objet du dessus avant que les capacités déclenchées pendant cette
    // résolution ne soient mises sur la pile (603.3) : il passe sous celles qui y sont arrivées depuis l'offre.
    if (offered?.stackBefore && envelope.action.type === "castSpell" && envelope.action.cardId === offered.cardId) placeUnderNewTriggers(draft, offered.cardId, offered.stackBefore);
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
      log(draft, null, "Tout le monde a gardé sa main : la partie commence.");
      log(draft, null, `Tour ${draft.turn.number} : c'est à ${activeNames(draft)}.`);
    }
    // Le joueur qui devait choisir l'ordre a abandonné : la question n'a plus d'objet.
    // Un lancer gratuit en attente reste valable tant que la carte est en exil, dans la main (« from your hand ») ou au cimetière avec sa permission (Torrential Gearhulk).
    if (draft.replacementChoice && draft.players[draft.replacementChoice.playerId]!.hasConceded) delete draft.replacementChoice;
    const pendingZone = draft.pendingCast ? draft.cards[draft.pendingCast.cardId]?.zone : undefined;
    if (draft.pendingCast && (draft.players[draft.pendingCast.playerId]!.hasConceded || (pendingZone !== "exile" && !(pendingZone === "hand" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromHand) && !(pendingZone === "library" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromLibrary) && !(pendingZone === "graveyard" && draft.cards[draft.pendingCast.cardId]?.castPermission)))) {
      const done = draft.pendingCast;
      delete draft.pendingCast;
      if (!draft.players[done.playerId]!.hasConceded) promoteCastQueue(draft, done.playerId, done.queue);
    }
    if (!draft.pendingCast) offerRebound(draft);
    pruneDamagePending(draft);
    checkStateBasedActions(draft);
    // Un joueur qui vient de perdre retire ses attaquants du combat (800.4a) : la répartition qui les attendait tombe.
    while (pruneDamagePending(draft)) checkStateBasedActions(draft);
    settleLeftChoices(draft);
    flushTriggers(draft);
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
const TRIGGER_ORDER_ACTIONS = new Set<GameAction["type"]>(["orderTriggers", "commanderZone", "concede", "setPriorityStops", "rollDie"]);
const PENDING_CAST_ACTIONS = new Set<GameAction["type"]>(["castSpell", "declineCast", "concede", "setPriorityStops", "rollDie"]);
const REPLACEMENT_CHOICE_ACTIONS = new Set<GameAction["type"]>(["chooseReplacement", "concede", "setPriorityStops", "rollDie"]);
const NAME_TYPE_ACTIONS = new Set<GameAction["type"]>(["chooseNameType", "concede", "setPriorityStops", "rollDie"]);
const MANA_CHOICE_ACTIONS = new Set<GameAction["type"]>(["chooseMana", "concede", "setPriorityStops", "rollDie"]);
const LEGEND_CHOICE_ACTIONS = new Set<GameAction["type"]>(["keepLegend", "commanderZone", "orderTriggers", "concede", "setPriorityStops", "rollDie"]);
const COMMANDER_CHOICE_ACTIONS = new Set<GameAction["type"]>(["commanderZone", "orderTriggers", "concede", "setPriorityStops", "rollDie"]);

type Handler<T extends GameAction["type"]> = (
  g: GameState,
  actor: PlayerState,
  action: Extract<GameAction, { type: T }>,
) => void;

const handlers: { [T in GameAction["type"]]: Handler<T> } = {
  draw(g, actor, { count }) {
    assertCount(count);
    drawCards(g, actor, count);
  },

  shuffleLibrary(g, actor) {
    shuffleLibrary(g, actor);
    log(g, actor.id, `${actor.name} mélange sa bibliothèque.`);
  },

  mulligan(g, actor) {
    const choosing = playersChoosingOpeningHand(g).length > 0;
    if (choosing && actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    // Sans règles imposées, le mulligan reste libre (contournement).
    if (!choosing && g.settings.enforceRules) throw new ActionError("Le mulligan se fait seulement en début de partie.");
    for (const id of [...actor.zones.hand]) moveCardTo(g, id, "library", "top");
    shuffleLibrary(g, actor);
    for (let i = 0; i < 7 && actor.zones.library.length > 0; i++) {
      moveCardTo(g, actor.zones.library[0]!, "hand", "top");
    }
    actor.mulligans += 1;
    const toBottom = Math.min(
      actor.zones.hand.length,
      Math.max(0, actor.mulligans - (g.settings.freeFirstMulligan ? 1 : 0)),
    );
    actor.mulliganBottom = toBottom;
    log(
      g,
      actor.id,
      toBottom > 0
        ? `${actor.name} prend un mulligan et doit mettre ${plural(toBottom, "carte")} au-dessous de sa bibliothèque.`
        : `${actor.name} prend un mulligan gratuit.`,
    );
  },

  bottomMulligan(g, actor, { cardIds }) {
    const count = actor.mulliganBottom;
    if (count === 0) throw new ActionError("Tu n'as pas de cartes à mettre au-dessous après un mulligan.");
    if (new Set(cardIds).size !== cardIds.length || cardIds.length !== count) {
      throw new ActionError(`Choisis exactement ${plural(count, "carte")} de ta main.`);
    }
    for (const id of cardIds) {
      if (!actor.zones.hand.includes(id)) throw new ActionError("Choisis des cartes de ta main.");
    }
    for (const id of cardIds) moveCardTo(g, id, "library", "bottom");
    actor.mulliganBottom = 0;
    if (actor.handKept === false) actor.handKept = true;
    log(g, actor.id, `${actor.name} garde sa main et met ${plural(count, "carte")} au-dessous de sa bibliothèque.`);
  },

  keepHand(g, actor) {
    if (actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    if (actor.mulliganBottom > 0) {
      throw new ActionError(`Choisis d'abord ${plural(actor.mulliganBottom, "carte")} à mettre au-dessous de ta bibliothèque.`);
    }
    actor.handKept = true;
    log(g, actor.id, `${actor.name} garde sa main (${plural(actor.zones.hand.length, "carte")}).`);
  },

  forceKeep(g, actor, { playerId }) {
    const target = getPlayer(g, playerId);
    if (target.handKept !== false || target.hasConceded) throw new ActionError(`${target.name} a déjà gardé sa main.`);
    // Cartes à mettre au-dessous après un mulligan : les plus chères.
    const count = target.mulliganBottom;
    if (count > 0) {
      const bottom = [...target.zones.hand]
        .sort((a, b) => manaValueOfCost(g.cardData[g.cards[b]!.cardId]?.manaCost ?? "") - manaValueOfCost(g.cardData[g.cards[a]!.cardId]?.manaCost ?? ""))
        .slice(0, count);
      for (const id of bottom) moveCardTo(g, id, "library", "bottom");
      target.mulliganBottom = 0;
    }
    target.handKept = true;
    log(
      g,
      actor.id,
      `${actor.name} fait garder sa main à ${target.name} (${plural(target.zones.hand.length, "carte")}${count > 0 ? `, ${plural(count, "carte")} au-dessous de sa bibliothèque` : ""}).`,
    );
  },

  discardToHandSize(g, actor, { cardIds }) {
    const count = handSizeDiscards(g, actor.id);
    if (count === 0) throw new ActionError("Tu n'as pas de cartes à défausser pour la taille maximale de main.");
    if (new Set(cardIds).size !== cardIds.length || cardIds.length !== count) {
      throw new ActionError(`Choisis exactement ${plural(count, "carte")} de ta main à défausser.`);
    }
    for (const id of cardIds) {
      if (!actor.zones.hand.includes(id)) throw new ActionError("Choisis des cartes de ta main.");
    }
    for (const id of cardIds) discardCard(g, id);
    log(g, actor.id, `${actor.name} défausse ${plural(count, "carte")} (taille maximale de main).`);
    // Le joueur passait son tour : une fois tout le monde à 7 cartes, le tour suivant commence.
    if (activePlayers(g).every((p) => handSizeDiscards(g, p.id) === 0)) passTurn(g, actor);
  },

  moveTopOfLibrary(g, actor, { count, to, faceDown }) {
    assertCount(count);
    const moved: CardInstance[] = [];
    for (let i = 0; i < count && actor.zones.library.length > 0; i++) {
      moved.push(moveCardTo(g, actor.zones.library[0]!, to, "top", { faceDown }));
    }
    const visible = PUBLIC_ZONES.has(to) && !faceDown;
    const names = visible ? ` : ${moved.map((c) => cardName(g, c)).join(", ")}` : "";
    log(
      g,
      actor.id,
      `${actor.name} met ${plural(moved.length, "carte")} du dessus de sa bibliothèque ${zoneTo(to)}${names}.`,
    );
  },

  lookAtLibraryTop(g, actor, { count }) {
    assertCount(count);
    for (const id of actor.zones.library.slice(0, count)) {
      addRevealed(g.cards[id]!, [actor.id]);
    }
    log(g, actor.id, `${actor.name} regarde les ${count} cartes du dessus de sa bibliothèque.`);
  },

  revealLibraryTop(g, actor, { count }) {
    assertCount(count);
    const ids = actor.zones.library.slice(0, count);
    for (const id of ids) addRevealed(g.cards[id]!, g.turnOrder);
    log(
      g,
      actor.id,
      `${actor.name} révèle le dessus de sa bibliothèque : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`,
    );
  },

  moveCard(g, actor, { cardId, to, controllerId, position, tapped, faceDown, force }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (controllerId !== undefined) getPlayer(g, controllerId);
    const from = card.zone;
    if (
      g.settings.enforceRules &&
      !force &&
      (from === "hand" || from === "command") &&
      (to === "battlefield" || to === "stack")
    ) {
      throw new ActionError(
        "Joue cette carte avec un double-clic : le moteur vérifie le moment et paie le coût. Pour un effet qui la met directement en jeu, passe par son menu (clic droit).",
      );
    }
    const wasVisible = isVisibleToAll(card);
    const moved = moveCardTo(g, cardId, to, position ?? "top", { controllerId, tapped, faceDown });
    const nowVisible = g.cards[moved.instanceId] ? isVisibleToAll(moved) : PUBLIC_ZONES.has(to);
    const label = wasVisible || nowVisible ? cardName(g, moved) : "une carte";
    const owner = g.players[moved.ownerId]!;
    const whose = owner.id === actor.id ? "" : ` ${deName(owner.name)}`;
    log(g, actor.id, `${actor.name} déplace ${label}${whose} ${zoneFrom(from)} ${zoneTo(to)}.`);
  },

  setTapped(g, actor, { cardIds, tapped }) {
    const names: string[] = [];
    for (const id of cardIds) {
      const card = getCard(g, id);
      assertCanHandle(g, actor, card);
      if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents s'engagent.");
      if (tapped) tapCard(g, card);
      else untap(g, card, { ignoreStun: true });
      names.push(cardName(g, card));
    }
    log(g, actor.id, `${actor.name} ${tapped ? "engage" : "dégage"} ${names.join(", ")}.`);
  },

  unlockDoor(g, actor, { cardId, door }) {
    const card = getCard(g, cardId);
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur d'une Salle déverrouille ses portes.");
    const price = unlockCost(g, card, door);
    if (!price) throw new ActionError("Cette porte n'est pas une porte verrouillée d'une Salle.");
    // 709.5e : action spéciale, quand on a la priorité, pile vide, pendant une phase principale de son tour.
    if (g.settings.enforceRules) {
      assertSorceryTiming(g, actor, "déverrouiller une porte");
      if (g.stack.length > 0) throw new ActionError("Tu ne peux déverrouiller une porte que si la pile est vide.");
    }
    const base = g.cardData[card.originalCardId ?? card.cardId]!;
    const doorName = base.faces![door]!.name;
    payMana(g, actor, price.cost, 0, -price.reduction, card.instanceId, `déverrouiller ${doorName}`);
    const unlocked: [boolean, boolean] = [...(card.unlocked ?? [false, false])] as [boolean, boolean];
    const wasFull = unlocked[0] && unlocked[1];
    unlocked[door] = true;
    setRoomDoors(g, card, unlocked);
    log(g, actor.id, `${actor.name} déverrouille ${doorName}${price.reduction > 0 ? ` (coût réduit de {${price.reduction}})` : ""}.`);
    emit(g, { type: "doorUnlocked", playerId: actor.id, cardId: card.instanceId, door, full: !wasFull && unlocked[0] && unlocked[1] });
  },

  payLifeForMana(g, actor) {
    if (actor.lifeForMana !== g.turn.number) throw new ActionError("Aucun effet ne te permet de payer des PV pour du mana ce tour.");
    // 119.4 : on ne peut payer des PV qu'en en ayant assez.
    if (actor.life < 1) throw new ActionError("Tu n'as pas assez de points de vie.");
    payLife(g, actor, 1);
    actor.manaPool.C += 1;
    log(g, actor.id, `${actor.name} paie 1 PV et ajoute {C}.`);
  },

  tapForMana(g, actor, { cardId, choice }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents produisent du mana.");
    if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
    const mute = grantedTo(g, card).keywords;
    if (mute.includes(DETAINED) || mute.includes(CANT_ACTIVATE)) throw new ActionError(`${cardName(g, card)} ne peut pas activer de capacité.`);
    const options = cardManaOptions(g, card);
    if (options.length === 0) {
      throw new ActionError(`Le moteur ne sait pas quel mana produit ${cardName(g, card)} : ajoute-le à la main.`);
    }
    if (options.length > 1 && choice === undefined) throw new ActionError("Choisis le mana à produire.");
    tapForMana(g, actor, card, choice ?? 0);
  },

  declareAttackers(g, actor, { attackers }) {
    assertActive(g, actor);
    if (g.turn.step !== "declareAttackers" || !g.combat) {
      throw new ActionError("Les attaquants se déclarent à l'étape de déclaration des attaquants.");
    }
    if (g.combat.attackersDeclared) throw new ActionError("Les attaquants sont déjà déclarés.");
    assertStackEmpty(g);
    // Vérifications en lecture seule : une portée de couches pour toutes (chaque créature est relue par chaque règle).
    withLayerScope(g, () => {
      const seen = new Set<CardInstanceId>();
      for (const { cardId, defender, permanent, exert, enlist } of attackers) {
        const card = getCard(g, cardId);
        const name = cardName(g, card);
        if (seen.has(cardId)) throw new ActionError(`${name} est déclaré deux fois.`);
        if (exert && !mayExert(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} ne peut pas être épuisé en attaquant.`);
        if (enlist !== undefined) {
          // Enrôlement (702.154a, 508.1g) : une créature dégagée que l'on contrôle, qui n'attaque pas, avec la célérité ou contrôlée depuis le début du tour.
          if (!hasEnlist(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} n'a pas l'enrôlement.`);
          const other = g.cards[enlist];
          if (!other || other.zone !== "battlefield" || other.controllerId !== actor.id || !isCreature(g, other)) throw new ActionError("Enrôlement : il faut une de tes créatures.");
          if (other.instanceId === cardId) throw new ActionError("Une créature ne peut pas s'enrôler elle-même (702.154c).");
          if (other.tapped) throw new ActionError(`Enrôlement : ${cardName(g, other)} est engagé(e).`);
          if (attackers.some((a) => a.cardId === enlist)) throw new ActionError(`Enrôlement : ${cardName(g, other)} attaque déjà.`);
          if (attackers.filter((a) => a.enlist === enlist).length > 1) throw new ActionError(`Enrôlement : ${cardName(g, other)} ne peut être engagé(e) qu'une fois.`);
          if (other.summoningSick && !hasKeyword(g, other, "Haste")) throw new ActionError(`Enrôlement : ${cardName(g, other)} vient d'arriver (mal d'invocation).`);
        }
        seen.add(cardId);
        if (card.zone !== "battlefield" || !isActivePlayer(g, card.controllerId)) {
          throw new ActionError(`${name} n'est pas une de tes créatures sur le champ de bataille.`);
        }
        if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
        if (card.tapped) throw new ActionError(`${name} est engagé.`);
        if (card.summoningSick && !hasKeyword(g, card, "Haste") && !canAttackAsThoughHaste(g, card)) {
          throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
        }
        if (defenderBlocksAttack(g, card)) throw new ActionError(`${name} a le défenseur et ne peut pas attaquer.`);
        if (cantAttack(g, card)) throw new ActionError(`${name} ne peut pas attaquer.`);
        const target = getPlayer(g, defender);
        if (target.hasConceded) throw new ActionError(`${target.name} a abandonné.`);
        if (isActivePlayer(g, defender)) throw new ActionError("On n'attaque pas son propre camp.");
        if (permanent) {
          const pw = g.cards[permanent];
          if (!pw || pw.zone !== "battlefield") throw new ActionError("Cette cible d'attaque n'est plus sur le champ de bataille.");
          const owner = permanentDefender(g, pw);
          if (owner === null) throw new ActionError(`${cardName(g, pw)} n'est ni un planeswalker ni une bataille : on ne peut pas l'attaquer.`);
          if (owner !== defender) throw new ActionError(`${cardName(g, pw)} est défendu(e) par ${getPlayer(g, owner).name}.`);
        }
        const forbidden = cantAttackPlayer(g, card, defender);
        if (forbidden) throw new ActionError(`${name} ne peut pas attaquer ${target.name}. ${forbidden}`);
      }
      // « ~ can't attack alone » (508.1c) : une autre créature doit aussi attaquer.
      if (g.settings.enforceRules && attackers.length === 1) {
        const solo = g.cards[attackers[0]!.cardId];
        if (solo && cantAttackAlone(g, solo)) throw new ActionError(`${cardName(g, solo)} ne peut pas attaquer seule.`);
      }
      if (g.settings.enforceRules && attackers.length > 1 && maxOneCreature(g, true)) throw new ActionError("Une seule créature peut attaquer à chaque combat.");
      // Judoon Enforcers (508.1c) : au plus une créature attaque ce joueur (ses planeswalkers et batailles ne comptent pas).
      if (g.settings.enforceRules) {
        for (const id of new Set(attackers.map((a) => a.defender))) {
          if (attackers.filter((a) => a.defender === id && !a.permanent).length > 1 && maxOneAttacksPlayer(g, id)) throw new ActionError(`Une seule créature peut attaquer ${g.players[id]!.name} à chaque combat.`);
        }
      }
      // Gideon Jura (508.1d) : les créatures qui le peuvent attaquent le planeswalker désigné.
      if (g.settings.enforceRules) {
        {
          for (const id of actor.zones.battlefield) {
            const c = g.cards[id]!;
            const forced = forcedAttackFor(g, actor.id, id);
            if (!forced) continue;
            if (!canAttack(g, c) || cantAttackPlayer(g, c, forced.controllerId) || attackTaxPerCreature(g, forced.controllerId, true) > 0) continue;
            if (!attackers.some((a) => a.cardId === id && a.permanent === forced.instanceId)) throw new ActionError(`${cardName(g, c)} doit attaquer ${cardName(g, forced)} si elle le peut.`);
          }
        }
      }
      // Provocation : la créature doit attaquer, et un autre joueur que celui qui l'a provoquée si elle le peut.
      if (g.settings.enforceRules) {
        const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
        for (const id of actor.zones.battlefield) {
          const c = g.cards[id]!;
          const goaders = goadersOf(g, c);
          if (!goaders.length || !canAttack(g, c)) continue;
          // Queen Mother Ramonda : seulement les joueurs que la créature a le droit d'attaquer.
          // Une taxe d'attaque n'est jamais obligatoire (508.1d) : un adversaire qui en impose une ne compte pas.
          const allowed = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0);
          if (allowed.length === 0) continue;
          const declared = attackers.find((a) => a.cardId === id);
          const name = cardName(g, c);
          if (!declared) {
            // 508.1d : si une seule créature peut attaquer, une autre créature obligée d'attaquer remplit déjà l'obligation maximale.
            if (maxOneCreature(g, true) && attackers.some((a) => { const o = g.cards[a.cardId]!; return goadersOf(g, o).length > 0 || combatDuties(g, o).has(ATTACKS_EACH_COMBAT); })) continue;
            throw new ActionError(`${name} est provoqué(e) : elle doit attaquer.`);
          }
          const others = allowed.filter((f) => !goaders.includes(f));
          // 508.1d : l'obligation est remplie au maximum. Une limite par défenseur (Judoon Enforcers) peut empêcher d'envoyer
          // toutes les créatures provoquées vers un autre joueur que celui qui les a provoquées : seul le surplus évitable est refusé.
          if (others.length > 0 && goaders.includes(declared.defender) && !goadViolationUnavoidable(g, actor, attackers, foes)) {
            throw new ActionError(`${name} est provoqué(e) : elle doit attaquer un autre joueur que ${names(goaders.map((p) => g.players[p]!))}.`);
          }
        }
      }
      // « Attacks each combat if able » (508.1d) : la créature attaque si elle le peut ; une taxe d'attaque n'est jamais obligatoire.
      if (g.settings.enforceRules) {
        const breach = attackDutyBreach(g, actor, attackers.map((a) => a.cardId));
        if (breach) throw new ActionError(`${cardName(g, breach)} attaque à chaque combat si elle le peut.`);
      }
    });
    // Taxes d'attaque (Ghostly Prison, Propaganda…) : payées d'office, en engageant des terrains au besoin.
    if (g.settings.enforceRules) {
      let tax = 0;
      let taxMana = "";
      for (const { defender, permanent } of attackers) {
        const t = attackTaxFor(g, defender, !!permanent && /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[permanent]!)));
        tax += t.generic;
        taxMana += t.mana;
      }
      if (tax > 0 || taxMana) {
        // Norn's Annex : {W/P} se paie avec {W} ou 2 points de vie (107.4f).
        const paid = payMana(g, actor, taxMana, 0, tax, undefined, `attaquer (taxe de ${taxMana}${tax > 0 ? `{${tax}}` : ""})`);
        log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : ""}${paid.life > 0 ? `${paid.spent.length > 0 ? " et " : ""}${paid.life} PV` : ""} pour attaquer.`);
      }
    }
    const combat = g.combat;
    combat.attackersDeclared = true;
    combat.attackTargets ??= {};
    if (attackers.length > 0) g.players[g.turn.activePlayerId]!.attackedTurn = g.turn.number;
    if (attackers.length > 0) {
      const me = g.players[g.turn.activePlayerId]!;
      const before = me.attackedPlayersTurn?.turn === g.turn.number ? me.attackedPlayersTurn.ids : [];
      const creatures = (me.attackedPlayersTurn?.turn === g.turn.number ? (me.attackedPlayersTurn.creatures ?? 0) : 0) + attackers.length;
      me.attackedPlayersTurn = { turn: g.turn.number, ids: [...new Set([...before, ...attackers.filter((a) => !a.permanent).map((a) => a.defender)])], creatures };
    }
    for (const { cardId, defender, permanent, exert } of attackers) {
      combat.attackers[cardId] = defender;
      (combat.declared ??= []).push(cardId);
      if (permanent) combat.attackTargets[cardId] = permanent;
      const card = g.cards[cardId]!;
      card.attackedTurn = g.turn.number;
      card.attackedPlayers = { turn: g.turn.number, ids: [...(card.attackedPlayers?.turn === g.turn.number ? card.attackedPlayers.ids : []), defender] };
      if (!hasKeyword(g, card, "Vigilance")) tapCard(g, card);
      emit(g, { type: "attacks", cardId });
      // Épuiser (701.43a, 508.1g) : coût facultatif d'attaque ; la créature ne se dégage pas lors de la prochaine étape de dégagement
      // de son contrôleur (701.43b : épuisée plusieurs fois, l'effet prend fin à la même étape).
      if (exert) {
        card.skipUntap = { player: card.controllerId, steps: card.skipUntap?.player === card.controllerId ? card.skipUntap.steps : 1 };
        log(g, actor.id, `${actor.name} épuise ${cardName(g, card)} : elle ne se dégagera pas lors de sa prochaine étape de dégagement.`);
        emit(g, { type: "exerted", cardId, playerId: actor.id });
      }
    }
    // Enrôlement (702.154a) : la créature enrôlée est engagée en payant le coût d'attaque, puis la capacité réflexe se déclenche.
    for (const { cardId, enlist } of attackers) {
      if (enlist === undefined) continue;
      const other = g.cards[enlist]!;
      tapCard(g, other);
      (combat.enlisted ??= {})[cardId] = enlist;
      log(g, actor.id, `${cardName(g, g.cards[cardId]!)} enrôle ${cardName(g, other)}.`);
      emit(g, { type: "enlisted", cardId, amount: isCreature(g, other) ? creatureStats(g, other).power : 0 });
    }
    if (attackers.length === 0) {
      log(g, actor.id, `${actor.name} n'attaque pas.`);
      return;
    }
    emit(g, { type: "attackDeclared", playerId: actor.id, attackers: Object.fromEntries(attackers.map((a) => [a.cardId, a.defender])) });
    for (const defender of new Set(attackers.filter((a) => !a.permanent).map((a) => a.defender))) emit(g, { type: "playerAttacked", playerId: defender, attackerId: actor.id });
    const byDefender = new Map<string, string[]>();
    for (const { cardId, defender, permanent } of attackers) {
      const who = permanent ? `${cardName(g, g.cards[permanent]!)} (${g.players[defender]!.name})` : g.players[defender]!.name;
      byDefender.set(who, [...(byDefender.get(who) ?? []), cardName(g, g.cards[cardId]!)]);
    }
    const parts = [...byDefender].map(([who, list]) => `${who} avec ${list.join(", ")}`);
    log(g, actor.id, `${actor.name} attaque ${parts.join(" ; ")}.`);
  },

  assignCombatDamage(g, actor, { attackerId, blockers, defender = 0 }) {
    const combat = g.combat;
    if (!combat || g.turn.step !== "combatDamage" || !combat.damagePending?.includes(attackerId)) {
      throw new ActionError("Aucune répartition de blessures n'est attendue pour cette créature.");
    }
    const attacker = getCard(g, attackerId);
    if (!isActivePlayer(g, actor.id)) throw new ActionError("Seul l'attaquant répartit les blessures de ses créatures.");
    const error = damageSplitError(g, attackerId, { blockers, defender });
    if (error) throw new ActionError(error);
    (combat.damageSplit ??= {})[attackerId] = { blockers: { ...blockers }, defender };
    const parts = Object.entries(blockers).filter(([, n]) => n > 0).map(([b, n]) => `${n} à ${cardName(g, g.cards[b]!)}`);
    if (defender > 0) parts.push(`${defender} au joueur ou permanent attaqué`);
    log(g, actor.id, `${actor.name} répartit les blessures de ${cardName(g, attacker)} : ${parts.join(", ")}.`);
    combat.damagePending = combat.damagePending.filter((id) => id !== attackerId);
    (combat.damageConfirmed ??= []).push(attackerId);
    if (combat.damagePending.length === 0) {
      delete combat.damagePending;
      continueCombatDamage(g);
    }
  },

  declareBlockers(g, actor, { blocks }) {
    const combat = g.combat;
    if (g.turn.step !== "declareBlockers" || !combat) {
      throw new ActionError("Les bloqueurs se déclarent à l'étape de déclaration des bloqueurs.");
    }
    if (!pendingBlockers(g).some((p) => p.id === actor.id)) {
      throw new ActionError("Tu n'as pas de bloqueurs à déclarer.");
    }
    assertStackEmpty(g);
    if (g.settings.enforceRules && maxOneCreature(g, false)) {
      const already = Object.keys(combat.blockers).length;
      if (already + new Set(blocks.map((b) => b.cardId)).size > 1) throw new ActionError("Une seule créature peut bloquer à chaque combat.");
    }
    // « ~ can't block alone » (509.1b) : une autre créature doit aussi bloquer (avec les autres bloqueurs déjà déclarés).
    if (g.settings.enforceRules && blocks.length > 0 && Object.keys(combat.blockers).length + new Set(blocks.map((b) => b.cardId)).size === 1) {
      const solo = g.cards[blocks[0]!.cardId];
      if (solo && cantBlockAlone(g, solo)) throw new ActionError(`${cardName(g, solo)} ne peut pas bloquer seule.`);
    }
    const seen = new Set<CardInstanceId>();
    for (const { cardId, attackerId } of blocks) {
      const card = getCard(g, cardId);
      const name = cardName(g, card);
      if (seen.has(cardId)) throw new ActionError(`${name} ne peut bloquer qu'une créature.`);
      seen.add(cardId);
      if (card.zone !== "battlefield" || card.controllerId !== actor.id) {
        throw new ActionError(`${name} n'est pas une de tes créatures sur le champ de bataille.`);
      }
      if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
      if (card.tapped) throw new ActionError(`${name} est engagé et ne peut pas bloquer.`);
      if (cantBlock(g, card)) throw new ActionError(`${name} ne peut pas bloquer.`);
      const attacker = getCard(g, attackerId);
      const defender = combat.attackers[attackerId];
      if (!defender || attacker.zone !== "battlefield") throw new ActionError(`${cardName(g, attacker)} n'attaque pas.`);
      if (!defendingSide(g, defender).includes(actor.id)) {
        throw new ActionError(`${cardName(g, attacker)} n'attaque pas ton camp.`);
      }
      const restriction = blockRestriction(g, card, attacker);
      if (restriction) throw new ActionError(restriction);
    }
    for (const { cardId, attackerId } of blocks) {
      combat.blockers[cardId] = attackerId;
      emit(g, { type: "blocks", cardId });
      // 509.3d : « becomes blocked by a creature » se déclenche une fois par bloqueur.
      emit(g, { type: "blockedBy", cardId: attackerId, blockerId: cardId });
    }
    // La menace : bloquée par deux créatures ou plus, ou pas du tout.
    for (const attackerId of Object.keys(combat.attackers)) {
      const count = Object.values(combat.blockers).filter((a) => a === attackerId).length;
      const attacker = g.cards[attackerId]!;
      const min = minBlockersOf(g, attacker);
      if (count > 0 && count < min) {
        throw new ActionError(hasKeyword(g, attacker, "Menace") && min === 2 ? `${cardName(g, attacker)} a la menace : il faut au moins deux bloqueurs.` : `${cardName(g, attacker)} ne peut être bloqué(e) que par ${min} créatures ou plus.`);
      }
      if (count > maxBlockersOf(g, attacker)) throw new ActionError(`${cardName(g, attacker)} ne peut pas être bloqué(e) par plus de ${maxBlockersOf(g, attacker)} créature${maxBlockersOf(g, attacker) > 1 ? "s" : ""}.`);
    }
    // Exigences de blocage (509.1c) : la déclaration est illégale si elle en respecte moins que le maximum possible sans enfreindre de restriction.
    const requirements = blockRequirementsOf(g, actor.id);
    if (requirements.length > 0) {
      const obeyed = requirements.filter((r) => requirementObeyed(g, combat.blockers, r)).length;
      const best = planBlockRequirements(g, actor.id, requirements, g.settings.enforceRules && maxOneCreature(g, false)).best;
      if (obeyed < best) {
        const missing = requirements.find((r) => !requirementObeyed(g, combat.blockers, r))!;
        const who = missing.blockerId ? cardName(g, g.cards[missing.blockerId]!) : "";
        const what = missing.attackerId ? cardName(g, g.cards[missing.attackerId]!) : "";
        const why = missing.blockerId && missing.attackerId ? `${who} doit bloquer ${what} si elle le peut` : missing.blockerId ? `${who} doit bloquer à ce combat si elle le peut` : missing.bySubtype ? `${what} doit être bloqué(e) par un ${missing.bySubtype} si possible` : `${what} doit être bloqué(e) si possible`;
        throw new ActionError(`${why} (${best} exigence${best > 1 ? "s" : ""} à respecter, ${obeyed} respectée${obeyed > 1 ? "s" : ""}).`);
      }
    }
    for (const { attackerId } of blocks) {
      if (combat.blocked.includes(attackerId)) continue;
      combat.blocked.push(attackerId);
      emit(g, { type: "blocked", cardId: attackerId });
    }
    markBlocksDeclared(g, actor.id);
    if (blocks.length === 0) {
      log(g, actor.id, `${actor.name} ne bloque pas.`);
    } else {
      const list = blocks.map((b) => `${cardName(g, g.cards[b.cardId]!)} bloque ${cardName(g, g.cards[b.attackerId]!)}`);
      log(g, actor.id, `${actor.name} : ${list.join(", ")}.`);
    }
  },

  boostCreature(g, actor, { cardId, power, toughness }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seules les créatures sur le champ de bataille reçoivent un bonus.");
    if (![power, toughness].every((n) => Number.isInteger(n) && Math.abs(n) <= 100)) {
      throw new ActionError("Bonus invalide.");
    }
    const boost = card.ptBoost ?? { power: 0, toughness: 0 };
    boost.power += power;
    boost.toughness += toughness;
    if (boost.power === 0 && boost.toughness === 0) { delete card.ptBoost; delete card.ptBoostFrom; }
    else card.ptBoost = boost;
    const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
    log(g, actor.id, `${cardName(g, card)} reçoit ${sign(power)}/${sign(toughness)} jusqu'à la fin du tour.`);
    destroyLethal(g);
  },

  playLand(g, actor, { cardId, face, chosenType, untap }) {
    const card = getCard(g, cardId);
    // Kethis : un terrain qu'on peut jouer depuis son cimetière ce tour-ci.
    // Conduit of Worlds : tous ses terrains du cimetière.
    const fromGraveyard =
      card.zone === "graveyard" && card.ownerId === actor.id && ((exilePermissionHolds(g, card) && card.castPermission?.lands === true) || (g.settings.enforceRules && landsFromGraveyard(g, actor.id)));
    // Gix : un terrain exilé de la bibliothèque d'un adversaire, que l'on peut jouer.
    const fromExile = card.zone === "exile" && (card.castPermission?.caster ?? card.ownerId) === actor.id && card.castPermission?.lands === true && exilePermissionHolds(g, card);
    // Bolas's Citadel : un terrain du dessus de sa bibliothèque.
    const topPlay = g.settings.enforceRules ? topPlayOption(g, card, actor.id) : null;
    const fromTop = !!topPlay;
    // The Eighth Doctor : un terrain historique de son cimetière, une fois pendant chacun de ses tours.
    const gyPlay = g.settings.enforceRules && card.zone === "graveyard" && !fromGraveyard ? graveyardPlayOption(g, card, actor.id, face ?? 0) : null;
    if (!fromExile && (card.ownerId !== actor.id || (card.zone !== "hand" && !fromGraveyard && !fromTop && !gyPlay))) throw new ActionError("Joue un terrain de ta main.");
    const faceIndex = face ?? 0;
    if (!/\bLand\b/.test(faceTypeLine(g, card, faceIndex))) throw new ActionError(`${cardName(g, card)} n'est pas un terrain.`);
    assertSorceryTiming(g, actor, "jouer un terrain");
    if (actor.landsPlayed >= (g.settings.enforceRules ? landPlaysAllowed(g, actor.id) : 1)) {
      throw new ActionError(actor.landsPlayed > 1 ? `Tu as déjà joué ${actor.landsPlayed} terrains ce tour.` : "Tu as déjà joué un terrain ce tour.");
    }
    if (g.settings.enforceRules && cantPlayLands(g, actor.id)) throw new ActionError("Un de tes permanents t'empêche de jouer des terrains.");
    const what = chooseTypeOf(g.cardData[card.cardId], faceIndex);
    const chosen = what ? checkChosenType(what, chosenType, chooseOptionsOf(g.cardData[card.cardId], faceIndex)) : undefined;
    if (chosen) card.chosenType = chosen;
    if (untap && g.settings.enforceRules) {
      const offer = entersUntappedChoice(g, actor.id, card, faceIndex);
      if (!offer) throw new ActionError(`${cardName(g, card)} n'a pas de choix pour arriver dégagé.`);
      if (!offer.possible) throw new ActionError(offer.life ? `Pas assez de points de vie pour payer ${offer.life} PV.` : `Tu n'as pas de carte ${offer.reveal} à révéler.`);
    }
    card.faceIndex = faceIndex;
    const played = moveCardTo(g, cardId, "battlefield", "top", { untapChoice: untap ?? false, ...(fromExile ? { controllerId: actor.id } : {}) });
    actor.landsPlayed += 1;
    log(g, actor.id, `${actor.name} joue ${cardName(g, played)}.`);
    usePlayPermission(g, actor, played, topPlay, gyPlay);
    emit(g, { type: "landPlayed", playerId: actor.id, cardId: played.instanceId });
  },

  foretell(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Présage : la carte doit être dans ta main.");
    const cost = foretellCostFor(g, actor.id, g.cardData[card.cardId]);
    if (!cost) throw new ActionError("Cette carte n'a pas le présage.");
    if (!isActivePlayer(g, actor.id)) throw new ActionError("Tu ne peux présager que pendant ton tour.");
    if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) {
      throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
    }
    payMana(g, actor, "{2}", 0, 0, card.instanceId, "présager");
    const exiled = moveCardTo(g, cardId, "exile", "top", { faceDown: true });
    exiled.castPermission = { free: false, turn: g.turn.number, foretell: cost, reason: "présage" };
    log(g, actor.id, `${actor.name} présage une carte (exilée face cachée).`);
  },

  revealMiracle(g, actor, { cardId }) {
    const offer = actor.miracleOffer;
    const card = getCard(g, cardId);
    if (!offer || offer.cardId !== cardId || offer.turn !== g.turn.number || card.zone !== "hand" || card.ownerId !== actor.id) {
      throw new ActionError("Miracle : seule la première carte piochée ce tour se révèle, au moment de la pioche.");
    }
    delete actor.miracleOffer;
    card.revealedTo = [...g.turnOrder];
    log(g, actor.id, `${actor.name} révèle ${cardName(g, card)} (miracle).`);
    emit(g, { type: "miracleRevealed", cardId });
  },

  offerAssist(g, actor, { playerId, amount }) {
    const target = g.players[playerId];
    if (!target || target.id === actor.id) throw new ActionError("Aide : choisis un autre joueur.");
    if (!Number.isInteger(amount) || amount < 0 || amount > 100) throw new ActionError("Montant d'aide invalide.");
    if (amount === 0) delete target.assistOffer;
    else target.assistOffer = { from: actor.id, amount, turn: g.turn.number };
    log(g, actor.id, amount === 0 ? `${actor.name} retire son aide à ${target.name}.` : `${actor.name} propose à ${target.name} de payer jusqu'à {${amount}} de son prochain sort avec l'aide (assist).`);
  },

  plot(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Complot : la carte doit être dans ta main.");
    const cost = plotCost(g.cardData[card.cardId]);
    if (!cost) throw new ActionError("Cette carte n'a pas le complot.");
    // Action spéciale (116.2k) : en rythme de rituel.
    assertSorceryTiming(g, actor, "comploter");
    payMana(g, actor, cost, 0, 0, card.instanceId, "comploter");
    const name = cardName(g, card);
    const exiled = moveCardTo(g, cardId, "exile", "top");
    exiled.castPermission = { free: true, turn: g.turn.number, plotted: true, reason: "complot" };
    log(g, actor.id, `${actor.name} complote ${name} (exilée, à lancer gratuitement lors d'un prochain tour).`);
  },

  suspend(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Suspension : la carte doit être dans ta main.");
    const data = g.cardData[card.cardId];
    const info = suspendInfo(data, card.faceIndex);
    if (!info) throw new ActionError("Cette carte n'a pas la suspension.");
    // Action spéciale (116.2f) : au moment où l'on pourrait lancer cette carte.
    const fast = /\bInstant\b/.test(data?.typeLine ?? "") || !!data?.keywords.includes("Flash");
    if (fast) {
      if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
    } else assertSorceryTiming(g, actor, "suspendre cette carte");
    const name = cardName(g, card);
    payMana(g, actor, info.cost, 0, 0, card.instanceId, "suspendre", { typeLine: data?.typeLine ?? "", oracleText: data?.oracleText ?? "" });
    const exiled = moveCardTo(g, cardId, "exile", "top");
    exiled.counters["time"] = info.count;
    exiled.suspended = true;
    log(g, actor.id, `${actor.name} suspend ${name} pour ${info.cost} (${plural(info.count, "marqueur de temps", "marqueurs de temps")}).`);
  },

  castMorph(g, actor, { cardId, payWith }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Face cachée : la carte doit être dans ta main.");
    const data = g.cardData[card.cardId];
    if (!morphInfo(data, card.faceIndex)) throw new ActionError("Cette carte n'a pas de morph.");
    // Un sort de créature face cachée : à la vitesse d'un rituel (702.37c).
    assertSorceryTiming(g, actor, "lancer ce sort");
    const castThisTurn = actor.spellsCast?.turn === g.turn.number ? actor.spellsCast.count : 0;
    if (g.settings.enforceRules) {
      const restriction = castRestriction(g, actor.id, "Creature", castThisTurn);
      if (restriction) throw new ActionError(restriction);
      if (actor.noMoreSpellsTurn === g.turn.number) throw new ActionError("Tu ne peux plus lancer de sort ce tour (Conduit of Worlds).");
    }
    // Le sort face cachée est une créature sans nom ni couleur, de valeur de mana 0 ; il coûte {3}.
    const reductions = g.settings.enforceRules ? costReductions(g, actor.id, { typeLine: "Creature", colors: [], oracleText: "" }) : { generic: 0, colored: [] as string[] };
    const payment = payMana(g, actor, "{3}", 0, -reductions.generic, card.instanceId, "lancer une carte face cachée", { typeLine: "Creature", oracleText: "" }, payWith);
    noteManaSpentCasting(g, actor, payment.spent.length);
    const stormCount = spellsCastThisTurn(g);
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), ""];
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
    cast.stormCount = stormCount;
    cast.castFromHand = true;
    cast.faceDown = true;
    cast.revealedTo = [actor.id];
    const record: CastRecord = { cardId: cast.instanceId, typeLine: "Creature", colors: [], manaValue: 0, fromHand: true, hasX: false };
    const history = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    actor.castHistory = { turn: g.turn.number, spells: [...history, record] };
    emit(g, { type: "cast", playerId: actor.id, cardId: cast.instanceId, typeLine: "Creature", spell: record });
    const paid = payment.spent.length > 0 ? formatMana(payment.spent) : "rien";
    log(g, actor.id, `${actor.name} lance une carte face cachée (${morphInfo(data, card.faceIndex)!.disguise ? "déguisement" : "morph"}) en payant ${paid}.`);
  },

  turnFaceUp(g, actor, { cardId, payWith, choice }) {
    const card = getCard(g, cardId);
    if (card.zone !== "battlefield" || !card.faceDown || card.controllerId !== actor.id) throw new ActionError("Choisis une de tes créatures face cachée.");
    // Manifestée ou masquée (701.40a, 701.58a) : une carte de créature se retourne pour son coût de mana (sinon son coût de morph, s'il en a un).
    const info = faceUpCost(g.cardData[card.cardId], card);
    if (!info) throw new ActionError("Cette créature ne peut pas être retournée face visible en payant un coût de morph.");
    // Action spéciale (116.2b) : quand on a la priorité, sans utiliser la pile.
    if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
    // Coût de morph : une carte de la main à défausser ou à révéler, des PV, du mana.
    let chosen: CardInstance | undefined;
    if (info.discard || info.reveal) {
      chosen = choice ? g.cards[choice] : undefined;
      if (!chosen || chosen.zone !== "hand" || chosen.ownerId !== actor.id) throw new ActionError(info.discard ? "Choisis une carte de ta main à défausser." : "Choisis une carte de ta main à révéler.");
      if (info.reveal && !g.cardData[chosen.cardId]?.colors.includes(info.reveal)) throw new ActionError("La carte révélée n'a pas la bonne couleur.");
    }
    if (info.life > actor.life) throw new ActionError(`Tu n'as pas assez de points de vie (${info.life} à payer).`);
    if (info.mana) payMana(g, actor, info.mana, 0, 0, card.instanceId, "retourner face visible", undefined, payWith);
    if (info.life > 0) payLife(g, actor, info.life);
    if (chosen && info.discard) {
      const n = cardName(g, chosen);
      discardCard(g, chosen.instanceId);
      log(g, actor.id, `${actor.name} défausse ${n}.`);
    } else if (chosen) {
      addRevealed(chosen, g.turnOrder);
      log(g, actor.id, `${actor.name} révèle ${cardName(g, chosen)}.`);
    }
    card.faceDown = false;
    delete card.faceDownAs;
    delete card.manifested;
    card.revealedTo = [...g.turnOrder];
    // Mégamorphe : un marqueur +1/+1 de plus (702.37b).
    if (info.mega) addCounters(g, card, "+1/+1", 1);
    log(g, actor.id, `${actor.name} retourne ${cardName(g, card)} face visible pour ${info.cost}${info.mega ? " (mégamorphe : un marqueur +1/+1)" : ""}.`);
    emit(g, { type: "turnedFaceUp", cardId: card.instanceId, controllerId: card.controllerId });
  },

  castSpell(g, actor, { cardId, face, x, targets, sacrifice, tapCost, escalateTap, conspire, replicateTap, squadCards, discardCost, extraCosts, alternative, castAlt, chapter, evoke, evokeExile, lifeOpponent, topPayLife, grantedAlt, chosenType, protector, modes, improvise, delve, convoke, graveyardCast, escapeExile, kicked, kickCount, kickers, gift, bargain, casualty, payWith, splice, fuse, assist }) {
    const card = getCard(g, cardId);
    const fromCommand = card.zone === "command" && card.isCommander;
    // Rebond, cascade : lancée depuis l'exil, avec la permission notée sur la carte.
    // Etali : la permission peut aller à un autre joueur que le propriétaire de la carte.
    const permitted = (card.castPermission?.caster ?? card.ownerId) === actor.id;
    const permission = (card.zone === "exile" || card.zone === "graveyard" || (card.zone === "hand" && card.castPermission?.fromHand) || (card.zone === "library" && card.castPermission?.fromLibrary)) && permitted && exilePermissionHolds(g, card) ? card.castPermission : undefined;
    // Rétrospective, perturbation, échappée : lancer sa carte depuis son cimetière pour un autre coût (702.34, 702.146, 702.138).
    const gyCast = graveyardCastOption(g, card, actor, graveyardCast, permission);
    // Bolas's Citadel, Realmwalker : un sort du dessus de sa bibliothèque.
    const topCast = g.settings.enforceRules && card.zone === "library" ? topPlayOption(g, card, actor.id) : null;
    // The Eighth Doctor : un sort de permanent historique de son cimetière, une fois pendant chacun de ses tours.
    const gyPlay = g.settings.enforceRules && card.zone === "graveyard" && !permission && !gyCast ? graveyardPlayOption(g, card, actor.id, face ?? 0) : null;
    if ((card.ownerId !== actor.id && !permission) || (card.zone !== "hand" && !fromCommand && !permission && !gyCast && !topCast && !gyPlay)) {
      // Une autorisation notée sur la carte mais plus valable (Conduit of Worlds : valable seulement à l'étape où elle a été donnée).
      const expired = card.castPermission;
      if ((card.zone === "exile" || card.zone === "graveyard") && expired && permitted && !expired.lands && !expired.foretell && !expired.plotted && !expired.lasting && !expired.whileOnBattlefield) {
        const when = expired.step && expired.turn === g.turn.number && g.turn.step !== expired.step ? ` : elle ne valait que pendant l'étape « ${expired.step} »` : expired.turn !== g.turn.number ? " : elle ne valait que pour le tour où elle a été donnée" : "";
        throw new ActionError(`L'autorisation de lancer ${cardName(g, card)} (${expired.reason}) n'est plus valable${when}.`);
      }
      throw new ActionError("Lance un sort de ta main ou ton commandant depuis la zone de commandement.");
    }
    if ((permission?.free || permission?.foretell || permission?.energyForMv) && (evoke || alternative)) throw new ActionError("Ce sort se lance sans payer son coût : pas d'évocation ni de coût alternatif.");
    if (gyCast && (evoke || alternative)) throw new ActionError("Ce sort se lance pour son coût de cimetière : pas d'évocation ni de coût alternatif.");
    // Aminatou's Augury : un sort par type de carte non-terrain ; un sort à plusieurs types en utilise un, au choix du joueur.
    if (permission?.typeQuota) {
      const used = g.typeQuotas?.[permission.typeQuota] ?? [];
      const typeLine = currentTypeLine(g, card);
      const free = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Planeswalker", "Sorcery"].filter((t) => new RegExp(`\\b${t}\\b`).test(typeLine) && !used.includes(t));
      if (free.length === 0) throw new ActionError(`Un sort de chacun des types de ${cardName(g, card)} a déjà été lancé ainsi (${permission.reason}).`);
      const pick = free.length === 1 ? free[0]! : askReplacementChoice(actor.id, `${permission.reason} : quel type de carte ce sort utilise-t-il ?`, free.map((t) => ({ id: t, label: TYPE_FR[t.toLowerCase()] ?? t })), free[0]!);
      (g.typeQuotas ??= {})[permission.typeQuota] = [...used, pick];
    }
    // Précipitation, blitz, spectacle, déferlement : un seul coût alternatif à la fois (118.9a).
    let altCost: string | undefined;
    if (castAlt) {
      // Prototype (702.160) : d'autres caractéristiques, pas un coût alternatif ; il se combine avec « sans payer son coût ».
      if ((permission && !(castAlt === "prototype" && permission.free)) || gyCast || evoke || alternative) throw new ActionError("Un seul coût alternatif à la fois (118.9a).");
      const words = { dash: "précipitation (dash)", blitz: "blitz", spectacle: "spectacle", surge: "déferlement (surge)", mutate: "mutation", prototype: "prototype", emerge: "émergence (emerge)", prowl: "rôder (prowl)", bestow: "grâce (bestow)", warp: "distorsion (warp)", impending: "imminence (impending)" } as const;
      altCost = keywordAltCost(g.cardData[card.cardId], face ?? 0, castAlt) ?? undefined;
      if (!altCost) throw new ActionError(`${cardName(g, card)} n'a pas de coût de ${words[castAlt]}.`);
      // Grâce (702.103b) : lancée comme une Aura avec « Enchant creature », sans être une créature (même coût de mana).
      if (castAlt === "bestow") {
        card.originalCardId = card.cardId;
        card.cardId = bestowData(g, card.cardId);
        card.bestowed = true;
      }
      // Spectacle (702.137a) : un adversaire a perdu des points de vie ce tour.
      if (castAlt === "spectacle" && g.settings.enforceRules && !opponentsOf(g, actor.id).some((o) => o.lifeLost?.turn === g.turn.number && o.lifeLost.amount > 0)) {
        throw new ActionError("Spectacle : aucun adversaire n'a perdu de points de vie ce tour.");
      }
      // Rôder (702.76a) : une source de ce joueur partageant un type de créature avec le sort a infligé des blessures de combat à un joueur ce tour.
      if (castAlt === "prowl" && g.settings.enforceRules) {
        const dealt = actor.combatDamageTypes?.turn === g.turn.number ? actor.combatDamageTypes.types : [];
        const own = subtypesOf(g.cardData[card.cardId]?.faces?.[face ?? 0]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "");
        const changeling = /^Changeling\b/m.test(g.cardData[card.cardId]?.oracleText ?? "");
        if (!dealt.some((t) => t === "*" || changeling || own.includes(t))) throw new ActionError("Rôder : aucune créature d'un type commun n'a infligé de blessures de combat à un joueur ce tour.");
      }
      // Déferlement (702.117a) : tu as déjà lancé un autre sort ce tour.
      if (castAlt === "surge" && g.settings.enforceRules && !(actor.castHistory?.turn === g.turn.number && actor.castHistory.spells.length > 0)) {
        throw new ActionError("Déferlement : tu n'as pas encore lancé d'autre sort ce tour.");
      }
    }
    // Fusion (702.102a, c) : depuis la main, les deux moitiés à la fois ; coût total, effets de la moitié gauche puis de la droite (702.102d).
    if (fuse) {
      const both = g.cardData[card.cardId]?.faces;
      if (card.zone !== "hand" || face !== undefined || !both || both.length !== 2 || !both.every((f) => /^Fuse\b/m.test(f.oracleText ?? ""))) throw new ActionError("Seule une carte scindée avec la fusion se lance fusionnée, depuis ta main.");
      card.originalCardId = card.cardId;
      card.cardId = fusedData(g, card.cardId);
    }
    const faceIndex = permission?.castFace ?? gyCast?.face ?? face ?? 0;
    const data = g.cardData[card.cardId]!;
    const faceData = data.faces?.[faceIndex];
    if ((face !== undefined || permission?.castFace !== undefined) && !faceData) throw new ActionError("Cette carte n'a pas cette face.");
    // Aventure (715.3d), sort préparé (722.3c) : la permission ne vaut que pour une face ; depuis l'exil, une Aventure ne se relance pas comme Aventure.
    if (permission?.castFace !== undefined && face !== undefined && face !== permission.castFace) {
      throw new ActionError(`Depuis l'exil (${permission.reason}), seule ${data.faces?.[permission.castFace]?.name ?? cardName(g, card)} peut être lancé(e).`);
    }
    // Secret Arcade : les sorts de permanent du joueur ont les types que ses permanents leur donnent (couche 4, sur la pile).
    const typeLine = spellTypeLineFor(g, actor.id, faceData?.typeLine ?? data.typeLine);
    if (/\bLand\b/.test(typeLine)) throw new ActionError("Un terrain se joue, il ne se lance pas.");
    // Après-coup (702.127a) : cette moitié ne se lance que depuis un cimetière.
    if (g.settings.enforceRules && card.zone !== "graveyard" && /^Aftermath\b/m.test(faceData?.oracleText ?? "")) throw new ActionError("Cette moitié (après-coup) ne se lance que depuis ton cimetière.");
    const spellInfo = { typeLine, colors: data.colors, oracleText: faceData?.oracleText ?? data.oracleText };
    // Flash du sort lui-même (Asinine Antics : « if you pay {2} more »), puis donné par un permanent ou par un effet de ce tour.
    const selfFlash = g.settings.enforceRules && card.zone === "hand" ? selfFlashCost(g, actor.id, card, faceIndex, x ?? 0) : null;
    const otherFlash = /\bInstant\b/.test(typeLine) || data.keywords.includes("Flash") || (g.settings.enforceRules && flashAllowed(g, actor.id, spellInfo));
    const fast = otherFlash || selfFlash !== null;
    const offTiming = !!selfFlash && !otherFlash && !sorceryTimingNow(g, actor);
    const selfFlashExtra = offTiming ? selfFlash!.cost : "";
    // Teferi, Mage of Zhalfir / Dosan : les sorts d'un joueur ne se lancent qu'à vitesse de rituel, ou seulement pendant son tour.
    const timingRule = g.settings.enforceRules && !permission?.ignoreTiming && g.pendingCast?.cardId !== cardId ? castTimingRestriction(g, actor.id) : null;
    if (timingRule === "ownTurn" && !isActivePlayer(g, actor.id)) throw new ActionError("Un permanent t'empêche de lancer des sorts en dehors de ton tour.");
    if (timingRule === "sorcery") assertSorceryTiming(g, actor, "lancer ce sort");
    if (g.pendingCast?.cardId === cardId) {
      // Lancé pendant la résolution de la capacité (608.2g) : pas de priorité à avoir.
    } else if (permission?.plotted) {
      // Complot (702.170d) : pendant sa phase principale, pile vide, même pour un éphémère.
      assertSorceryTiming(g, actor, "lancer une carte complotée");
    } else if (fast || permission?.ignoreTiming) {
      if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) {
        throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
      }
    } else {
      assertSorceryTiming(g, actor, "lancer ce sort");
    }
    const xValue = permission?.free ? 0 : (x ?? 0);
    if (!Number.isInteger(xValue) || xValue < 0 || xValue > 100) throw new ActionError("Valeur de X invalide.");
    const castThisTurn = actor.spellsCast?.turn === g.turn.number ? actor.spellsCast.count : 0;
    if (g.settings.enforceRules) {
      const restriction = castRestriction(g, actor.id, typeLine, castThisTurn);
      if (restriction) throw new ActionError(restriction);
      if (actor.noMoreSpellsTurn === g.turn.number) throw new ActionError("Tu ne peux plus lancer de sort ce tour (Conduit of Worlds).");
      if (permission?.alone && castThisTurn > 0) throw new ActionError("Tu as déjà lancé un sort ce tour : impossible de lancer cette carte depuis ton cimetière.");
    }
    // Raccord (702.47) : le texte des cartes raccordées s'ajoute au sort Arcane ; elles restent dans la main.
    const spliceCosts: string[] = [];
    if (splice && splice.length > 0) {
      if (!/\bArcane\b/.test(typeLine)) throw new ActionError("Le raccord ne se fait que sur un sort Arcane.");
      if (new Set(splice).size !== splice.length) throw new ActionError("Chaque carte ne se raccorde qu'une fois (702.47b).");
      const spliced = splice.map((id) => {
        const c = getCard(g, id);
        const cost = spliceCost(g.cardData[c.cardId]);
        if (c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId || !cost) throw new ActionError("Raccord : choisis des cartes de ta main avec « Splice onto Arcane ».");
        spliceCosts.push(cost);
        return c;
      });
      card.originalCardId = card.cardId;
      card.cardId = splicedData(g, card.cardId, faceIndex, spliced.map((c) => c.cardId));
      log(g, actor.id, `${actor.name} révèle et raccorde ${spliced.map((c) => cardName(g, c)).join(", ")} à ${cardName(g, card)}.`);
    }
    // Cadeau (702.174a) : promis à un adversaire, comme un coût supplémentaire facultatif.
    if (gift !== undefined) {
      const text = g.cardData[card.cardId]?.faces?.[faceIndex]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? "";
      if (!/^Gift an? /m.test(text)) throw new ActionError(`${cardName(g, card)} n'a pas de cadeau à promettre.`);
      const foe = g.players[gift];
      if (!foe || foe.id === actor.id || foe.hasConceded) throw new ActionError("Le cadeau se promet à un adversaire encore en jeu.");
    }
    // Cibles des effets que le moteur sait appliquer (celles d'un cadeau seulement s'il est promis, 702.174m).
    const parsedEffects = g.settings.enforceRules ? spellEffectsOf(g, card, faceIndex, alternative ?? false, gift !== undefined) : null;
    // Modes avec des cibles (Ashling's Command), un coût (Spree) ou un commandant (Akroma's Will) : choisis en lançant le sort,
    // leurs cibles s'ajoutent à celles du sort. Sans choix envoyé, un sort comme Akroma's Will les choisit à la résolution.
    const withCommander = controlsCommander(g, actor.id);
    const spec = parsedEffects?.modes;
    const atCast = !!spec && (modesTargeted(parsedEffects) || spec.list.some((m) => m.cost) || !!parsedEffects?.escalate || (modesAtCast(parsedEffects) && modes !== undefined));
    const earlyModes = atCast ? checkModes(spec!, modes ?? [], withCommander, xValue) : undefined;
    const effects = parsedEffects && earlyModes ? flattenModes(parsedEffects, earlyModes) : parsedEffects;
    if (alternative && !effects?.alternativeCost) throw new ActionError("Ce sort n'a pas de coût alternatif.");
    // Flawless Maneuver, Fierce Guardianship : gratuit si l'on contrôle un commandant.
    if (alternative && effects?.alternativeIf === "commander" && !controlsCommander(g, actor.id)) {
      throw new ActionError("Il faut contrôler un commandant pour lancer ce sort sans payer son coût.");
    }
    // Snuff Out : le coût alternatif en PV demande de contrôler un permanent (un Marais) et d'avoir assez de PV (119.4).
    if (alternative && effects?.alternativeIfControls && !actor.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, effects.alternativeIfControls!, actor.id))) {
      throw new ActionError(`Il faut contrôler un(e) ${permanentLabel({ ...effects.alternativeIfControls, controller: undefined })} pour lancer ce sort à ce coût.`);
    }
    if (alternative && effects?.alternativeLife && actor.life < effects.alternativeLife) throw new ActionError(`Tu n'as pas assez de points de vie (${effects.alternativeLife} à payer).`);
    // « Cast ~ only during combat / if you've cast another spell this turn » (Angelic Favor, Illusory Angel) : lu sur la carte, vaut aussi depuis la main.
    if (g.settings.enforceRules && !permission?.ignoreTiming) {
      const early = castWhenError(g, actor.id, card, faceIndex);
      if (early) throw new ActionError(early);
    }
    const chosen = targets ?? [];
    // Open the Way : « X can't be greater than the number of players in the game » (601.2b).
    if (effects?.maxXPlayers && xValue > g.turnOrder.filter((id) => !g.players[id]!.hasConceded).length) throw new ActionError(`X ne peut pas dépasser le nombre de joueurs dans la partie (${g.turnOrder.filter((id) => !g.players[id]!.hasConceded).length}).`);
    if (effects && effects.targets.length > 0) {
      // « up to one target » (ou « Choose a Dwarf » sans Nain) : les dernières cibles facultatives peuvent manquer ; « any number of target » : de zéro à autant que d'objets légaux (601.2c).
      // Guff Rewrites History : « for each player » : une cible par joueur au plus (autant d'emplacements que de joueurs).
      const capacity = expandTargetSpecs(effects.targets, effects.targets.some((s) => s.perPlayer) ? opponentsOf(g, actor.id).length : 1, anyNumberSlots(g)).length;
      if (chosen.length > capacity || chosen.length < requiredTargets(effects.targets)) {
        throw new ActionError(`Choisis ${effects.targets.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
      }
      if (effects.targets.some((s) => s.perPlayer)) {
        const owners = chosen.filter((t) => t.kind === "card").map((t) => g.cards[t.id]?.controllerId);
        if (new Set(owners).size !== owners.length) throw new ActionError("Une seule cible par joueur.");
        const missing = missingPerPlayerTarget(g, effects.targets, chosen, actor.id, card.instanceId);
        if (missing) throw new ActionError(`Choisis aussi une cible contrôlée par ${missing}.`);
      }
      // Silkguard : « each of up to X target … » : au plus X cibles pour cette spécification ; Entrancing Melody : « with mana value X » (vérifié avec ce X).
      const xSpec = effects.targets.findIndex((s) => s.maxX);

      if (xSpec >= 0 && chosen.length - xSpec > xValue) throw new ActionError(`Au plus ${xValue} cible${xValue > 1 ? "s" : ""} (X = ${xValue}).`);
      if (xSpec >= 0 && effects.targets[xSpec]!.exactX && chosen.length - xSpec !== xValue) throw new ActionError(`Choisis exactement ${xValue} cible${xValue > 1 ? "s" : ""} (X = ${xValue}).`);
      const distinctSpec = effects.targets.findIndex((s) => s.maxDistinct !== undefined);
      if (distinctSpec >= 0 && new Set(chosen.slice(distinctSpec).map((t) => `${t.kind}:${t.id}`)).size > effects.targets[distinctSpec]!.maxDistinct!) {
        throw new ActionError(`Au plus ${effects.targets[distinctSpec]!.maxDistinct} cibles différentes.`);
      }
      if (x !== undefined) card.xValue = xValue;
      chosen.forEach((tgt, i) => {
        const spec = specAt(effects.targets, i)!;
        if (!isLegalTarget(g, spec, tgt, actor.id, card.instanceId)) {
          throw new ActionError(`Cible invalide : il faut ${spec.label === "n'importe quelle cible" ? "une créature, un planeswalker ou un joueur" : `un(e) ${spec.label}`}.`);
        }
      });
    }
    const duplicate = effects ? targetSetError(g, effects.targets, chosen) : null;
    if (duplicate) throw new ActionError(duplicate);
    // Une aura enchante ce qu'on choisit en la lançant (« Enchant creature you control »).
    const auraSpec = g.settings.enforceRules && !effects ? auraTarget(typeLine, faceData?.oracleText ?? data.oracleText) : null;
    const aura = auraSpec?.permanent || auraSpec?.player || auraSpec?.graveyard ? auraSpec : null;
    if (aura && (chosen.length !== 1 || !isLegalTarget(g, aura, chosen[0]!, actor.id, card.instanceId))) {
      throw new ActionError(`Choisis ce que l'aura enchante : un(e) ${aura.label}.`);
    }
    // Mutation (702.140a) : le sort vise une créature non-Humain qui a le même propriétaire que lui.
    const mutating = castAlt === "mutate";
    if (mutating && (chosen.length !== 1 || !isLegalTarget(g, mutateTarget(), chosen[0]!, card.ownerId, card.instanceId))) {
      throw new ActionError(`Choisis la créature sur laquelle muter : une ${mutateTarget().label}.`);
    }
    // Évocation : le coût de la carte, ou celui que donne Ashling.
    let evokeCost: EvokeCost | undefined;
    if (evoke) {
      const options = evokeOptions(g, actor.id, data, faceIndex, card.zone === "hand");
      evokeCost = evoke === "granted" ? options.granted : (options.printed ?? options.granted);
      if (!evokeCost) throw new ActionError("Ce sort ne peut pas être lancé pour un coût d'évocation.");
    }
    let exiled: CardInstance | undefined;
    // Force of Vigor : coût alternatif « exile a green card from your hand », seulement hors de son tour.
    if (alternative && effects?.alternativeNotYourTurn && isActivePlayer(g, actor.id)) throw new ActionError("Ce coût alternatif ne se paie pas pendant ton tour.");
    const exileColor = evokeCost?.exileColor ?? (alternative ? effects?.alternativeExileColor : undefined);
    // Invigorate : l'adversaire qui gagne les PV, choisi par le lanceur (d'office s'il n'y en a qu'un).
    let lifeFoe: PlayerState | undefined;
    if (alternative && effects?.alternativeOpponentLife) {
      const foes = opponentsOf(g, actor.id);
      lifeFoe = lifeOpponent ? foes.find((p) => p.id === lifeOpponent) : foes.length === 1 ? foes[0] : undefined;
      if (!lifeFoe) throw new ActionError(`Choisis l'adversaire qui gagne ${effects.alternativeOpponentLife} PV.`);
      // 119.7 : un coût qui fait gagner des PV à un joueur qui ne peut pas en gagner ne peut pas être payé.
      if (cantGainLife(g, lifeFoe.id) || lifeLocked(g, lifeFoe.id)) throw new ActionError(`${lifeFoe.name} ne peut pas gagner de points de vie : ce coût alternatif ne peut pas être payé.`);
    }
    if (exileColor) {
      exiled = evokeExile ? g.cards[evokeExile] : undefined;
      const colorName = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" }[exileColor] ?? exileColor;
      if (!exiled || exiled.zone !== "hand" || exiled.ownerId !== actor.id || exiled.instanceId === card.instanceId || !g.cardData[exiled.cardId]?.colors.includes(exileColor)) {
        throw new ActionError(`Choisis une carte ${colorName} de ta main à exiler.`);
      }
    }
    // Omniscience, One with the Multiverse, Demon of Fate's Design : un coût alternatif donné par un permanent (118.9a : un seul à la fois).
    let grant: { source: CardInstance; cost: "free" | "lifeForMv" } | undefined;
    if (grantedAlt) {
      if (permission?.free || permission?.altCost || permission?.foretell || gyCast || evoke || alternative || castAlt || topPayLife) throw new ActionError("Un seul coût alternatif à la fois (118.9a).");
      grant = grantedAltCosts(g, actor.id, card, faceData?.typeLine ?? data.typeLine).find((o) => o.cost === (grantedAlt === "free" ? "free" : "lifeForMv"));
      if (!grant) throw new ActionError(grantedAlt === "free" ? "Aucun effet ne permet de lancer ce sort sans payer son coût de mana." : "Aucun effet ne permet de lancer ce sort en payant des points de vie.");
      grant.source.altGrantTurn = g.turn.number;
      if (grant.cost === "free") log(g, actor.id, `${actor.name} lance ${cardName(g, card)} sans payer son coût de mana (${cardName(g, grant.source)}).`);
    }
    // Bolas's Citadel : PV égaux à la valeur de mana ; si Realmwalker permet aussi de la lancer, le joueur choisit (`topPayLife`).
    const topByLife = (!!topCast?.lifeForMv && (!topCast.mana || !!topPayLife) && !grant) || grant?.cost === "lifeForMv";
    if (topPayLife && !topCast?.lifeForMv) throw new ActionError("Aucun effet ne permet de lancer ce sort en payant des points de vie.");
    const topLife = topByLife ? (data.manaValue ?? 0) : 0;
    // Amped Raptor : des {E} égaux à la valeur de mana (X = 0, 202.3e) au lieu du coût de mana.
    const permEnergy = permission?.energyForMv ? (data.manaValue ?? 0) : 0;
    if (permEnergy > (actor.counters.energy ?? 0)) throw new ActionError(`Tu n'as pas assez d'énergie (${permEnergy} {E} à payer).`);
    if (topLife > actor.life) throw new ActionError(`Tu n'as pas assez de points de vie (${topLife} à payer).`);
    const costText = permission?.free || permission?.energyForMv || topByLife || grant?.cost === "free" ? "" : permission?.altCost ? permission.altCost : altCost ? altCost : permission?.foretell ? permission.foretell : gyCast ? gyCast.mana : evokeCost ? evokeCost.mana : alternative ? effects!.alternativeCost! : faceData?.manaCost || data.manaCost;
    const tax = fromCommand ? 2 * (actor.commanderCasts[card.instanceId] ?? 0) : 0;
    const name = cardName(g, card);
    // Kicker (702.33) : combien de fois il est payé (Multikicker : autant de fois qu'on veut, 702.33c) ; coût en mana ou autre (sacrifier, engager).
    // Plusieurs kickers distincts (702.33b) : chacun se paie au plus une fois (`kickers` : leurs rangs dans l'ordre imprimé).
    // Ashad, Rassilon : mots-clés donnés au sort par un permanent (victime, conspiration, convocation, réplique).
    const earlierSpells = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    const spellGrants = grantedSpellKeywords(g, actor.id, typeLine, card.zone, earlierSpells);
    // Ian Chesterton : réplique donnée, de coût égal au coût de mana du sort (702.56a).
    const printedKicker = kickerInfo(data, faceIndex) ?? (spellGrants.includes("Replicate") && (faceData?.manaCost || data.manaCost) ? { mana: faceData?.manaCost || data.manaCost, multi: true, replicate: true } : null);
    const kickOptions = printedKicker?.options;
    if (kickers?.length && !kickOptions) throw new ActionError("Cette carte n'a pas plusieurs kickers.");
    if (kickOptions && (kicked || kickCount) && !kickers?.length) throw new ActionError("Choisis le ou les kickers à payer.");
    const kickedWith = kickOptions && kickers?.length ? [...new Set(kickers)].sort((a, b) => a - b) : [];
    if (kickedWith.some((i) => !Number.isInteger(i) || i < 0 || i >= kickOptions!.length)) throw new ActionError("Kicker inconnu.");
    if (kickers && kickedWith.length !== kickers.length) throw new ActionError("Chaque kicker ne se paie qu'une seule fois (702.33b).");
    const kicks = kickOptions ? kickedWith.length : (kickCount ?? (kicked ? 1 : 0));
    const kickInfo = kicks > 0 ? printedKicker : null;
    if (kicks > 0 && !kickInfo) throw new ActionError("Cette carte n'a pas de kicker.");
    if (!Number.isInteger(kicks) || kicks < 0 || kicks > 100) throw new ActionError("Nombre de kicker invalide.");
    if (kicks > 1 && !kickInfo?.multi && !kickOptions) throw new ActionError("Ce kicker ne se paie qu'une seule fois (seul le multikicker se paie plusieurs fois).");
    const kickSacrifice = kickInfo?.sacrifice ? parsePermanentFilter(kickInfo.sacrifice) : null;
    const kickTap = kickInfo?.tap && !kickInfo.replicate ? parsePermanentFilter(kickInfo.tap) : null;
    if ((kickInfo?.sacrifice && !kickSacrifice) || (kickInfo?.tap && !kickInfo.replicate && !kickTap)) throw new ActionError("Ce kicker n'est pas lu par le moteur.");
    // Escouade (702.157a) : Thrill-Kill Disciple défausse une carte par paiement, Ruthless Radrat exile quatre cartes de son cimetière par paiement.
    const squadPaid: CardInstance[] = [];
    if (kickInfo?.squad && (kickInfo.discard || kickInfo.exileGraveyard)) {
      const per = kickInfo.discard ?? kickInfo.exileGraveyard!;
      const zone = kickInfo.discard ? "hand" : "graveyard";
      const ids = [...new Set(squadCards ?? [])];
      const what = kickInfo.discard ? "carte(s) de ta main à défausser" : "carte(s) de ton cimetière à exiler";
      if (ids.length !== per * kicks || (squadCards ?? []).length !== ids.length) throw new ActionError(`Escouade : choisis ${per * kicks} ${what} (${per} par paiement).`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== zone || c.ownerId !== actor.id || c.instanceId === card.instanceId) throw new ActionError(`Escouade : il faut des ${what}.`);
        squadPaid.push(c);
      }
    } else if (squadCards?.length) throw new ActionError("Ce sort n'a pas d'escouade à payer avec des cartes.");
    // Exterminate! (« Replicate—Tap an untapped Dalek you control ») : un permanent dégagé différent engagé par paiement.
    const replicateTapped: CardInstance[] = [];
    if (kickInfo?.replicate && kickInfo.tap) {
      const filter = parsePermanentFilter(kickInfo.tap);
      const ids = replicateTap ?? [];
      if (!filter) throw new ActionError("Cette réplique n'est pas lue par le moteur.");
      if (ids.length !== kicks || new Set(ids).size !== ids.length) throw new ActionError(`Réplique : engage ${kicks} ${permanentLabel(filter)} dégagé(s) différent(s), un par paiement.`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, filter, actor.id)) throw new ActionError(`Réplique : il faut engager un(e) ${permanentLabel(filter)} dégagé(e).`);
        replicateTapped.push(c);
      }
    }
    // TARDIS : « the next spell you cast this turn has cascade ».
    const tardisCascade = actor.nextSpellCascade === g.turn.number;
    if (tardisCascade) spellGrants.push("Cascade");
    // Conspiration (702.78a) : engager deux créatures dégagées que l'on contrôle qui partagent une couleur avec le sort.
    const conspired: CardInstance[] = [];
    if (conspire?.length) {
      if (!/^Conspire\b/m.test(faceData?.oracleText ?? data.oracleText) && !spellGrants.includes("Conspire")) throw new ActionError("Ce sort n'a pas la conspiration.");
      const spellColors = faceData ? colorsOfCost(faceData.manaCost) : data.colors;
      if (conspire.length !== 2 || new Set(conspire).size !== 2) throw new ActionError("Conspiration : engage deux créatures différentes.");
      for (const id of conspire) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !isCreature(g, c) || !colorsOf(g, c).some((col) => spellColors.includes(col))) {
          throw new ActionError("Conspiration : il faut engager deux créatures dégagées que tu contrôles qui partagent une couleur avec le sort.");
        }
        conspired.push(c);
      }
    }
    // Permanent : coût supplémentaire imprimé (« As an additional cost to cast this spell, sacrifice a creature »).
    const printedCost = printedAdditionalCost(faceData?.oracleText ?? data.oracleText);
    // Émergence (702.119a) : sacrifier une créature ; le coût baisse de sa valeur de mana.
    const emergeFilter = castAlt === "emerge" ? { types: ["creature"], notTypes: [], controller: "you" as const } : undefined;
    if (emergeFilter && (effects?.sacrifice || printedCost?.sacrifice)) throw new ActionError("Émergence : un seul sacrifice est géré pour ce sort.");
    const sacrificeFilter = emergeFilter ?? effects?.sacrifice ?? printedCost?.sacrifice ?? (kickSacrifice ? { ...kickSacrifice, controller: "you" as const } : undefined);
    const tapFilter = effects?.tapCost ?? printedCost?.tapCost ?? (kickTap ? { ...kickTap, controller: "you" as const } : undefined);
    // Coût supplémentaire : sacrifier un permanent (Village Rites, Kicker—Sacrifice a creature…).
    let sacrificed: CardInstance | undefined;
    if (sacrificeFilter) {
      if (!sacrifice) throw new ActionError(`Choisis un(e) ${permanentLabel(sacrificeFilter)} à sacrifier pour lancer ${name}.`);
      sacrificed = getCard(g, sacrifice);
      if (!matchesPermanent(g, sacrificed, sacrificeFilter, actor.id) || sacrificed.controllerId !== actor.id) {
        throw new ActionError(`Il faut sacrifier un(e) ${permanentLabel(sacrificeFilter)}.`);
      }
    }
    // Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). Ce n'est pas le symbole {T} : le mal d'invocation ne compte pas.
    let tappedForCost: CardInstance | undefined;
    if (tapFilter) {
      if (!tapCost) throw new ActionError(`Choisis un(e) ${permanentLabel(tapFilter)} dégagé(e) à engager pour lancer ${name}.`);
      tappedForCost = getCard(g, tapCost);
      if (tappedForCost.zone !== "battlefield" || tappedForCost.controllerId !== actor.id || tappedForCost.tapped || !matchesPermanent(g, tappedForCost, tapFilter, actor.id)) {
        throw new ActionError(`Il faut engager un(e) ${permanentLabel(tapFilter)} dégagé(e).`);
      }
    }
    // Escalade (702.120a) : un coût supplémentaire par mode choisi au-delà du premier ; ici, engager des créatures dégagées.
    const escalateTapped: CardInstance[] = [];
    if (parsedEffects?.escalate?.tap) {
      const extra = Math.max(0, (earlyModes?.length ?? 0) - 1);
      const ids = escalateTap ?? [];
      if (ids.length !== extra || new Set(ids).size !== ids.length) throw new ActionError(`Escalade : engage ${extra} permanent(s) dégagé(s) (un par mode au-delà du premier).`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, parsedEffects.escalate.tap, actor.id)) {
          throw new ActionError(`Escalade : il faut engager un(e) ${permanentLabel(parsedEffects.escalate.tap)} dégagé(e).`);
        }
        escalateTapped.push(c);
      }
    }
    // Réductions de coût (Jet Medallion…), seulement quand l'hôte applique les règles.
    const reductions = g.settings.enforceRules
      ? costReductions(g, actor.id, { typeLine, colors: data.colors, oracleText: faceData?.oracleText ?? data.oracleText, hasX: /\{X\}/.test(faceData?.manaCost ?? data.manaCost) })
      : { generic: 0, colored: [] as string[] };
    // Le sort lui-même (The Great Henge, Blasphemous Act) ; rien quand il est lancé sans payer son coût.
    const selfReduction = g.settings.enforceRules && !permission?.free && !alternative && !evokeCost ? selfCostReduction(g, actor.id, card, faceIndex, chosen) : 0;
    const emergeReduction = castAlt === "emerge" && sacrificed && !sacrificed.faceDown ? (g.cardData[sacrificed.cardId]?.manaValue ?? 0) : 0;
    const reduction = permission?.free || grant || (alternative && effects?.alternativeIf) ? 0 : reductions.generic + selfReduction + emergeReduction;
    // Morophon : retire du coût le mana coloré indiqué (une fois chaque symbole).
    // Spree : le coût supplémentaire de chaque mode choisi.
    let paidCost = costText + selfFlashExtra + modesCost(parsedEffects, earlyModes) + spliceCosts.join("") + (g.settings.enforceRules ? striveExtraCost(g, card, faceIndex, chosen.length) : "");
    // Bargain (702.166) : sacrifier un artefact, un enchantement ou un jeton en coût supplémentaire facultatif.
    let bargained: CardInstance | undefined;
    if (bargain) {
      if (!/^Bargain\b/m.test(faceData?.oracleText ?? data.oracleText)) throw new ActionError("Cette carte n'a pas la capacité Bargain.");
      bargained = getCard(g, bargain);
      if (bargained.zone !== "battlefield" || bargained.controllerId !== actor.id || !(bargained.isToken || /\b(Artifact|Enchantment)\b/.test(currentTypeLine(g, bargained)))) {
        throw new ActionError("Bargain : il faut sacrifier un artefact, un enchantement ou un jeton que tu contrôles.");
      }
    }
    // Victime (casualty N, 702.153a) : sacrifier une créature de force N ou plus, en coût supplémentaire facultatif.
    let casualtyVictim: CardInstance | undefined;
    if (casualty) {
      const grantedCasualty = spellGrants.map((k) => /^Casualty (\d+)$/.exec(k)).find(Boolean);
      const n = casualtyPower(data, faceIndex) ?? (grantedCasualty ? parseInt(grantedCasualty[1]!, 10) : null);
      if (n === null) throw new ActionError("Cette carte n'a pas la victime (casualty).");
      casualtyVictim = getCard(g, casualty);
      if (casualtyVictim.zone !== "battlefield" || casualtyVictim.controllerId !== actor.id || !isCreature(g, casualtyVictim) || creatureStats(g, casualtyVictim).power < n) {
        throw new ActionError(`Victime : il faut sacrifier une créature que tu contrôles de force ${n} ou plus.`);
      }
    }
    // Kicker : coût supplémentaire facultatif, payé en même temps que le coût du sort (601.2b, 601.2f).
    if (kickInfo?.mana) paidCost += kickInfo.mana.repeat(kicks);
    for (const i of kickedWith) paidCost += kickOptions![i]!;
    for (const c of reductions.colored) paidCost = paidCost.replace(`{${c}}`, "");
    // Toxic Deluge : X PV payés en coût supplémentaire (on ne peut pas payer plus de PV qu'on n'en a).
    const lifeX = effects?.payLifeX ? xValue : 0;
    if (effects?.payLifeX && x === undefined) throw new ActionError(`Choisis X, les PV à payer pour lancer ${name}.`);
    if (lifeX > actor.life) throw new ActionError(`Tu n'as que ${actor.life} PV : X ne peut pas dépasser ${actor.life}.`);
    // Improvise : chaque artefact engagé paie {1} du coût générique.
    const improvised = improviseCards(g, actor, card, faceData?.oracleText ?? data.oracleText, improvise ?? [], paidCost, xValue);
    for (const c of improvised) tapCard(g, c);
    if (improvised.length > 0) log(g, actor.id, `${actor.name} engage ${improvised.map((c) => cardName(g, c)).join(", ")} (amélioration).`);
    // Fouille (702.66a) : chaque carte exilée de son cimetière paie {1} du coût générique.
    const delved = delveCards(g, actor, card, faceData?.oracleText ?? data.oracleText, delve ?? [], paidCost, xValue, tax - reduction - improvised.length);
    // Convoke : chaque créature engagée paie {1} ou un mana de sa couleur.
    const convoked = convokeCards(g, actor, card, (faceData?.oracleText ?? data.oracleText) + (spellGrants.includes("Convoke") ? "\nConvoke" : ""), convoke ?? [], paidCost, xValue);
    paidCost = convoked.cost;
    if (convoked.cards.length > 0) card.convokedBy = convoked.cards.map((c) => ({ typeLine: currentTypeLine(g, c), oracleText: g.cardData[c.cardId]?.oracleText ?? "" }));
    else delete card.convokedBy;
    for (const c of convoked.cards) tapCard(g, c);
    if (convoked.cards.length > 0) log(g, actor.id, `${actor.name} engage ${convoked.cards.map((c) => cardName(g, c)).join(", ")} (convocation).`);
    // Dragon Man : on défausse une carte de sa main en plus du coût de mana (601.2b, 601.2h).
    // Quilled Greatwurm : assez de marqueurs parmi ses créatures (vérifié avant de payer quoi que ce soit, 601.2h).
    const counterHolders = gyCast?.removeCounters ? actor.zones.battlefield.map((cid) => g.cards[cid]!).filter((c) => isCreature(g, c) && Object.values(c.counters).some((n) => n > 0)) : [];
    if (gyCast?.removeCounters && counterHolders.reduce((t, c) => t + Object.values(c.counters).reduce((a, n) => a + Math.max(0, n), 0), 0) < gyCast.removeCounters) {
      throw new ActionError(`Il faut ${gyCast.removeCounters} marqueurs parmi tes créatures pour lancer ${name} depuis le cimetière.`);
    }
    let discardedForCost: CardInstance | undefined;
    if (gyCast?.discard || printedCost?.discard) {
      const c = discardCost ? getCard(g, discardCost) : undefined;
      if (!c || c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId) throw new ActionError(`Choisis une carte de ta main à défausser pour lancer ${name}.`);
      if (gyCast?.discardLand && !/\bLand\b/.test(currentTypeLine(g, c))) throw new ActionError(`Retracer : choisis une carte de terrain de ta main à défausser pour lancer ${name}.`);
      discardedForCost = c;
    }
    // Coûts supplémentaires (601.2b) : exiler des cartes du cimetière, défausser, renvoyer en main, sacrifier ou engager plusieurs permanents, payer des PV, révéler (« or pay {N} » : au choix).
    const extraPlan: { cost: AdditionalCost; cards: CardInstance[] }[] = [];
    let extraMana = "";
    (effects?.additionalCosts ?? printedCost?.additional ?? []).forEach((cost, i) => {
      const given = extraCosts?.[i];
      if (cost.orMana && given?.mana) {
        extraMana += cost.orMana;
        return;
      }
      const need = (n: number, what: string) => {
        const ids = [...new Set(given?.cards ?? [])];
        if (ids.length !== n) throw new ActionError(`Choisis ${n} ${what} pour lancer ${name}${cost.orMana ? ` (ou paie ${cost.orMana})` : ""}.`);
        return ids.map((id) => getCard(g, id));
      };
      let cards: CardInstance[] = [];
      switch (cost.kind) {
        case "exileGraveyard":
          cards = need(cost.count, "carte(s) de ton cimetière à exiler");
          for (const c of cards) {
            if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === card.instanceId || (cost.types && !cost.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, c))))) {
              throw new ActionError(`${cardName(g, c)} ne convient pas : il faut ${cost.count} carte(s)${cost.types ? ` ${cost.types.join("/")}` : ""} de ton cimetière à exiler.`);
            }
          }
          break;
        case "discard":
          if (cost.random) {
            const pool = actor.zones.hand.filter((id) => id !== card.instanceId).map((id) => g.cards[id]!);
            if (pool.length < cost.count) throw new ActionError(`Tu n'as pas assez de cartes en main pour lancer ${name}.`);
            // Au hasard (déterministe : tiré avec le générateur de la partie, puis rejoué à l'identique).
            const rest = [...pool];
            for (let k = 0; k < cost.count; k++) {
              const r = nextRandom(g.rngState);
              g.rngState = r.state;
              cards.push(rest.splice(Math.floor(r.value * rest.length), 1)[0]!);
            }
          } else {
            cards = need(cost.count, `carte(s)${cost.land ? " de terrain" : ""} de ta main à défausser`);
            for (const c of cards) {
              if (c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId || (cost.land && !/\bLand\b/.test(currentTypeLine(g, c)))) throw new ActionError(`${cardName(g, c)} ne peut pas être défaussée pour lancer ${name}.`);
            }
          }
          break;
        case "bounce":
        case "sacrificeMany":
        case "tapMany": {
          const n = cost.kind === "bounce" ? 1 : cost.count;
          cards = need(n, `permanent(s) (${permanentLabel(cost.filter)})`);
          for (const c of cards) {
            if (c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, cost.filter, actor.id) || (cost.kind === "tapMany" && c.tapped)) {
              throw new ActionError(`${cardName(g, c)} ne convient pas : il faut un(e) ${permanentLabel(cost.filter)}.`);
            }
          }
          break;
        }
        case "payLife":
          if (actor.life < cost.amount) throw new ActionError(`Tu n'as pas assez de points de vie pour lancer ${name}.`);
          break;
        case "reveal": {
          cards = need(1, `carte ${cost.subtype} de ta main à révéler`);
          if (cards[0]!.zone !== "hand" || cards[0]!.ownerId !== actor.id || !new RegExp(`\\b${cost.subtype}\\b`).test(currentTypeLine(g, cards[0]!))) throw new ActionError(`Révèle une carte ${cost.subtype} de ta main.`);
          break;
        }
      }
      extraPlan.push({ cost, cards });
    });
    paidCost += extraMana;
    // Échappée : on exile d'autres cartes de son cimetière en plus du coût de mana.
    const escaped = gyCast?.escapeN ? escapeCards(g, actor, card, escapeExile ?? [], gyCast.escapeN) : [];
    // Opposition Agent : le mana se dépense comme s'il était de n'importe quelle couleur (tout symbole coloré devient générique).
    const payableCost = permission?.anyColor ? paidCost.replace(/\{[^}]*[WUBRG][^}]*\}/g, "{1}") : paidCost;
    // Aide (702.132a) : un autre joueur paie une part du coût générique total (après réductions).
    let assisted = 0;
    if (assist && assist.amount > 0) {
      const helper = g.players[assist.playerId];
      const offer = actor.assistOffer;
      if (!/^Assist\b/m.test(faceData?.oracleText ?? data.oracleText)) throw new ActionError(`${name} n'a pas l'aide (assist).`);
      if (!helper || helper.id === actor.id || !offer || offer.from === actor.id || offer.from !== helper.id || offer.turn !== g.turn.number || assist.amount > offer.amount) {
        throw new ActionError("Aide : ce joueur n'a pas proposé de payer autant ce tour.");
      }
      const generic = parseManaCost(payableCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0) + tax - reduction - improvised.length - delved.length - convoked.generic + (parseManaCost(payableCost).some((s) => s.kind === "x") ? xValue : 0);
      if (assist.amount > generic) throw new ActionError(`Aide : au plus ${Math.max(0, generic)} mana générique à payer.`);
      payMana(g, helper, `{${assist.amount}}`, 0, 0, card.instanceId, `aider à lancer ${name}`);
      assisted = assist.amount;
      delete actor.assistOffer;
      log(g, helper.id, `${helper.name} aide ${actor.name} en payant {${assisted}} pour ${name}.`);
    }
    const payment = payMana(g, actor, payableCost, effects?.payLifeX ? 0 : xValue, tax - reduction - improvised.length - delved.length - convoked.generic - assisted, card.instanceId, `lancer ${name}`, { typeLine, oracleText: faceData?.oracleText ?? data.oracleText, ...(card.isCommander ? { commander: true } : {}) }, payWith);
    noteManaSpentCasting(g, actor, payment.spent.length);
    if (lifeX > 0) payLife(g, actor, lifeX);
    for (const c of delved) moveCardTo(g, c.instanceId, "exile", "top");
    if (delved.length > 0) log(g, actor.id, `${actor.name} exile ${delved.map((c) => cardName(g, c)).join(", ")} de son cimetière (fouille).`);
    if (permEnergy > 0) {
      spendEnergy(g, actor, permEnergy);
      log(g, actor.id, `${actor.name} paie ${permEnergy} {E} (valeur de mana de ${name}) à la place du coût de mana.`);
    }
    if (topLife > 0) {
      payLife(g, actor, topLife);
      log(g, actor.id, `${actor.name} paie ${topLife} PV (valeur de mana de ${name}) à la place du coût de mana${grant ? ` (${cardName(g, grant.source)})` : ""}.`);
    }
    if (alternative && effects?.alternativeLife) {
      payLife(g, actor, effects.alternativeLife);
      log(g, actor.id, `${actor.name} paie ${effects.alternativeLife} PV à la place du coût de mana.`);
    }
    if (tappedForCost) {
      tapCard(g, tappedForCost);
      log(g, actor.id, `${actor.name} engage ${cardName(g, tappedForCost)} pour lancer ${name}.`);
    }
    for (const { cost, cards } of extraPlan) {
      const list = cards.map((c) => cardName(g, c)).join(", ");
      switch (cost.kind) {
        case "exileGraveyard":
          for (const c of cards) moveCardTo(g, c.instanceId, "exile", "top");
          log(g, actor.id, `${actor.name} exile ${list} de son cimetière pour lancer ${name}.`);
          break;
        case "discard":
          log(g, actor.id, `${actor.name} défausse ${list}${cost.random ? " (au hasard)" : ""} pour lancer ${name}.`);
          for (const c of cards) discardCard(g, c.instanceId);
          break;
        case "bounce":
          for (const c of cards) moveCardTo(g, c.instanceId, "hand", "top");
          log(g, actor.id, `${actor.name} renvoie ${list} dans sa main pour lancer ${name}.`);
          break;
        case "sacrificeMany":
          log(g, actor.id, `${actor.name} sacrifie ${list} pour lancer ${name}.`);
          for (const c of cards) sacrificePermanent(g, c);
          break;
        case "tapMany":
          for (const c of cards) tapCard(g, c);
          log(g, actor.id, `${actor.name} engage ${list} pour lancer ${name}.`);
          break;
        case "payLife":
          payLife(g, actor, cost.amount);
          break;
        case "reveal":
          log(g, actor.id, `${actor.name} révèle ${list} pour lancer ${name}.`);
          break;
      }
    }
    if (discardedForCost) {
      log(g, actor.id, `${actor.name} défausse ${cardName(g, discardedForCost)} pour lancer ${name}.`);
      discardCard(g, discardedForCost.instanceId);
    }
    // Quilled Greatwurm : le joueur choisit un à un les marqueurs retirés parmi ses créatures.
    if (gyCast?.removeCounters) {
      const removed: string[] = [];
      for (let i = 0; i < gyCast.removeCounters; i++) {
        const options = counterHolders.flatMap((c) => Object.entries(c.counters).filter(([, n]) => n > 0).map(([kind]) => ({ id: `${c.instanceId}|${kind}`, label: `${cardName(g, c)} : marqueur ${counterLabel(kind)} (${c.counters[kind]})` })));
        if (options.length === 0) break;
        const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(actor.id, `${name} : marqueur à retirer (${i + 1}/${gyCast.removeCounters})`, options, options[0]!.id);
        const [cid, kind] = [pick.slice(0, pick.indexOf("|")), pick.slice(pick.indexOf("|") + 1)];
        if (removeCounters(g, g.cards[cid]!, kind, 1) > 0) removed.push(`${cardName(g, g.cards[cid]!)} (${counterLabel(kind)})`);
      }
      log(g, actor.id, `${actor.name} retire ${removed.length} marqueurs pour lancer ${name} depuis son cimetière : ${removed.join(", ")}.`);
    }
    for (const c of escalateTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (escalade de ${name}).`);
    }
    for (const c of replicateTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (réplique de ${name}).`);
    }
    for (const c of conspired) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (conspiration de ${name}).`);
    }
    if (casualtyVictim) {
      log(g, actor.id, `${actor.name} sacrifie ${cardName(g, casualtyVictim)} (victime).`);
      sacrificePermanent(g, casualtyVictim);
    }
    if (bargained) {
      log(g, actor.id, `${actor.name} sacrifie ${cardName(g, bargained)} (Bargain).`);
      sacrificePermanent(g, bargained);
    }
    // Eldritch Evolution : la créature sacrifiée telle qu'elle était (dernières informations connues).
    const sacrificedStats = sacrificed && isCreature(g, sacrificed) ? { ...creatureStats(g, sacrificed), manaValue: sacrificed.faceDown ? 0 : (g.cardData[sacrificed.cardId]?.manaValue ?? 0) } : undefined;
    if (sacrificed) {
      const sacName = cardName(g, sacrificed);
      sacrificePermanent(g, sacrificed);
      log(g, actor.id, `${actor.name} sacrifie ${sacName}.`);
    }

    if (exiled) {
      const exiledName = cardName(g, exiled);
      moveCardTo(g, exiled.instanceId, "exile", "top");
      log(g, actor.id, `${actor.name} exile ${exiledName} de sa main ${evokeCost ? "pour l'évocation" : `(coût alternatif de ${name})`}.`);
    }
    if (lifeFoe && effects?.alternativeOpponentLife) {
      log(g, actor.id, `${actor.name} fait gagner ${effects.alternativeOpponentLife} PV à ${lifeFoe.name} (coût alternatif de ${name}).`);
      changeLife(g, lifeFoe.id, effects.alternativeOpponentLife);
    }
    if (squadPaid.length > 0) {
      log(g, actor.id, `${actor.name} ${kickInfo?.discard ? "défausse" : "exile de son cimetière"} ${squadPaid.map((c) => cardName(g, c)).join(", ")} (escouade de ${name}).`);
      for (const c of squadPaid) {
        if (kickInfo?.discard) discardCard(g, c.instanceId);
        else moveCardTo(g, c.instanceId, "exile", "top");
      }
    }
    if (escaped.length > 0) {
      for (const c of escaped) moveCardTo(g, c.instanceId, "exile", "top");
      log(g, actor.id, `${actor.name} exile ${escaped.map((c) => cardName(g, c)).join(", ")} de son cimetière (échappée).`);
    }
    // Conduit of Worlds : plus aucun autre sort ce tour.
    if (permission?.alone) actor.noMoreSpellsTurn = g.turn.number;
    const stormCount = spellsCastThisTurn(g);
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), faceData?.name ?? data.name];
    const fromHand = card.zone === "hand";
    const fromZone = card.zone === "graveyard" || card.zone === "exile" ? card.zone : undefined;
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
    cast.stormCount = stormCount;
    if (payment.riders.length > 0) applyCommanderManaRiders(g, actor, cast, payment.riders);
    usePlayPermission(g, actor, cast, topCast, gyPlay);
    if (fromHand) cast.castFromHand = true;
    if (fromZone === "exile") cast.castFromExile = true;
    else delete cast.castFromExile;
    if (fromZone === "graveyard") cast.castFromGraveyard = true;
    else delete cast.castFromGraveyard;
    const castCost = faceData?.manaCost ?? data.manaCost;
    const record: CastRecord = {
      cardId: cast.instanceId,
      typeLine,
      colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors,
      manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * (castCost.match(/\{X\}/g)?.length ?? 0),
      fromHand,
      hasX: /\{X\}/.test(castCost),
      ...(/^Changeling\b/m.test(faceData?.oracleText ?? data.oracleText) ? { changeling: true } : {}),
      ...(fromZone ? { zone: fromZone } : {}),
      manaSpent: payment.spent.length + assisted,
    };
    const history = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    actor.castHistory = { turn: g.turn.number, spells: [...history, record] };
    consumeFlashGrant(g, actor.id, spellInfo);
    if (offTiming && selfFlash?.sacrifice) cast.sacrificeAtCleanup = true;
    if (tardisCascade) delete actor.nextSpellCascade;
    if (spellGrants.length > 0) cast.spellGrants = spellGrants;
    else delete cast.spellGrants;
    emit(g, { type: "cast", playerId: actor.id, cardId: cast.instanceId, typeLine, spell: record });
    cast.faceIndex = faceIndex;
    // 722.3c, 601.2i : le permanent préparé perd sa désignation quand la copie de son sort est lancée.
    if (cast.prepareCopyOf) {
      const from = g.cards[cast.prepareCopyOf];
      if (from?.prepared === cast.instanceId) delete from.prepared;
      delete cast.prepareCopyOf;
    }
    if (alternative) cast.alternative = true;
    if (castAlt) cast.castAlt = castAlt;
    // Prototype (702.160b) : sur la pile et sur le champ de bataille, coût de mana, couleur, force et endurance du prototype.
    if (castAlt === "prototype") {
      cast.originalCardId = cast.cardId;
      cast.cardId = prototypeData(g, cast.cardId);
    }
    if (evokeCost) cast.evoked = true;
    if (kicks > 0) {
      cast.kicked = true;
      cast.kickCount = kicks;
      if (kickedWith.length) cast.kickedWith = kickedWith.map((i) => kickOptions![i]!);
    }
    if (gift !== undefined) {
      cast.giftTo = gift;
      log(g, actor.id, `${actor.name} promet un cadeau à ${g.players[gift]!.name}.`);
    }
    if (sacrificedStats) cast.sacrificedStats = sacrificedStats;
    if (bargained) cast.bargained = true;
    if (permission?.foretell) cast.foretold = true;
    if (gyCast?.exile || permission?.exileInstead) cast.exileIfLeaves = true;
    if (gyCast) log(g, actor.id, `${actor.name} lance ${name} depuis son cimetière (${gyCast.reason}) pour ${gyCast.mana}${gyCast.escapeN ? ` et ${gyCast.escapeN} cartes exilées` : ""}.`);
    if (permission?.suspend) cast.suspendCast = true;
    if (gyCast?.escapeN) cast.escaped = true;
    if (spec?.maxWithCommander !== undefined && withCommander) cast.castWithCommander = true;
    if (earlyModes) {
      cast.modes = { chosen: earlyModes };
      log(g, actor.id, `${actor.name} choisit : ${earlyModes.map((i) => `« ${parsedEffects!.modes!.list[i]!.label} »`).join(", ")}.`);
    }
    const what = chooseTypeOf(data, faceIndex);
    const chosenOne = what ? checkChosenType(what, chosenType, chooseOptionsOf(data, faceIndex)) : undefined;
    if (chosenOne) cast.chosenType = chosenOne;
    // Bataille : son contrôleur choisit l'adversaire qui la protège (règle 310.4).
    if (/\bBattle\b/.test(typeLine)) {
      const foes = g.turnOrder.filter((id) => id !== actor.id && !g.players[id]!.hasConceded);
      if (protector !== undefined && !foes.includes(protector)) throw new ActionError("Le protecteur d'une bataille est un de tes adversaires.");
      if (protector !== undefined) cast.protectorId = protector;
    }
    // Lecture anticipée : le chapitre de départ (1 par défaut).
    const chapters = sagaChapters(data, faceIndex);
    if (chapter !== undefined && chapters > 0 && hasReadAhead(g, actor.id, faceData?.oracleText ?? data.oracleText)) {
      if (!Number.isInteger(chapter) || chapter < 1 || chapter > chapters) throw new ActionError(`Choisis un chapitre entre 1 et ${chapters}.`);
      cast.chapter = chapter;
    }
    if (aura || mutating) cast.targets = [{ ...chosen[0]! }];
    if (effects) cast.targets = effects.targets.length > 0 ? chosen.map((t) => ({ ...t })) : [];
    // Aussi pour un permanent : « enters with X +1/+1 counters on it ».
    if (x !== undefined && (effects || xValue > 0)) cast.xValue = xValue;
    emitTargeted(g, cast);
    const paid = [payment.spent.length > 0 ? formatMana(payment.spent) : "rien", payment.life + lifeX > 0 ? `${payment.life + lifeX} PV` : ""]
      .filter(Boolean)
      .join(" et ");
    // La réduction générique ne dépasse pas le générique du coût (601.2f) : rien à dire quand le coût n'en a pas.
    const genericLeft = parseManaCost(payableCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : s.kind === "x" ? xValue : 0), 0) + tax;
    const appliedReduction = Math.min(reduction, Math.max(0, genericLeft));
    const details = [
      x !== undefined ? `X = ${xValue}` : "",
      alternative ? (effects?.overload ? "surcharge" : effects?.awaken ? "éveil" : "coût alternatif") : "",
      evokeCost ? "évocation" : "",
      kicks > 0 ? (kickedWith.length ? `kicker ${kickedWith.map((i) => kickOptions![i]!).join(" et ")}` : kickInfo?.squad ? `escouade${kickInfo.mana ? ` ${kickInfo.mana}` : ""} × ${kicks}` : kickInfo?.mana ? `${kickInfo.multi ? "multikicker" : "kicker"} ${kickInfo.mana}${kicks > 1 ? ` × ${kicks}` : ""}` : "kicker") : "",
      fromCommand ? "depuis la zone de commandement" : "",
      permission ? `${permission.reason}${permission.free ? ", sans payer son coût" : permission.foretell ? ` pour ${permission.foretell}` : ""}` : "",
      tax > 0 ? `taxe de commandant {${tax}}` : "",
      appliedReduction > 0 ? `réduction de {${appliedReduction}}` : "",
      reduction < 0 ? `surcoût de {${-reduction}}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const aimed = cast.targets && cast.targets.length > 0 ? ` sur ${cast.targets.map((t) => targetName(g, t)).join(", ")}` : "";
    log(g, actor.id, `${actor.name} lance ${cardName(g, cast)}${aimed}${details ? ` (${details})` : ""} en payant ${paid}.`);
    // Victime (702.153a) et réplique (702.56a) : les coûts payés ; leurs capacités déclenchées « When you cast this spell » font les copies.
    if (casualtyVictim) cast.casualtyPaid = true;
    if (conspired.length > 0) cast.conspirePaid = true;
    if (kicks > 0 && printedKicker?.replicate) cast.replicatePaid = kicks;
  },

  adjustMana(g, actor, { mana, delta }) {
    if (!isManaType(mana)) throw new ActionError("Type de mana inconnu.");
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100) throw new ActionError("Quantité invalide.");
    const value = actor.manaPool[mana] + delta;
    if (value < 0) throw new ActionError(`Tu n'as pas assez de mana ${MANA_LABELS[mana]}.`);
    actor.manaPool[mana] = value;
    log(g, actor.id, `${actor.name} ${delta > 0 ? "ajoute" : "dépense"} ${formatMana(Array(Math.abs(delta)).fill(mana))}.`);
  },

  untapAll(g, actor) {
    for (const id of actor.zones.battlefield) untap(g, g.cards[id]!, { ignoreStun: true });
    log(g, actor.id, `${actor.name} dégage ses permanents.`);
  },

  setFaceDown(g, actor, { cardId, faceDown }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield" && card.zone !== "exile") {
      throw new ActionError("Une carte ne peut être face cachée que sur le champ de bataille ou en exil.");
    }
    const wasVisible = isVisibleToAll(card);
    card.faceDown = faceDown;
    if (!faceDown) delete card.faceDownAs;
    if (faceDown) card.revealedTo = [card.controllerId];
    const name = wasVisible || !faceDown ? cardName(g, card) : "une carte";
    log(g, actor.id, `${actor.name} ${faceDown ? "retourne face cachée" : "retourne face visible"} ${name}.`);
  },

  transform(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    const faces = g.cardData[card.cardId]?.faces?.length ?? 0;
    if (faces < 2) throw new ActionError("Cette carte n'a qu'une face.");
    const before = cardName(g, card);
    card.faceIndex = (card.faceIndex + 1) % faces;
    log(g, actor.id, `${actor.name} transforme ${before} en ${cardName(g, card)}.`);
  },

  adjustCardCounter(g, actor, { cardId, kind: typed, delta }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (!typed.trim()) throw new ActionError("Type de marqueur vide.");
    // Un nom saisi en français ou en anglais (« étourdissement », « stun ») désigne le même marqueur (counters.ts).
    const kind = counterKey(typed);
    const value = Math.max(0, (card.counters[kind] ?? 0) + delta);
    if (value === 0) delete card.counters[kind];
    else card.counters[kind] = value;
    log(g, actor.id, `${actor.name} ${delta >= 0 ? "ajoute" : "retire"} ${plural(Math.abs(delta), `marqueur ${counterLabel(kind)}`)} ${delta >= 0 ? "sur" : "de"} ${cardName(g, card)}.`);
  },

  attach(g, actor, { cardId, targetId }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    const previousHost = card.attachedTo;
    if (targetId === null) {
      delete card.attachedTo;
      log(g, actor.id, `${actor.name} détache ${cardName(g, card)}.`);
      emitUnattached(g, card, previousHost);
      return;
    }
    if (targetId === cardId) throw new ActionError("Une carte ne peut pas s'attacher à elle-même.");
    const target = getCard(g, targetId);
    if (card.zone !== "battlefield" || target.zone !== "battlefield") {
      throw new ActionError("Les deux cartes doivent être sur le champ de bataille.");
    }
    card.attachedTo = targetId;
    card.timestamp = nextTimestamp(g);
    log(g, actor.id, `${actor.name} attache ${cardName(g, card)} à ${cardName(g, target)}.`);
    emitUnattached(g, card, previousHost);
    noteAttached(g, card);
  },

  changeControl(g, actor, { cardId, controllerId }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents changent de contrôleur.");
    const newController = getPlayer(g, controllerId);
    if (card.controllerId !== controllerId) giveControl(g, card, controllerId);
  },

  revealCards(g, actor, { cardIds, to }) {
    const targets = to === "all" ? g.turnOrder : to;
    for (const id of targets) getPlayer(g, id);
    const names: string[] = [];
    for (const id of cardIds) {
      const card = getCard(g, id);
      if (!canSee(g, card, actor.id)) throw new ActionError("Tu ne peux révéler qu'une carte que tu vois.");
      addRevealed(card, targets);
      names.push(cardName(g, card));
    }
    const audience = to === "all" ? "à tous" : `à ${targets.map((id) => g.players[id]!.name).join(", ")}`;
    // Le journal est public : on ne nomme les cartes que si elles sont révélées à tous.
    const what = to === "all" ? names.join(", ") : plural(names.length, "carte");
    log(g, actor.id, `${actor.name} révèle ${what} ${audience}.`);
  },

  createToken(g, actor, { card, count, tapped }) {
    const n = count ?? 1;
    assertCount(n);
    g.cardData[card.id] ??= card;
    for (let i = 0; i < n; i++) {
      const instance = newInstance(g, card.id, actor.id, "battlefield");
      instance.isToken = true;
      instance.tapped = tapped ?? false;
      actor.zones.battlefield.push(instance.instanceId);
      emitEnters(g, instance);
    }
    log(g, actor.id, `${actor.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${card.name}.`);
  },

  adjustLife(g, actor, { playerId, delta }) {
    getPlayer(g, playerId);
    const sharers = lifeSharers(g, playerId);
    for (const p of sharers) p.life += delta;
    if (delta < 0) noteLifeLost(g, playerId, -delta);
    const who = names(sharers);
    const verb = sharers.length > 1 ? (delta >= 0 ? "gagnent" : "perdent") : delta >= 0 ? "gagne" : "perd";
    log(g, actor.id, `${who} ${verb} ${Math.abs(delta)} PV (${sharers[0]!.life}).`);
  },

  setMonarch(g, actor, { playerId }) {
    if (playerId === null) {
      delete g.monarch;
      log(g, actor.id, "Il n'y a plus de monarque.");
      return;
    }
    getPlayer(g, playerId);
    setMonarch(g, playerId);
  },

  adjustPoison(g, actor, { playerId, delta }) {
    getPlayer(g, playerId);
    const sharers = lifeSharers(g, playerId);
    for (const p of sharers) p.poison = Math.max(0, p.poison + delta);
    const total = sharers[0]!.poison;
    log(g, actor.id, `${names(sharers)} ${sharers.length > 1 ? "ont" : "a"} ${plural(total, "marqueur poison", "marqueurs poison")}.`);
  },

  adjustCommanderDamage(g, actor, { playerId, commanderId, delta, affectLife }) {
    getPlayer(g, playerId);
    const commander = getCard(g, commanderId);
    if (!commander.isCommander) throw new ActionError("Cette carte n'est pas un commandant.");
    const sharers = lifeSharers(g, playerId);
    const total = Math.max(0, (sharers[0]!.commanderDamage[commanderId] ?? 0) + delta);
    for (const p of sharers) {
      p.commanderDamage[commanderId] = total;
      if (affectLife ?? true) p.life -= delta;
    }
    const verb = sharers.length > 1 ? (delta >= 0 ? "subissent" : "retirent") : delta >= 0 ? "subit" : "retire";
    log(
      g,
      actor.id,
      `${names(sharers)} ${verb} ${Math.abs(delta)} blessures de ${cardName(g, commander)} (total ${total}/${g.settings.commanderDamageLimit}).`,
    );
  },

  adjustPlayerCounter(g, actor, { playerId, kind, delta }) {
    const player = getPlayer(g, playerId);
    if (!kind.trim()) throw new ActionError("Type de marqueur vide.");
    const value = Math.max(0, (player.counters[kind] ?? 0) + delta);
    if (value === 0) delete player.counters[kind];
    else player.counters[kind] = value;
    log(g, actor.id, `${player.name} a ${value} ${kind}.`);
  },

  nextStep(g, actor, { to }) {
    assertTurnDriver(g, actor);
    assertStackEmpty(g);
    assertMulligansDone(g);
    assertNoResponseWindow(g);
    assertHandSizeRespected(g);
    if (to === undefined && g.turn.step === "cleanup") return advanceTurn(g, actor, { type: "passTurn" });
    if (to !== undefined && !isTurnStep(to)) throw new ActionError("Étape inconnue.");
    // Phases supplémentaires (500.8) : la suite peut être une étape plus « tôt » dans la liste (second combat).
    const following = followingStep(g);
    const target = to ?? (stepIndex(following) < stepIndex(g.turn.step) ? following : TURN_STEPS[stepIndex(g.turn.step) + 1]!);
    if (stepIndex(target) <= stepIndex(g.turn.step) && !(target === following && extraPhaseNext(g))) {
      throw new ActionError("On ne revient pas en arrière dans le tour.");
    }
    advanceTurn(g, actor, { type: "nextStep", to: target });
  },

  passTurn(g, actor) {
    assertTurnDriver(g, actor);
    assertStackEmpty(g);
    assertMulligansDone(g);
    assertNoResponseWindow(g);
    assertHandSizeRespected(g);
    if (nextActivePlayer(g, g.turn.activePlayerId) === null) throw new ActionError("Plus aucun joueur en lice.");
    advanceTurn(g, actor, { type: "passTurn" });
  },

  chooseNameType(g, actor, { cardId, name, creatureType }) {
    const pending = g.nameTypeChoice;
    if (!pending || pending.cardId !== cardId) throw new ActionError("Aucun choix de nom n'est en attente pour cette carte.");
    if (pending.playerId !== actor.id) throw new ActionError("Seul le contrôleur de l'Équipement choisit.");
    const n = (name ?? "").trim();
    const t = (creatureType ?? "").trim();
    if (!n) throw new ActionError("Choisis un nom de carte de créature.");
    if (!/^[A-Z][A-Za-z'-]*(?: [A-Z][A-Za-z'-]*)?$/.test(t) || !isCreatureSubtype(t)) throw new ActionError("Choisis un type de créature (un mot, en anglais : Human, Elf…).");
    const card = getCard(g, cardId);
    card.chosenNameType = { name: n, type: t };
    delete g.nameTypeChoice;
    log(g, actor.id, `${actor.name} choisit le nom « ${n} » et le type de créature ${t} pour ${cardName(g, card)}.`);
  },

  stayTapped(g, actor, { cardId, keep }) {
    const card = getCard(g, cardId);
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur du permanent choisit de le dégager ou non.");
    if (g.settings.enforceRules && !mayStayTapped(g, card)) throw new ActionError(`${cardName(g, card)} n'a pas « You may choose not to untap ».`);
    if (keep) card.stayTapped = true;
    else delete card.stayTapped;
    log(g, actor.id, keep ? `${actor.name} ne dégagera pas ${cardName(g, card)} à son étape de dégagement.` : `${actor.name} dégagera ${cardName(g, card)} à son étape de dégagement.`);
  },

  setPriorityStops(g, actor, { stops }) {
    if (!Array.isArray(stops) || !stops.every((s) => RESPONSE_STEPS.has(s))) {
      throw new ActionError("On ne peut s'arrêter qu'aux étapes clés.");
    }
    actor.priorityStops = TURN_STEPS.filter((s) => stops.includes(s));
  },

  chooseTargets(g, actor, { cardId, targets }) {
    const card = getCard(g, cardId);
    if (card.newTargets && (!card.ability || card.retargetBy !== undefined)) return chooseCopyTargets(g, actor, card, targets);
    const ability = card.ability;
    if (!ability || card.zone !== "stack" || !ability.needsTargets) throw new ActionError("Cette capacité n'attend pas de cibles.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur de la capacité choisit ses cibles.");
    const effects = abilityEffects(g, card);
    const maxTargets = effects ? expandTargetSpecs(effects.targets, opponentsOf(g, actor.id).length, anyNumberSlots(g)).length : 0;
    if (!effects || targets.length > maxTargets || targets.length < requiredTargets(effects.targets)) throw new ActionError("Nombre de cibles invalide.");
    // « Pour chaque adversaire » : une cible au plus par adversaire.
    if (effects.targets.some((s) => s.perOpponent || s.perPlayer)) {
      const owners = targets.filter((t) => t.kind === "card").map((t) => g.cards[t.id]?.controllerId);
      if (new Set(owners).size !== owners.length) throw new ActionError(effects.targets.some((s) => s.perPlayer) ? "Une seule cible par joueur." : "Une seule cible par adversaire.");
      const missing = missingPerPlayerTarget(g, effects.targets, targets, actor.id, card.instanceId);
      if (missing) throw new ActionError(`Choisis aussi une cible contrôlée par ${missing}.`);
    }
    targets.forEach((t, i) => {
      const spec = specAt(effects.targets, i)!;
      if (!isLegalTarget(g, spec, t, actor.id, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${spec.label}.`);
    });
    const dup = targetSetError(g, effects.targets, targets);
    if (dup) throw new ActionError(dup);
    if (!exchangePairLegal(g, effects, (i) => (targets[i] ? [targets[i]!] : []))) throw new ActionError("Ces deux cibles ne respectent pas la condition de l'échange.");
    card.targets = targets.map((t) => ({ ...t }));
    delete ability.needsTargets;
    emitTargeted(g, card);
    log(g, actor.id, targets.length > 0 ? `${actor.name} vise ${targets.map((t) => targetName(g, t)).join(", ")} avec la capacité de ${ability.sourceName}.` : `${actor.name} ne choisit aucune cible pour la capacité de ${ability.sourceName}.`);
  },

  activateAbility(g, actor, { cardId, index, targets, sacrifice, sacrifices, color, exile, crew, discard, tap, payWith, x }) {
    activateAbility(g, actor, cardId, index, targets ?? [], sacrifice, color, exile, crew, sacrifices, discard, tap, payWith, x ?? 0);
  },

  decideOptional(g, actor, { cardId, accept, choice, x, faceDown }) {
    const card = getCard(g, cardId);
    const ability = card.ability;
    if (!ability?.awaitingDecision || card.zone !== "stack") throw new ActionError("Cette capacité n'attend pas de réponse.");
    const decider = ability.decider ?? card.controllerId;
    if (decider !== actor.id) throw new ActionError(`C'est à ${g.players[decider]!.name} de décider.`);
    const trigger = stackTrigger(g.cardData[card.cardId], ability);
    // « … unless that player pays {1} » : payer empêche l'effet.
    if (ability.decider !== undefined || (trigger?.unless && ability.unlessPaid === undefined)) {
      const u = trigger!.unless!;
      const age = u.perAge ? Math.max(1, g.cards[ability.sourceId]?.counters["age"] ?? 1) : 1;
      if (accept) {
        if (u.discard && u.discardRandom) {
          if (actor.zones.hand.length === 0) throw new ActionError("Ta main est vide : tu ne peux pas défausser.");
          const hand = [...actor.zones.hand];
          g.rngState = shuffleInPlace(hand, g.rngState);
          const picked = getCard(g, hand[0]!);
          const name = cardName(g, picked);
          discardCard(g, picked.instanceId);
          log(g, actor.id, `${actor.name} défausse ${name} (au hasard).`);
        } else if (u.discard) {
          const chosen = choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.zone !== "hand" || chosen.ownerId !== actor.id) throw new ActionError("Choisis une carte de ta main à défausser.");
          if (u.discardType && !new RegExp(`\\b${u.discardType}\\b`, "i").test(g.cardData[chosen.cardId]?.faces?.[0]?.typeLine ?? g.cardData[chosen.cardId]?.typeLine ?? "")) throw new ActionError(`Il faut défausser une carte de type ${u.discardType}.`);
          const name = cardName(g, chosen);
          discardCard(g, chosen.instanceId);
          log(g, actor.id, `${actor.name} défausse ${name}.`);
        }
        // Coûts de permanent, de cimetière ou de marqueur : vérifiés avant tout paiement, puis payés.
        const src = g.cards[ability.sourceId];
        if (u.permanent) {
          const chosen = choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.controllerId !== actor.id || !matchesPermanent(g, chosen, u.permanent.filter, actor.id) || (u.permanent.another && chosen.instanceId === ability.sourceId)) {
            throw new ActionError(`Choisis un(e) ${permanentLabel(u.permanent.filter)} que tu contrôles.`);
          }
          const name = cardName(g, chosen);
          if (u.permanent.action === "sacrifice") {
            sacrificePermanent(g, chosen);
            log(g, actor.id, `${actor.name} sacrifie ${name}.`);
          } else {
            moveCardTo(g, chosen.instanceId, "hand", "top");
            log(g, actor.id, `${actor.name} remet ${name} dans sa main.`);
          }
        }
        if (u.exileGraveyard) {
          const gy = actor.zones.graveyard.map((id) => g.cards[id]!).filter((c) => !u.exileGraveyard!.type || new RegExp(`\\b${u.exileGraveyard!.type}\\b`, "i").test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""));
          const chosen = u.exileGraveyard.top ? gy.at(-1) : choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.zone !== "graveyard" || chosen.ownerId !== actor.id) throw new ActionError(u.exileGraveyard.top ? `Tu n'as aucune carte ${u.exileGraveyard.type ?? ""} dans ton cimetière.` : "Choisis une carte de ton cimetière à exiler.");
          const name = cardName(g, chosen);
          moveCardTo(g, chosen.instanceId, "exile", "top");
          log(g, actor.id, `${actor.name} exile ${name} de son cimetière.`);
        }
        if (u.removeCounter) {
          if (!src || src.zone !== "battlefield" || (src.counters[u.removeCounter] ?? 0) <= 0) throw new ActionError(`Il n'y a aucun marqueur ${u.removeCounter} à retirer.`);
          src.counters[u.removeCounter] = src.counters[u.removeCounter]! - 1;
          log(g, actor.id, `${actor.name} retire un marqueur ${u.removeCounter} de ${cardName(g, src)}.`);
        }
        if (u.life) {
          if (actor.life < u.life * age) throw new ActionError("Tu n'as pas assez de points de vie.");
          payLife(g, actor, u.life * age);
        }
        if (u.mana) {
          const x = u.xPower ? unlessX(g, ability.sourceId) : 0;
          const paid = payMana(g, actor, u.mana.repeat(age), x, 0, undefined, "payer ce coût");
          log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"}.`);
        }
        if (u.life) log(g, actor.id, `${actor.name} paie ${u.life * age} PV.`);
      } else {
        log(g, actor.id, `${actor.name} ne paie pas pour « ${ability.text} ».`);
      }
      ability.unlessPaid = accept;
      if (u.echo && g.cards[ability.sourceId]) delete g.cards[ability.sourceId]!.echoDue;
      delete ability.awaitingDecision;
      delete ability.decider;
      resolveAbility(g, card);
      return;
    }
    if (accept && trigger) {
      const sac = trigger.effects.effects.find((e) => e.type === "sacrifice");
      if (sac && sac.type === "sacrifice") {
        const chosen = choice ? g.cards[choice] : undefined;
        if (!chosen || chosen.controllerId !== actor.id || !matchesPermanent(g, chosen, sac.filter, actor.id)) {
          throw new ActionError(`Choisis un(e) ${permanentLabel(sac.filter)} à sacrifier.`);
        }
        ability.choice = chosen.instanceId;
      }
      if (trigger.payLife) payLife(g, actor, trigger.payLife);
      if (trigger.payMana) {
        let xValue = 0;
        if (/\{X\}/i.test(trigger.payMana)) {
          xValue = x ?? 0;
          const max = trigger.effects.effects.some((e) => e.type === "copyEventSpellPerCreature") ? copyPerCreatureOptions(g, card).length : (ability.eventAmount ?? 100);
          if (!Number.isInteger(xValue) || xValue < 0 || xValue > max) throw new ActionError(`X doit être entre 0 et ${max}.`);
          card.xValue = xValue;
        }
        const paid = payMana(g, actor, trigger.payMana, xValue, 0, undefined, "payer ce coût");
        log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"}.`);
      }
    }
    delete ability.awaitingDecision;
    ability.accepted = accept;
    if (accept && faceDown) ability.faceDown = true;
    log(g, actor.id, `${actor.name} ${accept ? "accepte" : "refuse"} : « ${ability.text} ».`);
    resolveAbility(g, card);
  },

  chooseCards(g, actor, { cardId, cardIds }) {
    const card = getCard(g, cardId);
    const pending = card.cardChoice;
    if (!pending || card.zone !== "stack") throw new ActionError("Aucun choix de cartes n'est en attente.");
    const chooser = pending.playerId ?? card.controllerId;
    if (chooser !== actor.id) throw new ActionError(`C'est à ${g.players[chooser]!.name} de choisir.`);
    const chosen = [...new Set(cardIds)];
    // 800.4g : le contrôleur de l'objet a désigné le joueur qui fait le choix à la place du joueur parti.
    if (pending.reassign) {
      const pick = chosen.length === 1 && pending.options.includes(chosen[0]!) ? chosen[0]!.slice(PROLIFERATE_PLAYER.length) : undefined;
      if (!pick) throw new ActionError("Choisis un joueur.");
      card.cardChoice = { ...pending.reassign, playerId: pick };
      log(g, actor.id, `${actor.name} désigne ${g.players[pick]!.name} pour faire ce choix (800.4g).`);
      return;
    }
    if (chosen.length < pending.min || chosen.length > pending.max || chosen.some((id) => !pending.options.includes(id))) {
      throw new ActionError(pending.min === pending.max ? `Choisis ${plural(pending.max, "carte")} parmi celles proposées.` : `Choisis au plus ${plural(pending.max, "carte")} parmi celles proposées.`);
    }
    if (pending.lessIfType && chosen.length < pending.max) {
      const only = chosen.length === 1 && new RegExp(`\\b${pending.lessIfType}\\b`, "i").test(g.cardData[g.cards[chosen[0]!]!.cardId]?.typeLine ?? "");
      if (!only) throw new ActionError(`Défausse ${plural(pending.max, "carte")}, ou une seule carte de type ${pending.lessIfType}.`);
    }
    // Myriad Landscape : « two basic land cards that share a land type ».
    if (pending.sameLandType && chosen.length > 1) {
      const types = (id: CardInstanceId) => ["Plains", "Island", "Swamp", "Mountain", "Forest"].filter((t) => new RegExp(`\\b${t}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine.split("—")[1] ?? ""));
      if (!types(chosen[0]!).some((t) => chosen.every((id) => types(id).includes(t)))) throw new ActionError("Les terrains choisis doivent partager un type de terrain.");
    }
    if (pending.perPlayer && new Set(chosen.map((id) => g.cards[id]!.controllerId)).size !== chosen.length) {
      throw new ActionError("Choisis une seule créature (ou un seul permanent) par joueur.");
    }
    // « … unless its controller pays {3} » : répondre « oui » paie (un paiement impossible est refusé, la réponse reste à donner).
    if (pending.payMana && chosen.length > 0) {
      const paid = payMana(g, actor, pending.payMana, 0, 0, undefined, "payer ce coût");
      log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"}.`);
    }
    card.choices = { ...(card.choices ?? {}), [pending.index]: chosen };
    delete card.cardChoice;
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  declineCast(g, actor, { cardId }) {
    const pending = g.pendingCast;
    if (!pending || pending.cardId !== cardId) throw new ActionError("Aucun lancer gratuit n'est en attente pour cette carte.");
    if (pending.playerId !== actor.id) throw new ActionError("Seul le joueur qui peut lancer cette carte y renonce.");
    const card = getCard(g, cardId);
    delete g.pendingCast;
    delete card.castPermission;
    log(g, actor.id, `${actor.name} ne lance pas ${cardName(g, card)}.`);
    if (pending.declined === "bottom") {
      const moved = moveCardTo(g, cardId, "library", "bottom");
      // 702.85a, « in a random order » : mêlée au hasard aux cartes mises dessous par le même effet.
      const library = g.players[moved.ownerId]!.zones.library;
      const group = [...(pending.randomBottom ?? []).filter((id) => library.includes(id)), moved.instanceId];
      if (moved.zone === "library" && group.length > 1) {
        const rest = library.filter((id) => !group.includes(id));
        g.rngState = shuffleInPlace(group, g.rngState);
        library.splice(0, library.length, ...rest, ...group);
      }
    }
    // Découvrir (701.57a) : la carte non lancée va dans la main.
    if (pending.declined === "hand") moveCardTo(g, cardId, "hand", "top");
    // Folie (702.35a) : la carte non lancée va au cimetière.
    if (pending.declined === "graveyard") moveCardTo(g, cardId, "graveyard", "top");
    // Chandra, Torch of Defiance : « If you don't, Chandra deals 2 damage to each opponent » (fin de la même résolution).
    const src = pending.onDecline ? g.cards[pending.onDecline.sourceId] : undefined;
    if (pending.onDecline && src) applySpellEffects(g, src, pending.onDecline.effects, [], []);
    promoteCastQueue(g, pending.playerId, pending.queue);
  },

  commanderZone(g, actor, { cardId, accept }) {
    const index = g.commanderChoices?.findIndex((c) => c.cardId === cardId) ?? -1;
    if (index < 0) throw new ActionError("Ce commandant n'attend aucun choix.");
    const card = getCard(g, cardId);
    if (card.ownerId !== actor.id) throw new ActionError("Seul le propriétaire d'un commandant choisit sa zone.");
    g.commanderChoices!.splice(index, 1);
    if (g.commanderChoices!.length === 0) delete g.commanderChoices;
    if (accept) {
      moveCardTo(g, cardId, "command", "top");
      log(g, actor.id, `${actor.name} met ${cardName(g, card)} dans la zone de commandement.`);
    } else {
      card.commanderDeclined = true;
      log(g, actor.id, `${actor.name} laisse ${cardName(g, card)} ${zoneTo(card.zone)}.`);
    }
  },

  orderTriggers(g, actor, { ids }) {
    const index = g.triggerOrder?.findIndex((o) => o.playerId === actor.id) ?? -1;
    if (index < 0) throw new ActionError("Aucune de tes capacités déclenchées n'attend son ordre.");
    const group = g.triggerOrder![index]!;
    if (ids.length !== group.ids.length || !group.ids.every((id) => ids.includes(id)) || new Set(ids).size !== ids.length) {
      throw new ActionError("L'ordre doit reprendre exactement les capacités déclenchées à ordonner.");
    }
    // Sur la pile, la dernière mise se résout en premier : on remplit les mêmes places, du dessous vers le dessus.
    const slots = group.ids.map((id) => g.stack.indexOf(id)).sort((a, b) => a - b);
    [...ids].reverse().forEach((id, i) => {
      g.stack[slots[i]!] = id;
    });
    g.triggerOrder!.splice(index, 1);
    if (g.triggerOrder!.length === 0) delete g.triggerOrder;
    const label = (id: CardInstanceId) => g.cards[id]?.ability?.sourceName ?? "?";
    log(g, actor.id, `${actor.name} ordonne ses capacités déclenchées : ${ids.map(label).join(", puis ")} (la première se résout en premier).`);
  },

  chooseReplacement() {
    // Traité par `applyAction` : la réponse relance l'action qui a posé la question.
    throw new ActionError("Aucun choix d'effet de remplacement n'est en attente.");
  },

  chooseMana(g, actor, { mana }) {
    const pending = g.pendingMana;
    if (!pending || pending.playerId !== actor.id) throw new ActionError("Aucun choix de mana n'est en attente.");
    if (mana.length !== pending.count) throw new ActionError(`Choisis exactement ${pending.count} mana.`);
    if (mana.some((m) => !pending.allowed.includes(m))) throw new ActionError(`Couleurs permises : ${formatMana(pending.allowed)}.`);
    if (pending.sameColor && new Set(mana).size > 1) throw new ActionError("Tout le mana doit être de la même couleur.");
    if (pending.distinct && new Set(mana).size < mana.length) throw new ActionError("Le mana doit être de couleurs différentes.");
    if (pending.restrict) {
      for (const m of mana) (actor.restrictedMana ??= []).push({ mana: m, subtype: pending.restrict, abilities: false });
      log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName} ; réservé aux sorts : ${pending.restrict.toLowerCase()}).`);
      delete g.pendingMana;
      return;
    }
    for (const m of mana) actor.manaPool[m] += 1;
    if (pending.persist) {
      const keep = actor.manaPersist?.turn === g.turn.number ? actor.manaPersist.mana : emptyPool();
      for (const m of mana) keep[m] += 1;
      actor.manaPersist = { turn: g.turn.number, mana: keep };
    }
    log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName})${pending.persist ? " ; il reste jusqu'à la fin du tour" : ""}.`);
    delete g.pendingMana;
  },

  keepLegend(g, actor, { cardId }) {
    const choice = g.legendChoices?.find((c) => c.playerId === actor.id && c.ids.includes(cardId));
    if (!choice) throw new ActionError("Ce permanent n'est pas à choisir pour la règle des légendes.");
    // Les autres partent avec les autres actions d'état du passage, quand chacun a choisi (704.3, 704.5j : `scanStateBasedActions`).
    (g.legendKept ??= []).push(cardId);
    g.legendChoices = g.legendChoices!.filter((c) => c !== choice);
    if (g.legendChoices.length === 0) delete g.legendChoices;
  },

  chooseModes(g, actor, { cardId, modes }) {
    const card = getCard(g, cardId);
    if (!card.modes || card.modes.chosen || card.zone !== "stack") throw new ActionError("Aucun choix de modes n'est en attente.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul son contrôleur choisit les modes.");
    const effects = card.ability ? abilityEffects(g, card) : spellEffectsOf(g, card);
    const spec = effects?.modes;
    if (!spec) throw new ActionError("Ce sort n'a pas de modes.");
    // Akroma's Will : « if you control a commander as you cast this spell » (noté en lançant le sort).
    const chosen = checkModes(spec, modes, card.ability ? controlsCommander(g, actor.id) : !!card.castWithCommander, card.xValue ?? 0);
    // 700.2b : un mode dont une cible obligatoire n'a aucun choix légal ne peut pas être choisi.
    if (card.ability && card.modes.atStack) {
      const possible = legalModes(g, card);
      if (chosen.some((i) => !possible.includes(i) && !modesAlreadyChosen(g, g.cards[card.ability!.sourceId], spec).includes(i))) throw new ActionError("Ce mode n'a aucune cible légale : il ne peut pas être choisi.");
    }
    if (spec.exclusive && card.ability) {
      const source = g.cards[card.ability.sourceId];
      if (source && chosen.some((i) => modesAlreadyChosen(g, source, spec).includes(i))) throw new ActionError("Ce mode a déjà été choisi.");
      if (source?.zone === "battlefield") {
        source.modesChosen = [...modesAlreadyChosen(g, source, spec), ...chosen];
        source.modesChosenTurn = g.turn.number;
      }
    }
    card.modes.chosen = chosen;
    log(g, actor.id, `${actor.name} choisit : ${chosen.map((i) => `« ${spec.list[i]!.label} »`).join(", ")}.`);
    // 700.2b : capacité déclenchée : les modes sont choisis en la mettant sur la pile, puis ses cibles (Titan of Industry) ; elle se résout plus tard.
    if (card.ability && (card.modes.atStack || modesTargeted(effects))) {
      const targets = abilityEffects(g, card)!.targets;
      if (targets.length > 0) assignAbilityTargets(g, card, targets);
      return;
    }
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  scry(g, actor, { cardId, top, bottom, shuffle }) {
    const card = getCard(g, cardId);
    if (!card.scry || card.scry.done || card.zone !== "stack") throw new ActionError("Aucun regard n'est en attente pour ce sort.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul son contrôleur range les cartes du regard.");
    const library = actor.zones.library;
    const looked = library.slice(0, card.scry.count);
    const chosen = [...top, ...bottom];
    if (chosen.length !== looked.length || new Set(chosen).size !== chosen.length || chosen.some((id) => !looked.includes(id))) {
      throw new ActionError(`Range exactement les ${plural(looked.length, "carte")} du dessus de ta bibliothèque.`);
    }
    if (card.scry.topOnly && bottom.length > 0) throw new ActionError("Les cartes regardées retournent toutes au-dessus de ta bibliothèque.");
    if (card.scry.keepOne && top.length > 1) throw new ActionError("Une seule carte au plus reste au-dessus de ta bibliothèque.");
    if (shuffle && !card.scry.mayShuffle) throw new ActionError("Ce sort ne permet pas de mélanger.");
    if (card.scry.surveil) {
      // Surveillance (701.25a) : les cartes écartées vont au cimetière, le reste au-dessus dans l'ordre choisi.
      library.splice(0, looked.length, ...top);
      for (const id of bottom) moveCardTo(g, id, "graveyard", "top");
      card.scry.done = true;
      log(g, actor.id, `${actor.name} garde ${plural(top.length, "carte")} au-dessus et en met ${bottom.length} au cimetière.`);
      noteSurveil(g, actor);
    } else {
      library.splice(0, looked.length);
      library.unshift(...top);
      // Thassa's Oracle : « the rest on the bottom of your library in a random order ».
      const under = [...bottom];
      if (card.scry.keepOne) g.rngState = shuffleInPlace(under, g.rngState);
      library.push(...under);
      card.scry.done = true;
      if (card.scry.topOnly) log(g, actor.id, `${actor.name} remet ${plural(top.length, "carte")} au-dessus de sa bibliothèque dans l'ordre de son choix.`);
      else log(g, actor.id, `${actor.name} garde ${plural(top.length, "carte")} au-dessus et en met ${bottom.length} au-dessous.`);
    }
    if (shuffle) {
      shuffleLibrary(g, actor);
      log(g, actor.id, `${actor.name} mélange sa bibliothèque.`);
    }
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  passPriority(g, actor) {
    const priority = g.priority;
    if (!priority) throw new ActionError("La pile est vide : personne n'a la priorité.");
    const picking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (picking) throw new ActionError(`${g.players[picking.cardChoice!.playerId ?? picking.controllerId]!.name} doit d'abord choisir une carte pour ${cardName(g, picking)}.`);
    const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
    if (choosing) throw new ActionError(`${g.players[choosing.controllerId]!.name} doit d'abord choisir les modes de ${cardName(g, choosing)}.`);
    const scrying = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scrying) throw new ActionError(`${g.players[scrying.controllerId]!.name} doit d'abord ranger les cartes de son regard.`);
    const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (deciding) {
      throw new ActionError(`${g.players[deciding.ability!.decider ?? deciding.controllerId]!.name} doit d'abord décider pour la capacité de ${deciding.ability!.sourceName}.`);
    }
    const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copying) throw new ActionError(`${g.players[copying.retargetBy ?? copying.controllerId]!.name} doit d'abord choisir les cibles de ${copying.retargetBy ? "" : "la copie de "}${cardName(g, copying)}.`);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      throw new ActionError(
        `${g.players[waiting.controllerId]!.name} doit d'abord choisir les cibles de la capacité de ${waiting.ability!.sourceName}.`,
      );
    }
    if (!samePriorityUnit(g, priority.playerId, actor.id)) {
      throw new ActionError(`C'est à ${g.players[priority.playerId]!.name} d'agir.`);
    }
    const units = priorityUnits(g);
    const unit = units.find((u) => u.includes(actor.id))!;
    priority.passed = [...new Set([...priority.passed, ...unit])];
    log(g, actor.id, `${names(unit.map((id) => g.players[id]!))} ${unit.length > 1 ? "passent" : "passe"}.`);
    if (priority.pending && g.stack.length === 0) {
      // Pile vide : on cherche le prochain qui veut répondre, sinon le tour avance.
      const from = units.indexOf(unit);
      const next = units
        .slice(from + 1)
        .find((u) => !u.some((id) => priority.passed.includes(id)) && unitWantsToRespond(g, u, g.turn.step));
      if (next) {
        priority.playerId = next[0]!;
        return;
      }
      const pending = priority.pending;
      g.priority = null;
      advanceTurn(g, g.players[turnDriverId(g)]!, pending, true);
      return;
    }
    if (units.every((u) => u.some((id) => priority.passed.includes(id)))) {
      resolveTop(g);
      g.priority = g.stack.length > 0 ? { playerId: turnDriverId(g), passed: [] } : null;
      return;
    }
    const next = units[(units.indexOf(unit) + 1) % units.length]!;
    priority.playerId = next[0]!;
  },

  setSchemeInMotion(g, actor) {
    if (g.archenemyId !== actor.id) throw new ActionError("Seul l'archenemy met des machinations en marche.");
    const top = actor.zones.schemes[0];
    if (!top) throw new ActionError("Ta pioche de machinations est vide.");
    const scheme = moveCardTo(g, top, "command", "top");
    log(g, actor.id, `${actor.name} met en marche la machination ${cardName(g, scheme)}.`);
  },

  planeswalk(g, actor) {
    if (!g.settings.planechase) throw new ActionError("La variante Planechase n'est pas activée.");
    planeswalk(g, actor);
  },

  rollPlanarDie(g, actor) {
    if (!g.settings.planechase) throw new ActionError("La variante Planechase n'est pas activée.");
    const cost = g.turn.planarDieRolls;
    g.turn.planarDieRolls += 1;
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    // Dé planaire : une face planeswalk, une face chaos, quatre faces vierges.
    const face = Math.floor(r.value * 6);
    // 706.7 : « whenever a player rolls one or more dice » se déclenche aussi (les effets qui lisent un nombre, comme « ignore the lowest roll », l'ignorent).
    emit(g, { type: "diceRolled", playerId: actor.id });
    const costText = cost > 0 ? ` (coût : {${cost}})` : "";
    if (face === 0) {
      log(g, actor.id, `${actor.name} lance le dé planaire${costText} : planeswalk !`);
      planeswalk(g, actor);
    } else if (face === 1) {
      const plane = g.plane[0];
      log(g, actor.id, `${actor.name} lance le dé planaire${costText} : chaos${plane ? ` (${cardName(g, g.cards[plane]!)})` : ""} !`);
    } else {
      log(g, actor.id, `${actor.name} lance le dé planaire${costText} : rien.`);
    }
  },

  rollDie(g, actor, { sides }) {
    if (!Number.isInteger(sides) || sides < 2 || sides > 1000) {
      throw new ActionError("Nombre de faces invalide.");
    }
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    const result = 1 + Math.floor(r.value * sides);
    log(g, actor.id, `${actor.name} lance un dé à ${sides} faces : ${result}.`);
  },

  concede(g, actor) {
    if (actor.hasConceded) throw new ActionError("Tu as déjà abandonné.");
    // Quand les points de vie sont partagés, l'équipe perd ensemble.
    const leaving = g.settings.sharedTeamLife ? lifeSharers(g, actor.id) : [actor];
    log(g, actor.id, `${names(leaving)} ${leaving.length > 1 ? "abandonnent" : "abandonne"} la partie.`);
    leaveGame(g, leaving);
  },
};

// ---------------------------------------------------------------------------
// Outils internes, exportés pour la mise en place de partie et les tests.

export function getPlayer(g: GameState, id: PlayerId): PlayerState {
  const player = g.players[id];
  if (!player) throw new ActionError("Joueur inconnu.");
  return player;
}

export function getCard(g: GameState, id: CardInstanceId): CardInstance {
  const card = g.cards[id];
  if (!card) throw new ActionError("Carte introuvable.");
  return card;
}

/** Liste (modifiable) des cartes d'une zone. */
export function zoneList(g: GameState, card: Pick<CardInstance, "zone" | "ownerId" | "controllerId">): CardInstanceId[] {
  if (card.zone === "stack" || card.zone === "planarDeck" || card.zone === "plane") return g[card.zone];
  const holder = card.zone === "battlefield" || card.zone === "phasedOut" ? card.controllerId : card.ownerId;
  return g.players[holder]!.zones[card.zone];
}

export function canSee(g: GameState, card: CardInstance, viewerId: PlayerId): boolean {
  if (card.revealedTo.includes(viewerId)) return true;
  // Realmwalker, Bolas's Citadel : son propriétaire peut regarder à tout moment la carte du dessus de sa bibliothèque.
  if (card.zone === "library" && card.ownerId === viewerId && g.players[viewerId]?.zones.library[0] === card.instanceId && looksAtTop(g, viewerId)) return true;
  // Oracle of Mul Daya : « Play with the top card of your library revealed » : visible de tous.
  if (card.zone === "library" && g.players[card.ownerId]?.zones.library[0] === card.instanceId && playsTopRevealed(g, card.ownerId)) return true;
  if (HIDDEN_ORDERED_ZONES.has(card.zone)) return false;
  if (card.zone === "hand") {
    return card.ownerId === viewerId || (g.settings.teammatesSeeHands && areTeammates(g, card.ownerId, viewerId));
  }
  if (card.faceDown) return card.controllerId === viewerId;
  return true;
}

function isVisibleToAll(card: CardInstance): boolean {
  return PUBLIC_ZONES.has(card.zone) && !card.faceDown;
}

/**
 * Un joueur peut manipuler ses propres cartes, et toute carte visible par tous
 * (pratique pour détruire ou voler un permanent adverse : le journal garde la
 * trace de qui a fait quoi).
 */
function assertCanHandle(g: GameState, actor: PlayerState, card: CardInstance): void {
  if (card.ownerId === actor.id || card.controllerId === actor.id) return;
  if (PUBLIC_ZONES.has(card.zone)) return;
  throw new ActionError("Tu ne peux pas toucher aux cartes cachées d'un autre joueur.");
}

function removeFromZone(g: GameState, card: CardInstance): void {
  const list = zoneList(g, card);
  const index = list.indexOf(card.instanceId);
  if (index >= 0) list.splice(index, 1);
}

function insertAt(list: CardInstanceId[], id: CardInstanceId, zone: Zone, position: "top" | "bottom" | number): void {
  if (typeof position === "number") {
    list.splice(Math.max(0, Math.min(position, list.length)), 0, id);
  } else if (position === "bottom") {
    list.push(id);
  } else if (HIDDEN_ORDERED_ZONES.has(zone)) {
    // Bibliothèque et autres pioches : l'index 0 est le dessus.
    list.unshift(id);
  } else {
    // Autres zones : la carte la plus récente est à la fin (dessus du cimetière, haut de la pile).
    list.push(id);
  }
}

/**
 * Déplace une carte en appliquant les règles de changement de zone :
 * - une carte qui quitte le champ de bataille perd ses marqueurs, se dégage,
 *   revient à son propriétaire et se détache ;
 * - un jeton qui quitte le champ de bataille cesse d'exister ;
 * - une carte qui entre dans une bibliothèque devient un nouvel objet inconnu ;
 * - lancer son commandant depuis la zone de commandement augmente la taxe.
 *
 * Retourne la carte déplacée (son identifiant peut avoir changé).
 */
/** Le marqueur de finalité (Shuri's Fabricator). */
export const FINALITY = "finality";

/** Défausse une carte de la main (701.9) : elle va au cimetière de son propriétaire, puis l'événement « discarded » est émis. */
export function discardCard(g: GameState, cardId: CardInstanceId): void {
  const c = getCard(g, cardId);
  const playerId = c.ownerId;
  // Folie (702.35a) : défaussée en exil plutôt qu'au cimetière (remplacement), puis une capacité déclenchée permet de la lancer.
  if (c.zone === "hand" && madnessCost(g.cardData[c.cardId], c.faceIndex)) {
    const exiled = moveCardTo(g, cardId, "exile", "top");
    if (exiled.zone === "exile") {
      log(g, null, `${cardName(g, exiled)} est défaussée en exil (folie).`);
      emit(g, { type: "discarded", playerId, cardId });
      emit(g, { type: "madnessExiled", cardId });
      return;
    }
  }
  const moved = moveCardTo(g, cardId, "graveyard", "top");
  if (moved.zone === "graveyard") emit(g, { type: "discarded", playerId, cardId });
}

/**
 * « If this would enter, you may discard a land card instead » / « sacrifice a Swamp instead » : le joueur paie (il choisit la carte, ou refuse quand c'est facultatif).
 * Retourne vrai si le coût est payé : la carte arrive alors sur le champ de bataille. Sans coût payé, elle va au cimetière de son propriétaire.
 */
function paidEntersInstead(g: GameState, card: CardInstance, instead: NonNullable<ReturnType<typeof entersInstead>>, playerId: PlayerId): boolean {
  const player = g.players[playerId]!;
  const name = cardName(g, card);
  const discard = "discard" in instead.pay ? instead.pay.discard : undefined;
  const candidates = discard
    ? player.zones.hand.filter((id) => id !== card.instanceId && new RegExp(`\\b${discard}\\b`, "i").test(currentTypeLine(g, g.cards[id]!)))
    : player.zones.battlefield.filter((id) => id !== card.instanceId && new RegExp(`\\b${(instead.pay as { sacrifice: string }).sacrifice}\\b`).test(currentTypeLine(g, g.cards[id]!)));
  if (candidates.length === 0) {
    log(g, null, `${player.name} ne peut pas ${discard ? "défausser de terrain" : "sacrifier de Marais"} : ${name} va au cimetière.`);
    return false;
  }
  const NONE = "non";
  const options = candidates.map((id) => ({ id, label: `${discard ? "Défausser" : "Sacrifier"} ${cardName(g, g.cards[id]!)}` }));
  if (instead.optional) options.push({ id: NONE, label: `Ne pas défausser : ${name} va au cimetière` });
  // Une seule carte possible et paiement obligatoire (Lake of the Dead avec un seul Marais) : pas de question.
  const answer = options.length === 1 && !instead.optional ? options[0]!.id : askReplacementChoice(playerId, `${name} arrive sur le champ de bataille`, options, instead.optional ? NONE : candidates[0]!);
  if (answer === NONE) {
    log(g, null, `${player.name} ne défausse pas de terrain : ${name} va au cimetière.`);
    return false;
  }
  const paid = g.cards[answer]!;
  const paidName = cardName(g, paid);
  if (discard) discardCard(g, answer);
  else sacrificePermanent(g, paid);
  log(g, null, `${player.name} ${discard ? "défausse" : "sacrifie"} ${paidName} à la place : ${name} arrive sur le champ de bataille.`);
  return true;
}

export function moveCardTo(
  g: GameState,
  cardId: CardInstanceId,
  to: Zone,
  position: "top" | "bottom" | number,
  options: { controllerId?: PlayerId | undefined; tapped?: boolean | undefined; faceDown?: boolean | undefined; /** « They're 2/2 Cyberman artifact creatures » : ses caractéristiques face cachée (708.2a). */ faceDownAs?: FaceDownAs | undefined; untapChoice?: boolean | undefined; copyDataId?: string | undefined; /** Capacités déclenchées données en arrivant (évocation) : couche 6, 613.1f. */ grantAbilities?: string[] | undefined } = {},
): CardInstance {
  const card = getCard(g, cardId);
  const from = card.zone;
  // The Master, Multiplied : une capacité déclenchée de son contrôleur ne peut pas exiler un de ses jetons de créature.
  if (from === "battlefield" && to === "exile" && tokenShielded(g, card)) return card;
  // Don't Blink : « Until end of turn, if one or more creatures would enter from exile or after being cast from exile, their owners shuffle
  // them into their libraries instead » (remplacement, 614.1a).
  if (to === "battlefield" && g.enterFromExileShuffle === g.turn.number && (from === "exile" || (from === "stack" && card.castFromExile)) && !card.isToken) {
    const data = g.cardData[card.cardId];
    const typeLine = from === "stack" ? currentTypeLine(g, card) : (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "");
    if (/\bCreature\b/.test(typeLine)) {
      const owner = g.players[card.ownerId]!;
      const name = cardName(g, card);
      const moved = moveCardTo(g, cardId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${name} n'arrive pas sur le champ de bataille : ${owner.name} la mélange dans sa bibliothèque.`);
      return moved;
    }
  }
  // 107.3m : le X choisi pour le sort, que ses capacités d'arrivée reprennent (celui du permanent vaut 0).
  const spellX = from === "stack" ? card.xValue : undefined;
  // « … this way » : les déplacements de l'effet en cours de résolution (zone voulue, type juste avant).
  if (moveJournal && from !== to) moveJournal.push({ cardId, from, to, typeLine: card.faceDown ? "" : currentTypeLine(g, card) });
  // Prototype (702.160c), raccord : hors de la pile et du champ de bataille, la carte retrouve ses caractéristiques normales.
  if (card.originalCardId && (from === "stack" || from === "battlefield") && to !== "battlefield") {
    card.cardId = card.originalCardId;
    delete card.originalCardId;
    delete card.bestowed;
    delete card.unlocked;
  }
  // Rétrospective, perturbation (702.34a, 702.146a) : un sort lancé depuis le cimetière qui quitterait la pile est exilé à la place.
  // The Eighth Doctor : « If this permanent would leave the battlefield… » ne vaut que pour le permanent que devient le sort.
  if (from === "stack" && to !== "battlefield") delete card.exileIfLeavesBattlefield;
  if (from === "stack" && card.exileIfLeaves && to === "graveyard") {
    log(g, null, `${cardName(g, card)} est exilé(e) à la place.`);
    to = "exile";
  }
  // Unearth (702.84a) : un permanent revenu ainsi qui quitterait le champ de bataille est exilé à la place.
  if (from === "battlefield" && card.exileIfLeavesBattlefield && to !== "exile" && to !== "battlefield") {
    log(g, null, `${cardName(g, card)} est exilé(e) à la place.`);
    to = "exile";
  }
  // Remplacements d'une mise au cimetière (614.1a, 614.6), dans la file 616.1 (le contrôleur de l'objet, ou son propriétaire, choisit l'ordre) :
  // Benevolent Geist, marqueur de finalité, statiques `graveyardReplace` (Possessed Skaab, Vren, Rest in Peace, Darksteel Colossus, Kumano)
  // et effets « this turn » (Malicious Eclipse).
  let shuffleAfter = false;
  if (to === "graveyard" && !card.ability && !card.spellCopy) {
    type GyEvent = { to: Zone; position: "top" | "bottom" | number; shuffle?: boolean };
    const reps: Replacement<GyEvent>[] = [];
    const destLabel: Record<GraveyardReplace["to"], string> = { exile: "exilé(e) à la place", libraryTop: "mis(e) sur la bibliothèque de son propriétaire à la place", libraryBottom: "mis(e) sous la bibliothèque de son propriétaire à la place", libraryShuffle: "mélangé(e) dans la bibliothèque de son propriétaire à la place" };
    const destEvent = (t: GraveyardReplace["to"]): GyEvent => (t === "exile" ? { to: "exile", position: "top" } : { to: "library", position: t === "libraryBottom" ? "bottom" : "top", ...(t === "libraryShuffle" ? { shuffle: true } : {}) });
    const push = (id: string, label: string, t: GraveyardReplace["to"], self: boolean) =>
      reps.push({ id, label, ...(self ? { self: true } : {}), applies: (e) => e.to === "graveyard", apply: () => destEvent(t), commit: () => log(g, null, `${cardName(g, card)} est ${destLabel[t]}.`) });
    const own = from === "battlefield" ? staticsOf(g, card) : staticsOfData(g.cardData[card.cardId], card.faceIndex);
    if (!card.isToken && own.some((s) => s.kind === "exileInsteadOfGraveyard")) push("exil-à-la-place", `${cardName(g, card)} : exilé(e) à la place`, "exile", true);
    // « If that creature would die this turn, exile it instead » (Puncturing Blow, Anger of the Gods : 614.1a, dans la file 616.1).
    if (from === "battlefield" && card.exileIfDiesTurn === g.turn.number && !card.faceDown && isCreature(g, card)) push("exil-si-meurt", `${cardName(g, card)} : exilé(e) s'il meurt ce tour`, "exile", false);
    if (from === "battlefield" && (card.counters[FINALITY] ?? 0) > 0) {
      reps.push({ id: "finalité", label: "Marqueur de finalité", self: true, applies: (e) => e.to === "graveyard", apply: () => ({ to: "exile", position: "top" }), commit: () => log(g, null, `${cardName(g, card)} est exilé à la place (marqueur de finalité).`) });
    }
    const typeLine = from === "battlefield" ? currentTypeLine(g, card) : (g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "");
    const fits = (rep: GraveyardReplace, ctrl: PlayerId, holder: CardInstance | undefined): boolean => {
      if (!rep.anywhere && from !== "battlefield") return false;
      if (rep.dies && (from !== "battlefield" || card.faceDown || !isCreature(g, card))) return false;
      if (rep.self) return !!holder && holder.instanceId === card.instanceId;
      if (rep.filter && (from !== "battlefield" || !matchesPermanent(g, card, rep.filter, ctrl))) return false;
      if (rep.cards) {
        if (card.isToken && !rep.cards.tokens) return false;
        if (rep.cards.types && !rep.cards.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) return false;
        if (rep.cards.owner === "you" && card.ownerId !== ctrl) return false;
        if (rep.cards.owner === "opponents" && (card.ownerId === ctrl || areTeammates(g, card.ownerId, ctrl))) return false;
      }
      if (rep.damagedBy === "self" && (!holder || !card.damagedBy?.includes(holder.instanceId))) return false;
      if (rep.damagedBy === "attached" && (!holder?.attachedTo || !card.damagedBy?.includes(holder.attachedTo))) return false;
      return true;
    };
    // Remplacement de soi-même (616.1a), imprimé sur la carte qui bouge (de n'importe quelle zone avec « from anywhere »).
    own.forEach((s, i) => {
      if (s.kind === "graveyardReplace" && s.rep.self && fits(s.rep, card.controllerId, card)) push(`soi:${i}`, `${cardName(g, card)} : ${destLabel[s.rep.to]}`, s.rep.to, true);
    });
    for (const holder of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield.map((cid) => g.cards[cid]!))) {
      staticsOf(g, holder).forEach((s, i) => {
        if (s.kind === "graveyardReplace" && !s.rep.self && fits(s.rep, holder.controllerId, holder)) {
          push(`${holder.instanceId}:${i}`, `${cardName(g, holder)} : ${destLabel[s.rep.to]}`, s.rep.to, false);
          // Valentin : « When you do, … » (603.12) : la capacité réflexe de ce permanent, si ce remplacement s'applique.
          if (s.rep.to === "exile") {
            const last = reps.at(-1)!;
            const commit = last.commit;
            last.commit = (before) => {
              commit?.call(last, before);
              emit(g, { type: "replacedExile", sourceId: holder.instanceId, cardId: card.instanceId });
            };
          }
        }
      });
    }
    (g.graveyardReplaces ?? []).forEach((r, i) => {
      if (fits(r.rep, r.controllerId, undefined)) push(`tour:${i}`, `${r.sourceName} : ${destLabel[r.rep.to]}`, r.rep.to, false);
    });
    if (reps.length > 0) {
      const chooserId = from === "battlefield" ? card.controllerId : card.ownerId;
      const out = resolveReplacements<GyEvent>({ to, position }, reps, { chooser: { playerId: chooserId, what: `${cardName(g, card)} irait au cimetière` } }).event;
      to = out.to;
      position = out.position;
      shuffleAfter = !!out.shuffle;
    }
  }
  // 616.1b, c : contrôleur et copie d'abord (Gather Specimens, Essence of the Wild) ; les autres remplacements d'arrivée sont lus
  // ensuite sur l'objet tel qu'il arrive (614.12 : une créature qui arrive en copie d'Essence of the Wild n'arrive pas engagée).
  if (to === "battlefield" && from !== "battlefield" && !card.ability && !options.faceDown) {
    const startData = options.copyDataId ?? card.cardId;
    const e = entryReplacement(g, card, options.controllerId ?? card.controllerId, startData, options.copyDataId ? 0 : card.faceIndex);
    if (e.controllerId !== (options.controllerId ?? card.controllerId) || e.dataId !== startData) options = { ...options, controllerId: e.controllerId, copyDataId: e.dataId === card.cardId ? undefined : e.dataId };
  }
  // 800.4b : un objet qui serait mis sur le champ de bataille ou sur la pile sous le contrôle d'un joueur qui a quitté la partie
  // reste dans sa zone.
  if ((to === "battlefield" || to === "stack") && from !== to && !card.ability && g.settings.enforceRules && g.players[options.controllerId ?? card.controllerId]?.hasConceded) {
    log(g, null, `${cardName(g, card)} reste ${zoneTo(from)} : ${g.players[options.controllerId ?? card.controllerId]!.name} a quitté la partie (800.4b).`);
    return card;
  }
  // Mox Diamond, Lake of the Dead (614.12) : « If this would enter, … instead » : le coût remplace l'arrivée, sinon la carte va au cimetière.
  if (to === "battlefield" && from !== "battlefield" && g.settings.enforceRules && !card.ability) {
    const instead = entersInstead(g.cardData[options.copyDataId ?? card.cardId], options.copyDataId ? 0 : card.faceIndex);
    if (instead && !paidEntersInstead(g, card, instead, options.controllerId ?? card.controllerId)) to = "graveyard";
  }
  // Règle 903.9b : un commandant qui irait en main ou en bibliothèque (de n'importe où) peut aller en zone de commandement à la place.
  // C'est un remplacement : le propriétaire choisit avant le déplacement, la carte n'arrive jamais en main (pas de déclencheur d'arrivée en main).
  if (card.isCommander && !card.ability && !card.isToken && from !== to && (to === "hand" || to === "library") && !g.players[card.ownerId]!.hasConceded) {
    const answer = askReplacementChoice(
      card.ownerId,
      `${cardName(g, card)} irait ${zoneTo(to)} : zone de commandement à la place ?`,
      [
        { id: "command", label: "Zone de commandement" },
        { id: "stay", label: to === "hand" ? "En main" : "En bibliothèque" },
      ],
      "command",
    );
    if (answer === "command") {
      log(g, card.ownerId, `${g.players[card.ownerId]!.name} met ${cardName(g, card)} dans la zone de commandement à la place.`);
      to = "command";
      position = "top";
    }
  }
  // Ses valeurs copiables au moment où il part (une copie reste une copie : Ratadrabik).
  const lastDataId = card.cardId;
  // Les capacités déclenchées qu'il avait gagnées, vues avant que les effets ne le quittent (dernière information connue).
  const grantedTexts = from === "battlefield" ? grantedAbilityTexts(g, card) : [];
  // 608.2h / 113.7a : ses caractéristiques au moment où il part, pour les capacités dont il est la source et qui restent sur la pile.
  if (from === "battlefield" && to !== "battlefield" && !card.ability) {
    card.lastKnown = { moves: card.moves ?? 0, typeLine: currentTypeLine(g, card), colors: colorsOf(g, card), counters: { ...card.counters }, controllerId: card.controllerId, tapped: card.tapped, ...(card.attachedTo ? { attachedTo: card.attachedTo } : {}) };
  }
  if (from !== to && !card.ability) card.moves = (card.moves ?? 0) + 1;
  // Une copie (Clone, Sakashima) redevient elle-même hors du champ de bataille.
  if (card.copyBaseId) {
    card.cardId = card.copyBaseId;
    delete card.copyBaseId;
  }
  const wasPublic = isVisibleToAll(card);
  removeFromZone(g, card);
  if (from === "exile") {
    delete card.exiledUntilMonarch;
    delete card.exiledUntilLeaves;
    delete card.exiledUntilLeavesFrom;
  }
  // Une capacité qui quitte la pile (résolue, contrée, retirée) disparaît.
  if (card.ability) {
    delete g.cards[card.instanceId];
    return card;
  }
  // Une copie de sort qui quitte la pile sans arriver sur le champ de bataille cesse d'exister (règle 707.10a).
  if (card.spellCopy && from === "stack") {
    delete card.spellCopy;
    delete card.newTargets;
    if (to !== "battlefield") {
      delete g.cards[card.instanceId];
      return card;
    }
  }
  // « Meurt » : une créature va du champ de bataille au cimetière (règle 700.4).
  const dies =
    from === "battlefield" && to === "graveyard" && !card.faceDown && isCreature(g, card)
      ? ({
          type: "dies",
          cardId: card.instanceId,
          controllerId: card.controllerId,
          dataId: lastDataId,
          faceIndex: card.faceIndex,
          isToken: card.isToken,
          ...(grantedTexts.length > 0 ? { granted: grantedTexts } : {}),
          ...(card.damagedBy?.length ? { damagedBy: [...card.damagedBy] } : {}),
          ...(Object.values(card.counters).some((n) => n > 0) ? { counters: { ...card.counters } } : {}),
          stats: creatureStats(g, card),
          subtypes: (currentTypeLine(g, card).split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean),
        } as const)
      : null;
  // Sous-types de la créature qui meurt (dernière information connue) : « Zubera that died this turn ».
  const diedSubtypes = dies ? (currentTypeLine(g, card).split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean) : [];
  // Dernière information connue d'une créature qui quitte le champ de bataille (Captain Marvel : « gain life equal to its power »).
  const leavingStats = from === "battlefield" && !card.faceDown && isCreature(g, card) ? creatureStats(g, card) : undefined;
  const splitting = from === "battlefield" && to !== "battlefield" && to !== "phasedOut" && card.merged ? card.merged.length : 0;
  if (splitting) {
    const self = card.merged!.find((m) => m.self);
    if (self && /^(mut|meld):/.test(card.cardId)) {
      card.cardId = self.cardId;
      card.faceIndex = self.faceIndex;
    }
  }

  if (to === "battlefield" && from !== "battlefield") {
    if (options.copyDataId && g.cardData[options.copyDataId]) {
      card.copyBaseId = card.cardId;
      card.cardId = options.copyDataId;
      card.faceIndex = 0;
    }
    card.summoningSick = true;
    card.enteredTurn = g.turn.number;
    const enteringData = g.cardData[card.cardId];
    const enteringPlayer = g.players[card.controllerId];
    if (enteringPlayer && !card.faceDown && /\bLand\b/.test(enteringData?.typeLine ?? "")) {
      const n = enteringPlayer.landsEnteredThisTurn?.turn === g.turn.number ? enteringPlayer.landsEnteredThisTurn.count : 0;
      enteringPlayer.landsEnteredThisTurn = { turn: g.turn.number, count: n + 1 };
    }
    if (enteringPlayer && (card.faceDown || /\bCreature\b/.test(enteringData?.typeLine ?? ""))) {
      const n = enteringPlayer.creaturesEnteredThisTurn?.turn === g.turn.number ? enteringPlayer.creaturesEnteredThisTurn.count : 0;
      enteringPlayer.creaturesEnteredThisTurn = { turn: g.turn.number, count: n + 1 };
    }
    card.echoDue = true;
    delete card.powerUpUsed;
    for (const text of options.grantAbilities ?? []) addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "ability", text } });
    // Jour et nuit (702.145) : un permanent « daybound » fait commencer le jour ; la nuit, il arrive transformé.
    if (!card.faceDown && card.faceIndex === 0 && dayNightBound(g, card) === "day") {
      if (!g.dayNight) setDayNight(g, "day");
      else if (g.dayNight === "night" && (g.cardData[card.cardId]?.faces?.length ?? 0) === 2) card.faceIndex = 1;
    }
    // Un planeswalker arrive avec ses marqueurs de loyauté.
    const data = g.cardData[card.cardId];
    const loyalty = card.startingLoyalty ?? parseInt(data?.faces?.[card.faceIndex]?.loyalty ?? data?.loyalty ?? "", 10);
    delete card.startingLoyalty;
    if (!card.faceDown && Number.isFinite(loyalty) && /\bPlaneswalker\b/.test(currentTypeLine(g, card))) {
      card.counters["loyalty"] = loyalty;
      card.hasLoyalty = true;
    }
    // 614.1c : marqueurs en plus à l'arrivée, donnés par l'effet qui fait arriver la carte (Semester's End, Spark Double) ou par un statique (Oath of Gideon).
    if (g.settings.enforceRules) {
      const extra = [...(card.enterExtraCounters ?? []).filter((e) => !e.ifType || new RegExp(`\\b${e.ifType}\\b`, "i").test(currentTypeLine(g, card))).map((e) => ({ counter: e.kind, count: e.n })), ...extraEnterCounters(g, card)];
      for (const e of extra) {
        if (e.counter === "loyalty" && !card.hasLoyalty) continue;
        addCounters(g, card, e.counter, e.count);
      }
    }
    delete card.enterExtraCounters;
    // Displaced Dinosaurs (614.12) : le permanent arrive déjà créature 7/7 Dinosaure, en plus de ses autres types, sans fin d'effet.
    if (g.settings.enforceRules && !card.faceDown)
      for (const b of enterAsByOthers(g, card)) {
        card.animated = { ...card.animated, power: b.power, toughness: b.toughness, types: ["Creature"], subtypes: b.subtypes, timestamp: nextTimestamp(g), forever: true };
        log(g, null, `${cardName(g, card)} arrive en tant que créature ${b.power}/${b.toughness}${b.subtypes.length ? ` ${b.subtypes.join(" ")}` : ""} en plus de ses autres types.`);
      }
    // Arena of Glory : le mana dépensé pour ce sort de créature lui donne la célérité jusqu'à la fin du tour.
    if (card.enterHaste) {
      addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      delete card.enterHaste;
    }
    // Une bataille arrive avec ses marqueurs de défense ; son contrôleur lui donne pour protecteur l'adversaire suivant dans l'ordre du tour.
    const defense = parseInt(data?.faces?.[card.faceIndex]?.defense ?? data?.defense ?? "", 10);
    if (!card.faceDown && Number.isFinite(defense) && /\bBattle\b/.test(currentTypeLine(g, card))) {
      card.counters["défense"] = defense;
      card.hasDefense = true;
      // Le protecteur choisi en lançant la bataille ; sans choix (posée par un effet), l'adversaire suivant dans l'ordre du tour.
      const first = Math.max(0, g.turnOrder.indexOf(card.controllerId));
      const foes = [...g.turnOrder.slice(first + 1), ...g.turnOrder.slice(0, first)].filter((id) => id !== card.controllerId && !g.players[id]!.hasConceded);
      const protector = card.protectorId && foes.includes(card.protectorId) ? card.protectorId : foes[0];
      if (protector) {
        card.protectorId = protector;
        log(g, null, `${g.players[protector]!.name} protège ${cardName(g, card)}.`);
      } else delete card.protectorId;
    }
    // Une saga arrive avec un marqueur de savoir (ou au chapitre choisi avec la lecture anticipée).
    if (!card.faceDown && g.settings.enforceRules && sagaChapters(data, card.faceIndex) > 0) {
      const start = card.chapter ?? 1;
      if (!countersForbiddenOn(g, card)) card.counters["lore"] = start;
      emit(g, { type: "lore", cardId: card.instanceId, from: start - 1, to: start });
    }
    delete card.chapter;
    // Une Classe arrive au niveau 1 : seules les capacités de ce niveau comptent.
    if (!card.faceDown && g.settings.enforceRules && isClassText(data?.oracleText ?? "")) setClassLevel(g, card, 1);
    // « This Vehicle enters with X +1/+1 counters on it » : X est la valeur payée en le lançant (0 sinon).
    if (!card.faceDown && g.settings.enforceRules) {
      for (const { counter, count, per, condition, kickedWith, keywords, abilities, each } of entersWithCounters(data, card.faceIndex)) {
        if (condition === "kicked" && !(from === "stack" && kickConditionHolds(card, { ifKicked: true, ...(kickedWith ? { ifKickedWith: kickedWith } : {}) }))) continue;
        if (condition === "revolt" && g.players[card.controllerId]?.leftBattlefieldTurn !== g.turn.number) continue;
        if (condition === "escaped" && !(from === "stack" && card.escaped)) continue;
        if (condition === "castFromHand" && !(from === "stack" && card.castFromHand)) continue;
        if (condition === "bloodthirst" && !opponentsOf(g, card.controllerId).some((p) => p.damagedTurn === g.turn.number)) continue;
        // Déchaîner, émeute : le choix fait à la résolution du sort (`enterWithCounter`) ; sans sort, pas de marqueur.
        if (condition === "chosen" || condition === "riot") {
          const chosen = from === "stack" && card.enterWithCounter === true;
          delete card.enterWithCounter;
          if (!chosen) {
            if (condition === "riot") {
              grantKeywords(g, card, ["haste"]);
              log(g, null, `${cardName(g, card)} arrive sans marqueur et gagne la célérité (émeute).`);
            }
            continue;
          }
        }
        let n = count === "X" ? (from === "stack" ? (card.xValue ?? 0) * (each ?? 1) : 0) : count === "kicks" ? (from === "stack" ? (card.kickCount ?? 0) * (each ?? 1) : 0) : count;
        // Volvers : « … and with flying / "Pay 3 life: Regenerate this creature." » : il arrive avec ces capacités (614.1c), tant qu'il reste là.
        if (keywords?.length) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "keywords", keywords } });
        for (const text of abilities ?? []) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "ability", text } });
        // 614.1c : le décompte est lu avant que le permanent n'arrive, il ne se compte donc pas lui-même.
        if (per) n *= countValue(g, per.kind === "permanents" ? { ...per, filter: { ...per.filter, others: true } } : per, card);
        if (n > 0) addCounters(g, card, counter, n);
      }
    }
    // Suspension : une créature lancée ainsi a la célérité tant que son contrôleur la contrôle (702.62a).
    if (from === "stack" && card.suspendCast && !card.faceDown && /\bCreature\b/.test(currentTypeLine(g, card))) {
      grantKeywords(g, card, ["haste"]);
    }
  }
  if (from === "stack" && to !== "stack") {
    delete card.targets;
    delete card.xValue;
  }
  if (from === "battlefield" && to !== "battlefield") {
    // Révolte : un permanent de ce joueur a quitté le champ de bataille ce tour.
    const leaver = g.players[card.controllerId];
    if (leaver) leaver.leftBattlefieldTurn = g.turn.number;
    // Fight for the Throne : la créature meurt ce tour-là, le joueur devient le monarque (s'il contrôle son commandant).
    if (to === "graveyard" && card.monarchOnDeath?.turn === g.turn.number && (!card.monarchOnDeath.ifCommander || controlsCommander(g, card.monarchOnDeath.playerId))) {
      setMonarch(g, card.monarchOnDeath.playerId);
    }
    delete card.monarchOnDeath;
    delete card.suspected;
    // 722.3c : la copie du sort préparé cesse d'exister quand le permanent quitte le champ de bataille.
    if (card.prepared) unprepare(g, card);
    delete card.exileIfLeavesBattlefield;
    delete card.exileIfDiesTurn;
    // Mysterious Limousine : les cartes exilées « jusqu'à ce que ~ quitte le champ de bataille » reviennent.
    for (const other of Object.values(g.cards)) {
      if (other.zone !== "exile" || other.exiledUntilLeaves !== card.instanceId) continue;
      // 610.3 : l'objet retourne dans sa zone précédente (Valki : la main de son propriétaire).
      if (other.exiledUntilLeavesFrom === "hand") {
        const back = moveCardTo(g, other.instanceId, "hand", "top");
        log(g, null, `${cardName(g, back)} retourne dans la main de ${g.players[back.ownerId]!.name}.`);
        continue;
      }
      const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
      log(g, null, `${cardName(g, back)} revient sur le champ de bataille.`);
    }
    if (!card.faceDown) {
      const auras = Object.values(g.cards)
        .filter((o) => o.attachedTo === card.instanceId && o.zone === "battlefield" && !o.faceDown)
        .map((o) => ({ cardId: o.instanceId, controllerId: o.controllerId, dataId: o.cardId, faceIndex: o.faceIndex }));
      emit(g, {
        type: "leaves",
        cardId: card.instanceId,
        controllerId: card.controllerId,
        dataId: lastDataId,
        faceIndex: card.faceIndex,
        to,
        ...(Object.values(card.counters).some((n) => n > 0) ? { counters: { ...card.counters } } : {}),
        ...(grantedTexts.length > 0 ? { granted: grantedTexts } : {}),
        ...(card.exileLink ? { exileLink: card.exileLink } : {}),
        ...(auras.length > 0 ? { auras } : {}),
        ...(leavingStats ? { creature: true, stats: leavingStats } : {}),
        batch: zoneBatchOf(g),
      });
    }
    delete card.summoningSick;
    delete card.hasLoyalty;
    delete card.hasDefense;
    delete card.defeatTriggered;
    delete card.protectorId;
    delete card.damage;
    delete card.deathtouched;
    delete card.damagedBy;
    delete card.blockRequirements;
    { delete card.ptBoost; delete card.ptBoostFrom; }
    delete card.ptSwitches;
    delete card.crewed;
    delete card.crewedBy;
    delete card.saddled;
    delete card.saddledBy;
    delete card.tempCopyRevert;
    delete card.copyWhileTapped;
    delete card.animated;
    delete card.usedAbilities;
    delete card.monstrous;
    delete card.modesChosen;
    if (g.combat) {
      removeAttacker(g.combat, card.instanceId);
      delete g.combat.blockers[card.instanceId];
    }
    card.tapped = false;
    card.counters = {};
    // 603.10a : « becomes unattached » regarde en arrière quand l'Équipement lui-même quitte le champ de bataille.
    const leftHost = card.attachedTo;
    delete card.attachedTo;
    if (leftHost) emit(g, { type: "unattached", cardId: card.instanceId, hostId: leftHost, controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex });
    delete card.attachedPlayer;
    delete card.chosenType;
    for (const other of Object.values(g.cards)) {
      if (other.attachedTo !== card.instanceId) continue;
      delete other.attachedTo;
      emitUnattached(g, other, card.instanceId);
      // Grâce (702.103f) : l'Aura n'est plus attachée et redevient une créature.
      if (other.bestowed && other.zone === "battlefield") {
        unbestow(g, other);
        continue;
      }
      // Une aura sans hôte va au cimetière (règle 704.5m).
      if (g.settings.enforceRules && other.zone === "battlefield" && /\bAura\b/.test(currentTypeLine(g, other))) {
        moveCardTo(g, other.instanceId, "graveyard", "top");
        log(g, null, `${cardName(g, other)} n'est plus attachée et va au cimetière.`);
      }
    }
    if (card.isToken) {
      if (dies) {
        noteDeath(g, dies.controllerId, diedSubtypes, dies.stats.power);
        emit(g, dies);
      }
      delete g.cards[card.instanceId];
      return card;
    }
  }

  if (card.isCommander && from === "command" && to === "stack") {
    const owner = g.players[card.ownerId]!;
    owner.commanderCasts[card.instanceId] = (owner.commanderCasts[card.instanceId] ?? 0) + 1;
  }

  if (from === "stack") {
    if (to !== "battlefield") delete card.chapter;
    delete card.cardChoice;
    delete card.choices;
    delete card.appliedBefore;
    delete card.scry;
    delete card.modes;
    delete card.castWithCommander;
    delete card.alternative;
    delete card.castFromHand;
    delete card.castFromGraveyard;
    delete card.bargained;
    delete card.gainsRebound;
    delete card.foretold;
    delete card.suspendCast;
    if (to !== "battlefield") {
      delete card.evoked;
      delete card.castAlt;
      delete card.escaped;
      delete card.kicked;
      delete card.kickCount;
      delete card.kickedWith;
      delete card.giftTo;
    }
  }
  if (from === "battlefield" && to !== "battlefield") {
    delete card.imprinted;
    delete card.chosenPlayers;
    delete card.goadedBy;
    delete card.bondedTo;
    delete card.manifested;
    delete card.goadedWhile;
    delete card.goadedWhileSource;
    delete card.secretPlayer;
    delete card.secretRevealed;
    for (const other of Object.values(g.cards)) {
      if (other.goadedWhileSource?.some((r) => r.source === card.instanceId)) {
        other.goadedWhileSource = other.goadedWhileSource.filter((r) => r.source !== card.instanceId);
        if (other.goadedWhileSource.length === 0) delete other.goadedWhileSource;
      }
    }
    delete card.chosenNumbers;
    delete card.renowned;
    // L'Anneau : un porteur qui quitte le champ de bataille n'est plus porteur (701.54c).
    for (const p of Object.values(g.players)) if (p.ring?.bearer === card.instanceId) delete p.ring.bearer;
    delete card.castAlt;
    delete card.escaped;
    delete card.kicked;
    delete card.kickCount;
    delete card.kickedWith;
    delete card.giftTo;
    delete card.attackedTurn;
  }
  if ((from === "exile" || from === "graveyard") && to !== from) {
    delete card.castPermission;
    delete card.exiledWith;
    delete card.rebound;
    delete card.suspended;
    delete card.gainsSuspend;
    delete card.counters["time"];
  }
  card.controllerId = to === "battlefield" || to === "stack" ? (options.controllerId ?? card.controllerId) : card.ownerId;
  if (from === "battlefield" && to !== "battlefield") {
    delete card.stayTapped;
    delete card.sacrificedStats;
  }
  // Âme liée (702.95b) : l'appariement cesse quand l'une des deux quitte le champ de bataille.
  if (from === "battlefield" && to !== "battlefield" && card.pairedWith) {
    const other = g.cards[card.pairedWith];
    if (other?.pairedWith === card.instanceId) delete other.pairedWith;
    delete card.pairedWith;
  }
  if (from === "battlefield" && to !== "battlefield") {
    card.controllerId = card.ownerId;
    // Un nouvel objet (400.7) : les effets continus qui le touchaient ne lui sont plus liés.
    delete card.baseControllerId;
    forgetEffectsOn(g, card.instanceId);
  }
  card.zone = to;
  // Out of Time, The Moment : les permanents hors phase « jusqu'à ce que ~ quitte le champ de bataille » reviennent.
  if (from === "battlefield" && to !== "battlefield") releasePhased(g, card);
  if (to === "graveyard" && from !== "graveyard") card.graveyardTurn = g.turn.number;
  if (to === "battlefield" && from !== "battlefield") {
    card.timestamp = nextTimestamp(g);
    card.baseControllerId = card.controllerId;
  }
  card.faceDown = (to === "battlefield" || to === "exile") && (options.faceDown ?? false);
  if (card.faceDown && options.faceDownAs) card.faceDownAs = options.faceDownAs;
  else delete card.faceDownAs;
  // Salles (709.5d) : la moitié lancée arrive déverrouillée ; sinon aucune porte ne l'est.
  if (to === "battlefield" && from !== "battlefield" && !card.faceDown && isRoomData(g.cardData[card.originalCardId ?? card.cardId])) {
    const cast = from === "stack" && !card.ability ? card.faceIndex : -1;
    setRoomDoors(g, card, [cast === 0, cast === 1]);
  }
  if (to !== "battlefield") card.faceIndex = 0;
  if (to === "battlefield") card.tapped = options.tapped ?? false;
  // « This land enters tapped », éventuellement « unless … ».
  if (to === "battlefield" && from !== "battlefield" && g.settings.enforceRules && !card.faceDown && entersTapped(g.cardData[card.cardId], card.faceIndex)) {
    card.tapped = !entersUntapped(g, card, options.untapChoice ?? false);
  }
  // Spider-Woman : « Artifacts and creatures your opponents control enter tapped. »
  if (to === "battlefield" && from !== "battlefield" && g.settings.enforceRules && !card.faceDown && entersTappedByOthers(g, card)) card.tapped = true;

  if (card.faceDown) {
    card.revealedTo = [card.controllerId];
  } else if (HIDDEN_ORDERED_ZONES.has(to)) {
    card.revealedTo = wasPublic ? [...g.turnOrder] : [];
  } else if (wasPublic) {
    card.revealedTo = [...g.turnOrder];
  }

  let id = card.instanceId;
  if (HIDDEN_ORDERED_ZONES.has(to) && from !== to) {
    id = renameInstance(g, id);
  }
  insertAt(zoneList(g, card), id, to, position);
  if (splitting) splitMerged(g, card, to, position);
  // Une carte (pas un jeton) est mise dans un cimetière, de n'importe où (Bloodchief Ascension).
  if (to === "graveyard" && from !== "graveyard") emit(g, { type: "toGraveyard", playerId: card.ownerId, cardId: id });
  // Une carte quitte un cimetière (Desecrated Tomb) : ses types au cimetière (603.10a).
  if (from === "graveyard" && to !== "graveyard") {
    const data = g.cardData[card.cardId];
    emit(g, { type: "leftGraveyard", playerId: card.ownerId, cardId: id, typeLine: data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "" });
  }
  if (dies) {
    noteDeath(g, dies.controllerId, diedSubtypes, dies.stats.power);
    emit(g, dies);
  }
  // The War Doctor : « one or more other cards are put into exile from anywhere ».
  if (to === "exile" && from !== "exile") emit(g, { type: "putIntoExile", cardId: id });
  if (to === "battlefield" && from !== "battlefield") {
    // « As ~ enters, choose a creature type » : sans choix (posée à la main, copie), le type le plus courant.
    const entered = g.cards[id]!;
    const what = !entered.faceDown && chooseTypeOf(g.cardData[entered.cardId], entered.faceIndex);
    if (what && !entered.chosenType) entered.chosenType = what === "card" ? "creature" : what === "color" ? (chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)?.includes("G") === false ? chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)![0]! : "G") : what === "option" ? (chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)?.[0] ?? "") : mostCommonCreatureType(g, entered.controllerId);
    // Flycatcher Giraffid : « enters with your choice of a reach counter or a vigilance counter » : l'option choisie est le marqueur posé.
    if (what === "option" && entered.chosenType && staticsOfData(g.cardData[entered.cardId], entered.faceIndex).some((st) => st.kind === "chooseType" && st.counterOption)) {
      addCounters(g, entered, counterKey(entered.chosenType), 1);
    }
    // Sower of Discord : « As ~ enters, choose two players » (614.12 : fait avant l'arrivée, sans pile).
    const nPlayers = !entered.faceDown ? choosePlayersOf(g.cardData[entered.cardId], entered.faceIndex) : 0;
    if (nPlayers > 0 && !entered.chosenPlayers) {
      const alive = g.turnOrder.filter((pid) => !g.players[pid]!.hasConceded);
      const picked: string[] = [];
      while (picked.length < Math.min(nPlayers, alive.length)) {
        const left = alive.filter((pid) => !picked.includes(pid));
        const remaining = Math.min(nPlayers, alive.length) - picked.length;
        picked.push(
          left.length === remaining
            ? left[0]!
            : askReplacementChoice(entered.controllerId, `${cardName(g, entered)} : choisis un joueur (${picked.length + 1}/${nPlayers})`, left.map((pid) => ({ id: pid, label: g.players[pid]!.name })), left.find((pid) => pid !== entered.controllerId) ?? left[0]!),
        );
      }
      entered.chosenPlayers = picked;
      log(g, null, `${cardName(g, entered)} : joueurs choisis : ${picked.map((pid) => g.players[pid]!.name).join(", ")}.`);
    }
    if (what) log(g, null, `${cardName(g, entered)} : ${what === "color" ? "couleur choisie" : "type choisi"} « ${entered.chosenType} ».`);
    // Tibalt, Cosmic Impostor : « As ~ enters, you get an emblem with "…" » (614.1c) : l'emblème parle de cet objet (`exileLink`).
    if (!entered.faceDown && g.settings.enforceRules) {
      for (const st of staticsOfData(g.cardData[entered.cardId], entered.faceIndex)) {
        if (st.kind !== "enterEmblem") continue;
        const owner = g.players[entered.controllerId]!;
        const sourceName = cardName(g, entered);
        const dataId = `emblem-${sourceName}-${st.text.length}`;
        const text = st.text.replace(/~/g, sourceName);
        g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: `Emblème de ${sourceName}`, manaCost: "", manaValue: 0, typeLine: "Emblem", oracleText: text, colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "emb", collectorNumber: "0" } as unknown as CardData;
        const emblem = newInstance(g, dataId, owner.id, "command");
        owner.zones.command.push(emblem.instanceId);
        emblem.revealedTo = [...g.turnOrder];
        emblem.exileLink = entered.instanceId;
        log(g, null, `${owner.name} obtient un emblème : « ${text} »`);
      }
    }
    emitEnters(g, entered, from === "stack", spellX, true);
  }
  const result = g.cards[id]!;
  if (from !== to) delete result.commanderDeclined;
  // Darksteel Colossus : « shuffle it into its owner's library » (le mélange change les identifiants : l'objet renvoyé reste le même).
  if (shuffleAfter && result.zone === "library") shuffleLibrary(g, g.players[result.ownerId]!);
  return result;
}

/** Le propriétaire du commandant doit choisir : zone de commandement ou non (règles 903.9a et 903.9b). */
function askCommanderZone(g: GameState, card: CardInstance): void {
  g.commanderChoices ??= [];
  if (g.commanderChoices.some((c) => c.cardId === card.instanceId)) return;
  g.commanderChoices.push({ cardId: card.instanceId, zone: card.zone, ownerId: card.ownerId });
}

export function shuffleLibrary(g: GameState, player: PlayerState): void {
  shuffleZone(g, player.zones.library);
}

/** Mélange une pioche cachée (bibliothèque, machinations, plans). */
export function shuffleZone(g: GameState, library: CardInstanceId[]): void {
  g.rngState = shuffleInPlace(library, g.rngState);
  // Après un mélange, plus personne ne sait où sont les cartes : on leur
  // donne de nouveaux identifiants pour qu'on ne puisse pas les suivre.
  for (let i = 0; i < library.length; i++) {
    const card = g.cards[library[i]!]!;
    card.revealedTo = [];
    library[i] = renameInstance(g, card.instanceId, false);
  }
}

/** Crée une nouvelle instance de carte (non placée dans une zone). */
export function newInstance(g: GameState, cardId: string, ownerId: PlayerId, zone: Zone): CardInstance {
  const instance: CardInstance = {
    instanceId: newInstanceId(g),
    cardId,
    ownerId,
    controllerId: ownerId,
    zone,
    tapped: false,
    faceDown: false,
    faceIndex: 0,
    counters: {},
    isToken: false,
    isCommander: false,
    revealedTo: [],
  };
  if (zone === "battlefield") {
    instance.summoningSick = true;
    instance.enteredTurn = g.turn.number;
    // 306.5b : un planeswalker (jeton copie compris, Jace, Mirror Mage) arrive avec autant de marqueurs de loyauté que sa loyauté imprimée.
    const data = g.cardData[cardId];
    const loyalty = parseInt(data?.faces?.[0]?.loyalty ?? data?.loyalty ?? "", 10);
    if (Number.isFinite(loyalty) && /\bPlaneswalker\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) {
      instance.counters["loyalty"] = loyalty;
      instance.hasLoyalty = true;
    }
  }
  g.cards[instance.instanceId] = instance;
  return instance;
}

function newInstanceId(g: GameState): string {
  // Identifiant aléatoire : il ne révèle rien sur l'ordre ou le contenu du deck.
  let id: string;
  do {
    id = "c";
    for (let i = 0; i < 2; i++) {
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      id += Math.floor(r.value * 2 ** 32).toString(36).padStart(7, "0");
    }
  } while (g.cards[id]);
  return id;
}

/**
 * Donne un nouvel identifiant à une carte et met à jour toutes les
 * références (blessures et taxe de commandant comprises, car un commandant
 * reste le même commandant d'une zone à l'autre).
 */
function renameInstance(g: GameState, oldId: CardInstanceId, updateZone = true): CardInstanceId {
  const card = g.cards[oldId]!;
  const newId = newInstanceId(g);
  delete g.cards[oldId];
  card.instanceId = newId;
  g.cards[newId] = card;
  if (updateZone) {
    const list = zoneList(g, card);
    const index = list.indexOf(oldId);
    if (index >= 0) list[index] = newId;
  }
  for (const other of Object.values(g.cards)) {
    if (other.attachedTo === oldId) other.attachedTo = newId;
  }
  if (card.isCommander) {
    for (const player of Object.values(g.players)) {
      renameKey(player.commanderDamage, oldId, newId);
      renameKey(player.commanderCasts, oldId, newId);
    }
    for (const choice of g.commanderChoices ?? []) if (choice.cardId === oldId) choice.cardId = newId;
  }
  return newId;
}

function renameKey(record: Record<string, number>, oldKey: string, newKey: string): void {
  if (oldKey in record) {
    record[newKey] = record[oldKey]!;
    delete record[oldKey];
  }
}

export function addRevealed(card: CardInstance, players: PlayerId[]): void {
  for (const id of players) if (!card.revealedTo.includes(id)) card.revealedTo.push(id);
}

/**
 * Prochain joueur actif dans l'ordre du tour. En tours partagés, on saute les
 * coéquipiers du joueur actuel : c'est l'équipe suivante qui joue.
 */
function nextActivePlayer(g: GameState, from: PlayerId): PlayerId | null {
  const start = g.turnOrder.indexOf(from);
  const skip = g.settings.sharedTurns ? teamOf(g, from) : [from];
  for (let i = 1; i <= g.turnOrder.length; i++) {
    const candidate = g.turnOrder[(start + i) % g.turnOrder.length]!;
    if (skip.includes(candidate) && candidate !== from) continue;
    if (!g.players[candidate]!.hasConceded) return candidate;
  }
  return null;
}

/** Au nettoyage, le tour ne passe pas tant que le joueur actif a trop de cartes en main. */
function assertHandSizeRespected(g: GameState): void {
  const waiting = activePlayers(g).filter((p) => handSizeDiscards(g, p.id) > 0);
  if (waiting.length === 0) return;
  throw new ActionError(
    `${names(waiting)} ${waiting.length > 1 ? "doivent" : "doit"} d'abord défausser jusqu'à ${[...new Set(waiting.map((p) => maxHandSizeOf(g, p.id)))].join(" / ")} cartes en main.`,
  );
}

/** Tant qu'un joueur n'a pas fini son mulligan, la partie n'avance pas. */
function assertMulligansDone(g: GameState): void {
  const waiting = Object.values(g.players).filter((p) => !p.hasConceded && p.mulliganBottom > 0);
  if (waiting.length === 0) return;
  throw new ActionError(
    `${names(waiting)} ${waiting.length > 1 ? "doivent" : "doit"} d'abord mettre des cartes au-dessous de ${waiting.length > 1 ? "leur" : "sa"} bibliothèque (mulligan).`,
  );
}

function assertStackEmpty(g: GameState): void {
  if (g.stack.length > 0) throw new ActionError("La pile n'est pas vide : elle doit d'abord se résoudre.");
}

/**
 * Ceux qui reçoivent la priorité, dans l'ordre du tour à partir du joueur
 * actif. En tours partagés, une équipe la reçoit en bloc.
 */
function priorityUnits(g: GameState): PlayerId[][] {
  const start = g.turnOrder.indexOf(g.turn.activePlayerId);
  const units: PlayerId[][] = [];
  for (let i = 0; i < g.turnOrder.length; i++) {
    const id = g.turnOrder[(start + i) % g.turnOrder.length]!;
    if (g.players[id]!.hasConceded || units.some((u) => u.includes(id))) continue;
    const unit = g.settings.sharedTurns ? teamOf(g, id).filter((m) => !g.players[m]!.hasConceded) : [id];
    units.push(unit);
  }
  return units;
}

function samePriorityUnit(g: GameState, a: PlayerId, b: PlayerId): boolean {
  return a === b || (g.settings.sharedTurns && areTeammates(g, a, b));
}

/**
 * Tient la priorité à jour après une action (hors « passer ») : quand un
 * joueur met un objet sur la pile, il reçoit la priorité et les passes
 * repartent de zéro ; si la pile change autrement, c'est au joueur actif.
 */
function updatePriority(before: GameState, g: GameState, actor: PlayerState): void {
  if (g.stack.length === 0) {
    // Une fenêtre de réponse (pile vide) reste ouverte tant que le tour n'a pas changé.
    const keep =
      g.priority?.pending &&
      g.turn.number === before.turn.number &&
      g.turn.activePlayerId === before.turn.activePlayerId &&
      !g.players[g.priority.playerId]!.hasConceded;
    if (!keep) g.priority = null;
    return;
  }
  const addedIds = g.stack.filter((id) => !before.stack.includes(id));
  // Un sort lancé : son lanceur reçoit la priorité ; seulement des capacités déclenchées : le joueur actif.
  const added = addedIds.some((id) => !g.cards[id]?.ability || g.cards[id]!.ability!.activated);
  if (!added && addedIds.length > 0) {
    g.priority = { playerId: turnDriverId(g), passed: [] };
    return;
  }
  const changed = g.stack.length !== before.stack.length || g.stack.some((id, i) => before.stack[i] !== id);
  if (added) g.priority = { playerId: actor.id, passed: [] };
  else if (changed || !g.priority) g.priority = { playerId: turnDriverId(g), passed: [] };
  // Un joueur qui abandonne en tenant la priorité la laisse au suivant.
  if (g.players[g.priority.playerId]!.hasConceded) {
    const from = g.turnOrder.indexOf(g.priority.playerId);
    const next = g.turnOrder.map((_, i) => g.turnOrder[(from + 1 + i) % g.turnOrder.length]!).find((id) => !g.players[id]!.hasConceded);
    g.priority.playerId = next ?? turnDriverId(g);
  }
}

/**
 * Résout l'objet du dessus de la pile. Le moteur ne connaît pas encore les
 * effets des cartes : il range la carte (champ de bataille pour un permanent,
 * cimetière pour un éphémère ou un rituel) et les joueurs appliquent l'effet.
 */
/** Note un événement qui peut déclencher des capacités (seulement quand l'hôte fait respecter les règles). */
/** Note les points de vie perdus ce tour (Wound Reflection). */
function noteLifeLost(g: GameState, playerId: PlayerId, amount: number): void {
  for (const p of lifeSharers(g, playerId)) {
    const before = p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0;
    p.lifeLost = { turn: g.turn.number, amount: before + amount };
  }
}

/** Grafted Exoskeleton : `card` vient de se détacher de `hostId` (« becomes unattached from a permanent »). */
export function emitUnattached(g: GameState, card: CardInstance, hostId: CardInstanceId | undefined): void {
  if (!hostId || card.attachedTo === hostId) return;
  emit(g, { type: "unattached", cardId: card.instanceId, hostId, controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex });
}

export function emit(g: GameState, event: TriggerEvent): void {
  if ((event.type === "lifeGain" || event.type === "lifeLoss") && event.amount > 0 && g.players[event.playerId]) {
    const p = g.players[event.playerId]!;
    const seen = p.lifeEvents?.turn === g.turn.number ? p.lifeEvents : { turn: g.turn.number, gains: 0, losses: 0 };
    p.lifeEvents = event.type === "lifeGain" ? { ...seen, gains: seen.gains + 1 } : { ...seen, losses: seen.losses + 1 };
    event = { ...event, nth: event.type === "lifeGain" ? p.lifeEvents.gains : p.lifeEvents.losses };
  }
  if (event.type === "lifeLoss") noteLifeLost(g, event.playerId, event.amount);
  if (event.type === "lifeLoss" && event.amount > 0) speedUp(g, event.playerId);
  // Soif de sang (702.54) : un joueur a reçu des blessures ce tour.
  if (event.type === "playerDamaged" && event.amount > 0 && g.players[event.playerId]) {
    const hit = g.players[event.playerId]!;
    hit.damagedTurn = g.turn.number;
    hit.damageTakenThisTurn = { turn: g.turn.number, total: (hit.damageTakenThisTurn?.turn === g.turn.number ? hit.damageTakenThisTurn.total : 0) + event.amount };
  }
  if ((event.type === "attacks" || event.type === "enters") && g.cards[event.cardId]) noteTurnSeen(g, g.cards[event.cardId]!, event.type === "attacks" ? "attacked" : "entered");
  if (!g.settings.enforceRules) return;
  (g.events ??= []).push(event);
}

/** Retient les types de créature d'une créature qui attaque ou arrive ce tour (« if you attacked with a Hero this turn »). */
function noteTurnSeen(g: GameState, card: CardInstance, key: "attacked" | "entered"): void {
  const p = g.players[card.controllerId];
  if (!p || card.faceDown || !isCreature(g, card)) return;
  const seen = p.turnSeen?.turn === g.turn.number ? p.turnSeen : { turn: g.turn.number, attacked: [], entered: [] };
  const types = isChangeling(g, card) ? ["*"] : subtypesOf(currentTypeLine(g, card));
  seen[key] = [...new Set([...seen[key], ...types])];
  p.turnSeen = seen;
}

export function emitEnters(g: GameState, card: CardInstance, cast = false, x?: number, fromMove = false): void {
  // 800.4b, 800.4d : un jeton qui serait créé sous le contrôle (ou avec pour propriétaire) un joueur qui a quitté la partie n'est pas créé.
  if (!fromMove && card.isToken && card.zone === "battlefield" && g.settings.enforceRules && (g.players[card.controllerId]?.hasConceded || g.players[card.ownerId]?.hasConceded)) {
    removeFromZone(g, card);
    if (g.combat) removeAttacker(g.combat, card.instanceId);
    delete g.cards[card.instanceId];
    log(g, null, `Aucun jeton ${cardName(g, card)} n'est créé : ${g.players[card.controllerId]!.name} a quitté la partie (800.4b).`);
    return;
  }
  // Un jeton créé directement sur le champ de bataille (111.1) : les remplacements d'arrivée s'appliquent aussi (614.1c, 616.1b-c).
  if (!fromMove && card.isToken && card.zone === "battlefield" && !card.faceDown) {
    const e = entryReplacement(g, card, card.controllerId, card.cardId, card.faceIndex);
    if (e.dataId !== card.cardId) {
      card.copyBaseId = card.cardId;
      card.cardId = e.dataId;
      card.faceIndex = 0;
    }
    if (e.controllerId !== card.controllerId) {
      removeFromZone(g, card);
      card.controllerId = e.controllerId;
      card.baseControllerId = e.controllerId;
      g.players[e.controllerId]!.zones.battlefield.push(card.instanceId);
    }
  }
  emit(g, {
    type: "enters",
    cardId: card.instanceId,
    controllerId: card.controllerId,
    creature: !card.faceDown && isCreature(g, card),
    ...(cast ? { cast } : {}),
    ...(x !== undefined ? { x } : {}),
    ...(!card.faceDown && /\bLand\b/.test(currentTypeLine(g, card)) ? { land: true } : {}),
  });
}

type EntryEvent = { controllerId: PlayerId; dataId: string; faceIndex: number };

/**
 * Remplacements de l'arrivée sur le champ de bataille qui changent le contrôleur (Gather Specimens, 616.1b) ou font arriver
 * l'objet en copie (Essence of the Wild, Infinite Reflection, 616.1c). Ils passent avant les autres remplacements d'arrivée
 * (arrive engagé, avec des marqueurs, Mox Diamond…), qui sont ensuite lus sur l'objet tel qu'il arrive (614.12). Quand l'ordre
 * change le résultat (deux Essence, deux Gather Specimens), c'est le joueur sous le contrôle duquel l'objet arriverait qui choisit (616.1).
 */
export function entryReplacement(g: GameState, card: CardInstance, controllerId: PlayerId, dataId: string, faceIndex: number): EntryEvent {
  const start: EntryEvent = { controllerId, dataId, faceIndex };
  const effects = entryEffects(g, card);
  if (effects.length === 0) return start;
  const out = resolveReplacements<EntryEvent>(start, effects, {
    score: (e) => (e.controllerId === controllerId ? 0 : 1),
    chooser: { playerId: controllerId, what: `Arrivée de ${cardName(g, card)} sur le champ de bataille` },
  }).event;
  if (out.controllerId !== controllerId) log(g, null, `${cardName(g, card)} arrive sous le contrôle de ${g.players[out.controllerId]!.name} à la place.`);
  if (out.dataId !== dataId) log(g, null, `${cardName(g, card)} arrive en copie de ${g.cardData[out.dataId]?.name ?? "?"}.`);
  return out;
}

/** Les remplacements d'arrivée 616.1b-c qui pourraient s'appliquer à `card`. */
function entryEffects(g: GameState, card: CardInstance): Replacement<EntryEvent>[] {
  if (!g.settings.enforceRules || card.faceDown) return [];
  const isCreatureData = (e: EntryEvent) => {
    const d = g.cardData[e.dataId];
    return /\bCreature\b/.test(d?.faces?.[e.faceIndex]?.typeLine ?? d?.typeLine ?? "");
  };
  const effects: Replacement<EntryEvent>[] = [];
  (g.enterControls ?? []).forEach((r, i) => {
    const taker = g.players[r.controllerId];
    if (!taker || taker.hasConceded) return;
    effects.push({
      id: `enterControl:${i}`,
      label: `${r.sourceName} : sous le contrôle de ${taker.name}`,
      tier: "control",
      applies: (e) => isCreatureData(e) && e.controllerId !== r.controllerId && !areTeammates(g, e.controllerId, r.controllerId),
      apply: (e) => ({ ...e, controllerId: r.controllerId }),
    });
  });
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id];
      if (!source || id === card.instanceId) continue;
      // `staticsOf` ne garde que des statiques imprimés : sans « othersEnterAsCopy » imprimé, inutile de chercher plus loin.
      if (!rawStaticsOf(g, source).some((s) => s.kind === "othersEnterAsCopy")) continue;
      staticsOf(g, source).forEach((s, i) => {
        if (s.kind !== "othersEnterAsCopy" || (s.nontoken && card.isToken)) return;
        const model = s.of === "self" ? source : source.attachedTo ? g.cards[source.attachedTo] : undefined;
        if (!model || model.zone !== "battlefield") return;
        const values = copiable(g, model);
        const copyId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, false);
        effects.push({
          id: `enterCopy:${id}:${i}`,
          label: `${cardName(g, source)} : en copie de ${cardName(g, model)}`,
          tier: "copy",
          applies: (e) => e.controllerId === p.id && isCreatureData(e),
          apply: (e) => ({ ...e, dataId: copyId, faceIndex: 0 }),
        });
      });
    }
  }
  return effects;
}

/** Les capacités déclenchées « une fois par tour » sont notées dans `usedAbilities` à partir de cet index. */
const TRIGGER_KEY = 1000;

/** Texte des jetons prédéfinis (règle 111.10). */
const NAMED_TOKENS: Record<string, string> = {
  Treasure: "{T}, Sacrifice this artifact: Add one mana of any color.",
  Food: "{2}, {T}, Sacrifice this artifact: You gain 3 life.",
  Clue: "{2}, Sacrifice this artifact: Draw a card.",
  Blood: "{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card.",
  // Marvel (Wakanda Forever) : artefact indestructible dont le mana ne sert qu'aux sorts d'artefact (et aux capacités).
  Vibranium: "Indestructible\n{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.",
  // 111.10c, h, s, t, u, v, e : les autres jetons prédéfinis (« this token » du texte officiel devient « this artifact » comme pour Treasure).
  Gold: "Sacrifice this artifact: Add one mana of any color.",
  Powerstone: "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.",
  Map: "{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery.",
  Junk: "{T}, Sacrifice this artifact: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery.",
  Lander: "{2}, {T}, Sacrifice this artifact: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
  Mutagen: "{1}, {T}, Sacrifice this artifact: Put a +1/+1 counter on target creature. Activate only as a sorcery.",
  Shard: "{2}, Sacrifice this enchantment: Scry 1, then draw a card.",
};

/** Index des capacités déclenchées données (Malakir Rebirth), pour les distinguer de celles de la carte. */
const GRANTED_KEY = 2000;
/** Les deux capacités déclenchées d'une carte suspendue (702.62a), lues comme des capacités données. */
/** Déguisement (702.168a) : la capacité de la créature face cachée. */
const DISGUISE_WARD = "Ward {2}";
const SUSPEND_TICK = "At the beginning of your upkeep, remove a time counter from ~.";
const SUSPEND_CAST = "When the last time counter is removed from ~, cast ~ without paying its mana cost.";
/** Folie (702.35a) : la capacité déclenchée que donne le mot-clé à la carte défaussée en exil. */
const MADNESS_CAST = "When you discard ~ this way, cast ~ by paying its madness cost.";
const MIRACLE_CAST = "When you reveal ~ this way, you may cast ~ by paying its miracle cost.";

/** Au plus autant de capacités déclenchées par action : garde-fou contre les boucles sans fin. */
const MAX_TRIGGERS_PER_ACTION = 50;

/**
 * Met sur la pile les capacités déclenchées par les événements notés, dans
 * l'ordre du tour à partir du joueur actif (règle 603.3b). Retourne vrai si
 * au moins une capacité a été ajoutée.
 */
/** Yarok, Twinflame Travelers : combien de fois de plus la capacité se déclenche. */
function extraTriggers(g: GameState, permanents: CardInstance[], source: CardInstance, dataId: string, faceIndex: number, event: TriggerEvent): number {
  let extra = 0;
  for (const doubler of permanents) {
    if (doubler.controllerId !== source.controllerId) continue;
    for (const st of staticsOf(g, doubler)) {
      if (st.kind !== "triggerDoubler") continue;
      if (st.entering && event.type === "enters") {
        const entered = g.cards[event.cardId];
        const tl = entered ? currentTypeLine(g, entered).toLowerCase() : "";
        if ((!st.enteringTypes || st.enteringTypes.some((t) => new RegExp(`\\b${t}\\b`).test(tl))) && (!st.enteringYours || entered?.controllerId === doubler.controllerId)) extra++;
      }
      // Un déclencheur « dies » / « leaves » se lit sur le permanent tel qu'il était sur le champ de bataille (603.10a) : il est déjà au cimetière.
      const wasOnBattlefield = source.zone === "battlefield" || ((event.type === "dies" || event.type === "leaves") && event.cardId === source.instanceId);
      if (st.legendaryCreature && wasOnBattlefield && isCreature(g, source) && /\bLegendary\b/.test(currentTypeLine(g, source))) extra++;
      if (st.subtypes) {
        const data = g.cardData[dataId];
        const face = data?.faces?.[faceIndex];
        const has = (sub: string) => typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", sub);
        // Une seule fois de plus, même si le permanent est à la fois Shaman et Wizard.
        if (st.subtypes.some((x) => has(x.subtype) && (!x.other || doubler.instanceId !== source.instanceId))) extra++;
      }
      if (st.subtype && doubler.instanceId !== source.instanceId) {
        const data = g.cardData[dataId];
        const face = data?.faces?.[faceIndex];
        if (typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", st.subtype)) extra++;
      }
    }
  }
  return extra;
}

/** Deux capacités déclenchées ont la même identité quand elles ont même source, même capacité et mêmes effets choisis. */
function triggerIdentity(card: CardInstance): string {
  const a = card.ability;
  // La carte à l'origine de l'événement ne compte que si le texte s'y réfère (« that creature », « it »…) :
  // deux Fynn déclenchés par deux créatures différentes font la même chose (« that player gets two poison counters »).
  const refersToEventCard = /\b(that (creature|permanent|card|spell|land|artifact|enchantment|token|planeswalker)|it|its|them|their)\b/i.test(
    (a?.text ?? "").replace(/\bthat player(?:'s)?\b/gi, ""),
  );
  return JSON.stringify([
    a?.sourceId, a?.text, refersToEventCard ? a?.eventCardId : undefined, a?.eventPlayerId, a?.eventAmount, refersToEventCard ? a?.batch : undefined, card.targets, card.modes,
  ]);
}

/** Nombre d'emplacements de cibles pour « any number of target » : autant que d'objets qui pourraient être visés. */
function anyNumberSlots(g: GameState): number {
  return Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack").length + g.turnOrder.length;
}

/**
 * Clé de regroupement des blessures infligées en même temps (603.2c) : « Whenever ~ deals damage » une fois par source,
 * « deals combat damage to a creature » une fois par créature blessée, « an opponent is dealt damage » une fois par adversaire,
 * « ~ is dealt damage » une fois par permanent blessé. `undefined` : pas de regroupement.
 */
/** Les Auras et Équipements attachés à un permanent, retenus avec l'événement de blessures (« enchanted creature deals damage »). */
function attachmentsOf(g: GameState, card: CardInstance): { attachments?: Extract<TriggerEvent, { type: "damageDealt" }>["attachments"] } {
  const list = Object.values(g.cards)
    .filter((a) => a.zone === "battlefield" && a.attachedTo === card.instanceId && !a.faceDown)
    .map((a) => ({ cardId: a.instanceId, controllerId: a.controllerId, dataId: a.cardId, faceIndex: a.faceIndex }));
  return list.length > 0 ? { attachments: list } : {};
}

function damageBatchKey(c: TriggerCondition, event: TriggerEvent): string | undefined {
  if (c.on === "damaged" && event.type === "damaged") return event.cardId;
  // Darien : « Whenever you're dealt damage » : une fois par événement de blessures (603.2c), avec le total.
  if (c.on === "youDealt" && event.type === "playerDamaged") return `joueur:${event.playerId}`;
  if (c.on !== "dealsDamage" || event.type !== "damageDealt") return undefined;
  if (c.by === "any") return event.playerId ?? event.targetId;
  if (c.to === "creature") return `${event.cardId}>${event.targetId}`;
  if (c.to === "opponent") return `${event.cardId}>${event.playerId}`;
  return event.cardId;
}

function flushTriggers(g: GameState): boolean {
  const events = g.events ?? [];
  delete g.events;
  if (events.length === 0) return false;
  type Pending = {
    source: CardInstance;
    dataId: string;
    faceIndex: number;
    index: number;
    controllerId: PlayerId;
    event: TriggerEvent;
    trigger: TriggeredAbility;
    grantedText?: string;
    batch?: CardInstanceId[];
    /** Capacité retardée (603.7) : la carte dont elle parle. */
    delayedCardId?: CardInstanceId;
    /** « that player » d'une capacité retardée (Arcane Denial). */
    delayedPlayerId?: PlayerId;
    delayedZone?: Zone;
    /** Blessures simultanées regroupées (603.2c) : la clé du regroupement. */
    damageKey?: string;
  };
  const pending: Pending[] = [];
  const permanents = g.turnOrder
    .flatMap((id) => [
      ...g.players[id]!.zones.battlefield,
      ...g.players[id]!.zones.command.filter((c) => g.cardData[g.cards[c]!.cardId]?.typeLine === "Emblem"),
      ...g.players[id]!.zones.exile.filter((c) => g.cards[c]!.voyage !== undefined),
    ])
    .map((id) => g.cards[id]!)
    .filter((c) => !c.faceDown);
  // Repérer les capacités déclenchées ne modifie pas la partie (sauf l'usage « once each turn », hors des couches) : une seule évaluation des couches par permanent.
  withLayerScope(g, () => {
    for (const event of events) {
      type Source = { card: CardInstance; dataId: string; faceIndex: number; granted?: string[]; spell?: boolean; graveyard?: boolean; suspendOnly?: boolean; lostControl?: boolean };
      const sources: Source[] = permanents.map((c) => ({
        card: c,
        dataId: c.cardId,
        faceIndex: c.faceIndex,
        ...(() => {
          const st = characteristics(g, c);
          const lines = layeredAbilityLines(st);
          return lines.length > 0 || st.keywords.includes("myriad") ? { granted: [...lines, ...(st.keywords.includes("myriad") ? ["Myriad"] : [])] } : {};
        })(),
      }));
      // « Quand ~ meurt » : la carte regarde en arrière, depuis le cimetière (ou disparue si c'est un jeton).
      if (event.type === "dies" || event.type === "leaves") {
        const dead = g.cards[event.cardId] ?? ({ instanceId: event.cardId, controllerId: event.controllerId } as CardInstance);
        sources.push({
          card: { ...dead, controllerId: event.controllerId },
          dataId: event.dataId,
          faceIndex: event.faceIndex,
          ...(event.granted ? { granted: event.granted } : {}),
        });
        // 603.10a : les capacités de départ regardent en arrière ; un permanent parti en même temps que celui-ci
        // voit aussi ce départ (Sally Sparrow détruite avec les autres créatures : « one or more other creatures … leave »).
        for (const other of events) {
          if (other.type !== "leaves" || other.cardId === event.cardId || sources.some((s) => s.card.instanceId === other.cardId)) continue;
          // 603.10a : seulement les départs simultanés (même effet, même passage d'actions d'état), pas ceux d'étapes successives d'une résolution.
          if (event.type === "leaves" && other.batch !== event.batch) continue;
          const gone = g.cards[other.cardId] ?? ({ instanceId: other.cardId, controllerId: other.controllerId } as CardInstance);
          if (gone.zone === "battlefield") continue;
          sources.push({ card: { ...gone, controllerId: other.controllerId }, dataId: other.dataId, faceIndex: other.faceIndex, ...(other.granted ? { granted: other.granted } : {}) });
        }
      }
      // Blessures simultanées (603.2) : la capacité se déclenche quand l'événement a lieu, même si le permanent meurt ensuite de ces blessures
      // (Mourning Thrull bloqué par plus gros, Wall of Essence) : la source (ou le permanent blessé) parti regarde en arrière.
      if ((event.type === "damageDealt" || event.type === "damaged") && event.was && g.cards[event.cardId]?.zone !== "battlefield") {
        const gone = g.cards[event.cardId] ?? ({ instanceId: event.cardId } as CardInstance);
        const controllerId = event.type === "damaged" ? event.was.controllerId : event.controllerId;
        sources.push({ card: { ...gone, zone: "battlefield", controllerId }, dataId: event.was.dataId, faceIndex: event.was.faceIndex });
      }
      // Armadillo Cloak : l'Aura mise au cimetière avec la créature regarde aussi en arrière.
      if (event.type === "damageDealt") {
        for (const a of event.attachments ?? []) {
          if (g.cards[a.cardId]?.zone === "battlefield") continue;
          const gone = g.cards[a.cardId] ?? ({ instanceId: a.cardId } as CardInstance);
          sources.push({ card: { ...gone, zone: "battlefield", controllerId: a.controllerId }, dataId: a.dataId, faceIndex: a.faceIndex });
        }
      }
      // Déguisement (702.168a) : la créature face cachée a la garde {2} (sa seule capacité).
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) {
        const hidden = g.cards[id]!;
        if (hidden.faceDown && (hidden.manifested === "cloak" || morphInfo(g.cardData[hidden.cardId], hidden.faceIndex)?.disguise)) sources.push({ card: hidden, dataId: hidden.cardId, faceIndex: hidden.faceIndex, granted: [DISGUISE_WARD], suspendOnly: true });
      }
      // « When you lose control of ~ » (Khârn) : la capacité regarde en arrière, contrôlée par le joueur qui a perdu le contrôle.
      if (event.type === "controlChanged" && event.previousControllerId) {
        const moved = g.cards[event.cardId];
        if (moved?.zone === "battlefield" && !moved.faceDown) sources.push({ card: { ...moved, controllerId: event.previousControllerId }, dataId: moved.cardId, faceIndex: moved.faceIndex, lostControl: true });
      }
      // Grafted Exoskeleton : l'Équipement qui a quitté le champ de bataille regarde en arrière (603.10a).
      if (event.type === "unattached" && g.cards[event.cardId]?.zone !== "battlefield") {
        const gone = g.cards[event.cardId] ?? ({ instanceId: event.cardId, controllerId: event.controllerId } as CardInstance);
        sources.push({ card: { ...gone, controllerId: event.controllerId }, dataId: event.dataId, faceIndex: event.faceIndex });
      }
      // Recyclage : la carte recyclée regarde en arrière depuis le cimetière (« When you cycle this card »).
      if (event.type === "cycled") {
        const cycled = g.cards[event.cardId];
        if (cycled) sources.push({ card: cycled, dataId: cycled.cardId, faceIndex: cycled.faceIndex });
      }
      // Suspension (702.62a) : les cartes suspendues ont deux capacités déclenchées, qui fonctionnent depuis l'exil.
      if (event.type === "step" && event.step === "upkeep") {
        for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile)) {
          const sus = g.cards[id]!;
          if (isSuspended(g, sus)) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_TICK], suspendOnly: true });
        }
      }
      // Dinosaurs on a Spaceship : « Whenever a time counter is removed from this card while it's exiled » (capacité qui fonctionne en exil).
      if (event.type === "countersRemoved" && event.zone === "exile") {
        const ex = g.cards[event.cardId];
        if (ex?.zone === "exile") sources.push({ card: ex, dataId: ex.cardId, faceIndex: ex.faceIndex });
      }
      if (event.type === "lastTimeCounter") {
        const sus = g.cards[event.cardId];
        if (sus?.zone === "exile" && hasSuspend(g, sus)) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_CAST], suspendOnly: true });
      }
      // Salle de donjon (309.4c) : sa capacité se déclenche quand le marqueur y entre.
      if (event.type === "roomEntered") {
        const dungeon = g.cards[event.cardId];
        const owner = g.players[event.playerId];
        const room = owner?.dungeon ? dungeonRooms(owner.dungeon.name).find((r) => r.name === event.room) : undefined;
        if (dungeon && room) sources.push({ card: dungeon, dataId: dungeon.cardId, faceIndex: 0, granted: [roomTriggerText(room)], suspendOnly: true });
      }
      // Initiative (725.2) : « Whenever you take the initiative and at the beginning of your upkeep, venture into Undercity. »
      const initiative = g.initiativeCardId ? g.cards[g.initiativeCardId] : undefined;
      if (initiative && g.initiative && (event.type === "tookInitiative" || (event.type === "step" && event.step === "upkeep" && event.playerId === g.initiative && isActivePlayer(g, g.initiative)))) {
        sources.push({ card: initiative, dataId: initiative.cardId, faceIndex: 0, granted: [event.type === "tookInitiative" ? "Whenever you take the initiative, venture into Undercity." : INITIATIVE_TEXT], suspendOnly: true });
      }
      if (event.type === "initiativeHit" && initiative && g.initiative === event.holderId) {
        sources.push({ card: initiative, dataId: initiative.cardId, faceIndex: 0, granted: ["Whenever one or more creatures a player controls deal combat damage to you, that player takes the initiative."], suspendOnly: true });
      }
      // Radiation : « At the beginning of your precombat main phase, … » : désignation par joueur ayant des marqueurs rad.
      if (event.type === "step" && event.step === "main1" && (g.players[event.playerId]?.counters.rad ?? 0) > 0) {
        const rad = designationCard(g, "radiation", event.playerId);
        sources.push({ card: rad, dataId: rad.cardId, faceIndex: 0, granted: [RADIATION_TEXT], suspendOnly: true });
      }
      if (event.type === "speedTrigger") {
        const sp = designationCard(g, "speed", event.playerId);
        sources.push({ card: sp, dataId: sp.cardId, faceIndex: 0, granted: [SPEED_TEXT], suspendOnly: true });
      }
      if (event.type === "miracleRevealed") {
        const mir = g.cards[event.cardId];
        if (mir?.zone === "hand") sources.push({ card: mir, dataId: mir.cardId, faceIndex: mir.faceIndex, granted: [MIRACLE_CAST], suspendOnly: true });
      }
      if (event.type === "madnessExiled") {
        const mad = g.cards[event.cardId];
        if (mad?.zone === "exile") sources.push({ card: mad, dataId: mad.cardId, faceIndex: mad.faceIndex, granted: [MADNESS_CAST], suspendOnly: true });
      }
      // Deathmist Raptor : une capacité qui fonctionne depuis le cimetière (113.6).
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard)) {
        const gy = g.cards[id]!;
        const text = g.cardData[gy.cardId]?.oracleText ?? "";
        if (/from your graveyard to the battlefield|if this card is in your graveyard/i.test(text)) sources.push({ card: gy, dataId: gy.cardId, faceIndex: 0, graveyard: true });
      }
      // Worldspine Wurm : « When ~ is put into a graveyard from anywhere » : la carte elle-même, depuis le cimetière.
      if (event.type === "toGraveyard") {
        const gy = g.cards[event.cardId];
        if (gy?.zone === "graveyard" && !sources.some((s) => s.card.instanceId === gy.instanceId && s.graveyard)) sources.push({ card: gy, dataId: gy.cardId, faceIndex: 0, graveyard: true });
      }
      // « When you cast this spell » : le sort lui-même, sur la pile.
      if (event.type === "cast") {
        const spell = g.cards[event.cardId];
        if (spell?.zone === "stack" && !spell.faceDown) sources.push({ card: spell, dataId: spell.cardId, faceIndex: spell.faceIndex, spell: true, ...(spell.spellGrants ? { granted: spell.spellGrants } : {}) });
      }
      // Les auras attachées au permanent parti regardent en arrière aussi (Kaya's Ghostform).
      if (event.type === "leaves") {
        for (const a of event.auras ?? []) {
          if (sources.some((s) => s.card.instanceId === a.cardId)) continue;
          const aura = g.cards[a.cardId] ?? ({ instanceId: a.cardId } as CardInstance);
          sources.push({ card: { ...aura, controllerId: a.controllerId }, dataId: a.dataId, faceIndex: a.faceIndex });
        }
      }
      for (const { card, dataId, faceIndex, granted, spell, graveyard, suspendOnly, lostControl } of sources) {
        // Un permanent qui a perdu ses capacités (Darksteel Mutation) n'a plus ses capacités déclenchées imprimées.
        const own = (suspendOnly || lostPrintedAbilities(g, card) || textBoxOf(g, card) ? [] : abilitiesOf(g.cardData[dataId], faceIndex).triggers).map((trigger, index) => ({ trigger, index, grantedText: undefined as string | undefined }));
        const sourceName = g.cardData[dataId]?.faces?.[faceIndex]?.name ?? g.cardData[dataId]?.name ?? "?";
        const given = (granted ?? []).flatMap((text, i) => {
          const trigger = parsePermanentAbilities(text, sourceName).triggers[0];
          return trigger ? [{ trigger, index: GRANTED_KEY + i, grantedText: text }] : [];
        });
        [...own, ...given].forEach(({ trigger, index, grantedText }) => {
          if (spell && !(trigger.condition.on === "cast" && trigger.condition.self)) return;
          if (!!lostControl !== (trigger.condition.on === "lostControl")) return;
          // Une capacité « depuis le cimetière » ne fonctionne que de là, et celles du cimetière n'ont pas d'autre source.
          if (graveyard ? !trigger.fromGraveyard : !!trigger.fromGraveyard && card.zone !== "graveyard") return;
          if (!conditionMatches(g, trigger.condition, event, card)) return;
          if (trigger.ifUntapped && card.tapped) return;
          if (trigger.ifTapped && !card.tapped) return;
          if (trigger.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, "cardId" in event ? event.cardId : undefined, "playerId" in event ? event.playerId : undefined)) return;
          // 603.4 / 603.10a : une source partie avec l'événement est lue telle qu'elle était sur le champ de bataille.
          const lookback = card.zone !== "battlefield" && (event.type === "dies" || event.type === "leaves" || event.type === "unattached") && card.lastKnown && (card.moves ?? 0) === card.lastKnown.moves + 1 ? card.lastKnown : undefined;
          if (trigger.ifState && !ifStateHolds(g, trigger.ifState, card.controllerId, card.instanceId, "cardId" in event ? event.cardId : undefined, lookback)) return;
          // Résurrection, persistance : marqueurs de la créature au moment où elle est morte (603.10a).
          if (trigger.ifHadCounters && (event.type !== "dies" || !Object.values(event.counters ?? {}).some((n) => n > 0))) return;
          if (trigger.ifDiedNotSubtype && (event.type !== "dies" || (event.subtypes ?? []).includes(trigger.ifDiedNotSubtype))) return;
          if (trigger.ifNoCounters && (event.type !== "dies" || (event.counters?.[trigger.ifNoCounters] ?? 0) > 0)) return;
          if (trigger.ifControls && g.players[card.controllerId]!.zones.battlefield.filter((id) => !(trigger.ifControls!.another && id === card.instanceId) && matchesPermanent(g, g.cards[id]!, trigger.ifControls!.filter, card.controllerId)).length < trigger.ifControls.atLeast) return;
          if (!kickConditionHolds(g.cards[card.instanceId], trigger)) return;
          if (trigger.ifCastAlt && g.cards[card.instanceId]?.castAlt !== trigger.ifCastAlt) return;
          if (trigger.onlyChosen && card.chosenType !== trigger.onlyChosen) return;
          // Cosima exilée en voyage : seule sa capacité « exiledOnly » compte ; sur le champ de bataille, elle ne compte pas.
          if (!suspendOnly && (card.zone === "exile" ? !trigger.exiledOnly : !!trigger.exiledOnly)) return;
          // « One or more … » et « only once each turn » : une seule fois pour cette action (et ce tour).
          // « One or more creatures you control deal combat damage » : une seule fois, avec toutes les créatures.
          // Frontier Warmonger : une capacité par adversaire attaqué, avec les créatures qui l'attaquent (lui ou ses planeswalkers).
          if (trigger.condition.on === "attack" && trigger.condition.perOpponentDefender && event.type === "attackDeclared") {
            const defenders = [...new Set(Object.values(event.attackers))].filter((d) => opponentsOf(g, card.controllerId).some((p) => p.id === d));
            for (const d of defenders) {
              const batch = Object.entries(event.attackers).filter(([, who]) => who === d).map(([id]) => id);
              pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch, delayedPlayerId: d });
            }
            return;
          }
          // Vrestin, Menoptra Leader : « Whenever you attack with one or more Insects, … each of them » : les attaquants qui correspondent forment le lot.
          if (trigger.condition.on === "attack" && trigger.condition.attackersWith && event.type === "attackDeclared") {
            const f = trigger.condition.attackersWith;
            const batch = Object.keys(event.attackers).filter((id) => g.cards[id]?.controllerId === card.controllerId && matchesPermanent(g, g.cards[id]!, f, card.controllerId));
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event);
            for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [...batch] });
            return;
          }
          if (trigger.condition.on === "combatDamage" && trigger.condition.batched && event.type === "combatDamage") {
            const perController = trigger.condition.perController;
            // « to a player » : une capacité par joueur blessé ; « the damage dealt » : le total des blessures de ce lot (Primo, the Unbounded).
            const already = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index && p.event.type === "combatDamage" && (perController ? p.event.controllerId === event.controllerId : p.event.playerId === event.playerId));
            if (already.length > 0) {
              for (const p of already) {
                if (!p.batch!.includes(event.cardId)) p.batch!.push(event.cardId);
                if (p.event.type === "combatDamage") p.event = { ...p.event, amount: p.event.amount + event.amount };
              }
              return;
            }
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event);
            for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [event.cardId] });
            return;
          }
          // Blessures infligées en même temps (603.2c) : une seule capacité par source (ou par destinataire), avec le total des blessures.
          const damageKey = damageBatchKey(trigger.condition, event);
          if (damageKey !== undefined) {
            const already = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index && p.damageKey === damageKey);
            if (already.length > 0) {
              for (const p of already) if ("amount" in p.event && "amount" in event) p.event = { ...p.event, amount: p.event.amount + event.amount } as TriggerEvent;
              return;
            }
          }
          const once = trigger.oncePerTurn || ((((trigger.condition.on === "dies" || trigger.condition.on === "enters" || trigger.condition.on === "leftGraveyard" || trigger.condition.on === "leaves" || trigger.condition.on === "toGraveyard") && trigger.condition.batched) || trigger.condition.on === "massZone"));
          if (once && pending.some((p) => p.source.instanceId === card.instanceId && p.index === index)) return;
          if (trigger.oncePerTurn) {
            const live = g.cards[card.instanceId];
            const used = live?.usedAbilities?.turn === g.turn.number ? live.usedAbilities.indices : [];
            if (used.includes(TRIGGER_KEY + index)) return;
            if (live) live.usedAbilities = { turn: g.turn.number, indices: [...used, TRIGGER_KEY + index] };
          }
          // « Whenever a time counter is removed » : une fois par marqueur retiré.
          const perCounter = trigger.condition.on === "countersRemoved" && trigger.condition.perCounter && event.type === "countersRemoved" ? event.amount : 1;
          const copies = perCounter * (1 + extraTriggers(g, permanents, card, dataId, faceIndex, event));
          for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, ...(grantedText ? { grantedText } : {}), ...(damageKey !== undefined ? { damageKey } : {}) });
        });
      }
    }
  });
  // Capacités déclenchées retardées (603.7) : « At the beginning of your next end step, … » (Necropotence) : elles existent sans leur source.
  if (g.delayedTriggers?.length) {
    const fired = new Set<number>();
    // Galvanic Iteration : la capacité retardée « next cast » ne dure que ce tour.
    g.delayedTriggers = g.delayedTriggers.filter((d) => (d.step !== "cast" && d.step !== "event") || d.turn === g.turn.number);
    g.delayedTriggers.forEach((d, i) => {
      // Blessed Defiance, Death Frenzy : « When that creature dies this turn » / « Whenever a creature dies this turn » (603.7c).
      if (d.step === "event") {
        const src = g.cards[d.sourceId];
        const trigger = parsePermanentAbilities(d.text, src ? (g.cardData[src.cardId]?.name ?? "?") : "?").triggers[0];
        if (!src || !trigger) return;
        const owner = { instanceId: d.sourceId, controllerId: d.controllerId };
        const hits = events.filter((e) => (!d.onlyCard || ("cardId" in e && e.cardId === d.cardId)) && (!d.onlyPlayer || ("playerId" in e && e.playerId === d.onlyPlayer)) && conditionMatches(g, trigger.condition, e, owner));
        if (hits.length === 0) return;
        if (!d.repeat) fired.add(i);
        for (const e of d.repeat ? hits : hits.slice(0, 1)) pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: e, trigger, grantedText: d.text });
        return;
      }
      if (d.step === "cast") {
        const casts = events.filter((e): e is Extract<TriggerEvent, { type: "cast" }> => e.type === "cast" && !e.copied && e.playerId === d.playerId && (!d.castTypes || d.castTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(e.typeLine))));
        const src = g.cards[d.sourceId];
        const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
        if (casts.length === 0) return;
        // Glimpse of Nature : « Whenever you cast … this turn » se répète jusqu'à la fin du tour ; Galvanic Iteration ne sert qu'une fois.
        if (!d.repeat) fired.add(i);
        if (!src || !trigger) return;
        for (const cast of d.repeat ? casts : casts.slice(0, 1)) pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: cast, trigger, grantedText: d.text });
        return;
      }
      // Mana Drain : « your next main phase » (première ou seconde, 505.1).
      const stepEvent = events.find((e) => e.type === "step" && (e.step === d.step || (d.step === "main" && (e.step === "main1" || e.step === "main2"))) && (d.afterTurn !== undefined ? g.turn.number > d.afterTurn : e.playerId === d.playerId));
      if (!stepEvent) return;
      const src = g.cards[d.sourceId];
      const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
      // Paradigme : la capacité revient à chaque tour, tant que la carte est exilée.
      if (!d.repeat || !src || src.zone !== "exile") fired.add(i);
      if (!src || !trigger) return;
      pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: stepEvent, trigger, grantedText: d.text, delayedCardId: d.cardId, ...(d.cardIds ? { batch: [...d.cardIds] } : {}), ...(d.zone ? { delayedZone: d.zone } : {}), ...(d.eventPlayerId ? { delayedPlayerId: d.eventPlayerId } : {}) });
    });
    // Repeated Reverberation : la première capacité liée qui se déclenche retire les autres de son groupe.
    const firedGroups = new Set([...fired].map((i) => g.delayedTriggers![i]?.group).filter((x): x is string => !!x));
    g.delayedTriggers = g.delayedTriggers.filter((d, i) => !fired.has(i) && !(d.group && firedGroups.has(d.group)));
    if (g.delayedTriggers.length === 0) delete g.delayedTriggers;
  }
  if (pending.length === 0) return false;
  const order = priorityUnits(g).flat();
  pending.sort((a, b) => order.indexOf(a.controllerId) - order.indexOf(b.controllerId));
  let added = 0;
  // Ce qui est mis sur la pile ce coup-ci, par joueur, avec de quoi reconnaître deux capacités identiques.
  const putOn: { id: CardInstanceId; controllerId: PlayerId }[] = [];
  const pushTrigger = (instance: CardInstance) => {
    g.stack.push(instance.instanceId);
    putOn.push({ id: instance.instanceId, controllerId: instance.controllerId });
  };
  for (const p of pending) {
    if (g.players[p.controllerId]?.hasConceded) continue;
    if (added >= MAX_TRIGGERS_PER_ACTION) {
      log(g, null, `Trop de capacités déclenchées d'un coup : les suivantes sont ignorées (à gérer à la main).`);
      break;
    }
    const trigger = p.trigger;
    const sourceName = g.cardData[p.dataId]?.faces?.[p.faceIndex]?.name ?? g.cardData[p.dataId]?.name ?? "?";
    const instance = newInstance(g, p.dataId, p.controllerId, "stack");
    instance.faceIndex = p.faceIndex;
    instance.ownerId = p.controllerId;
    instance.revealedTo = [...g.turnOrder];
    instance.ability = { sourceId: p.source.instanceId, sourceName, text: trigger.text, index: p.index, faceIndex: p.faceIndex };
    if (p.grantedText) instance.ability.grantedText = p.grantedText;
    const ev = p.event;
    // 608.2h : l'objet du champ de bataille dont elle vient (aussi quand il est parti avec l'événement : 603.10a).
    {
      const src = g.cards[p.source.instanceId];
      if (src?.zone === "battlefield") instance.ability.sourceMoves = src.moves ?? 0;
      else if (src?.lastKnown && (src.moves ?? 0) === src.lastKnown.moves + 1 && (ev.type === "dies" || ev.type === "leaves" || ev.type === "sacrificed")) instance.ability.sourceMoves = src.lastKnown.moves;
    }
    if (ev.type === "dies" || ev.type === "leaves") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = ev.type === "dies" ? "graveyard" : ev.to;
      if (ev.type === "leaves" && ev.exileLink) instance.ability.exileLink = ev.exileLink;
      // Ce qu'était la créature (Ratadrabik copie aussi un jeton ou une copie disparus).
      if (ev.type === "dies") {
        instance.ability.eventDataId = ev.dataId;
        instance.ability.eventFaceIndex = ev.faceIndex;
      }
    } else if (ev.type === "discarded" || ev.type === "toGraveyard") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
    } else if (ev.type === "cycled") {
      // Le X du coût de recyclage (702.29d : « X in a cycling trigger is the value paid »).
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
      instance.xValue = ev.x;
    } else if (ev.type === "attacks" || ev.type === "blocked" || ev.type === "enters" || ev.type === "combatDamage" || ev.type === "playerDamage" || ev.type === "cast") {
      instance.ability.eventCardId = ev.cardId;
      // « that player » d'une attaque : le joueur attaqué (The Spear of Bashenga).
      const attacked = ev.type === "attacks" ? g.combat?.attackers[ev.cardId] : undefined;
      if (attacked) instance.ability.eventPlayerId = attacked;
      // 107.3m : la capacité d'arrivée du permanent lui-même reprend le X du sort (Verdeloth : « Kicker {X} … create X tokens »).
      if (ev.type === "enters" && ev.x !== undefined && ev.cardId === p.source.instanceId && instance.xValue === undefined) instance.xValue = ev.x;
      // Hydroid Krasis : « When you cast this spell, … half X … » : le X du sort lancé.
      if (ev.type === "cast" && ev.cardId === p.source.instanceId && instance.xValue === undefined && g.cards[ev.cardId]?.xValue !== undefined) instance.xValue = g.cards[ev.cardId]!.xValue;
    } else if (ev.type === "attackDeclared") {
      // Exalted : « that creature » est l'unique attaquant.
      const only = Object.keys(ev.attackers);
      if (only.length === 1) instance.ability.eventCardId = only[0];
    } else if (ev.type === "unattached") {
      // « that permanent » : celui dont l'Équipement s'est détaché.
      instance.ability.eventCardId = ev.hostId;
      instance.ability.eventZone = "battlefield";
    } else if (ev.type === "blockedBy") {
      // « that creature » : le bloqueur.
      instance.ability.eventCardId = ev.blockerId;
    } else if (ev.type === "targeted") {
      // Garde : « counter that spell or ability » ; conditions en pièces (« Whenever a creature becomes the target… ») : « that creature » est le permanent visé.
      instance.ability.eventCardId = trigger.condition.filter && !/\bthat (?:spell|ability)\b/i.test(trigger.text) ? ev.cardId : ev.spellId;
    } else if (ev.type === "tapped" || ev.type === "blocks") {
      // « When enchanted land becomes tapped, destroy it », « Whenever a creature you control blocks » : le permanent de l'événement.
      instance.ability.eventCardId = ev.cardId;
      // Inferno Elemental : « blocks or becomes blocked by a creature, ~ deals 3 damage to that creature » : l'attaquant bloqué.
      if (ev.type === "blocks" && trigger.condition.on === "combat" && trigger.condition.orBecomesBlockedBy) instance.ability.eventCardId = g.combat?.blockers[ev.cardId];
    } else if (ev.type === "unblocked") {
      // « Whenever ~ attacks and isn't blocked, defending player … » : le joueur attaqué ; « that creature » s'il n'y en a qu'une.
      if (ev.cardIds.length === 1) instance.ability.eventCardId = ev.cardIds[0];
    } else if (ev.type === "activated") {
      // « copy that ability » : la capacité activée sur la pile.
      instance.ability.eventCardId = ev.cardId;
    } else if (ev.type === "manifestedDread") {
      // Paranormal Analyst : « a card you put into your graveyard this way » (restée au cimetière, 400.7).
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
    } else if (ev.type === "sacrificed") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventDataId = ev.dataId;
      instance.ability.eventFaceIndex = ev.faceIndex;
    }
    if (p.batch) instance.ability.batch = [...p.batch];
    if (p.delayedCardId) {
      instance.ability.eventCardId = p.delayedCardId;
      instance.ability.eventZone = p.delayedZone ?? "exile";
    }
    if (ev.type === "dies" || ev.type === "leaves") instance.ability.eventControllerId = ev.controllerId;
    // « that creature's controller » (Burning Sands, Genesis Chamber) : le contrôleur de la créature disparue ou arrivée est « le joueur de l'événement ».
    if ((ev.type === "dies" || ev.type === "leaves" || ev.type === "enters") && instance.ability.eventPlayerId === undefined && /\bthat (?:creature|permanent|artifact|land|planeswalker)'s controller\b|\bthat player\b/i.test(trigger.text)) instance.ability.eventPlayerId = ev.controllerId;
    if ("playerId" in ev) instance.ability.eventPlayerId = ev.type === "unblocked" && trigger.condition.filter ? ev.defender : ev.playerId;
    if (p.delayedPlayerId) instance.ability.eventPlayerId = p.delayedPlayerId;
    if (ev.type === "combatDamage" && trigger.condition.on === "combatDamage" && trigger.condition.perController) instance.ability.eventPlayerId = ev.controllerId;
    if ("amount" in ev) instance.ability.eventAmount = ev.type === "damageDealt" && trigger.condition.on === "dealsDamage" && trigger.condition.excess ? (ev.excess ?? 0) : ev.amount;
    // Voracious Cobra : « deals combat damage to a creature, destroy that creature » : la créature blessée ; sinon la source (« its controller »).
    if (ev.type === "damageDealt") instance.ability.eventCardId = trigger.condition.on === "dealsDamage" && trigger.condition.to === "creature" && ev.targetId ? ev.targetId : ev.cardId;
    // Unstable Mutation : « the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature » : le permanent enchanté.
    if (ev.type === "step" && trigger.condition.on === "step" && trigger.condition.attachedController && g.cards[p.source.instanceId]?.attachedTo) instance.ability.eventCardId = g.cards[p.source.instanceId]!.attachedTo;
    // Voracious Bibliophile : « a spell with one or more targets, draw that many cards » : le nombre de cibles du sort.
    if (ev.type === "cast" && trigger.condition.on === "cast" && trigger.condition.targets?.any) instance.ability.eventAmount = g.cards[ev.cardId]?.targets?.length ?? 0;
    if ((ev.type === "dies" || ev.type === "leaves") && ev.counters) instance.ability.eventCounters = { ...ev.counters };
    if (ev.type === "countersPut") {
      instance.ability.eventCounters = { [ev.kind]: ev.amount };
      instance.ability.eventCardId = ev.cardId;
    }
    if ((ev.type === "dies" || ev.type === "leaves") && ev.stats) instance.ability.eventStats = { ...ev.stats };
    // 700.2b : les modes d'une capacité déclenchée se choisissent en la mettant sur la pile (Titan of Industry : puis ses cibles).
    if (modalAtStack(g, instance, trigger.effects)) {
      instance.modes = { atStack: true };
      instance.targets = [];
      // 603.3c / 700.2b : un mode sans cible légale ne peut pas être choisi ; sans assez de modes possibles, la capacité est retirée.
      const spec = trigger.effects.modes!;
      if (!spec.countX && legalModes(g, instance).length < modesMin(spec)) {
        delete g.cards[instance.instanceId];
        log(g, null, `La capacité de ${sourceName} n'a aucun mode possible (pas de cible légale) : elle est retirée.`);
        continue;
      }
      pushTrigger(instance);
      added++;
      log(g, null, `Capacité de ${sourceName} : « ${trigger.text} » (${g.players[p.controllerId]!.name} choisit les modes).`);
      continue;
    }
    // Cibles : choisies d'office quand il n'y a qu'un choix possible.
    if (!assignAbilityTargets(g, instance, trigger.effects.targets, trigger.effects)) {
      log(g, null, `La capacité de ${sourceName} n'a pas de cible valide.`);
      continue;
    }
    pushTrigger(instance);
    added++;
    const aimed = (instance.targets ?? []).length > 0 ? ` (cible : ${instance.targets!.map((t) => targetName(g, t)).join(", ")})` : "";
    log(g, null, `Capacité de ${sourceName} : « ${trigger.text} »${aimed}.`);
  }
  // Règle 603.3b : chaque joueur qui contrôle plusieurs capacités différentes en choisit l'ordre.
  // Des capacités identiques (même source, même capacité, mêmes cibles) ne demandent aucun choix.
  for (const controllerId of g.turnOrder) {
    const ids = putOn.filter((x) => x.controllerId === controllerId).map((x) => x.id);
    if (new Set(ids.map((id) => triggerIdentity(g.cards[id]!))).size < 2) continue;
    const resolution = [...ids].reverse();
    g.triggerOrder ??= [];
    const existing = g.triggerOrder.find((o) => o.playerId === controllerId);
    if (existing) existing.ids = [...resolution, ...existing.ids];
    else g.triggerOrder.push({ playerId: controllerId, ids: resolution });
  }
  // Dans l'ordre APNAP.
  if (g.triggerOrder) {
    const apnap = priorityUnits(g).flat();
    g.triggerOrder.sort((a, b) => apnap.indexOf(a.playerId) - apnap.indexOf(b.playerId));
  }
  // Les capacités mises sur la pile ont pu viser un permanent avec la garde.
  if ((g.events as TriggerEvent[] | undefined)?.length) flushTriggers(g);
  return added > 0;
}

/** Spellskite (115.7c) : les emplacements de cible d'un sort ou d'une capacité sur la pile qui peuvent devenir `self` (cible légale). */
export function retargetSlotsToSelf(g: GameState, spell: CardInstance, self: CardInstance): number[] {
  const specs = stackTargetSpecs(g, spell);
  const slots: number[] = [];
  (spell.targets ?? []).forEach((t, k) => {
    if (t.kind === "card" && t.id === self.instanceId) return;
    if (specs[k] && isLegalTarget(g, specs[k]!, { kind: "card", id: self.instanceId }, spell.controllerId, spell.instanceId)) slots.push(k);
  });
  return slots;
}

/** Toutes les cibles valables pour une spécification. */
function legalTargets(g: GameState, spec: Parameters<typeof isLegalTarget>[1], casterId: PlayerId, sourceId: string): Target[] {
  const candidates: Target[] = [
    ...g.turnOrder.map((id) => ({ kind: "player", id }) as Target),
    ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => ({ kind: "card", id }) as Target),
    ...g.stack.map((id) => ({ kind: "card", id }) as Target),
    ...(spec.graveyard ? g.turnOrder.flatMap((id) => g.players[id]!.zones.graveyard).map((id) => ({ kind: "card", id }) as Target) : []),
  ];
  return candidates.filter((t) => isLegalTarget(g, spec, t, casterId, sourceId));
}

/**
 * 700.2b / 603.3c : les modes d'une capacité déclenchée sur la pile qui peuvent être choisis : ceux dont chaque cible
 * obligatoire a au moins un choix légal (« Goad target creature that player controls » sans créature : impossible), hors
 * ceux déjà pris (« choose one that hasn't been chosen »). Sert au moteur (refus d'un mode illégal, retrait de la capacité
 * quand aucun mode n'est possible) et aux bots.
 */
export function legalModes(g: GameState, card: CardInstance): number[] {
  const ability = card.ability;
  if (!ability) return [];
  const base = stackAbilityEffects(g.cardData[card.cardId], ability);
  const spec = base?.modes;
  if (!base || !spec) return [];
  const taken = spec.exclusive ? modesAlreadyChosen(g, g.cards[ability.sourceId], spec) : [];
  const opponents = opponentsOf(g, card.controllerId).length;
  return spec.list.flatMap((mode, i) => {
    if (taken.includes(i)) return [];
    const specs = expandTargetSpecs(mode.targets ?? [], opponents, anyNumberSlots(g));
    const required = requiredTargets(specs);
    const ok = specs.slice(0, required).every((t) => legalTargets(g, t, card.controllerId, card.instanceId).length > 0);
    return ok ? [i] : [];
  });
}

/** Le nombre minimal de modes à choisir pour cette capacité (« Choose two — » : 2). */
function modesMin(spec: NonNullable<SpellEffects["modes"]>): number {
  return Math.max(1, spec.min);
}

/** Effets de la capacité déclenchée sur la pile, relus depuis le texte de sa source. */
export function abilityEffects(g: GameState, card: CardInstance): SpellEffects | undefined {
  const ability = card.ability;
  if (!ability) return undefined;
  const effects = stackAbilityEffects(g.cardData[card.cardId], ability);
  return effects && flattenModes(effects, card.modes?.chosen);
}

function resolveAbility(g: GameState, card: CardInstance): void {
  const ability = card.ability!;
  // Surveillance faite à la fin : les autres effets sont déjà appliqués.
  if (card.scry?.after && card.scry.done) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  const effects = abilityEffects(g, card);
  const targets = card.targets ?? [];
  if (!effects) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  const trigger = stackTrigger(g.cardData[card.cardId], ability);
  // Bloodchief Ascension : condition d'état revérifiée à la résolution (603.4).
  // Écho : la condition a été vérifiée avant la réponse du joueur (le drapeau est retiré à sa réponse).
  if (trigger?.ifState && !(trigger.unless?.echo && ability.unlessPaid !== undefined) && !ifStateHolds(g, trigger.ifState, card.controllerId, ability.sourceId ?? card.instanceId, ability.eventCardId, sourceLastKnown(g, card))) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « if an opponent controls more lands than you » : revérifié à la résolution (règle 603.4).
  if (trigger?.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, ability.eventCardId, ability.eventPlayerId)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « … unless that player pays » : le payeur répond d'abord (entretien cumulatif : un marqueur d'âge avant).
  if (trigger?.unless && ability.unlessPaid === undefined) {
    const source = g.cards[ability.sourceId];
    if (trigger.unless.perAge && !ability.aged && source?.zone === "battlefield") {
      addCounters(g, source, "age", 1);
      ability.aged = true;
    }
    const payerId = trigger.unless.payer === "event" ? ability.eventPlayerId : trigger.unless.payer === "eventController" ? (ability.eventCardId ? g.cards[ability.eventCardId]?.controllerId : undefined) : card.controllerId;
    if (payerId && !g.players[payerId]!.hasConceded) {
      ability.awaitingDecision = true;
      if (payerId !== card.controllerId) ability.decider = payerId;
      log(g, null, `${g.players[payerId]!.name} choisit s'il paie pour la capacité de ${ability.sourceName}.`);
      return;
    }
    ability.unlessPaid = false;
    if (trigger.unless.echo && g.cards[ability.sourceId]) delete g.cards[ability.sourceId]!.echoDue;
  }
  if (ability.unlessPaid) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien (le coût a été payé).`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « Do this only once each turn » (Terrasymbiosis) : déjà fait ce tour, la capacité ne fait rien.
  const onceSource = trigger?.onceIfDone ? g.cards[ability.sourceId] : undefined;
  const onceUsed = onceSource?.usedAbilities?.turn === g.turn.number ? onceSource.usedAbilities.indices : [];
  if (trigger?.onceIfDone && onceUsed.includes(TRIGGER_KEY + ability.index)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : son effet a déjà eu lieu ce tour.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « You may » : le contrôleur répond d'abord (la capacité reste sur la pile en attendant).
  if (trigger?.optional && ability.accepted === undefined) {
    ability.awaitingDecision = true;
    log(g, null, `${g.players[card.controllerId]!.name} choisit s'il applique la capacité de ${ability.sourceName}.`);
    return;
  }
  if (ability.accepted === false && !trigger?.effects.effects.some((e) => e.type === "fabricate" || e.type === "voyage")) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  if (onceSource) onceSource.usedAbilities = { turn: g.turn.number, indices: [...onceUsed, TRIGGER_KEY + ability.index] };
  const legal = targets.map((t, i) => isLegalTarget(g, specAt(effects.targets, i)!, t, card.controllerId, card.instanceId));
  if (targets.length > 0 && legal.every((ok) => !ok)) {
    log(g, null, `La capacité de ${ability.sourceName} n'a plus de cible valide : elle ne fait rien.`);
  } else {
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    if (!card.resolveAnnounced) log(g, null, `La capacité de ${ability.sourceName} se résout.`);
    delete card.resolveAnnounced;
    applySpellEffects(g, card, withModes(effects, card), targets, legal);
    if (effects.unknown.length > 0) log(g, null, `À appliquer à la main pour ${ability.sourceName} : « ${effects.unknown.join(" ")} »`);
    if (lateSurveilPending(g.cards[card.instanceId])) return;
  }
  if (g.cards[card.instanceId]) moveCardTo(g, card.instanceId, "graveyard", "top");
}

/** « You may choose new targets for the copy » : le contrôleur garde ou change les cibles de la copie. */
function sameTarget(a: Target, b: Target): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** Les cibles prévues par un sort ou une capacité de la pile. */
export function stackTargetSpecs(g: GameState, card: CardInstance): TargetSpec[] {
  return (card.ability ? abilityEffects(g, card) : spellEffectsOf(g, card))?.targets ?? [];
}

function chooseCopyTargets(g: GameState, actor: PlayerState, card: CardInstance, targets: Target[]): void {
  if (card.zone !== "stack") throw new ActionError("Cette copie n'est plus sur la pile.");
  if ((card.retargetBy ?? card.controllerId) !== actor.id) throw new ActionError("Seul le joueur qui change les cibles les choisit.");
  const specs = stackTargetSpecs(g, card);
  if (targets.length !== (card.targets?.length ?? 0) || targets.length > specs.length) throw new ActionError("Nombre de cibles invalide.");
  // Le contrôleur du sort reste celui pour qui la cible est légale (« you control » se lit de son point de vue).
  const viewer = card.retargetBy !== undefined ? card.controllerId : actor.id;
  targets.forEach((t, i) => {
    if (!isLegalTarget(g, specs[i]!, t, viewer, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${specs[i]!.label}.`);
  });
  // Misdirection (115.7a) : « change the target » : une autre cible légale doit être choisie s'il en existe une.
  if (card.mustChange && targets.length === 1 && sameTarget(targets[0]!, card.targets![0]!)) {
    const spec = specs[0]!;
    const others: Target[] = [...g.turnOrder.map((id) => ({ kind: "player" as const, id })), ...Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack" || c.zone === "graveyard").map((c) => ({ kind: "card" as const, id: c.instanceId }))];
    if (others.some((t) => !sameTarget(t, card.targets![0]!) && t.id !== card.instanceId && isLegalTarget(g, spec, t, viewer, card.instanceId))) {
      throw new ActionError("Il faut changer la cible : une autre cible légale existe (115.7a).");
    }
  }
  delete card.mustChange;
  card.targets = targets.map((t) => ({ ...t }));
  delete card.newTargets;
  const redirected = card.retargetBy !== undefined;
  delete card.retargetBy;
  emitTargeted(g, card);
  log(g, actor.id, `${actor.name} vise ${targets.map((t) => targetName(g, t)).join(", ")} avec ${redirected ? "" : "la copie de "}${cardName(g, card)}.`);
}

/**
 * Les cibles d'une capacité déclenchée : choisies d'office quand il n'y a qu'un choix possible,
 * sinon le contrôleur les choisit (`needsTargets`). `false` (et la capacité retirée) s'il n'y en a aucune.
 */
/**
 * Échange de contrôle avec une relation (« with an equal or lesser mana value », « that share a card type »…) : la relation fait partie
 * de la restriction de ciblage. Renvoie faux s'il n'existe aucune paire de cibles légales (603.3d : la capacité ne va alors pas sur la pile).
 */
function exchangePairLegal(g: GameState, effects: SpellEffects | undefined, pick: (i: number) => Target[]): boolean {
  for (const e of effects?.effects ?? []) {
    if (e.type !== "exchangeControl" || !e.relation) continue;
    const pairs = pick(e.a).flatMap((x) => pick(e.b).map((y) => [x, y] as const));
    const ok = pairs.some(([x, y]) => {
      const a = x.kind === "card" ? g.cards[x.id] : undefined;
      const b = y.kind === "card" ? g.cards[y.id] : undefined;
      return !!a && !!b && a.instanceId !== b.instanceId && exchangeRelationHolds(g, a, b, e.relation!);
    });
    if (!ok) return false;
  }
  return true;
}

export function assignAbilityTargets(g: GameState, instance: CardInstance, specs: TargetSpec[], effects?: SpellEffects): boolean {
  const ability = instance.ability!;
  if (specs.length === 0) {
    instance.targets = [];
    return true;
  }
  specs = expandTargetSpecs(specs, opponentsOf(g, instance.controllerId).length, anyNumberSlots(g));
  const choices = specs.map((spec) => legalTargets(g, spec, instance.controllerId, instance.instanceId));
  // « Chosen at random » (Power Pack) : le moteur tire la cible, le joueur ne choisit pas.
  for (const [i, spec] of specs.entries()) {
    if (!spec.random || choices[i]!.length <= 1) continue;
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    choices[i] = [choices[i]![Math.floor(r.value * choices[i]!.length)]!];
  }
  const required = requiredTargets(specs);
  if (choices.slice(0, required).some((c) => c.length === 0) || !exchangePairLegal(g, effects, (i) => choices[i] ?? [])) {
    g.stack = g.stack.filter((id) => id !== instance.instanceId);
    delete g.cards[instance.instanceId];
    return false;
  }
  // « up to one target » sans aucune cible possible : on s'arrête aux cibles obligatoires.
  if (required < specs.length && choices.slice(required).every((c) => c.length === 0)) {
    instance.targets = choices.slice(0, required).length === required && choices.slice(0, required).every((c) => c.length === 1) ? choices.slice(0, required).map((c) => c[0]!) : [];
    if (instance.targets.length < required) ability.needsTargets = true;
  } else if (required === specs.length && choices.every((c) => c.length === 1)) instance.targets = choices.map((c) => c[0]!);
  else {
    instance.targets = [];
    ability.needsTargets = true;
  }
  emitTargeted(g, instance);
  return true;
}

/** Garde (ward) : chaque permanent visé par ce sort ou cette capacité « devient la cible » (règle 702.21). */
function emitTargeted(g: GameState, instance: CardInstance): void {
  const seen = new Set<string>();
  for (const t of instance.targets ?? []) {
    if (t.kind !== "card" || seen.has(t.id) || g.cards[t.id]?.zone !== "battlefield") continue;
    seen.add(t.id);
    emit(g, { type: "targeted", cardId: t.id, playerId: instance.controllerId, spellId: instance.instanceId });
  }
}

export function targetName(g: GameState, t: Target): string {
  if (t.kind === "player") return g.players[t.id]?.name ?? "?";
  const card = g.cards[t.id];
  return card ? cardName(g, card) : "?";
}

/** Inflige des blessures non liées au combat à un joueur ou à un permanent. */
/** Une exigence de blocage en cours : cette créature doit bloquer cet attaquant si elle le peut (509.1c). */
/**
 * Une exigence de blocage (509.1c) : une paire (« Target creature blocks ~ this turn if able », une créature qui doit bloquer
 * Lure), un bloqueur seul (« blocks each combat if able ») ou un attaquant seul (« must be blocked if able »).
 */
interface BlockRequirement {
  blockerId?: CardInstanceId;
  attackerId?: CardInstanceId;
  /** Ace's Baseball Bat : « must be blocked by a Dalek if able » : au moins un bloqueur de ce type de créature. */
  bySubtype?: string;
}

/** La déclaration respecte-t-elle cette exigence ? */
function requirementObeyed(g: GameState, blockers: Record<CardInstanceId, CardInstanceId>, r: BlockRequirement): boolean {
  if (r.bySubtype) return Object.entries(blockers).some(([b, a]) => a === r.attackerId && !!g.cards[b] && hasCreatureType(g, g.cards[b]!, r.bySubtype!));
  if (r.blockerId && r.attackerId) return blockers[r.blockerId] === r.attackerId;
  if (r.blockerId) return blockers[r.blockerId] !== undefined;
  return Object.values(blockers).includes(r.attackerId!);
}

/**
 * Les exigences de blocage qui pèsent sur ce joueur pour ce combat (sans doublon) : celles posées sur ses créatures (Tangle
 * Angler, « blocks each combat if able »), celles des attaquants (« All creatures able to block ~ do so » comme Lure,
 * « must be blocked if able »). Une exigence qui ne peut pas être respectée sans enfreindre une restriction n'existe pas (« if able »).
 */
function blockRequirementsOf(g: GameState, playerId: PlayerId): BlockRequirement[] {
  // Lecture seule : chaque paire bloqueur / attaquant relit les mêmes caractéristiques, calculées une fois dans la portée.
  return withLayerScope(g, () => blockRequirementsIn(g, playerId));
}

function blockRequirementsIn(g: GameState, playerId: PlayerId): BlockRequirement[] {
  const combat = g.combat;
  if (!combat) return [];
  const out: BlockRequirement[] = [];
  const add = (r: BlockRequirement) => {
    if (!out.some((o) => o.blockerId === r.blockerId && o.attackerId === r.attackerId && o.bySubtype === r.bySubtype)) out.push(r);
  };
  const candidates = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c) && !c.tapped && !cantBlock(g, c));
  const attackers = Object.entries(combat.attackers)
    .filter(([id, defender]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, defender).includes(playerId))
    .map(([id]) => g.cards[id]!);
  for (const c of candidates) {
    for (const r of c.blockRequirements ?? []) {
      const att = g.cards[r.attackerId];
      if (r.turn !== g.turn.number || !att || !attackers.includes(att) || blockRestriction(g, c, att)) continue;
      add({ blockerId: c.instanceId, attackerId: r.attackerId });
    }
    if (combatDuties(g, c).has(BLOCKS_EACH_COMBAT) && attackers.some((a) => !blockRestriction(g, c, a))) add({ blockerId: c.instanceId });
  }
  for (const a of attackers) {
    const duties = combatDuties(g, a);
    const able = candidates.filter((c) => !blockRestriction(g, c, a));
    if (duties.has(ALL_MUST_BLOCK)) for (const c of able) add({ blockerId: c.instanceId, attackerId: a.instanceId });
    if (duties.has(MUST_BE_BLOCKED) && able.length > 0) add({ attackerId: a.instanceId });
    for (const d of duties) {
      const sub = mustBeBlockedBySubtype(d);
      if (sub && able.some((c) => hasCreatureType(g, c, sub))) add({ attackerId: a.instanceId, bySubtype: sub });
    }
  }
  return out;
}

/**
 * Le nombre maximal d'exigences de blocage qu'une déclaration légale peut respecter (509.1c), et une déclaration qui l'atteint.
 * Une déclaration est légale si chaque bloqueur peut bloquer son attaquant, si un attaquant avec la menace a zéro ou au moins
 * deux bloqueurs, et (`oneOnly`) si une seule créature bloque. Les créatures sans exigence complètent un blocage de menace ou
 * couvrent un « must be blocked ». Recherche exhaustive sur les créatures qui ont une exigence (peu nombreuses), puis recherche
 * d'affectation pour les autres.
 */
function planBlockRequirements(g: GameState, playerId: PlayerId, requirements: BlockRequirement[], oneOnly: boolean): { best: number; blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] } {
  const combat = g.combat!;
  const bearers = [...new Set(requirements.flatMap((r) => (r.blockerId ? [r.blockerId] : [])))];
  const attackers = Object.entries(combat.attackers)
    .filter(([id, defender]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, defender).includes(playerId))
    .map(([id]) => g.cards[id]!);
  const free = g.players[playerId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => !bearers.includes(c.instanceId) && isCreature(g, c) && !c.tapped && !cantBlock(g, c));
  const options = bearers.map((id) => attackers.filter((a) => !blockRestriction(g, g.cards[id]!, a)));
  const minOf = (a: CardInstance) => minBlockersOf(g, a);
  /** Affecte un bloqueur libre distinct à chaque emplacement (un attaquant à bloquer). */
  const assign = (slots: { a: CardInstance; sub?: string }[], used: CardInstance[] = []): CardInstance[] | null => {
    if (slots.length === 0) return [];
    const [first, ...rest] = slots;
    for (const c of free) {
      if (used.includes(c) || blockRestriction(g, c, first!.a) || (first!.sub && !hasCreatureType(g, c, first!.sub))) continue;
      const tail = assign(rest, [...used, c]);
      if (tail) return [c, ...tail];
    }
    return null;
  };
  let best = -1;
  let bestBlocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] = [];
  const choice: (CardInstance | null)[] = [];
  const walk = (i: number): void => {
    if (i < bearers.length) {
      for (const pick of [null, ...options[i]!]) {
        choice[i] = pick;
        walk(i + 1);
      }
      return;
    }
    const picked = bearers.flatMap((id, k) => (choice[k] ? [{ cardId: id, attackerId: choice[k]!.instanceId }] : []));
    if (oneOnly && picked.length > 1) return;
    const count = (a: CardInstance) => picked.filter((p) => p.attackerId === a.instanceId).length;
    const needy = attackers.flatMap((a) => (count(a) > 0 && count(a) < minOf(a) ? Array<CardInstance>(minOf(a) - count(a)).fill(a) : []));
    if (oneOnly && needy.length > 0) return;
    const bearerObeyed = requirements.filter((r) => r.blockerId).filter((r) => (r.attackerId ? choice[bearers.indexOf(r.blockerId!)]?.instanceId === r.attackerId : choice[bearers.indexOf(r.blockerId!)] !== null)).length;
    const mustBeBlocked = (a: CardInstance) => requirements.filter((r) => !r.blockerId && !r.bySubtype && r.attackerId === a.instanceId).length;
    // Ace's Baseball Bat : « must be blocked by a Dalek if able » : couverte seulement par un bloqueur de ce type.
    const bySub = (a: CardInstance) => requirements.filter((r) => r.bySubtype && r.attackerId === a.instanceId).map((r) => r.bySubtype!);
    const pickedSub = (a: CardInstance, sub: string) => picked.some((p) => p.attackerId === a.instanceId && hasCreatureType(g, g.cards[p.cardId]!, sub));
    const covered = attackers.filter((a) => count(a) > 0).reduce((n, a) => n + mustBeBlocked(a), 0) + attackers.reduce((n, a) => n + bySub(a).filter((sub) => pickedSub(a, sub)).length, 0);
    // Les attaquants à bloquer qui n'ont encore aucun bloqueur : un bloqueur libre (deux avec la menace) les couvre.
    type Need = { a: CardInstance; sub?: string; gain: number };
    const optional: Need[] = [
      ...attackers.filter((a) => count(a) === 0 && mustBeBlocked(a) > 0).map((a) => ({ a, gain: mustBeBlocked(a) })),
      ...attackers.flatMap((a) => bySub(a).filter((sub) => !pickedSub(a, sub)).map((sub) => ({ a, sub, gain: 1 }))),
    ];
    for (let mask = 0; mask < 1 << optional.length; mask++) {
      const chosen = optional.filter((_, k) => mask & (1 << k));
      const slotNeeds: { a: CardInstance; sub?: string }[] = [...needy.map((a) => ({ a })), ...chosen.flatMap((n) => [{ a: n.a, ...(n.sub ? { sub: n.sub } : {}) }, ...Array.from({ length: Math.max(1, minOf(n.a)) - 1 - (count(n.a) > 0 ? Math.max(1, minOf(n.a)) - 1 : 0) }, () => ({ a: n.a }))])];
      if (oneOnly && picked.length + slotNeeds.length > 1) continue;
      const gain = chosen.reduce((n, c) => n + c.gain, 0);
      if (bearerObeyed + covered + gain <= best) continue;
      const who = assign(slotNeeds);
      if (!who) continue;
      best = bearerObeyed + covered + gain;
      bestBlocks = [...picked, ...who.map((c, k) => ({ cardId: c.instanceId, attackerId: slotNeeds[k]!.a.instanceId }))];
    }
  };
  walk(0);
  return { best: Math.max(best, 0), blocks: bestBlocks };
}

/**
 * Pour le bot : les blocages qui respectent le maximum d'exigences (509.1c) et les créatures dont l'exigence fixe le blocage
 * (elles ne bloquent rien d'autre).
 */
export function requiredBlocks(g: GameState, playerId: PlayerId): { blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[]; locked: CardInstanceId[] } {
  const requirements = blockRequirementsOf(g, playerId);
  if (requirements.length === 0) return { blocks: [], locked: [] };
  const { blocks } = planBlockRequirements(g, playerId, requirements, g.settings.enforceRules && maxOneCreature(g, false));
  return { blocks, locked: [...new Set(requirements.flatMap((r) => (r.blockerId ? [r.blockerId] : [])))] };
}

/** Préfixe des joueurs proposés dans le choix d'une prolifération (les autres choix sont des identifiants de cartes). */
export const PROLIFERATE_PLAYER = "joueur:";

/**
 * 614.9 : les redirections (Heroic Sacrifice, en-Kor, Pariah, Kor Chant…) envoient tout ou partie des blessures vers un autre destinataire.
 * Chaque redirection s'applique au plus une fois par événement (614.5) ; la nouvelle destination peut à son tour être redirigée.
 * Une redirection vers ou depuis un permanent qui n'est plus sur le champ de bataille, ou plus une créature, un planeswalker ou une bataille,
 * ou vers un joueur qui a quitté la partie, ne fait rien. Renvoie les morceaux (destinataire, quantité).
 */
function routeDamage(g: GameState, sourceName: string, from: DamageSource, t: Target, amount: number, used: ReadonlySet<string> = new Set()): { t: Target; amount: number }[] {
  if (amount <= 0) return [];
  const victim = t.kind === "player" ? { player: t.id } : { card: g.cards[t.id] };
  const list = [...(g.damageRedirects ?? []).map((r, i) => ({ r, key: `turn:${i}` })), ...activeDamageRedirects(g).map((r) => ({ r, key: r.key! }))];
  const damageable = (c: CardInstance | undefined): boolean => !!c && c.zone === "battlefield" && (isCreature(g, c) || !!c.hasLoyalty || !!c.hasDefense);
  const candidates: { r: (typeof list)[number]["r"]; key: string; dest: Target }[] = [];
  for (const { r, key } of list) {
    if (used.has(key) || !redirectApplies(g, r, from, victim)) continue;
    if (victim.card && !damageable(victim.card)) continue;
    let dest: Target | undefined;
    if (r.dest.card) dest = { kind: "card", id: r.dest.card };
    else if (r.dest.player) dest = { kind: "player", id: r.dest.player };
    else if (r.dest.sourceController) dest = { kind: "player", id: from.controllerId };
    else if (r.dest.victimController && victim.card) dest = { kind: "player", id: victim.card.controllerId };
    else if (r.dest.source) {
      const c = from.creature ?? (from.sourceId ? g.cards[from.sourceId] : undefined);
      const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
      if (perm) dest = { kind: "card", id: perm.instanceId };
    }
    if (!dest || (dest.kind === t.kind && dest.id === t.id)) continue;
    if (dest.kind === "card" ? !damageable(g.cards[dest.id]) : !g.players[dest.id] || g.players[dest.id]!.hasConceded) continue;
    candidates.push({ r, key, dest });
  }
  if (candidates.length > 0) {
    // 616.1 : plusieurs redirections s'appliquent : le joueur touché (ou le contrôleur du permanent touché) choisit celle qui s'applique d'abord.
    const affected = t.kind === "player" ? t.id : victim.card!.controllerId;
    const pickId =
      candidates.length === 1
        ? candidates[0]!.key
        : askReplacementChoice(affected, `Blessures de ${sourceName} à ${targetName(g, t)} : quelle redirection s'applique d'abord ?`, candidates.map((c) => ({ id: c.key, label: `${c.r.sourceName} : à ${targetName(g, c.dest)}` })), candidates[0]!.key);
    const { r, key, dest } = candidates.find((c) => c.key === pickId) ?? candidates[0]!;
    const n = r.remaining !== undefined ? Math.min(r.remaining, amount) : amount;
    if (r.remaining !== undefined) r.remaining -= n;
    if (r.once) r.used = true;
    log(g, null, `${r.sourceName} : ${n < amount ? `${plural(n, "blessure")} de ${sourceName}` : `les blessures de ${sourceName}`} ${n > 1 || n === amount ? "sont infligées" : "est infligée"} à ${targetName(g, dest)} à la place.`);
    const next = new Set(used).add(key);
    return [...routeDamage(g, sourceName, from, dest, n, next), ...routeDamage(g, sourceName, from, t, amount - n, next)];
  }
  return [{ t, amount }];
}

/** Otherworldly Escort, Steel Hellkite : les joueurs blessés par cette source ce tour (`combat` : par des blessures de combat). */
function noteDamagedPlayer(g: GameState, source: CardInstance, playerId: PlayerId, combat: boolean): void {
  const prev = source.damagedPlayers?.turn === g.turn.number ? source.damagedPlayers : { turn: g.turn.number, players: [], combat: [] };
  source.damagedPlayers = { turn: g.turn.number, players: [...new Set([...prev.players, playerId])], combat: combat ? [...new Set([...prev.combat, playerId])] : prev.combat };
}

export function dealDamage(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource): number {
  if (raw <= 0) return 0;
  return routeDamage(g, sourceName, from, t, raw).reduce((n, piece) => n + dealRoutedDamage(g, sourceName, piece.t, piece.amount, from), 0);
}

function dealRoutedDamage(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource): number {
  if (raw <= 0) return 0;
  const target = t.kind === "player" ? { player: t.id } : { card: g.cards[t.id] };
  const amount = modifyDamage(g, from, target, raw);
  if (amount <= 0) {
    log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return 0;
  }
  // « Whenever ~ deals damage » (Mourning Thrull) : la source, son contrôleur et le destinataire.
  if (from.sourceId && g.cards[from.sourceId] && (t.kind === "player" || g.cards[t.id]?.zone === "battlefield")) {
    const src = g.cards[from.sourceId]!;
    emit(g, { type: "damageDealt", cardId: from.sourceId, controllerId: from.controllerId, amount, combat: from.combat, ...(t.kind === "player" ? { playerId: t.id } : { targetId: t.id }), ...(src.zone === "battlefield" && !src.faceDown ? { was: { dataId: src.cardId, faceIndex: src.faceIndex }, ...attachmentsOf(g, src) } : {}) });
  }
  // Infection et flétrissure (120.3) valent aussi hors combat : marqueurs poison pour un joueur, marqueurs -1/-1 pour une créature.
  const dealer = from.sourceId ? g.cards[from.sourceId] : undefined;
  if (dealer) {
    const prev = dealer.damageDealtTurn;
    const same = prev && prev.turn === g.turn.number && prev.moves === (dealer.moves ?? 0);
    dealer.damageDealtTurn = { turn: g.turn.number, moves: dealer.moves ?? 0, amount: (same ? prev.amount : 0) + amount };
  }
  const onBattlefield = dealer?.zone === "battlefield" && !dealer.faceDown;
  const infect = onBattlefield && hasKeyword(g, dealer!, "Infect");
  const wither = infect || (onBattlefield && hasKeyword(g, dealer!, "Wither"));
  if (t.kind === "player") {
    if (infect) {
      const sharers = lifeSharers(g, t.id).filter((p) => !p.hasConceded);
      addPoison(g, sharers, amount);
      if (onBattlefield && sharers.length > 0 && isCreature(g, dealer!)) emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount });
      log(g, null, `${sourceName} inflige ${plural(amount, "marqueur poison", "marqueurs poison")} à ${names(sharers)}.`);
      if (dealer) noteDamagedPlayer(g, dealer, t.id, !!from.combat);
      emit(g, { type: "playerDamaged", playerId: t.id, amount });
      return amount;
    }
    if (lifeLocked(g, t.id)) {
      log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${g.players[t.id]!.name}, dont les points de vie ne peuvent pas changer.`);
      emit(g, { type: "playerDamaged", playerId: t.id, amount });
      return amount;
    }
    const sharers = lifeSharers(g, t.id);
    const loss = amount * lifeLossMultiplier(g, t.id);
    for (const p of sharers) p.life -= loss;
    emit(g, { type: "lifeLoss", playerId: t.id, amount: loss });
    if (onBattlefield && isCreature(g, dealer!)) {
      emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount });
    }
    log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${names(sharers)} (${sharers[0]!.life} PV).`);
    if (dealer) noteDamagedPlayer(g, dealer, t.id, !!from.combat);
    emit(g, { type: "playerDamaged", playerId: t.id, amount });
    return amount;
  }
  const card = g.cards[t.id];
  if (!card || card.zone !== "battlefield") return 0;
  if (card.hasLoyalty) card.counters["loyalty"] = Math.max(0, (card.counters["loyalty"] ?? 0) - amount);
  if (card.hasDefense) card.counters["défense"] = Math.max(0, (card.counters["défense"] ?? 0) - amount);
  if (isCreature(g, card)) {
    if (wither) addCounters(g, card, "-1/-1", amount);
    else card.damage = (card.damage ?? 0) + amount;
    if (from.sourceId && !card.damagedBy?.includes(from.sourceId)) (card.damagedBy ??= []).push(from.sourceId);
  }
  const partner = pairedPartner(g, card);
  emit(g, { type: "damaged", cardId: card.instanceId, amount, ...(partner ? { pairedWith: partner.instanceId } : {}), first: card.lastDamagedTurn !== g.turn.number, ...(from.combat ? { combat: true } : {}), ...(!card.faceDown ? { was: { controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex } } : {}) });
  card.lastDamagedTurn = g.turn.number;
  log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${cardName(g, card)}.`);
  return amount;
}

/** Les blessures d'une créature (fight, morsure) : contact mortel retenu sur la créature blessée ; renvoie le montant infligé. */
export function creatureDamage(g: GameState, from: CardInstance, to: Target, power: number): number {
  const source: DamageSource = { controllerId: from.controllerId, spell: false, combat: false, colors: g.cardData[from.cardId]?.colors ?? [], sourceId: from.instanceId };
  const done = dealDamage(g, cardName(g, from), to, power, source);
  const victim = to.kind === "card" ? g.cards[to.id] : undefined;
  if (done > 0 && victim && hasKeyword(g, from, "Deathtouch")) victim.deathtouched = true;
  return done;
}

/** Lien de vie : le contrôleur de la source gagne autant de points de vie que de blessures infligées. */
export function lifelinkGain(g: GameState, from: CardInstance, dealt: number): void {
  if (dealt > 0 && hasKeyword(g, from, "Lifelink")) changeLife(g, from.controllerId, dealt);
}

/** Donne des marqueurs poison à un joueur (et à son équipe quand les coéquipiers partagent le poison). */
export function givePoison(g: GameState, playerId: PlayerId, count: number): void {
  const sharers = lifeSharers(g, playerId).filter((p) => !p.hasConceded);
  if (count <= 0 || sharers.length === 0) return;
  if (playersCantGetCounters(g)) return;
  addPoison(g, sharers, count);
  log(g, null, `${names(sharers)} ${sharers.length > 1 ? "reçoivent" : "reçoit"} ${plural(count, "marqueur poison", "marqueurs poison")} (${sharers[0]!.poison}).`);
}

/**
 * Destruction (« destroy », blessures mortelles) : les marqueurs bouclier et la régénération la remplacent (614, 615).
 * Quand les deux sont possibles, le contrôleur choisit lequel est utilisé (616.1) : tant que le choix n'est pas posé, le marqueur
 * bouclier passe d'abord. Renvoie vrai si la destruction n'a pas lieu.
 */
export function replaceDestruction(g: GameState, card: CardInstance): boolean {
  const effects: Replacement<{ destroyed: boolean }>[] = [];
  const shields = card.counters.shield ?? 0;
  if (shields > 0) {
    effects.push({
      id: "shield",
      label: "Marqueur bouclier",
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        if (shields > 1) card.counters.shield = shields - 1;
        else delete card.counters.shield;
        log(g, null, `${cardName(g, card)} perd un marqueur bouclier à la place.`);
      },
    });
  }
  if (card.regenerationShield && !grantedTo(g, card).keywords.includes(CANT_BE_REGENERATED)) {
    effects.push({
      id: "regeneration",
      label: "Régénération",
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        delete card.regenerationShield;
        delete card.damage;
        delete card.deathtouched;
        tapCard(g, card);
        if (g.combat) {
          removeAttacker(g.combat, card.instanceId);
          delete g.combat.blockers[card.instanceId];
        }
        log(g, null, `${cardName(g, card)} se régénère.`);
      },
    });
  }
  // Armure d'ombre (702.89a) : « If enchanted permanent would be destroyed, instead remove all damage marked on it and destroy this Aura. »
  for (const aura of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield.map((cid) => g.cards[cid]!)).filter((a) => a.attachedTo === card.instanceId && hasUmbraArmor(g, a))) {
    effects.push({
      id: `umbra:${aura.instanceId}`,
      label: `Armure d'ombre (${cardName(g, aura)})`,
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        delete card.damage;
        delete card.deathtouched;
        log(g, null, `${cardName(g, card)} n'est pas détruit(e) : ses blessures sont retirées et ${cardName(g, aura)} est détruite à la place (armure d'ombre).`);
        if (aura.zone === "battlefield" && !hasKeyword(g, aura, "Indestructible") && !replaceDestruction(g, aura)) moveCardTo(g, aura.instanceId, "graveyard", "top");
      },
    });
  }
  if (effects.length === 0) return false;
  return !resolveReplacements({ destroyed: true }, effects, { score: (e) => (e.destroyed ? 1 : 0), chooser: { playerId: card.controllerId, what: `Destruction de ${cardName(g, card)}` } }).event.destroyed;
}

export function changeLife(g: GameState, playerId: PlayerId, delta: number): number {
  // Retourne la variation réellement appliquée (0 si rien n'a changé : PV bloqués, gain impossible).
  if (delta === 0) return 0;
  if (lifeLocked(g, playerId)) {
    log(g, null, `Les points de vie de ${g.players[playerId]!.name} ne peuvent pas changer.`);
    return 0;
  }
  if (delta > 0 && cantGainLife(g, playerId)) {
    log(g, null, `${g.players[playerId]!.name} ne peut pas gagner de points de vie.`);
    return 0;
  }
  if (delta < 0 && g.players[playerId]!.cantLoseLifeTurn === g.turn.number) {
    log(g, null, `${g.players[playerId]!.name} ne peut pas perdre de points de vie ce tour.`);
    return 0;
  }
  // 614.1a / 616 : gain de vie remplacé (Rhox Faithmender, Tainted Remedy, Sulfuric Vortex, Lich…).
  if (delta > 0) {
    const rep = lifeGainReplacement(g, playerId, delta);
    if (rep.result !== "gain") {
      const p = g.players[playerId]!;
      if (rep.result === "lose") {
        log(g, null, `${rep.via} : ${p.name} perd des PV au lieu d'en gagner.`);
        changeLife(g, playerId, -rep.amount);
      } else if (rep.result === "draw") {
        log(g, null, `${rep.via} : ${p.name} pioche au lieu de gagner des PV.`);
        drawCards(g, p, rep.amount);
      } else log(g, null, `${rep.via} : ${p.name} ne gagne aucun PV.`);
      return 0;
    }
    delta = rep.amount;
  }
  // Bloodletter of Aclazotz : la perte est doublée (remplacement).
  if (delta < 0) delta *= lifeLossMultiplier(g, playerId);
  const sharers = lifeSharers(g, playerId);
  for (const p of sharers) {
    p.life += delta;
    if (delta > 0) p.lifeGainedThisTurn = { turn: g.turn.number, amount: (p.lifeGainedThisTurn?.turn === g.turn.number ? p.lifeGainedThisTurn.amount : 0) + delta };
  }
  emit(g, delta > 0 ? { type: "lifeGain", playerId, amount: delta } : { type: "lifeLoss", playerId, amount: -delta });
  const verb = sharers.length > 1 ? (delta > 0 ? "gagnent" : "perdent") : delta > 0 ? "gagne" : "perd";
  log(g, null, `${names(sharers)} ${verb} ${Math.abs(delta)} PV (${sharers[0]!.life}).`);
  return delta;
}

/** Le joueur `playerId` est-il concerné par un remplacement « you / an opponent / a player » contrôlé par `controllerId` ? */
function replaceWhoMatches(g: GameState, who: ReplaceWho, controllerId: PlayerId, playerId: PlayerId): boolean {
  if (who === "you") return controllerId === playerId;
  if (who === "opponent") return controllerId !== playerId && !areTeammates(g, controllerId, playerId);
  return true;
}

type LifeGainEvent = { result: "gain" | "none" | "lose" | "draw"; amount: number; via?: string };

/** 614.1a / 616.1 : ce que devient un gain de vie de `amount` PV ; le joueur concerné choisit l'ordre (plus 1 puis double, ou l'inverse). */
function lifeGainReplacement(g: GameState, playerId: PlayerId, amount: number): LifeGainEvent {
  const effects: Replacement<LifeGainEvent>[] = [];
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id]!;
      staticsOf(g, source).forEach((s, i) => {
        if (s.kind !== "lifeGainReplace" || !replaceWhoMatches(g, s.rep.who, p.id, playerId) || (s.when && !staticConditionHolds(g, s.when, source))) return;
        const op = s.rep.op;
        const via = cardName(g, source);
        const label =
          op.kind === "plus" ? `${via} : ${op.n} PV de plus` : op.kind === "times" ? `${via} : ${op.n === 2 ? "le double" : "le triple"} de PV` : op.kind === "none" ? `${via} : aucun PV` : op.kind === "lose" ? `${via} : perte de PV à la place` : `${via} : pioche à la place`;
        effects.push({
          id: `lifeGainReplace:${id}:${i}`,
          label,
          applies: (e) => e.result === "gain",
          apply: (e) =>
            op.kind === "plus" ? { ...e, amount: e.amount + op.n } : op.kind === "times" ? { ...e, amount: e.amount * op.n } : { result: op.kind, amount: e.amount, via },
        });
      });
    }
  }
  if (effects.length === 0) return { result: "gain", amount };
  // Plus c'est petit, mieux c'est pour le joueur : gagner beaucoup, puis piocher, puis rien, puis perdre.
  const score = (e: LifeGainEvent) => (e.result === "gain" ? -e.amount : e.result === "draw" ? -e.amount / 2 : e.result === "none" ? 0 : e.amount);
  return resolveReplacements<LifeGainEvent>({ result: "gain", amount }, effects, { score, chooser: { playerId, what: `Gain de PV de ${g.players[playerId]!.name}` } }).event;
}

export function opponentsOf(g: GameState, playerId: PlayerId): PlayerState[] {
  return g.turnOrder
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded && p.id !== playerId && !areTeammates(g, p.id, playerId));
}

/** Jetons prédéfinis (Treasure, Food, Clue, Blood, Vibranium, Gold, Powerstone, Map, Junk, Lander, Mutagen, Shard) créés sous le contrôle du joueur. */
/** Overlord of the Hauntwoods : un jeton de terrain incolore nommé, avec ces types de terrain de base (305.6 : leurs capacités de mana). */
export function createLandTokens(g: GameState, owner: PlayerState, name: string, subtypes: string[], n: number, tapped: boolean): void {
  n = tokenCount(g, owner.id, n);
  if (n <= 0) return;
  const id = `token:land:${name}`;
  g.cardData[id] ??= { id, oracleId: id, name, manaCost: "", manaValue: 0, typeLine: `Token Land — ${subtypes.join(" ")}`, oracleText: "", colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "tok", collectorNumber: "0" };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.tapped = tapped;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} de terrain ${name}${tapped ? " engagé" : ""}.`);
}

export function createNamedTokens(g: GameState, owner: PlayerState, name: string, n: number, tapped: boolean): void {
  n = tokenCount(g, owner.id, n);
  if (n <= 0) return;
  const id = `token:${name}`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name,
    manaCost: "",
    manaValue: 0,
    typeLine: `Token ${name === "Shard" ? "Enchantment" : "Artifact"} — ${name}`,
    oracleText: NAMED_TOKENS[name] ?? "",
    colors: [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
  };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.tapped = tapped;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${name}.`);
}

/** Les jetons Rôle (111.10j-r) : Aura enchantement incolore « Enchant creature ». */
const ROLE_TEXTS: Record<string, string> = {
  Cursed: "Enchant creature\nEnchanted creature has base power and toughness 1/1.",
  Monster: "Enchant creature\nEnchanted creature gets +1/+1 and has trample.",
  Royal: "Enchant creature\nEnchanted creature gets +1/+1 and has ward {1}.",
  Sorcerer: 'Enchant creature\nEnchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1."',
  Virtuous: "Enchant creature\nEnchanted creature gets +1/+1 for each enchantment you control.",
  Wicked: "Enchant creature\nEnchanted creature gets +1/+1.\nWhen this Aura is put into a graveyard from the battlefield, each opponent loses 1 life.",
  "Young Hero": 'Enchant creature\nEnchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."',
};

/** Crée un jeton Rôle sous le contrôle du joueur, attaché à `host` (les doublements de jetons s'appliquent). */
export function createRoleTokens(g: GameState, owner: PlayerState, role: string, host: CardInstance, custom?: { colors: string[]; text: string }): void {
  const n = tokenCount(g, owner.id, 1);
  if (n <= 0) return;
  // The Rani : un jeton Aura nommé (« Mark of the Rani »), avec ses couleurs et son texte, qui n'est pas un Rôle.
  const id = custom ? `token:${role}` : `token:${role} Role`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name: role,
    manaCost: "",
    manaValue: 0,
    typeLine: custom ? "Token Enchantment — Aura" : "Token Enchantment — Aura Role",
    oracleText: custom ? custom.text : (ROLE_TEXTS[role] ?? ""),
    colors: custom ? custom.colors : [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
  };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.attachedTo = host.instanceId;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${custom ? `Aura ${role}` : `Rôle ${role}`}, attaché à ${cardName(g, host)}.`);
}

/** Les familles d'effets, essayées dans l'ordre ; chacune ignore les effets qui ne sont pas les siens. */
const EFFECT_FAMILIES: ((c: EffectContext, effect: Effect) => boolean)[] = [applyRetraitEffect, applyBibliothequeEffect, applyLancerJouerEffect, applyCopiesEffect, applyJetonsMarqueursEffect, applyManaEffect, applyBlessuresVieEffect, applyModificationsEffect, applyTourCombatEffect];

/** Applique les effets reconnus d'un sort qui se résout. Les cibles devenues invalides sont ignorées. */
/** Le joueur dont l'effet est en train de se résoudre (qui « met » les marqueurs : Captain Marvel). */
let countersActor: PlayerId | undefined;
/** Déplacements de l'effet en cours de résolution (« for each card exiled this way ») ; `null` hors d'un effet. */
let moveJournal: MoveRecord[] | null = null;

export function applySpellEffects(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): void {
  const previous = countersActor;
  const previousTrigger = resolvingTriggerController;
  countersActor = source.controllerId;
  resolvingTriggerController = source.ability && !source.ability.activated ? source.controllerId : undefined;
  try {
    withEffectSource(g.cardData[source.cardId]?.name, () => applySpellEffectsInner(g, source, effects, targets, legal));
  } finally {
    countersActor = previous;
    resolvingTriggerController = previousTrigger;
  }
}

/**
 * 609.7a : les objets qu'un joueur peut choisir comme source de blessures : permanents, sorts sur la pile, objets cités par un objet
 * de la pile (source d'une capacité, cibles, objet de l'événement) ou attendus par une capacité retardée (même s'ils ont changé de zone),
 * et objets face visible de la zone de commandement (commandants, emblèmes).
 */
function damageSourceCandidates(g: GameState): CardInstanceId[] {
  const out = new Set<CardInstanceId>();
  const add = (id: CardInstanceId | undefined) => {
    const c = id ? g.cards[id] : undefined;
    if (c && !c.ability) out.add(c.instanceId);
  };
  for (const pid of g.turnOrder) for (const id of g.players[pid]!.zones.battlefield) add(id);
  for (const id of g.stack) {
    const c = g.cards[id];
    if (!c) continue;
    if (!c.ability) add(id);
    else {
      add(c.ability.sourceId);
      add(c.ability.eventCardId);
    }
    for (const t of c.targets ?? []) if (t.kind === "card") add(t.id);
  }
  for (const d of g.delayedTriggers ?? []) {
    add(d.cardId);
    for (const id of d.cardIds ?? []) add(id);
  }
  for (const pid of g.turnOrder) for (const id of g.players[pid]!.zones.command) if (!g.cards[id]?.faceDown) add(id);
  return [...out];
}

/** 615.8 : les blessures infligées pendant `run` forment un seul événement (« la prochaine fois » vaut pour tous ses destinataires). */
function withDamageEvent<T>(g: GameState, run: () => T): T {
  const previous = g.damageEvent;
  const previousBatch = g.zoneBatch;
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  g.damageEvent = g.damageEventSeq;
  // 603.10a : les permanents qui partent pendant ce même événement partent en même temps.
  g.zoneBatch = g.damageEventSeq;
  try {
    return run();
  } finally {
    if (previous === undefined) delete g.damageEvent;
    else g.damageEvent = previous;
    if (previousBatch === undefined) delete g.zoneBatch;
    else g.zoneBatch = previousBatch;
  }
}

/** 603.10a : le numéro du lot de départs simultanés en cours ; hors d'un lot, chaque départ a le sien. */
function zoneBatchOf(g: GameState): number {
  if (g.zoneBatch !== undefined) return g.zoneBatch;
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  return g.damageEventSeq;
}

function applySpellEffectsInner(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): void {
  const c = makeEffectContext(g, source, effects, targets, legal);
  const { x, caster, self, card, controlledMatching } = c;
  let rerolls = 0;
  for (let at = 0; at < effects.length; at++) {
    const effect = effects[at]!;
    if (rerolls === 0 && source.appliedBefore !== undefined && effects.indexOf(effect) < source.appliedBefore) continue;
    if (effect.ifXAtLeast !== undefined && x < effect.ifXAtLeast) continue;
    if (effect.ifCond && !staticConditionHolds(g, effect.ifCond, source.ability ? (g.cards[source.ability.sourceId] ?? source) : source)) continue;
    if (effect.ifEventPower !== undefined) {
      const ev = source.ability?.eventCardId ? g.cards[source.ability.eventCardId] : undefined;
      if (!ev || ev.zone !== "battlefield" || !isCreature(g, ev) || creatureStats(g, ev).power < effect.ifEventPower) continue;
    }
    if (effect.ifDesignation) {
      const d = effect.ifDesignation;
      const has = d.which === "monarch" ? g.monarch === caster.id : d.which === "initiative" ? g.initiative === caster.id : (caster.completedDungeons?.length ?? 0) > 0;
      if (has === !!d.not) continue;
    }
    if (effect.ifTargetIs) {
      const back = card(effect.ifTargetIs.target);
      if (!back || (effect.ifTargetIs.subtype && !hasCreatureType(g, back, effect.ifTargetIs.subtype))) continue;
      if (effect.ifTargetIs.minPower !== undefined && (back.zone !== "battlefield" || creatureStats(g, back).power < effect.ifTargetIs.minPower)) continue;
      if (effect.ifTargetIs.minCounters && (back.zone !== "battlefield" || (back.counters[effect.ifTargetIs.minCounters.kind] ?? 0) < effect.ifTargetIs.minCounters.atLeast)) continue;
    }
    if (effect.ifControls && controlledMatching(effect.ifControls.filter).filter((p) => !(effect.ifControls!.another && p.instanceId === source.instanceId)).length < effect.ifControls.atLeast !== !!effect.ifControls.not) continue;
    if (effect.ifGraveyard) {
      const need = effect.ifGraveyard;
      const n = caster.zones.graveyard.filter((id) => need.types[need.anyOf ? "some" : "every"]((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))).length;
      if (n < need.atLeast !== !!need.not) continue;
    }
    if (effect.ifSelfNoCounters && (self?.counters[effect.ifSelfNoCounters] ?? 0) > 0) continue;
    if (effect.ifSelfDealtAtLeast !== undefined) {
      const d = self?.damageDealtTurn;
      if (!self || !d || d.turn !== g.turn.number || d.moves !== (self.moves ?? 0) || d.amount < effect.ifSelfDealtAtLeast) continue;
    }
    if (effect.ifExiledWithDistinctMv !== undefined) {
      const holder = c.ability?.sourceId ?? source.instanceId;
      const mvs = new Set(Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder).map((x) => g.cardData[x.cardId]?.manaValue ?? 0));
      if (mvs.size < effect.ifExiledWithDistinctMv) continue;
    }
    // Treasure Map : la condition est vérifiée une fois, avant « remove those counters » (les effets suivants de la même phrase la gardent).
    if (effect.ifSelfCounters) {
      c.state.selfCountersHeld ??= self?.zone === "battlefield" && (self.counters[effect.ifSelfCounters.kind] ?? 0) >= effect.ifSelfCounters.atLeast;
      if (!c.state.selfCountersHeld) continue;
    }
    if (effect.ifTargetType) {
      const was = card(effect.ifTargetType.target);
      // Forge of Heroes : un permanent est vu avec ses types actuels (couches) ; une carte hors du champ, avec ses types imprimés.
      const typeLine = was?.zone === "battlefield" ? currentTypeLine(g, was) : (was ? (g.cardData[was.cardId]?.typeLine ?? "") : "");
      if (!was || !new RegExp(`\\b${effect.ifTargetType.type}\\b`, "i").test(typeLine)) continue;
    }
    if (effect.ifThisWay) {
      c.state.current = effects.indexOf(effect);
      if (countThisWay(c.state, effect.ifThisWay) === 0) continue;
    }
    if (effect.ifExiledSubtype && !(c.state.exiledThisWay ?? []).some((id) => g.cards[id] && hasCreatureType(g, g.cards[id]!, effect.ifExiledSubtype!))) continue;
    // Addendum : le sort se résout dans l'étape où il a été lancé ; une phase principale de son lanceur.
    if (effect.ifOpponentCast) {
      const wanted = effect.ifOpponentCast.colors;
      const cast = opponentsOf(g, caster.id).some((o) => (o.castHistory?.turn === g.turn.number ? o.castHistory.spells : []).some((r) => r.colors.some((c) => wanted.includes(c))));
      if (!cast) continue;
    }
    if (!kickConditionHolds(source, effect)) continue;
    if (effect.ifFlip && c.state.flipWon !== (effect.ifFlip === "win")) continue;
    if (effect.ifPaid && !c.state.optionalDone) continue;
    if (effect.ifFirstResolution !== undefined) {
      c.state.firstResolution ??= noteAbilityResolution(g, c.ability);
      if (c.state.firstResolution !== effect.ifFirstResolution) continue;
    }
    if (effect.ifNotPaid && c.state.optionalDone) continue;
    // Amped Raptor : le sort qui est devenu ce permanent a été lancé depuis la main (noté ce tour dans l'historique des sorts lancés).
    if (effect.ifCastFromHand && !(c.ability ? caster.castHistory?.turn === g.turn.number && caster.castHistory.spells.some((r) => r.cardId === c.ability!.sourceId && r.fromHand) : source.castFromHand)) continue;
    if (effect.ifVote) {
      const votes = c.state.votes ?? {};
      const mine = votes[effect.ifVote.option] ?? 0;
      const best = Math.max(0, ...Object.values(votes));
      const others = Object.entries(votes).filter(([o]) => o !== effect.ifVote!.option);
      const most = others.every(([, n]) => n < mine);
      const tied = Object.values(votes).filter((n) => n === best).length > 1;
      if (!most && !(effect.ifVote.tie && tied)) continue;
    }
    if (effect.ifClash && c.state.clashWon !== (effect.ifClash === "win")) continue;
    if (effect.ifRoll && (c.state.dieRoll === undefined || c.state.dieRoll < effect.ifRoll.min || c.state.dieRoll > effect.ifRoll.max)) continue;
    if (effect.ifNotKicked && source.kicked) continue;
    // Cadeau (702.174k) : promis en lançant le sort (ou le permanent source de la capacité).
    const giftTo = source.ability ? g.cards[source.ability.sourceId]?.giftTo : source.giftTo;
    if (effect.ifGift && !giftTo) continue;
    if (effect.ifNotGift && giftTo) continue;
    // Le sort lui-même, ou le permanent source d'une capacité (« if this creature's spectacle cost was paid »).
    const castAltOf = source.ability ? g.cards[source.ability.sourceId]?.castAlt : source.castAlt;
    if (effect.ifCastAlt && castAltOf !== effect.ifCastAlt) continue;
    if (effect.ifNotCastAlt && castAltOf === effect.ifNotCastAlt) continue;
    if (effect.ifMainPhase && !(isActivePlayer(g, caster.id) && (g.turn.step === "main1" || g.turn.step === "main2"))) continue;
    c.state.current = effects.indexOf(effect);
    if (effect.type === "villainousChoice") continue;
    // 706.3c : « You may roll again » : le même dé (mêmes modificateurs), puis la table est relue.
    if (effect.type === "rollAgain") {
      const roll = effects.slice(0, at).map((e) => e.type).lastIndexOf("rollDie");
      if (roll < 0) continue;
      const again = !effect.optional || askReplacementChoice(caster.id, `${c.sourceName} : relancer le dé ?${rerolls > 0 ? ` (relance ${rerolls + 1})` : ""}`, [{ id: "yes", label: "Relancer" }, { id: "no", label: "Ne pas relancer" }], "yes") === "yes";
      if (!again) continue;
      rerolls++;
      at = roll - 1;
      continue;
    }
    const chosen = withChosenProtection(g, effect, caster.id, source);
    const run = () => {
      const outer = moveJournal;
      const journal: MoveRecord[] = [];
      moveJournal = journal;
      try {
        // 615.8 : les blessures d'un même effet sont simultanées (« deals 2 damage to each creature »).
        withDamageEvent(g, () => {
          for (const family of EFFECT_FAMILIES) if (family(c, chosen)) break;
        });
      } finally {
        moveJournal = outer;
        outer?.push(...journal);
      }
      c.state.moves[c.state.current] = [...(c.state.moves[c.state.current] ?? []), ...journal];
    };
    // Choix scélérat (701.55a) : l'effet a lieu une fois pour chaque joueur qui a pris son option, « that player » étant ce joueur.
    if (effect.villain) {
      const before = c.eventPlayer;
      try {
        for (const p of villainChoosers(g, source, { villain: effect.villain.index, option: effect.villain.option })) {
          c.eventPlayer = p;
          run();
        }
      } finally {
        c.eventPlayer = before;
      }
      continue;
    }
    run();
  }
}

const COLOR_WORDS_FR: Record<string, string> = { white: "blanc", blue: "bleu", black: "noir", red: "rouge", green: "vert" };

/**
 * « protection from the color of your choice » : le contrôleur de l'effet choisit la couleur en le résolvant (608.2d),
 * une seule fois pour tout l'effet. Recommandée : la couleur la plus présente chez les adversaires.
 */
function withChosenProtection(g: GameState, effect: Effect, playerId: PlayerId, source: CardInstance): Effect {
  if (!("keywords" in effect) || !Array.isArray(effect.keywords) || !effect.keywords.includes(PROTECTION_COLOR_OF_CHOICE)) return effect;
  const letters: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  const seen: Record<string, number> = {};
  for (const o of opponentsOf(g, playerId)) for (const id of o.zones.battlefield) for (const col of colorsOf(g, g.cards[id]!)) seen[col] = (seen[col] ?? 0) + 1;
  const best = Object.keys(letters).sort((a, b) => (seen[letters[b]!] ?? 0) - (seen[letters[a]!] ?? 0))[0]!;
  const color = askReplacementChoice(playerId, `${cardName(g, source)} : protection contre quelle couleur ?`, Object.keys(letters).map((k) => ({ id: k, label: COLOR_WORDS_FR[k]! })), best);
  log(g, null, `${cardName(g, source)} : couleur choisie, ${COLOR_WORDS_FR[color]}.`);
  return { ...effect, keywords: effect.keywords.map((k: string) => (k === PROTECTION_COLOR_OF_CHOICE ? `protection from ${color}` : k)) } as Effect;
}

/**
 * Un sort ou une capacité qui commence par « Scry N » : on montre les cartes
 * du dessus à son contrôleur et la résolution attend qu'il les range.
 * Retourne vrai si la résolution doit attendre.
 */
function startScry(g: GameState, card: CardInstance, effects: SpellEffects): boolean {
  const first = effects.effects[0];
  if (first?.type !== "scry" || card.scry?.done) return false;
  if (first.ifForetold && !card.foretold) return false;
  const player = g.players[card.controllerId]!;
  // Cavalier of Gales : « shuffle it into its owner's library, then scry 2 ».
  if (first.shuffleEventFirst && !card.scry) {
    const dead = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    if (dead && dead.zone === (card.ability?.eventZone ?? "graveyard")) {
      const owner = g.players[dead.ownerId]!;
      const name = cardName(g, dead);
      moveCardTo(g, dead.instanceId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
    }
  }
  const count = Math.min(first.countOf !== undefined ? Math.max(0, drawFirstCount(g, player, first.countOf, card.xValue ?? 0, undefined, card)) : first.count, player.zones.library.length);
  if (count === 0) {
    // Surveiller avec une bibliothèque vide reste une surveillance (seul « surveil 0 » n'en est pas une, 701.25c).
    if (first.surveil && first.count > 0) {
      card.scry = { count: 0, surveil: true, done: true };
      noteSurveil(g, player);
    }
    return false;
  }
  card.scry = { count, ...(first.keepOne ? { keepOne: true } : {}), ...(first.topOnly ? { topOnly: true } : {}), ...(first.mayShuffle ? { mayShuffle: true } : {}), ...(first.surveil ? { surveil: true } : {}) };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde les ${plural(count, "carte")} du dessus de sa bibliothèque${first.topOnly ? "" : first.surveil ? ` (surveillance ${first.count})` : ` (regard ${first.count})`}.`);
  return true;
}

/**
 * Surveillance en dernier effet (Price of Fame : « Destroy target creature. Surveil 2. ») :
 * les autres effets sont faits, le sort ou la capacité reste sur la pile jusqu'au choix du joueur.
 */
export function startLateSurveil(g: GameState, card: CardInstance, player: PlayerState, requested: number, surveil = true): void {
  if (requested <= 0) return;
  const count = Math.min(requested, player.zones.library.length);
  if (count === 0 || card.zone !== "stack" || player.id !== card.controllerId) {
    if (count > 0) log(g, null, `À appliquer à la main : ${player.name} ${surveil ? "surveille" : "regarde"} ${requested}.`);
    else if (surveil) noteSurveil(g, player);
    return;
  }
  card.scry = { count, ...(surveil ? { surveil: true } : {}), after: true };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde les ${plural(count, "carte")} du dessus de sa bibliothèque (${surveil ? "surveillance" : "regard"} ${requested}).`);
}

/** La résolution attend une surveillance faite après les autres effets. */
const lateSurveilPending = (card: CardInstance | undefined): boolean => Boolean(card?.scry?.after && !card.scry.done && card.zone === "stack");

/** Un joueur vient de surveiller : compte de ce tour, puis « Whenever you surveil » (Dimir Spybug, Whispering Snitch). */
function noteSurveil(g: GameState, player: PlayerState): void {
  const before = player.surveilsThisTurn?.turn === g.turn.number ? player.surveilsThisTurn.count : 0;
  player.surveilsThisTurn = { turn: g.turn.number, count: before + 1 };
  emit(g, { type: "surveilled", playerId: player.id, nth: before + 1 });
}

/** Oui / non attaché à l'effet d'index `index` (The Day of the Doctor IV). */
export const confirmKey = (index: number) => -(61000 + index);

/** Clockspinning : « Retirer un marqueur X » / « Ajouter un marqueur X » pour chaque genre de marqueur présent. */
export function counterTweakOptions(kinds: string[]): string[] {
  return kinds.flatMap((k) => [`${WORD_OPTION}Retirer un marqueur ${counterLabel(k)}`, `${WORD_OPTION}Ajouter un marqueur ${counterLabel(k)}`]);
}

/** Voyage dans le temps : la clé du second choix (les objets qui perdent un marqueur de temps). */
export const timeTravelRemoveKey = (index: number) => -(60000 + index);
/** Agitator Ant, Promise of Loyalty : la créature choisie par le joueur du rang `seat` pour recevoir les marqueurs (`eachPutCounter`). */
export const eachCounterKey = (index: number, seat: number) => -(62000 + index * 10 + seat);

/** 701.56a : les permanents que ce joueur contrôle avec un marqueur de temps et les cartes suspendues qu'il possède (avec un marqueur de temps). */
export function timeTravelObjects(g: GameState, playerId: PlayerId): CardInstanceId[] {
  const p = g.players[playerId];
  if (!p) return [];
  return [
    ...p.zones.battlefield.filter((id) => (g.cards[id]!.counters["time"] ?? 0) > 0),
    ...p.zones.exile.filter((id) => isSuspended(g, g.cards[id]!)),
  ];
}

/** Le nombre de cartes regardées par « digPicks » : fixe, ou les marqueurs de la source à la résolution (Wilfred Mott ; dernière information connue sinon). */
export function digPicksCount(g: GameState, card: CardInstance, effect: Extract<Effect, { type: "digPicks" }>): number {
  if (effect.countX) return Math.max(0, card.xValue ?? 0);
  if (!effect.countersOnSelf) return effect.count;
  const src = card.ability ? g.cards[card.ability.sourceId] : card;
  return Math.max(0, src?.counters[effect.countersOnSelf] ?? 0);
}

/** La clé du choix de la prise `k` d'un effet « digPicks » (négative, pour ne pas croiser les index des effets). */
/** La clé du choix du marqueur `j` d'un effet « distributeCounters » (au-delà du premier de chaque cible). */
export const distributeKey = (index: number, j: number) => -(9000 + index * 100 + j);
/** Conniver : la pioche de l'action d'index `index` a eu lieu. */
const conniveKey = (index: number) => -(21000 + index);

/**
 * La créature qui agit (explorer, conniver, suspecter) : « ~ » (la source), « it » (la créature de l'événement, à défaut la source),
 * la créature enchantée par la source, ou une cible.
 */
export function actingPermanent(g: GameState, card: CardInstance, on: "self" | "event" | "enchanted" | { target: number }, targets: Target[], legal: boolean[]): CardInstance | undefined {
  if (typeof on === "object") return legal[on.target] && targets[on.target]?.kind === "card" ? g.cards[(targets[on.target] as { id: string }).id] : undefined;
  const source = card.ability ? g.cards[card.ability.sourceId] : card;
  if (on === "enchanted") return source?.attachedTo ? g.cards[source.attachedTo] : undefined;
  if (on === "event" && card.ability?.eventCardId) return g.cards[card.ability.eventCardId];
  return source;
}

/** Affrontement : l'adversaire choisi (« joueur:<id> »), le résultat (« win » / « lose ») et la réponse « dessous ? » du joueur de rang `seat`. */
const clashOpponentKey = (index: number) => -(22000 + index);
export const clashResultKey = (index: number) => -(23000 + index);
const clashBottomKey = (index: number, seat: number) => -(24000 + index * 10 + seat);
/** Vote : le choix du votant de rang `seat` (en partant du contrôleur, dans l'ordre du tour). */
export const voteKey = (index: number, seat: number) => -(25000 + index * 10 + seat);
/** Défausse imposée (« Each opponent discards a card ») : la clé du choix de chaque joueur concerné. */
export const discardPlayerKey = (index: number, seat: number) => -(29000 + index * 10 + seat);
/** Préfixe des options de choix qui sont des mots (options d'un vote). */
export const WORD_OPTION = "choix:";
/** Choix scélérat (701.55) : les joueurs qui y font face, un par choix à faire (701.55c : un même joueur peut y être plusieurs fois). */
export const villainFacingKey = (index: number) => -(52000 + index);
/** Choix scélérat : l'option prise par le joueur de rang `seat` (« choix:Option 1 » ou « choix:Option 2 »). */
export const villainKey = (index: number, seat: number) => -(53000 + index * 10 + seat);
export const VILLAIN_OPTIONS = ["Option 1", "Option 2"] as const;
/** Choix scélérat : l'adversaire au plus de PV choisi par le contrôleur, en cas d'égalité (The Master, Gallifrey's End). */
const villainMostLifeKey = (index: number) => -(54000 + index);
/** Qui fait face au choix scélérat d'indice `index`, dans l'ordre APNAP ; « wait » : le contrôleur doit d'abord départager les adversaires au plus de PV. */
function villainFacingPlayers(g: GameState, card: CardInstance, facing: VillainFacing, controller: PlayerState, targets: Target[], legal: boolean[], index: number): PlayerState[] | "wait" {
  const live = (p: PlayerState | undefined): PlayerState[] => (p && !p.hasConceded ? [p] : []);
  const targetCard = (i: number) => (legal[i] && targets[i]?.kind === "card" ? g.cards[targets[i]!.id] : undefined);
  let players: PlayerState[];
  if (facing === "mostLife") {
    const opps = opponentsOf(g, controller.id);
    const best = Math.max(...opps.map((p) => p.life));
    const top = opps.filter((p) => p.life === best);
    if (top.length > 1) {
      const answer = card.choices?.[villainMostLifeKey(index)]?.[0];
      const chosen = answer ? g.players[answer.slice(PROLIFERATE_PLAYER.length)] : undefined;
      if (!chosen) {
        card.cardChoice = { index: villainMostLifeKey(index), options: top.map((p) => `${PROLIFERATE_PLAYER}${p.id}`), min: 1, max: 1, label: "Choisis un adversaire parmi ceux qui ont le plus de points de vie" };
        return "wait";
      }
      return live(chosen);
    }
    return top;
  }
  if (typeof facing === "object" && "ownerOf" in facing) {
    const c = targetCard(facing.ownerOf);
    return live(c ? g.players[c.ownerId] : undefined);
  }
  if (typeof facing === "object" && "controllersOf" in facing) return facing.controllersOf.flatMap((i) => live(targetCard(i) ? g.players[targetCard(i)!.controllerId] : undefined));
  if (typeof facing === "object" && "lostLifeAtLeast" in facing) players = opponentsOf(g, controller.id).filter((p) => p.lifeLost?.turn === g.turn.number && p.lifeLost.amount >= facing.lostLifeAtLeast);
  else if (facing === "opponents") players = opponentsOf(g, controller.id);
  else if (facing === "you") players = [controller];
  else if (facing === "all") players = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
  else if (facing === "event") players = live(card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined);
  else if (facing === "defending") {
    const d = defendingPlayerOf(g, card.ability?.sourceId, controller.id);
    players = live(d ? g.players[d] : undefined);
  } else if (facing === "gift") players = [];
  else if (facing === "attacking") players = live(g.players[g.turn.activePlayerId]);
  else if ("target" in facing) players = live(legal[facing.target] && targets[facing.target]?.kind === "player" ? g.players[targets[facing.target]!.id] : undefined);
  else if ("controllerOf" in facing) players = live(targetCard(facing.controllerOf) ? g.players[targetCard(facing.controllerOf)!.controllerId] : undefined);
  else players = [];
  return [...players].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
}
/** The Valeyard (701.55c) : un adversaire du contrôleur d'un tel permanent fait face au choix une fois de plus, pour chacun d'eux. */
function villainExtraTimes(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const other of opponentsOf(g, playerId)) for (const id of other.zones.battlefield) if (staticsOf(g, g.cards[id]!).some((st) => st.kind === "villainExtra")) n++;
  return n;
}
/** Les joueurs qui ont pris l'option `who.option` du choix scélérat `who.villain`, une fois par choix fait, dans l'ordre où ils ont choisi. */
export function villainChoosers(g: GameState, card: CardInstance, who: VillainWho): PlayerState[] {
  const facing = card.choices?.[villainFacingKey(who.villain)] ?? [];
  return facing.flatMap((id, seat) => {
    const p = g.players[id];
    return p && !p.hasConceded && card.choices?.[villainKey(who.villain, seat)]?.[0] === `${WORD_OPTION}${VILLAIN_OPTIONS[who.option]}` ? [p] : [];
  });
}
/** Les votants : en partant du contrôleur (« starting with you »), dans l'ordre du tour. */
export function votersFrom(g: GameState, controllerId: PlayerId): PlayerState[] {
  const start = Math.max(0, g.turnOrder.indexOf(controllerId));
  // 701.38d : « While voting, you may vote an additional time » (The Valeyard) : un vote de plus, juste après le sien, pour chaque tel permanent.
  return [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)]
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded)
    .flatMap((p) => [p, ...p.zones.battlefield.flatMap((id) => staticsOf(g, g.cards[id]!).filter((st) => st.kind === "extraVote").map(() => p))]);
}
/** Feather : les autres créatures que le sort de l'événement (encore sur la pile) pourrait cibler, avec la même spécification de cible. */
export function copyPerCreatureOptions(g: GameState, abilityCard: CardInstance): CardInstanceId[] {
  const ability = abilityCard.ability;
  const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  if (!ability || !spell || spell.zone !== "stack") return [];
  const specs = spellEffectsOf(g, spell)?.targets ?? [];
  if (specs.length === 0) return [];
  return Object.values(g.cards)
    .filter((c) => c.zone === "battlefield" && c.instanceId !== ability.sourceId && isCreature(g, c) && specs.every((spec) => isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, spell.controllerId, spell.instanceId)))
    .map((c) => c.instanceId);
}
/** Qui vote (ou choisit) pour cet effet de vote : tous les joueurs à partir du contrôleur, ou ses adversaires (« each opponent secretly chooses »). */
export function voteParticipants(g: GameState, controllerId: PlayerId, effect: { voters?: "opponents" }): PlayerState[] {
  if (effect.voters !== "opponents") return votersFrom(g, controllerId);
  const start = Math.max(0, g.turnOrder.indexOf(controllerId));
  return [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)].map((id) => g.players[id]!).filter((p) => !p.hasConceded && p.id !== controllerId && !areTeammates(g, p.id, controllerId));
}
/** Options d'un vote pour un votant : les mots du texte, ou les autres joueurs (« votes for another player », par leur nom). */
export function voteOptionsFor(g: GameState, effect: { options: string[]; forPlayer?: boolean }, voter: PlayerState): string[] {
  return effect.forPlayer ? g.turnOrder.filter((id) => id !== voter.id && !g.players[id]!.hasConceded).map((id) => g.players[id]!.name) : effect.options;
}
/** Vote supplémentaire facultatif (701.38d) : l'option pour ne pas l'exprimer. */
export const NO_EXTRA_VOTE = "Pas de vote supplémentaire";

/** Deux tas : l'adversaire désigné, le premier tas (choisi par celui qui sépare), puis le tas retenu (« choix:Tas 1 … »). */
const pileOpponentKey = (index: number) => -(26000 + index);
const pileSplitKey = (index: number) => -(27000 + index);
const pilePickKey = (index: number) => -(28000 + index);

/** Rang d'un joueur dans l'ordre APNAP (le joueur actif d'abord, puis dans l'ordre du tour). */
function apnapRank(g: GameState, id: PlayerId): number {
  const n = g.turnOrder.length;
  return (g.turnOrder.indexOf(id) - g.turnOrder.indexOf(g.turn.activePlayerId) + n) % n;
}

/** Clé du choix de rang `ti` (un type par rang) d'un « keepOnePerPlayer ». */
/** Hurkyl : les types de carte des sorts non-créature que le joueur a lancés ce tour (dans l'ordre où ils sont apparus). */
export function noncreatureSpellTypes(player: PlayerState, turn: number): string[] {
  const spells = player.castHistory?.turn === turn ? player.castHistory.spells : [];
  const found: string[] = [];
  for (const r of spells) {
    if (/\bCreature\b/i.test(r.typeLine)) continue;
    for (const t of ["artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle", "kindred", "land"]) {
      if (new RegExp(`\\b${t}\\b`, "i").test(r.typeLine) && !found.includes(t)) found.push(t);
    }
  }
  return found;
}

export const keepKey = (index: number, ti: number) => -(7000 + index * 10 + ti);

export const sacrificeKey = (index: number, seat: number) => -(5000 + index * 10 + seat);
/** Jace, Architect of Thought : la carte cherchée dans la bibliothèque du joueur du rang `seat`. */
export const eachSearchKey = (index: number, seat: number) => -(63000 + index * 10 + seat);
/** Cataclysm : le choix du joueur du rang `seat` pour le groupe `gi` d'un « sacrificeKeep ». */
export const keepSeatKey = (index: number, seat: number, gi: number) => -(30000 + index * 100 + seat * 10 + gi);
/** « Search your library and/or graveyard » : la clé du choix des zones fouillées, et ce choix (absent tant qu'il n'est pas fait). */
export const searchZoneKey = (index: number) => -(50000 + index);
const SEARCH_ZONE_OPTIONS = ["Bibliothèque", "Cimetière", "Les deux"] as const;
export function searchZones(card: CardInstance, index: number): "library" | "graveyard" | "both" | undefined {
  const answer = card.choices?.[searchZoneKey(index)]?.[0];
  if (!answer) return undefined;
  const word = answer.slice(WORD_OPTION.length);
  return word === "Cimetière" ? "graveyard" : word === "Les deux" ? "both" : "library";
}

/** 401.4 : la clé de l'ordre choisi pour des cartes mises ensemble au même endroit d'une bibliothèque (`sub` : un propriétaire, un tas). */
export const orderKey = (index: number, sub = 0) => -(40000 + index * 10 + sub);

/**
 * 401.4 : plusieurs cartes vont en même temps au même endroit d'une bibliothèque « in any order » : leur propriétaire les range.
 * Pose la question (vrai : la résolution attend) ; rien à demander pour une carte seule ou si l'ordre est déjà donné.
 */
function askOrder(card: CardInstance, key: number, ids: CardInstanceId[], label: string, playerId?: PlayerId, shown?: CardInstanceId[]): boolean {
  if (card.choices?.[key]) return false;
  if (ids.length <= 1) {
    card.choices = { ...(card.choices ?? {}), [key]: ids };
    return false;
  }
  card.cardChoice = { index: key, options: ids, min: ids.length, max: ids.length, label, kind: "order", ...(playerId ? { playerId } : {}), ...(shown ? { shown } : {}) };
  return true;
}

/**
 * Les cartes `ids` dans l'ordre choisi par leur propriétaire (401.4) : de la plus haute à la plus basse, donc à déplacer
 * l'une après l'autre au-dessous de la bibliothèque. Les cartes absentes de la réponse gardent leur ordre, après les autres.
 */
export function inChosenOrder(source: CardInstance, key: number, ids: CardInstanceId[]): CardInstanceId[] {
  const chosen = (source.choices?.[key] ?? []).filter((id) => ids.includes(id));
  return [...chosen, ...ids.filter((id) => !chosen.includes(id))];
}

const TOP_ORDER_LABEL = "Range les cartes qui retournent sur ta bibliothèque : de celle du dessus (à gauche) à la plus basse (à droite)";
const BOTTOM_ORDER_LABEL = "Range les cartes qui vont au-dessous de ta bibliothèque : de la plus haute (à gauche) à celle tout en dessous (à droite)";

/** 401.4 : les cartes du dessus regardées qui restent et vont au-dessous « in any order » (pas « in a random order »), une fois les prises connues. */
function bottomRest(g: GameState, card: CardInstance, effect: Effect, index: number, controller: PlayerState): CardInstanceId[] | null {
  const chosen = card.choices?.[index] ?? [];
  if ((effect.type === "digTop" || effect.type === "digPicks") && effect.rest !== "graveyard" && !effect.randomOrder) {
    return controller.zones.library.slice(0, effect.type === "digPicks" ? digPicksCount(g, card, effect) : effect.count).filter((id) => !chosen.includes(id));
  }
  if (effect.type === "lookTopKeepOne") {
    const entered = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : chosen.length;
    return controller.zones.library.slice(0, x).filter((id) => !chosen.includes(id));
  }
  return null;
}

const isGraveyardBottom = (e: Effect | undefined): boolean => e?.type === "fromGraveyard" && e.to === "libraryBottom" && !e.battlefieldIfEvent;

/** Les cartes encore au cimetière visées par une suite d'effets « fromGraveyard » vers le dessous de la bibliothèque, à partir de `start`. */
export function graveyardBottomRun(g: GameState, effects: Effect[], start: number, targets: Target[], legal: boolean[]): CardInstanceId[] {
  const out: CardInstanceId[] = [];
  for (let i = start; i < effects.length && isGraveyardBottom(effects[i]); i++) {
    const ti = (effects[i] as Extract<Effect, { type: "fromGraveyard" }>).target;
    const t = targets[ti];
    if (!legal[ti] || t?.kind !== "card") continue;
    const c = g.cards[t.id];
    if (c?.zone === "graveyard" && !out.includes(c.instanceId)) out.push(c.instanceId);
  }
  return out;
}

function askBottomOrder(g: GameState, card: CardInstance, effect: Effect, index: number, controller: PlayerState): boolean {
  const rest = bottomRest(g, card, effect, index, controller);
  const label = effect.type === "digTop" && effect.rest === "top" ? TOP_ORDER_LABEL : BOTTOM_ORDER_LABEL;
  return !!rest && askOrder(card, orderKey(index), rest, label);
}

/** Les joueurs touchés par un sacrifice collectif, en partant du joueur actif ; `seat` est leur rang dans cet ordre. */
export function sacrificeOrder(g: GameState, who: Who, caster: PlayerState, eventPlayer: PlayerState | undefined, targets: Target[] = [], legal: boolean[] = [], card?: CardInstance): { player: PlayerState; seat: number }[] {
  if (typeof who === "object" && "villain" in who) return card ? villainChoosers(g, card, who).map((player, seat) => ({ player, seat })) : [];
  // Diabolic Edict : « target player sacrifices a creature of their choice » : le joueur ciblé (encore légal à la résolution) choisit.
  if (typeof who === "object") {
    const t = "target" in who && legal[who.target] ? targets[who.target] : undefined;
    const p = t?.kind === "player" ? g.players[t.id] : undefined;
    return p && !p.hasConceded ? [{ player: p, seat: 0 }] : [];
  }
  if (who === "event") return eventPlayer && !eventPlayer.hasConceded ? [{ player: eventPlayer, seat: 0 }] : [];
  if (who === "defending") {
    const d = defendingPlayerOf(g, undefined, caster.id);
    return d && g.players[d] && !g.players[d]!.hasConceded ? [{ player: g.players[d]!, seat: 0 }] : [];
  }
  if (who === "you") return [{ player: caster, seat: 0 }];
  const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
  const ids = [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)];
  return ids.map((id, seat) => ({ player: g.players[id]!, seat })).filter(({ player }) => !player.hasConceded && (who !== "opponents" || player.id !== caster.id));
}

/** Préfixe des options de choix qui sont des types de créature (choix à la résolution d'un effet de texte). */
export const CREATURE_TYPE_OPTION = "type:";

/** Tous les types de créature des cartes de la partie, par ordre alphabétique (ceux qui n'y figurent pas ne changent rien). */
function creatureTypesInGame(g: GameState): string[] {
  const out = new Set<string>();
  for (const data of Object.values(g.cardData)) {
    for (const face of data.faces?.length ? data.faces : [data]) {
      const parsed = parseTypeLine(face.typeLine);
      if (parsed.types.some((t) => t === "Creature" || t === "Kindred" || t === "Tribal")) for (const sub of parsed.subtypes) if (isCreatureSubtype(sub)) out.add(sub);
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

export const digPickKey = (index: number, k: number) => -(1000 + index * 10 + k);
/** Cartes à prendre par un « digTop » : Flow State en prend deux si un éphémère et un rituel sont au cimetière. */
function digTake(g: GameState, player: PlayerState, effect: Extract<Effect, { type: "digTop" }>): number | "any" {
  const alt = effect.takeIf;
  if (alt && alt.types.every((t) => player.zones.graveyard.some((id) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))) return alt.take;
  return effect.take;
}
/** La clé qui marque « les cartes regardées ont été montrées » pour un effet « digPicks ». */
const digSeenKey = (index: number) => -(3000 + index);

/** Le texte de la fenêtre qui montre les cartes regardées quand aucune ne peut être prise. */
function viewLabel(_what: string, rest: "bottom" | "graveyard" | "top"): string {
  return `Aucune carte à prendre parmi celles-ci (le reste va ${restWhere(rest)})`;
}

/** Où va le reste des cartes regardées, pour les fenêtres de choix. */
function restWhere(rest: "bottom" | "graveyard" | "top"): string {
  return rest === "bottom" ? "au-dessous de ta bibliothèque" : rest === "top" ? "sur ta bibliothèque, dans l'ordre de ton choix" : "au cimetière";
}

const TYPE_FR: Record<string, string> = {
  artifact: "artefact",
  creature: "créature",
  enchantment: "enchantement",
  land: "terrain",
  instant: "éphémère",
  sorcery: "rituel",
  planeswalker: "planeswalker",
  permanent: "permanent",
  battle: "bataille",
  legendary: "légendaire",
  basic: "de base",
  nonland: "non-terrain",
  noncreature: "non-créature",
};
const typeFr = (t: string) => t.split(" ").map((w) => TYPE_FR[w] ?? w).join(" ");

function digPickLabel(pick: DigPick, rest: "bottom" | "graveyard"): string {
  if (pick.to === "cast") return `Tu peux choisir un sort à lancer sans payer son coût de mana (le reste ira ${rest === "bottom" ? "au-dessous de ta bibliothèque" : "au cimetière"})`;
  const where = pick.to === "hand" ? "dans ta main" : `sur le champ de bataille${pick.tapped ? " engagée" : ""}${pick.counter ? ` avec un marqueur ${counterLabel(pick.counter)}` : ""}`;
  return `Tu peux choisir une carte (${pick.types.map(typeFr).join(" ou ")}) à mettre ${where} (le reste ira ${rest === "bottom" ? "au-dessous de ta bibliothèque" : "au cimetière"})`;
}

/**
 * Un effet qui demande de choisir des cartes (recherche dans la bibliothèque,
 * carte d'une main révélée) : la résolution attend le choix du contrôleur.
 */
function startCardChoice(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): boolean {
  const controller = g.players[card.controllerId]!;
  for (const [index, effect] of effects.entries()) {
    // Kicker (702.33) : un effet réservé au sort avec ou sans kicker ne demande rien s'il n'aura pas lieu (Grow from the Ashes).
    if (!card.ability && (!kickConditionHolds(card, effect) || (effect.ifNotKicked && card.kicked))) continue;
    // Choix scélérat : un effet d'une option que personne n'a prise ne demande rien (ses choix viennent après ceux du choix scélérat).
    if (effect.villain && card.choices?.[effect.villain.index] && villainChoosers(g, card, { villain: effect.villain.index, option: effect.villain.option }).length === 0) continue;
    // Numa : une fois les cibles choisies, le joueur attribue chaque marqueur au-delà du premier de chaque cible.
    if (effect.type === "distributeCounters" && card.choices?.[index]) {
      const n = card.xValue ?? 0;
      const targets = card.choices[index]!.filter((id) => g.cards[id]?.zone === "battlefield");
      if (targets.length > 1) {
        for (let j = 0; j < n - targets.length; j++) {
          const key = distributeKey(index, j);
          if (card.choices[key]) continue;
          card.cardChoice = { index: key, options: targets, min: 1, max: 1, label: `Choisis la cible du marqueur supplémentaire ${j + 1} sur ${n - targets.length}` };
          return true;
        }
      }
      continue;
    }
    // Forgotten Ancient : chaque marqueur déplacé est attribué à une autre créature, un par un ; aucune créature choisie : on s'arrête.
    if (effect.type === "moveCountersFromSelf") {
      const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const n = Math.min(99, self?.zone === "battlefield" ? (self.counters[effect.kind] ?? 0) : 0);
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => id !== self?.instanceId && isCreature(g, g.cards[id]!));
      for (let j = 0; j < n && options.length > 0; j++) {
        const key = distributeKey(index, j);
        const got = card.choices?.[key];
        if (got && got.length === 0) break;
        if (got) continue;
        card.cardChoice = { index: key, options, min: 0, max: 1, label: `Déplacer un marqueur ${counterLabel(effect.kind)} (${j + 1} sur ${n} au plus) : choisis la créature qui le reçoit, ou aucune pour arrêter` };
        return true;
      }
      continue;
    }
    // Emeria Shepherd : « If that land is a Plains, you may return that nonland permanent card to the battlefield instead » : choix à la résolution.
    if (effect.type === "fromGraveyard" && effect.battlefieldIfEvent && !card.choices?.[index]) {
      const t = targets[effect.target];
      const back = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
      const event = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      const eventType = event ? (event.zone === "battlefield" ? currentTypeLine(g, event) : (g.cardData[event.cardId]?.typeLine ?? "")) : "";
      if (!back || back.zone !== "graveyard" || !new RegExp(`\\b${effect.battlefieldIfEvent}\\b`).test(eventType)) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: [back.instanceId], min: 0, max: 1, label: `Mettre ${cardName(g, back)} sur le champ de bataille ? (sinon elle va dans ta main)`, confirm: true };
      return true;
    }
    // 609.7a : « a [red] source of your choice » : la source est choisie à la résolution, parmi les objets qui peuvent l'être (`damageSourceCandidates`) et qui ont les propriétés demandées.
    const chosenBy = effect.type === "preventDamage" ? effect.by?.chosen : effect.type === "redirectDamage" ? effect.spec.by?.chosen : undefined;
    if (chosenBy && !card.choices?.[index]) {
      const spec = chosenBy;
      const options = damageSourceCandidates(g).filter((id) => chosenSourceMatches(g, g.cards[id]!, spec));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const COLOR_FR: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
      const TYPE_FR: Record<string, string> = { Artifact: "d'artefact", Land: "de terrain", Creature: "créature" };
      const props = [...(spec.colors ?? []).map((c) => COLOR_FR[c] ?? c), ...(spec.types ?? []).map((t) => TYPE_FR[t] ?? t)].join(" ou ");
      card.cardChoice = { index, options, min: 1, max: 1, damageSource: true, label: `Choisis une source${props ? ` ${props}` : ""} : ses blessures seront ${effect.type === "redirectDamage" ? "redirigées" : "prévenues"} (${(effect.type === "redirectDamage" ? effect.spec.once : (effect as { once?: boolean }).once) ? "la prochaine fois" : "ce tour"})` };
      return true;
    }
    // Chrome Mox : la carte de la main à exiler (empreinte), choisie à la résolution.
    if (effect.type === "imprint" && !card.choices?.[index]) {
      const options = controller.zones.hand.filter((id) => !effect.notTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis une carte de ta main (sans ${effect.notTypes.join(", ni ")}) à exiler avec l'empreinte` };
      return true;
    }
    // Ad Nauseam : chaque passe (révéler, mettre en main, perdre des PV) se joue ici, suivie d'une question « répéter ? ».
    if (effect.type === "revealTopLoseLifeRepeat") {
      const answer = card.choices?.[index];
      if (answer && !card.loopState) continue; // terminé
      if (answer?.length === 0) {
        delete card.loopState;
        card.choices![index] = [];
        log(g, controller.id, `${controller.name} arrête.`);
        continue;
      }
      if (answer) delete card.choices![index];
      const top = controller.zones.library[0];
      if (!top) {
        log(g, null, `${controller.name} n'a plus de carte dans sa bibliothèque.`);
        delete card.loopState;
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const revealed = g.cards[top]!;
      addRevealed(revealed, g.turnOrder);
      const mv = g.cardData[revealed.cardId]?.manaValue ?? 0;
      const name = cardName(g, revealed);
      moveCardTo(g, top, "hand", "top");
      log(g, null, `${controller.name} révèle ${name} et la met dans sa main.`);
      changeLife(g, controller.id, -mv);
      card.loopState = { index, done: (card.loopState?.done ?? 0) + 1, player: 0 };
      card.cardChoice = { index, options: [card.instanceId], min: 0, max: 1, label: `Répéter le processus (révéler la carte suivante) ?`, confirm: true };
      return true;
    }
    // Torment of Hailfire : à chaque tour, chaque adversaire choisit : perdre les PV, sacrifier un permanent non-terrain ou défausser une carte.
    if (effect.type === "lifeUnlessSacrificeOrDiscard") {
      const answer = card.choices?.[index];
      if (answer && !card.loopState) continue; // terminé
      const total = effect.repeatX ? Math.max(0, card.xValue ?? 0) : 1;
      const opps = opponentsOf(g, controller.id);
      const st = card.loopState ?? { index, done: 0, player: 0 };
      if (answer) {
        // La réponse de l'adversaire de ce tour : un permanent (sacrifié), une carte de sa main (défaussée) ou le sort (il perd les PV).
        const opp = opps[st.player]!;
        const picked = g.cards[answer[0]!];
        delete card.choices![index];
        if (picked && picked.zone === "battlefield" && picked.controllerId === opp.id) {
          const n = cardName(g, picked);
          sacrificePermanent(g, picked);
          log(g, null, `${opp.name} sacrifie ${n}.`);
        } else if (picked && picked.zone === "hand" && picked.ownerId === opp.id) {
          const n = cardName(g, picked);
          discardCard(g, picked.instanceId);
          log(g, null, `${opp.name} défausse ${n}.`);
        } else changeLife(g, opp.id, -effect.life);
        st.player++;
      }
      while (st.done < total) {
        while (st.player < opps.length) {
          const opp = opps[st.player]!;
          const options = [...opp.zones.battlefield.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!))), ...opp.zones.hand];
          if (options.length === 0) {
            // Rien à sacrifier ni à défausser : il perd les PV.
            changeLife(g, opp.id, -effect.life);
            st.player++;
            continue;
          }
          card.loopState = st;
          card.cardChoice = {
            index,
            options: [card.instanceId, ...options],
            min: 1,
            max: 1,
            label: `${cardName(g, card)} : perdre ${effect.life} PV (choisis le sort), sacrifier un permanent non-terrain, ou défausser une carte (choisis-la)`,
            playerId: opp.id,
          };
          return true;
        }
        st.player = 0;
        st.done++;
      }
      delete card.loopState;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Conniver (701.50) : le contrôleur de la créature pioche, puis choisit la carte à défausser.
    if (effect.type === "connive") {
      if (card.choices?.[index]) continue;
      const who = actingPermanent(g, card, effect.on, targets, legal);
      if (!who) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const p = g.players[who.controllerId]!;
      if (!card.choices?.[conniveKey(index)]) {
        drawCards(g, p, 1);
        card.choices = { ...(card.choices ?? {}), [conniveKey(index)]: [] };
      }
      const options = [...p.zones.hand];
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `${cardName(g, who)} connive : choisis la carte à défausser (si ce n'est pas un terrain, elle reçoit un marqueur +1/+1)`, playerId: p.id };
      return true;
    }
    // Affrontement : choix de l'adversaire, révélation, puis chacun (ordre APNAP) choisit dessus ou dessous ; les cartes bougent ensuite.
    // Deux tas (Fact or Fiction) : révéler, séparer, choisir ; le tas retenu va dans la main, l'autre au cimetière ou dessous.
    if (effect.type === "twoPiles") {
      const cardNames = (_: GameState, ids: string[]) => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
      if (card.choices?.[index]) continue;
      const finish = () => {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
      };
      const want = typeof effect.count === "number" ? effect.count : effect.count === "X" ? (card.xValue ?? 0) : 0;
      const top = controller.zones.library.slice(0, Math.max(0, want));
      const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
      if (top.length === 0 || opps.length === 0) {
        finish();
        continue;
      }
      for (const id of top) addRevealed(g.cards[id]!, g.turnOrder);
      const oppKey = pileOpponentKey(index);
      if (!card.choices?.[oppKey]) {
        if (opps.length > 1) {
          card.cardChoice = { index: oppKey, options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`), min: 1, max: 1, label: "Choisis l'adversaire qui intervient dans le partage en deux tas", shown: top };
          return true;
        }
        card.choices = { ...(card.choices ?? {}), [oppKey]: [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] };
        log(g, null, `${controller.name} révèle ${cardNames(g, top)}.`);
      }
      const opp = g.players[card.choices![oppKey]![0]!.slice(PROLIFERATE_PLAYER.length)]!;
      const separator = effect.separator === "opponent" ? opp : controller;
      const chooser = effect.separator === "opponent" ? controller : opp;
      if (!card.choices?.[pileSplitKey(index)]) {
        card.cardChoice = { index: pileSplitKey(index), options: top, min: 0, max: top.length, label: "Sépare les cartes révélées en deux tas : choisis celles du premier tas (les autres forment le second)", playerId: separator.id, kind: "pilesSplit" };
        return true;
      }
      const first = top.filter((id) => card.choices![pileSplitKey(index)]!.includes(id));
      const second = top.filter((id) => !first.includes(id));
      const label = (n: number, pile: string[]) => `${WORD_OPTION}Tas ${n} : ${pile.length > 0 ? cardNames(g, pile) : "(vide)"}`;
      if (!card.choices?.[pilePickKey(index)]) {
        card.cardChoice = {
          index: pilePickKey(index),
          options: [label(1, first), label(2, second)],
          min: 1,
          max: 1,
          label: effect.separator === "opponent" ? "Choisis le tas à mettre dans ta main" : `Choisis le tas que ${controller.name} met dans sa main`,
          playerId: chooser.id,
          shown: top,
          kind: "pilesPick",
          piles: [first, second],
        };
        return true;
      }
      const kept = card.choices[pilePickKey(index)]![0]!.startsWith(`${WORD_OPTION}Tas 1`) ? first : second;
      const other = kept === first ? second : first;
      // 401.4 : « on the bottom of your library in any order » : le contrôleur range l'autre tas avant que les cartes bougent.
      if (effect.rest !== "graveyard" && askOrder(card, orderKey(index), other, BOTTOM_ORDER_LABEL, controller.id)) return true;
      for (const id of kept) moveCardTo(g, id, "hand", "top");
      for (const id of effect.rest === "graveyard" ? other : inChosenOrder(card, orderKey(index), other)) moveCardTo(g, id, effect.rest === "graveyard" ? "graveyard" : "library", effect.rest === "graveyard" ? "top" : "bottom");
      log(g, null, `${controller.name} met ${kept.length > 0 ? cardNames(g, kept) : "aucune carte"} dans sa main${other.length > 0 ? ` et ${cardNames(g, other)} ${effect.rest === "graveyard" ? "au cimetière" : "au-dessous de sa bibliothèque"}` : ""}.`);
      finish();
      continue;
    }
    // Vote (701.38) : chacun vote à son tour, en partant du contrôleur ; les votes sont publics.
    // S'aventurer (701.49) : choisir le donjon (s'il y en a plusieurs) ou la salle suivante (s'il y a un embranchement).
    if (effect.type === "venture") {
      if (card.choices?.[index]) continue;
      const options = ventureOptions(g, controller, effect.undercity);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options.map((o) => `${WORD_OPTION}${o}`) };
        continue;
      }
      card.cardChoice = { index, options: options.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: controller.dungeon && !atBottomRoom(controller) ? `Choisis la salle suivante de ${controller.dungeon.name}` : "Choisis le donjon où entrer", kind: "venture" };
      return true;
    }
    // L'Anneau (701.54a) : le joueur choisit une créature qu'il contrôle comme porteur (il peut garder le même).
    if (effect.type === "ringTempts") {
      if (card.choices?.[index]) continue;
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "L'Anneau te tente : choisis ton porteur de l'Anneau" };
      return true;
    }
    // « Target player discards a card » : chaque joueur concerné choisit dans sa main, dans l'ordre APNAP (101.4).
    if (effect.type === "discardPlayers") {
      if (card.choices?.[index] || effect.random) continue;
      const w = effect.who;
      const players =
        w === "you" ? [controller]
        : w === "opponents" ? opponentsOf(g, controller.id)
        : w === "all" ? g.turnOrder.map((id) => g.players[id]!)
        : w === "event" ? (card.ability?.eventPlayerId ? [g.players[card.ability.eventPlayerId]!] : [])
        : typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? [g.players[targets[w.target]!.id]!]
        : [];
      const asked = players.filter((p) => p && !p.hasConceded).sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
      let waiting = false;
      for (const [seat, p] of asked.entries()) {
        const key = discardPlayerKey(index, seat);
        if (card.choices?.[key]) continue;
        // Pas plus de cartes en main que demandé : toute la main, sans choix.
        if (p.zones.hand.length <= effect.count) {
          card.choices = { ...(card.choices ?? {}), [key]: [...p.zones.hand] };
          continue;
        }
        card.cardChoice = { index: key, options: [...p.zones.hand], min: effect.count, max: effect.count, label: `${p.name}, choisis ${plural(effect.count, "carte")} de ta main à défausser`, playerId: p.id };
        waiting = true;
        break;
      }
      if (waiting) return true;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Demonic Consultation : nommer une carte (608.2 ; les noms des cartes de la partie : un nom absent de la bibliothèque fait tout exiler, comme n'importe quel autre).
    if (effect.type === "namedRevealUntil") {
      if (card.choices?.[index]) continue;
      const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:")).flatMap((d) => (d.faces?.length ? d.faces.map((f) => f.name) : [d.name])))].sort();
      card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte" };
      return true;
    }
    // Day of the Moon : nommer une carte de créature (les noms des cartes de créature de la partie ; un autre nom ne changerait rien).
    if (effect.type === "goadChosenName") {
      if (card.choices?.[index]) continue;
      const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:") && /\bCreature\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine)).map((d) => d.faces?.[0]?.name ?? d.name))].sort();
      if (names.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte de créature" };
      return true;
    }
    // Feather : les X autres créatures que le sort de l'événement pourrait cibler (X payé avec le déclencheur).
    if (effect.type === "copyEventSpellPerCreature") {
      if (card.choices?.[index]) continue;
      const options = copyPerCreatureOptions(g, card);
      const n = Math.min(card.xValue ?? 0, options.length);
      if (n === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: n, max: n, label: `Choisis ${plural(n, "créature", "créatures")} : une copie du sort pour chacune`, playerId: controller.id };
      return true;
    }
    // Myr Battlesphere : les permanents à engager (X), choisis au début de la résolution ; aucun : rien n'est payé.
    if (effect.type === "tapUntappedX") {
      if (card.choices?.[index]) continue;
      // Augusta, Dean of Order : « untap each creature you control, then tap any number of creatures you control » : le choix porte sur
      // l'état après le dégagement qui le précède dans la même résolution.
      const untapFirst = effects.slice(0, index).find((e): e is Extract<Effect, { type: "untapAll" }> => e.type === "untapAll");
      const { state: _state, ...loose } = effect.filter;
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id) || (!!untapFirst && matchesPermanent(g, g.cards[id]!, loose, controller.id) && matchesPermanent(g, g.cards[id]!, untapFirst.filter, controller.id)));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: `Engager des permanents (${permanentLabel(effect.filter)}) : X = leur nombre ; aucun pour ne pas le faire`, playerId: controller.id };
      return true;
    }
    // Sevinne's Reclamation : « you may copy this spell » (seulement s'il a été lancé depuis un cimetière).
    if (effect.type === "copyThisSpell") {
      if (card.choices?.[confirmKey(index)] || !effect.optional || card.ability || (effect.ifCastFromGraveyard && !card.castFromGraveyard)) continue;
      card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Copier ${cardName(g, card)}${effect.newTargets ? " (tu pourras choisir une nouvelle cible pour la copie)" : ""} ?`, confirm: true, playerId: controller.id };
      return true;
    }
    // Stalking Leonin : « secretly choose an opponent » (le choix n'est montré qu'à son contrôleur).
    if (effect.type === "chooseSecretOpponent") {
      const key = voteKey(index, 0);
      if (card.choices?.[key]) continue;
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      card.secretVotes = true;
      if (foes.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [key]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        continue;
      }
      card.cardChoice = { index: key, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis un adversaire en secret" };
      return true;
    }
    // The Toymaker's Trap : le nombre secret (caché aux autres joueurs, `viewFor`), l'adversaire qui devine, puis sa réponse.
    if (effect.type === "secretNumberGuess") {
      const trap = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const left = Array.from({ length: effect.max }, (_, i) => i + 1).filter((n) => !(trap?.chosenNumbers ?? []).includes(n));
      const secret = secretNumberKey(index, 0);
      if (!card.choices?.[secret]) {
        if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [secret]: left.map((n) => `${WORD_OPTION}${n}`) };
        else {
          card.cardChoice = { index: secret, options: left.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis en secret un nombre" };
          return true;
        }
      }
      if (card.choices![secret]!.length === 0) continue;
      const foeKey = secretNumberKey(index, 1);
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      if (!card.choices?.[foeKey]) {
        if (foes.length <= 1) card.choices = { ...(card.choices ?? {}), [foeKey]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        else {
          card.cardChoice = { index: foeKey, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui devine le nombre" };
          return true;
        }
      }
      const foe = card.choices![foeKey]![0]?.slice(PROLIFERATE_PLAYER.length);
      const guessKey = secretNumberKey(index, 2);
      if (foe && !card.choices?.[guessKey]) {
        card.cardChoice = { index: guessKey, options: Array.from({ length: effect.max }, (_, i) => `${WORD_OPTION}${i + 1}`), min: 1, max: 1, label: `Devine le nombre choisi en secret par ${controller.name}`, playerId: foe };
        return true;
      }
      continue;
    }
    // Vislor Turlough : l'adversaire qui en prend le contrôle (sans question s'il n'y en a qu'un).
    if (effect.type === "donateSelfGoaded") {
      if (card.choices?.[index]) continue;
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      if (foes.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        continue;
      }
      card.cardChoice = { index, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui en prend le contrôle" };
      return true;
    }
    // Midnight Crusader Shuttle : le contrôleur choisit une créature de chaque joueur concerné.
    if (effect.type === "takeControlChosen") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
        if (options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: 1, max: 1, label: `Choisis une créature de ${p.name} dont tu prends le contrôle jusqu'à la fin du tour` };
        return true;
      }
      continue;
    }
    // This Is How It Ends : chaque joueur concerné choisit une créature qu'il possède à mélanger dans sa bibliothèque.
    if (effect.type === "shuffleOwnCreature") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        // « another creature » : pas la créature ciblée par le sort (déjà mélangée à la résolution).
        const targeted = new Set(targets.flatMap((t, i) => (legal[i] && t.kind === "card" ? [t.id] : [])));
        const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => g.cards[id]!.ownerId === p.id && !targeted.has(id) && isCreature(g, g.cards[id]!));
        if (options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: 1, max: 1, label: `${p.name}, choisis une créature que tu possèdes à mélanger dans ta bibliothèque`, playerId: p.id };
        return true;
      }
      continue;
    }
    // Choix scélérat (701.55) : chaque joueur concerné choisit une option, dans l'ordre APNAP (701.55d), autant de fois qu'il y fait face (701.55c).
    if (effect.type === "villainousChoice") {
      if (card.choices?.[index]) continue;
      if (!card.choices?.[villainFacingKey(index)]) {
        const facing = villainFacingPlayers(g, card, effect.facing, controller, targets, legal, index);
        if (facing === "wait") return true;
        card.choices = { ...(card.choices ?? {}), [villainFacingKey(index)]: facing.flatMap((p) => Array.from({ length: 1 + (effect.notVillainous ? 0 : villainExtraTimes(g, p.id)) }, () => p.id)) };
      }
      const facing = card.choices![villainFacingKey(index)]!;
      let waiting = false;
      for (const [seat, id] of facing.entries()) {
        const key = villainKey(index, seat);
        if (card.choices?.[key]) continue;
        const p = g.players[id];
        if (!p || p.hasConceded) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options: VILLAIN_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: effect.notVillainous ? `${p.name}, choix de ${cardName(g, card)} : la première option du texte de la carte, ou la seconde (« If the player doesn't »)` : `${p.name}, choix scélérat de ${cardName(g, card)} : la première ou la seconde option du texte de la carte`, playerId: p.id };
        waiting = true;
        break;
      }
      if (waiting) return true;
      for (const [seat, id] of facing.entries()) {
        const said = card.choices?.[villainKey(index, seat)]?.[0];
        if (said) log(g, null, `${g.players[id]!.name} choisit ${said.slice(WORD_OPTION.length).toLowerCase()} du ${effect.notVillainous ? "choix" : "choix scélérat"} de ${cardName(g, card)}.`);
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    if (effect.type === "vote") {
      if (card.choices?.[index]) continue;
      const voters = voteParticipants(g, controller.id, effect);
      for (const [seat, p] of voters.entries()) {
        const key = voteKey(index, seat);
        if (card.choices?.[key]) continue;
        // Les votes déjà exprimés sont publics (701.38) : l'interface en montre le décompte ; un vote secret ne montre rien avant la révélation.
        const votes = effect.secret
          ? []
          : voters.flatMap((v, s) => {
              const said = card.choices?.[voteKey(index, s)]?.[0]?.slice(WORD_OPTION.length);
              return said ? [{ name: v.name, option: said }] : [];
            });
        const extra = seat > 0 && voters[seat - 1]?.id === p.id;
        const options = voteOptionsFor(g, effect, p);
        if (effect.secret) card.secretVotes = true;
        const what = effect.voters === "opponents" ? "choix secret" : effect.secret ? (extra ? "vote secret supplémentaire" : "vote secret") : extra ? "vote supplémentaire" : "vote";
        card.cardChoice = { index: key, options: [...options, ...(extra ? [NO_EXTRA_VOTE] : [])].map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: `${p.name}, ${what} : ${options.join(" ou ")}`, playerId: p.id, kind: "vote", votes };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    if (effect.type === "clash") {
      if (card.choices?.[index]) continue;
      // Les effets qui précèdent et touchent la bibliothèque (Research the Deep : « Draw a card. Clash… ») ont lieu avant la révélation.
      if (card.appliedBefore === undefined && effects.slice(0, index).some((e) => e.type === "draw" || e.type === "mill")) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const finish = (result: string[]) => {
        card.choices = { ...(card.choices ?? {}), [index]: [], [clashResultKey(index)]: result };
      };
      const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
      const oppKey = clashOpponentKey(index);
      if (!card.choices?.[oppKey]) {
        if (opps.length === 0) {
          finish([]);
          continue;
        }
        if (opps.length > 1 || effect.optional) {
          card.cardChoice = {
            index: oppKey,
            options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
            min: effect.optional ? 0 : 1,
            max: 1,
            label: effect.optional ? "Tu peux affronter un adversaire : choisis-le (ou aucun)" : "Choisis l'adversaire à affronter",
          };
          return true;
        }
        card.choices = { ...(card.choices ?? {}), [oppKey]: [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] };
      }
      const opp = g.players[card.choices![oppKey]![0]?.slice(PROLIFERATE_PLAYER.length) ?? ""];
      if (!opp) {
        finish([]); // « you may clash » : refusé
        continue;
      }
      const clashers = [controller, opp].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
      if (!card.choices?.[clashResultKey(index)]) {
        const mv = (p: PlayerState) => {
          const top = p.zones.library[0];
          return top ? (g.cardData[g.cards[top]!.cardId]?.manaValue ?? 0) : -1;
        };
        for (const p of clashers) {
          const top = p.zones.library[0];
          if (top) addRevealed(g.cards[top]!, g.turnOrder);
          log(g, null, top ? `${p.name} révèle ${cardName(g, g.cards[top]!)} (valeur de mana ${mv(p)}).` : `${p.name} n'a pas de carte à révéler.`);
        }
        const won = mv(controller) > mv(opp);
        log(g, null, `${controller.name} ${won ? "gagne" : "ne gagne pas"} l'affrontement contre ${opp.name}.`);
        card.choices = { ...(card.choices ?? {}), [clashResultKey(index)]: [won ? "win" : "lose", opp.id, mv(opp) > mv(controller) ? "win" : "lose"] };
      }
      for (const [seat, p] of clashers.entries()) {
        const key = clashBottomKey(index, seat);
        if (card.choices?.[key]) continue;
        const top = p.zones.library[0];
        if (!top) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options: [top], min: 0, max: 1, label: `Mettre ${cardName(g, g.cards[top]!)} au-dessous de ta bibliothèque ? (sinon elle reste dessus)`, playerId: p.id, confirm: true };
        return true;
      }
      // Toutes les réponses sont données : les cartes choisies vont dessous en même temps.
      for (const [seat, p] of clashers.entries()) {
        const top = p.zones.library[0];
        if (top && card.choices![clashBottomKey(index, seat)]!.includes(top)) {
          moveCardTo(g, top, "library", "bottom");
          log(g, null, `${p.name} met la carte révélée au-dessous de sa bibliothèque.`);
        }
      }
      card.choices = { ...card.choices, [index]: [] };
      continue;
    }
    // Bow of Nylea : « Put up to four target cards from your graveyard on the bottom of your library in any order » : une fois les cibles connues, leur propriétaire les range (401.4).
    if (isGraveyardBottom(effects[index]) && !isGraveyardBottom(effects[index - 1])) {
      const ids = graveyardBottomRun(g, effects, index, targets, legal);
      const owner = ids[0] ? g.cards[ids[0]]!.ownerId : controller.id;
      if (askOrder(card, orderKey(index), ids, BOTTOM_ORDER_LABEL, owner)) return true;
    }
    // The Wedding of River Song : la carte de la main à exiler avec des marqueurs de temps (après la pioche qui précède) ; « target opponent does the same » : l'adversaire ciblé choisit.
    if (effect.type === "exileFromHandTime") {
      if (card.choices?.[index]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const t = effect.who === "you" ? undefined : targets[effect.who.target];
      const chooser = effect.who === "you" ? controller : t?.kind === "player" && legal[effect.who.target] ? g.players[t.id] : undefined;
      const options = (chooser?.zones.hand ?? []).filter((id) => !effect.nonland || !/\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
      if (!chooser || options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux exiler une carte${effect.nonland ? " non-terrain" : ""} de ta main avec autant de marqueurs de temps que sa valeur de mana`, playerId: chooser.id };
      return true;
    }
    // The Day of the Doctor IV : d'abord les créatures gardées (jusqu'à `max` du sous-type), puis oui / non pour l'exil des autres.
    if (effect.type === "chooseKeepExileOthers") {
      if (!card.choices?.[index]) {
        const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => hasCreatureType(g, g.cards[id]!, effect.subtype));
        card.cardChoice = { index, options, min: 0, max: Math.min(effect.max, options.length), label: `Choisis jusqu'à ${effect.max} ${effect.subtype} (ils ne seront pas exilés)`, playerId: controller.id };
        if (options.length === 0) card.choices = { ...(card.choices ?? {}), [index]: [] };
        else return true;
      }
      if (!card.choices?.[confirmKey(index)]) {
        card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Exiler toutes les autres créatures ? (${cardName(g, card)} t'inflige alors ${effect.damage} blessures)`, confirm: true, playerId: controller.id };
        return true;
      }
      continue;
    }
    // Clockspinning : le marqueur choisi sur la cible, et retirer ou ajouter (une seule question : « Retirer / Ajouter un marqueur X »).
    if (effect.type === "counterTweak") {
      if (card.choices?.[index]) continue;
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      const kinds = t ? Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0) : [];
      if (!t || kinds.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: counterTweakOptions(kinds), min: 1, max: 1, label: `Choisis un marqueur sur ${cardName(g, t)} : le retirer, ou en mettre un autre`, playerId: controller.id };
      return true;
    }
    // Idris : le permanent à exiler, parmi ceux du contrôleur (obligatoire s'il y en a un).
    if (effect.type === "exileChosenOwn") {
      if (card.choices?.[index]) continue;
      const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const options = controller.zones.battlefield.filter((id) => (!effect.another || id !== src?.instanceId) && matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le permanent à exiler", playerId: controller.id };
      return true;
    }
    // Âme liée (702.95a) : la créature à apparier (facultatif), parmi les créatures non appariées du contrôleur.
    if (effect.type === "soulbondPair") {
      if (card.choices?.[index]) continue;
      const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const free = (c: CardInstance | undefined): c is CardInstance => !!c && c.zone === "battlefield" && c.controllerId === controller.id && isCreature(g, c) && !pairedPartner(g, c);
      const options = !free(src) ? [] : effect.event ? [card.ability?.eventCardId ?? ""].filter((id) => id !== src.instanceId && free(g.cards[id])) : controller.zones.battlefield.filter((id) => id !== src.instanceId && free(g.cards[id]));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux apparier ${cardName(g, src!)} avec une autre créature (âme liée)`, playerId: controller.id };
      return true;
    }
    // Amy Pond : la carte suspendue qui perd les marqueurs de temps.
    if (effect.type === "removeTimeSuspended") {
      if (card.choices?.[index]) continue;
      const options = controller.zones.exile.filter((id) => isSuspended(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis une carte suspendue qui perd des marqueurs de temps", playerId: controller.id };
      return true;
    }
    // Voyage dans le temps (701.56a) : les effets qui précèdent ont lieu d'abord (les cartes exilées avec des marqueurs de temps comptent déjà),
    // puis le joueur choisit les objets qui reçoivent un marqueur, puis ceux qui en perdent un (chaque objet au plus une fois).
    if (effect.type === "timeTravel") {
      if (card.choices?.[index] && card.choices?.[timeTravelRemoveKey(index)]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const options = timeTravelObjects(g, controller.id);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [], [timeTravelRemoveKey(index)]: [] };
        continue;
      }
      if (!card.choices?.[index]) {
        card.cardChoice = { index, options, min: 0, max: options.length, label: "Voyage dans le temps : choisis les permanents et les cartes suspendues qui reçoivent un marqueur de temps (les autres pourront en perdre un)", playerId: controller.id };
        return true;
      }
      const rest = options.filter((id) => !card.choices![index]!.includes(id));
      if (rest.length === 0) {
        card.choices = { ...card.choices, [timeTravelRemoveKey(index)]: [] };
        continue;
      }
      card.cardChoice = { index: timeTravelRemoveKey(index), options: rest, min: 0, max: rest.length, label: "Voyage dans le temps : choisis ceux qui perdent un marqueur de temps", playerId: controller.id };
      return true;
    }
    // 401.4 : une fois les prises faites, les cartes laissées « on the bottom of your library in any order » sont rangées par leur propriétaire.
    if (card.choices?.[index]) {
      if (askBottomOrder(g, card, effect, index, controller)) return true;
      continue;
    }
    // Malevolent Hermit : « counter target spell unless its controller pays {3} » : son contrôleur répond (et paie) avant la résolution.
    if (effect.type === "counter" && (effect.unlessPay || effect.unlessPayPer)) {
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      if (t && t.zone === "stack" && !t.ability && !cantBeCountered(g, t)) {
        // Montant variable (Oppressive Will, Spell Rupture) : lu maintenant, à la résolution ; un montant nul se paie sans rien dépenser.
        let cost = effect.unlessPay ?? "";
        if (effect.unlessPayPer) {
          const n = Math.max(0, makeEffectContext(g, card, effects, targets, legal).amountOf(effect.unlessPayPer.amount)) * effect.unlessPayPer.each;
          const base = /^\{(\d+)\}$/.exec(cost);
          cost = base ? `{${parseInt(base[1]!, 10) + n}}` : n > 0 ? `${cost}{${n}}` : cost;
        }
        if (!cost || cost === "{0}") {
          card.choices = { ...(card.choices ?? {}), [index]: [card.instanceId] };
          continue;
        }
        card.cardChoice = {
          index,
          options: [card.instanceId],
          min: 0,
          max: 1,
          label: `Payer ${cost} pour que ${cardName(g, t)} ne soit pas contré(e) ?`,
          playerId: t.controllerId,
          confirm: true,
          payMana: cost,
        };
        log(g, null, `${g.players[t.controllerId]!.name} peut payer ${cost} pour éviter que ${cardName(g, t)} soit contré(e).`);
        return true;
      }
    }
    // The Eternal Wanderer −4 : une créature par joueur, choisie par le contrôleur de la capacité.
    if (effect.type === "keepOnePerPlayer") {
      const types = effect.types ?? ["creature"];
      // Un même permanent peut être choisi pour plusieurs types (Tragic Arrogance : une créature-artefact peut être l'artefact et la créature).
      for (const [ti, type] of types.entries()) {
        const key = keepKey(index, ti);
        if (card.choices?.[key]) {
          continue;
        }
        const options = g.turnOrder
          .map((id) => g.players[id]!)
          .filter((p) => !p.hasConceded)
          .flatMap((p) => p.zones.battlefield)
          .filter((id) => (type === "creature" ? isCreature(g, g.cards[id]!) : new RegExp(`\\b${type}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))));
        const owners = new Set(options.map((id) => g.cards[id]!.controllerId));
        if (options.length === owners.size) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        const noun = { artifact: "artefact", creature: "créature", enchantment: "enchantement", planeswalker: "planeswalker" }[type] ?? type;
        card.cardChoice = { index: key, options, min: owners.size, max: owners.size, label: `Choisis un(e) ${noun} par joueur${effect.allNonland ? " (les autres permanents non-terrain seront sacrifiés)" : " (les autres seront sacrifiées)"}`, perPlayer: true };
        log(g, null, `${controller.name} choisit un(e) ${noun} par joueur pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // New Blood : le type de créature à remplacer se choisit à la résolution (612.2) ; les types sont proposés sous « type:<Nom> ».
    if (effect.type === "replaceCreatureType") {
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      if (!t || t.zone !== "battlefield") {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const options = creatureTypesInGame(g).map((name) => `${CREATURE_TYPE_OPTION}${name}`);
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis le type de créature à remplacer par ${effect.to} sur ${cardName(g, t)}`, playerId: controller.id };
      log(g, null, `${controller.name} choisit le type de créature à remplacer pour ${cardName(g, card)}.`);
      return true;
    }
    // Spellskite (115.7c) : si plusieurs cibles peuvent devenir la source, son contrôleur choisit laquelle change (parmi les cartes ciblées).
    if (effect.type === "changeTargets" && effect.toSelf) {
      const spell = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      const self = card.ability ? g.cards[card.ability.sourceId] : card;
      const slots = spell && spell.zone === "stack" && self ? retargetSlotsToSelf(g, spell, self) : [];
      const options = [...new Set(slots.flatMap((k) => (spell!.targets![k]!.kind === "card" ? [spell!.targets![k]!.id] : [])))];
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la cible de ${cardName(g, spell!)} qui devient ${cardName(g, self!)}`, playerId: controller.id };
      log(g, null, `${controller.name} choisit la cible à changer pour ${cardName(g, card)}.`);
      return true;
    }
    // Ripples of Potential : parmi les permanents à soi qui prolifèrent (choisis juste avant), ceux qui seront mis hors phase.
    if (effect.type === "phaseOutProliferated") {
      const options = (card.choices?.[index - 1] ?? []).filter((id) => {
        const c = g.cards[id];
        return !!c && c.zone === "battlefield" && c.controllerId === controller.id && Object.values(c.counters).some((n) => n > 0);
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les permanents qui ont reçu un marqueur et qui sortent de phase (autant que tu veux)", playerId: controller.id };
      return true;
    }
    // Prolifération : les permanents et les joueurs qui ont au moins un marqueur (les joueurs sont proposés sous « joueur:<id> »).
    if (effect.type === "proliferate") {
      // Les marqueurs que les effets précédents du même sort ou de la même capacité posent avant la prolifération comptent déjà (Courage in Crisis).
      const gaining = new Set<string>();
      for (const earlier of effects.slice(0, index)) {
        if (earlier.type === "counterTarget" && earlier.count > 0 && legal[earlier.target] && targets[earlier.target]?.kind === "card") gaining.add((targets[earlier.target] as { id: string }).id);
        if (earlier.type === "counterAll" && earlier.count > 0) {
          for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) if (matchesPermanent(g, g.cards[id]!, earlier.filter, controller.id)) gaining.add(id);
        }
        if (earlier.type === "counterSelf" && earlier.count > 0 && card.ability?.sourceId) gaining.add(card.ability.sourceId);
      }
      const hasCounter = (id: string) => g.cards[id]?.zone === "battlefield" && (gaining.has(id) || Object.values(g.cards[id]!.counters).some((n) => n > 0));
      const options = [
        ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter(hasCounter),
        ...g.turnOrder
          .map((id) => g.players[id]!)
          .filter((p) => !p.hasConceded && (p.poison > 0 || Object.values(p.counters).some((n) => n > 0)))
          .map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
      ];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      // Expansion Algorithm : « Proliferate X times » : un choix par prolifération (les marqueurs ajoutés par les premières ne créent pas de nouvelle option).
      if (effect.times !== undefined) {
        const n = Math.max(0, Math.min(99, resolveAmount(effect.times, card.xValue ?? 0, 0)));
        const j = Array.from({ length: n }, (_, k) => k).find((k) => !card.choices?.[distributeKey(index, k)]);
        if (j === undefined) continue;
        card.cardChoice = { index: distributeKey(index, j), options, min: 0, max: options.length, label: `Prolifération ${j + 1} sur ${n} : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent`, proliferate: true };
        return true;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Prolifération : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent", proliferate: true };
      log(g, null, `${controller.name} choisit quoi prolifèrer.`);
      return true;
    }
    // Sacrifice obligatoire (« sacrifice another artifact ») : le contrôleur choisit dans la fenêtre commune.
    if (effect.type === "sacrifice" && !card.ability?.choice) {
      const sourceId = card.ability?.sourceId;
      const options = controller.zones.battlefield.filter(
        (id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id) && !(effect.another && id === sourceId),
      );
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis un(e) ${permanentLabel(effect.filter)} à sacrifier` };
      log(g, null, `${controller.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
      return true;
    }
    // Spirit-Sister's Call : un permanent qui partage un type de carte avec la carte visée (facultatif).
    if (effect.type === "sacrificeSharedReturn") {
      const chosen = g.cards[card.targets?.[effect.target]?.id ?? ""];
      const types = chosen?.zone === "graveyard" ? parseTypeLine(g.cardData[chosen.cardId]?.typeLine.split(" // ")[0] ?? "").types : [];
      const options = types.length > 0 ? controller.zones.battlefield.filter((id) => characteristics(g, g.cards[id]!).types.some((t) => types.includes(t))) : [];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux sacrifier un permanent qui partage un type de carte avec ${cardName(g, chosen!)} (il reviendra sur le champ de bataille)` };
      return true;
    }
    // Teyo, Geometric Tactician : gauche ou droite.
    // Zimone's Hypothesis : impair ou pair.
    if (effect.type === "chooseParity") {
      card.cardChoice = { index, options: [`${WORD_OPTION}Impair`, `${WORD_OPTION}Pair`], min: 1, max: 1, label: "Choisis impair ou pair (zéro est pair) : les créatures dont la force a cette parité retournent en main" };
      return true;
    }
    // « Put a +1/+1 counter on a creature » : le permanent est choisi à la résolution (sans ciblage).
    if (effect.type === "counterChosen") {
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} un(e) ${permanentLabel(effect.filter)} qui reçoit un marqueur ${effect.kind}` };
      return true;
    }
    if (effect.type === "chooseAttackDirection") {
      card.cardChoice = { index, options: [`${WORD_OPTION}Gauche`, `${WORD_OPTION}Droite`], min: 1, max: 1, label: "Choisis une direction : gauche (le joueur suivant dans l'ordre du tour) ou droite" };
      return true;
    }
    // Leori : le type de planeswalker (parmi ceux des cartes de la partie).
    if (effect.type === "delayedCopyTriggers" && effect.chooseType) {
      const types = [...new Set(Object.values(g.cardData).filter((d) => /\bPlaneswalker\b/.test(d.typeLine)).flatMap((d) => (d.typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)))].sort();
      if (types.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: types.map((t) => `${WORD_OPTION}${t}`), min: 1, max: 1, label: "Choisis un type de planeswalker" };
      return true;
    }
    // Chandra, Legacy of Fire : les permanents (avec ce marqueur) dont on retire un marqueur, autant qu'on veut.
    if (effect.type === "removeCounterEach") {
      const options = controller.zones.battlefield.filter((id) => (g.cards[id]!.counters[effect.kind] ?? 0) > 0 && matchesPermanent(g, g.cards[id]!, { ...effect.filter, controller: "you" }, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: `Choisis les permanents dont retirer un marqueur ${counterLabel(effect.kind)}` };
      return true;
    }
    // Valakut Awakening : les cartes de la main à mettre au-dessous de la bibliothèque (autant qu'on veut, dans l'ordre choisi).
    if (effect.type === "handToBottomDraw") {
      const options = [...controller.zones.hand].filter((id) => id !== card.instanceId);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les cartes de ta main à mettre au-dessous de ta bibliothèque (dans cet ordre) ; tu pioches ensuite autant de cartes plus une" };
      return true;
    }
    // Heart-Shaped Herb : la créature à sacrifier (facultatif).
    if (effect.type === "sacrificeReturn") {
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux sacrifier une créature (elle reviendra avec des marqueurs +1/+1)" };
      return true;
    }
    // Greater Good : « discard three cards » (choisies dans la main).
    if (effect.type === "discardChoose") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0, card.ability?.sacrificedStats));
        card.drewFirst = true;
      }
      const options = [...controller.zones.hand];
      const typed = effect.unlessType ? options.filter((id) => new RegExp(`\\b${effect.unlessType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) : [];
      if (effect.optional) {
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        card.cardChoice = { index, options, min: 0, max: Math.min(effect.count, options.length), label: `Tu peux défausser ${plural(effect.count, "carte")}${effect.thenDraw ? ` pour piocher ${plural(effect.thenDraw, "carte")}` : ""}${effect.learn ? " (apprendre)" : ""}` };
        return true;
      }
      if (options.length <= effect.count && typed.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      if (typed.length > 0) {
        card.cardChoice = { index, options, min: 1, max: Math.min(effect.count, options.length), label: `Choisis ${plural(effect.count, "carte")} de ta main à défausser (une seule suffit si c'est une carte ${effect.unlessType === "artifact" ? "d'artefact" : effect.unlessType})`, lessIfType: effect.unlessType! };
        return true;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à ${effect.exileLinked ? "exiler" : "défausser"}` };
      return true;
    }
    // Cavalier of Gales : les cartes de la main à remettre sur le dessus.
    if (effect.type === "handToTop") {
      if (effect.drawFirst && !card.drewFirst) {
        drawCards(g, controller, effect.drawFirst);
        card.drewFirst = true;
      }
      const options = [...controller.zones.hand];
      if (options.length <= effect.count) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à mettre sur le dessus de ta bibliothèque (la première choisie sera dessus)` };
      return true;
    }
    // Sylvan Library : pioche en plus, puis les cartes piochées ce tour qui doivent être payées ou remises.
    if (effect.type === "chooseDrawn") {
      if (effect.drawFirst && !card.drewFirst) {
        drawCards(g, controller, effect.drawFirst);
        card.drewFirst = true;
      }
      const drawn = controller.drawnThisTurn?.turn === g.turn.number ? controller.drawnThisTurn.ids : [];
      const options = drawn.filter((id) => g.cards[id]?.zone === "hand" && controller.zones.hand.includes(id));
      if (options.length <= effect.count) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Étape 1/2 : choisis ${plural(effect.count, "carte")} de ta main piochées ce tour (à l'étape 2, tu paieras des points de vie pour chacune que tu gardes ; les autres iront sur le dessus de ta bibliothèque)` };
      return true;
    }
    if (effect.type === "payLifeOrTop") {
      const options = (card.choices?.[index - 1] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      // On ne paie des points de vie que si on les a (règle 119.4).
      const affordable = controller.life > 0 ? Math.floor(controller.life / effect.life) : 0;
      const max = Math.min(options.length, affordable);
      if (max === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max, label: `Étape 2/2 : parmi les cartes choisies, coche celles que tu gardes en payant ${effect.life} points de vie chacune (les autres vont sur le dessus de ta bibliothèque ; ne coche rien pour tout remettre)` };
      return true;
    }
    // Pyre of Heroes : une créature qui partage un type avec la sacrifiée, de valeur de mana +1.
    if (effect.type === "searchSharingType") {
      const sacrificed = card.ability?.eventDataId ? g.cardData[card.ability.eventDataId] : undefined;
      const face = sacrificed?.faces?.[card.ability?.eventFaceIndex ?? 0] ?? sacrificed;
      const options = sacrificed
        ? controller.zones.library.filter((id) => {
            const d = g.cardData[g.cards[id]!.cardId];
            const f = d?.faces?.[0] ?? d;
            return !!d && !!f && /\bCreature\b/.test(f.typeLine) && d.manaValue === sacrificed.manaValue + effect.mvPlus &&
              sharesCreatureType({ typeLine: f.typeLine, oracleText: f.oracleText ?? "" }, { typeLine: face!.typeLine, oracleText: face!.oracleText ?? "" });
          })
        : [];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      for (const id of options) addRevealed(g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 0, max: 1, label: `Choisis une créature de valeur de mana ${sacrificed!.manaValue + effect.mvPlus} à mettre sur le champ de bataille` };
      return true;
    }
    // Descendants' Fury : une des créatures qui ont infligé des blessures de combat.
    if (effect.type === "sacrificeOneReveal") {
      const options = (card.ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === controller.id);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature à sacrifier" };
      return true;
    }
    // Titan of Industry : la créature qui reçoit le marqueur bouclier.
    if (effect.type === "shieldCounter") {
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature qui reçoit un marqueur bouclier" };
      return true;
    }
    // Haunting Voyage, Wake the Dead : des cartes de créature de son cimetière.
    if (effect.type === "returnCards") {
      const type = effect.chosenType ? card.chosenType : undefined;
      const options = controller.zones.graveyard.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (effect.permanents) {
          const mv = manaValueOfCost(d?.faces?.[0]?.manaCost ?? d?.manaCost ?? "");
          return (/\bArtifact\b/.test(t) || (/\bEnchantment\b/.test(t) && !/\bAura\b/.test(t))) && mv <= (card.xValue ?? 0);
        }
        return /\bCreature\b/.test(t) && (!effect.chosenType || (!!type && typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", type)));
      });
      const count = effect.allIfForetold && card.foretold ? options.length : effect.count === "X" ? (card.xValue ?? 0) : effect.count;
      if (options.length === 0 || (options.length <= count && !effect.upTo)) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      const what = effect.permanents ? `carte${count > 1 ? "s" : ""} d'artefact ou d'enchantement non-Aura de valeur de mana ${count} ou moins` : type ? `carte${count > 1 ? "s" : ""} de créature ${type}` : `carte${count > 1 ? "s" : ""} de créature`;
      card.cardChoice = { index, options, min: effect.count === "X" && !effect.upTo ? count : 0, max: count, label: `Choisis jusqu'à ${count} ${what} de ton cimetière à mettre sur le champ de bataille` };
      if (effect.count === "X" && !effect.upTo) card.cardChoice.label = `Choisis ${count} ${what} de ton cimetière à mettre sur le champ de bataille`;
      return true;
    }
    // Scarlet Witch : un sort (Héros ou non-créature) parmi les cartes exilées avec la source, lancé sans payer son coût de mana.
    if (effect.type === "castExiledWithFree") {
      const src = card.ability?.sourceId ?? card.instanceId;
      if (effect.exileFirst !== undefined && !card.exiledFirst) {
        const exiledNow: string[] = [];
        for (let i = 0; i < effect.exileFirst && controller.zones.library.length > 0; i++) {
          const c = moveCardTo(g, controller.zones.library[0]!, "exile", "top");
          c.exiledWith = src;
          c.revealedTo = [controller.id];
          exiledNow.push(c.instanceId);
        }
        card.exiledFirst = true;
        log(g, null, `${cardName(g, card)} : ${plural(exiledNow.length, "carte")} du dessus de la bibliothèque de ${controller.name} exilée(s) face cachée.`);
      }
      const options = Object.values(g.cards)
        .filter((c) => c.zone === "exile" && c.exiledWith === src && !c.isToken && typeLineMatches(faceTypeLine(g, c, c.faceIndex), effect.types) && !/\bLand\b/.test(faceTypeLine(g, c, c.faceIndex)))
        .map((c) => c.instanceId);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort exilé avec ${cardName(g, g.cards[src] ?? card)} à lancer sans payer son coût de mana`, playerId: controller.id };
      return true;
    }
    // Rishkar's Expertise : on pioche, puis on peut choisir un sort de sa main de valeur de mana bornée (lancé pendant la résolution).
    if (effect.type === "castFromHandFree") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0));
        card.drewFirst = true;
      }
      // Mindclaw Shaman : les cartes de la main révélée du joueur ciblé (instants et rêves).
      if (effect.revealedOf) {
        const w = effect.revealedOf;
        const victimId = typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? targets[w.target]!.id : undefined;
        const victim = victimId ? g.players[victimId] : undefined;
        const among = (victim?.zones.hand ?? []).filter((id) => {
          const d = g.cardData[g.cards[id]!.cardId];
          const t = (d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "").toLowerCase();
          return !!d && (effect.types ?? []).some((ty) => new RegExp(`\\b${ty}\\b`).test(t));
        });
        if (among.length === 0) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        card.cardChoice = { index, options: among, min: 0, max: 1, label: `Tu peux choisir ${(effect.types ?? []).join(" ou ")} parmi la main révélée de ${victim!.name} à lancer sans payer son coût de mana` };
        return true;
      }
      const options = effect.ifX !== undefined && (card.xValue ?? 0) < effect.ifX ? [] : controller.zones.hand.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        return !!d && !/\bLand\b/.test(t) && (effect.maxMv === undefined || d.manaValue <= effect.maxMv) && (!effect.subtype || typeLineHasCreatureType(t, d.faces?.[0]?.oracleText ?? d.oracleText ?? "", effect.subtype)) && (!effect.suspendCost || !!suspendInfo(d, 0));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      if (effect.suspendCost) {
        card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux choisir un sort avec la suspension de ta main à lancer en payant son coût de suspension" };
        return true;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort${effect.subtype ? ` ${effect.subtype}` : ""}${effect.maxMv !== undefined ? ` de valeur de mana ${effect.maxMv} ou moins` : ""} de ta main à lancer sans payer son coût de mana` };
      return true;
    }
    // Incandescent Soulstoke : une créature du type de sa main ; Growth Spiral : un terrain (facultatif).
    if (effect.type === "putFromHand") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0));
        card.drewFirst = true;
      }
      // Shadowfax : force inférieure à celle de la source (au moment du choix ; 0 si elle a quitté le champ).
      const source = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const maxPower = effect.lesserPower ? (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0) : Infinity;
      const options = controller.zones.hand.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (effect.maxMvSelfPower && (d?.manaValue ?? 0) > (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0)) return false;
        if (effect.filter) return matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id);
        if (effect.land) return /\bLand\b/.test(t);
        if (effect.lesserPower && !((parseInt(d?.faces?.[0]?.power ?? d?.power ?? "0", 10) || 0) < maxPower)) return false;
        return /\bCreature\b/.test(t) && (!effect.subtype || typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", effect.subtype));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const label = effect.filter
        ? `Tu peux choisir ${permanentLabel(effect.filter).replace(/ que tu contrôles$/, "")}${effect.maxMvSelfPower ? ` de valeur de mana ${source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0} ou moins` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagé(e) et attaquant(e)" : effect.tapped ? " engagé(e)" : ""}`
        : effect.land
        ? "Tu peux choisir un terrain de ta main à mettre sur le champ de bataille"
        : effect.any
          ? "Choisis les cartes de créature de ta main à mettre sur le champ de bataille (autant que tu veux)"
          : `Tu peux choisir une carte de créature${effect.subtype ? ` ${effect.subtype}` : ""}${effect.lesserPower ? ` de force inférieure à ${maxPower}` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagée et attaquante" : ""}`;
      card.cardChoice = { index, options, min: 0, max: effect.any ? options.length : 1, label };
      return true;
    }
    // Cavalier of Thorns : un terrain parmi les cartes révélées.
    if (effect.type === "revealLandRestGraveyard") {
      const top = controller.zones.library.slice(0, effect.count);
      for (const id of top) addRevealed(g.cards[id]!, g.turnOrder);
      const lands = top.filter((id) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
      if (lands.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: lands };
        continue;
      }
      card.cardChoice = { index, options: lands, min: 1, max: 1, label: "Choisis le terrain à mettre sur le champ de bataille (le reste va au cimetière)" };
      return true;
    }
    // Golgari Rot Farm : le terrain à renvoyer en main, choisi parmi ses terrains.
    if (effect.type === "bounceOwnChoose") {
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis ${permanentLabel(effect.filter).replace(/ que tu contrôles$/, "")} à renvoyer dans ta main` };
      return true;
    }
    // Numa : les Elfes (ou autres cibles) qui se partagent les X marqueurs.
    if (effect.type === "distributeCounters") {
      const n = card.xValue ?? 0;
      if (!card.choices?.[index]) {
        const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
        if (n <= 0 || options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [index]: options };
          continue;
        }
        card.cardChoice = { index, options, min: 1, max: Math.min(n, options.length), label: `Choisis les cibles qui se partagent ${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} (au moins un chacune)` };
        return true;
      }
      continue;
    }
    // Annihilateur : le joueur défenseur choisit ses permanents à sacrifier.
    // Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné choisit ses sacrifices, dans l'ordre du tour.
    if (effect.type === "sacrificeMany") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, p.id));
        if (options.length <= effect.count) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "permanent")} (${permanentLabel(effect.filter).replace(/ que tu contrôles$/, "")}) à sacrifier`, playerId: p.id };
        log(g, null, `${p.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // Field of Ruin : chaque joueur cherche un terrain de base dans sa propre bibliothèque (choix dans l'ordre APNAP, 101.4).
    if (effect.type === "searchEachBasic") {
      for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
        const key = eachSearchKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.library.filter((id) => /\bBasic\b/.test(faceTypeLine(g, g.cards[id]!, 0)) && /\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        for (const id of options) addRevealed(g.cards[id]!, [p.id]);
        card.cardChoice = { index: key, options, min: 0, max: 1, label: "Cherche dans ta bibliothèque un terrain de base à mettre sur le champ de bataille", playerId: p.id };
        return true;
      }
      continue;
    }
    // Jace, Architect of Thought : le contrôleur cherche dans la bibliothèque de chaque joueur, dans l'ordre du tour.
    if (effect.type === "searchEachExile") {
      for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
        const key = eachSearchKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.library.filter((id) => {
          const tl = faceTypeLine(g, g.cards[id]!, 0);
          return effect.types.every((t) => (t === "nonland" ? !/\bLand\b/.test(tl) : new RegExp(`\\b${t}\\b`, "i").test(tl)));
        });
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        for (const id of options) addRevealed(g.cards[id]!, [controller.id]);
        card.cardChoice = { index: key, options, min: 0, max: 1, label: `Cherche dans la bibliothèque de ${p.id === controller.id ? "ta bibliothèque" : p.name} une carte à exiler`.replace("bibliothèque de ta bibliothèque", "ta bibliothèque") };
        return true;
      }
      continue;
    }
    // Agitator Ant, Promise of Loyalty : chaque joueur choisit (APNAP, 101.4) la créature qui reçoit les marqueurs ; « may » : il peut n'en choisir aucune.
    if (effect.type === "eachPutCounter") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = eachCounterKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
        if (options.length === 0 || (!effect.optional && options.length === 1)) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        const what = plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`);
        card.cardChoice = { index: key, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} une créature que tu contrôles qui reçoit ${what}${effect.sacrificeRest ? " (les autres seront sacrifiées)" : ""}`, playerId: p.id };
        log(g, null, `${p.name} choisit une créature pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // Cataclysm : chaque joueur choisit ce qu'il garde, dans l'ordre du tour ; le reste est sacrifié à la résolution.
    if (effect.type === "sacrificeKeep") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        for (const [gi, group] of effect.groups.entries()) {
          const key = keepSeatKey(index, seat, gi);
          if (card.choices?.[key]) continue;
          const options = p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.pool, p.id) && matchesPermanent(g, g.cards[id]!, group.filter, p.id));
          if (options.length <= group.count) {
            card.choices = { ...(card.choices ?? {}), [key]: options };
            continue;
          }
          const noun = permanentLabel(group.filter).replace(/ que tu contrôles$/, "");
          card.cardChoice = { index: key, options, min: group.upTo ? 0 : group.count, max: group.count, label: `Choisis ${group.upTo ? "jusqu'à " : ""}${plural(group.count, "permanent")} (${noun}) à garder ; le reste sera sacrifié`, playerId: p.id };
          log(g, null, `${p.name} choisit ce qu'il garde pour ${cardName(g, card)}.`);
          return true;
        }
      }
      continue;
    }
    if (effect.type === "defenderSacrifices") {
      const attacker = card.ability?.eventCardId;
      const defenderId = attacker ? g.combat?.attackers[attacker] : undefined;
      const defender = defenderId ? g.players[defenderId] : undefined;
      const options = defender && !defender.hasConceded ? [...defender.zones.battlefield] : [];
      if (!defender || options.length <= effect.count) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "permanent")} à sacrifier`, playerId: defender.id };
      log(g, null, `${defender.name} choisit ${plural(effect.count, "permanent")} à sacrifier.`);
      return true;
    }
    // Risen Reef : un terrain du dessus peut aller sur le champ de bataille (sinon en main).
    if (effect.type === "topLandOrHand") {
      const top = controller.zones.library[0];
      const data = top ? g.cardData[g.cards[top]!.cardId] : undefined;
      if (!top) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      addRevealed(g.cards[top]!, [controller.id]);
      if (!typeLineMatches(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "", [effect.permanent ? "permanent" : "land"])) {
        if (card.choices?.[index]) continue;
        card.cardChoice = { index, options: [], min: 0, max: 0, shown: [top], label: `${data?.name ?? "La carte du dessus"} ne peut pas être mise sur le champ de bataille : ${effect.stays ? "elle reste sur ta bibliothèque" : "elle va dans ta main"}` };
        return true;
      }
      card.cardChoice = {
        index,
        options: [top],
        min: 0,
        max: 1,
        label: effect.permanent
          ? `Choisis ${data?.name ?? "la carte"} pour la mettre sur le champ de bataille (sinon elle va dans ta main)`
          : `Choisis ${data?.name ?? "le terrain"} pour le mettre sur le champ de bataille engagé (sinon il ${effect.stays ? "reste sur ta bibliothèque" : "va dans ta main"})`,
      };
      return true;
    }
    // Stock Up, Dihada −3 : les cartes à prendre parmi celles du dessus.
    if (effect.type === "digTop") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
      const options = effect.legendary ? looked.filter((id) => /\bLegendary\b/.test(currentTypeLine(g, g.cards[id]!))) : looked;
      const take = digTake(g, controller, effect);
      const max = take === "any" ? options.length : Math.min(take, options.length);
      const min = take === "any" ? 0 : max;
      if (options.length === 0 && looked.length > 0) {
        card.cardChoice = { index, options: [], min: 0, max: 0, shown: looked, label: viewLabel(effect.legendary ? "légendaire" : "à prendre", effect.rest) };
        return true;
      }
      if (options.length === 0 || (min === options.length && max === options.length)) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        if (askBottomOrder(g, card, effect, index, controller)) return true;
        continue;
      }
      const what = effect.legendary ? "carte(s) légendaire(s)" : plural(max, "carte");
      const rest = restWhere(effect.rest);
      card.cardChoice = { index, options, min, max, shown: looked, label: take === "any" ? `Choisis les ${what} à mettre dans ta main (le reste va ${rest})` : `Choisis ${what} à mettre dans ta main (le reste va ${rest})` };
      return true;
    }
    // Hurkyl : cinq cartes révélées ; pour chaque type de sort non-créature lancé ce tour, une carte de ce type peut aller en main.
    if (effect.type === "revealPerType") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g.cards[id]!, g.turnOrder);
      const types = noncreatureSpellTypes(controller, g.turn.number);
      const taken = new Set<CardInstanceId>();
      for (const [ti, type] of types.entries()) {
        const key = keepKey(index, ti);
        if (card.choices?.[key]) {
          for (const id of card.choices[key]!) taken.add(id);
          continue;
        }
        const options = looked.filter((id) => !taken.has(id) && typeLineMatches(currentTypeLine(g, g.cards[id]!), [type]));
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options, min: 0, max: 1, shown: looked, label: `Tu peux mettre une carte de type ${typeFr(type)} (parmi les cartes révélées) dans ta main` };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Expressive Iteration : une carte en main, puis une dessous ; la dernière est exilée.
    if (effect.type === "lookSplit") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g.cards[id]!, [controller.id]);
      const handKey = digPickKey(index, 0);
      const bottomKey = digPickKey(index, 1);
      const handPick = card.choices?.[handKey];
      if (!handPick) {
        if (looked.length <= 1) card.choices = { ...(card.choices ?? {}), [handKey]: looked };
        else {
          card.cardChoice = { index: handKey, options: looked, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre dans ta main" };
          return true;
        }
      }
      if (!card.choices?.[bottomKey]) {
        const left = looked.filter((id) => !(card.choices?.[handKey] ?? []).includes(id));
        if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [bottomKey]: left.slice(0, 1) };
        else {
          card.cardChoice = { index: bottomKey, options: left, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre au-dessous de ta bibliothèque (l'autre est exilée)" };
          return true;
        }
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Brudiclad : « you may choose a token you control » : choisi à la résolution, après les effets qui précèdent (le jeton créé juste avant compte).
    if (effect.type === "othersBecomeCopy" && effect.chosen) {
      if (card.choices?.[index]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.chosen!, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un permanent (${permanentLabel(effect.chosen)}) : chaque autre ${permanentLabel(effect.others ?? { types: ["creature"], notTypes: [] })} en devient une copie` };
      return true;
    }
    // Ingenious Smith, Wakanda Forever! : chaque prise est un choix facultatif d'une carte parmi celles du dessus.
    if (effect.type === "digPicks") {
      // Wilfred Mott : « put a time counter on ~. Then look at the top X cards … » : le marqueur est posé avant de regarder.
      if (effect.countersOnSelf && (card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const looked = controller.zones.library.slice(0, digPicksCount(g, card, effect));
      for (const id of looked) addRevealed(g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
      let asked = false;
      const seenKey = digSeenKey(index);
      for (const [k, pick] of effect.picks.entries()) {
        const key = digPickKey(index, k);
        if (card.choices?.[key]) continue;
        const taken = effect.picks.slice(0, k).flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []);
        const options = looked.filter((id) => !taken.includes(id) && (pick.to === "cast" ? !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)) : typeLineMatches(currentTypeLine(g, g.cards[id]!), pick.types)) && (pick.maxMv === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) <= pick.maxMv));
        if (options.length === 0 || pick.all) {
          card.choices = { ...(card.choices ?? {}), [key]: pick.all ? options : [] };
          continue;
        }
        card.choices = { ...(card.choices ?? {}), [seenKey]: [] };
        card.cardChoice = { index: key, options, min: 0, max: 1, shown: looked, label: digPickLabel(pick, effect.rest) };
        asked = true;
        break;
      }
      if (asked) return true;
      // Aucune carte à prendre : on montre quand même les cartes regardées.
      if (looked.length > 0 && !card.choices?.[seenKey] && effect.picks.every((_, j) => (card.choices?.[digPickKey(index, j)] ?? []).length === 0)) {
        card.cardChoice = { index: seenKey, options: [], min: 0, max: 0, shown: looked, label: viewLabel("", effect.rest) };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: effect.picks.flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []) };
      if (askBottomOrder(g, card, effect, index, controller)) return true;
      continue;
    }
    // Roots of Wisdom : une carte du cimetière (ou des cartes qui vont être meulées) d'un des types demandés.
    if (effect.type === "returnChoose") {
      const before = effects[index - 1];
      const n = before?.type === "mill" && before.who === "you" && typeof before.count === "number" ? before.count : 0;
      const options = [...controller.zones.graveyard, ...controller.zones.library.slice(0, n)].filter((id) => {
        const data = g.cardData[g.cards[id]!.cardId];
        const line = data?.typeLine ?? "";
        if (effect.maxMv !== undefined && (data?.manaValue ?? 0) > effect.maxMv) return false;
        return effect.kinds.some((k) => (k.type ? typeLineMatches(line, [k.type]) : typeLineHasCreatureType(line, data?.oracleText ?? "", k.subtype!)));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      for (const id of options) addRevealed(g.cards[id]!, g.turnOrder);
      card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} la carte (${effect.kinds.map((k) => (k.type ? typeFr(k.type) : k.subtype)).join(" ou ")}${effect.maxMv !== undefined ? `, valeur de mana ${effect.maxMv} ou moins` : ""}) à ${effect.to === "battlefield" ? "mettre sur le champ de bataille" : "reprendre en main"}` };
      return true;
    }
    // T'Chaka : les cartes qui vont être meulées par l'effet précédent ; une du bon type peut revenir en main.
    // Aminatou's Augury : un terrain parmi les cartes que l'effet précédent exile du dessus de la bibliothèque.
    if (effect.type === "putExiledLand") {
      const exile = effects[index - 1];
      const n = exile?.type === "exileTop" && exile.who === "you" && typeof exile.count === "number" ? exile.count : 0;
      const top = controller.zones.library.slice(0, n);
      for (const id of top) addRevealed(g.cards[id]!, g.turnOrder);
      const options = top.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, shown: top, label: `Tu peux choisir une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles qui seront exilées, à mettre sur le champ de bataille` };
      return true;
    }
    if (effect.type === "takeMilled") {
      const mill = effects[index - 1];
      const n = mill?.type === "mill" && mill.who === "you" && typeof mill.count === "number" ? mill.count : 0;
      const milled = controller.zones.library.slice(0, n);
      for (const id of milled) addRevealed(g.cards[id]!, g.turnOrder);
      const options = milled.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles meulées à remettre dans ta main` };
      return true;
    }
    // Peupler (701.30) : le jeton de créature à copier.
    if (effect.type === "populate") {
      const options = controller.zones.battlefield.filter((id) => g.cards[id]!.isToken && isCreature(g, g.cards[id]!));
      if (options.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le jeton de créature à copier (peupler)" };
      return true;
    }
    // Renforcer (701.39) : en cas d'égalité d'endurance, le joueur choisit la créature.
    if (effect.type === "bolster") {
      const creatures = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      const least = Math.min(...creatures.map((id) => creatureStats(g, g.cards[id]!).toughness));
      const options = creatures.filter((id) => creatureStats(g, g.cards[id]!).toughness === least);
      if (options.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la créature d'endurance la plus faible qui reçoit les marqueurs (renforcer)` };
      return true;
    }
    // Endurer (701.63) : marqueurs sur le permanent (s'il est encore là) ou jeton Esprit.
    if (effect.type === "endure") {
      const on = effect.on === "self" ? (card.ability ? g.cards[card.ability.sourceId] : card) : card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      if (!on || on.zone !== "battlefield") {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: [on.instanceId], min: 0, max: 1, label: `Mettre les marqueurs +1/+1 sur ${cardName(g, on)} ? (sinon, un jeton Esprit blanc)`, confirm: true };
      return true;
    }
    // Amass : s'il y a plusieurs Armées, on choisit laquelle reçoit les marqueurs.
    if (effect.type === "amass") {
      const armies = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && /\bArmy\b/.test(currentTypeLine(g, g.cards[id]!)));
      if (armies.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: armies };
        continue;
      }
      card.cardChoice = { index, options: armies, min: 1, max: 1, label: "Choisis l'Armée qui reçoit les marqueurs +1/+1 (amass)" };
      return true;
    }
    // Hideaway (702.75a) : parmi les N cartes du dessus, on en choisit une à exiler face cachée.
    if (effect.type === "hideaway") {
      const options = controller.zones.library.slice(0, effect.count);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      for (const id of options) addRevealed(g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 1, max: 1, label: `Hideaway ${effect.count} : choisis la carte à exiler face cachée (les autres vont dessous dans un ordre aléatoire)` };
      return true;
    }
    // Cream of the Crop : une des X cartes du dessus reste dessus.
    if (effect.type === "lookTopKeepOne") {
      const entered = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : 0;
      const options = controller.zones.library.slice(0, x);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      for (const id of options) addRevealed(g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la carte à garder sur le dessus de ta bibliothèque (les autres vont dessous)" };
      return true;
    }
    if (effect.type !== "search" && effect.type !== "chooseDiscard") continue;
    const typeOk = (id: CardInstanceId, types: string[]) => {
      const data = g.cardData[g.cards[id]!.cardId];
      const typeLine = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
      return (
        types.length === 0 ||
        types.some((t) =>
          t === "nonland" ? !/\bland\b/.test(typeLine) : t === "permanent" ? !/\b(?:instant|sorcery)\b/.test(typeLine) : new RegExp(`\\b${t}\\b`).test(typeLine),
        )
      );
    };
    let options: CardInstanceId[] = [];
    let label = "";
    let min = 0;
    let chooser = controller;
    if (effect.type === "search") {
      // « Its controller may search… » (Path to Exile) : c'est le contrôleur de la cible qui cherche.
      const who = effect.who;
      if (who && typeof who === "object" && "controllerOf" in who) {
        const t = targets[who.controllerOf];
        const id = legal[who.controllerOf] && t?.kind === "card" ? g.cards[t.id]?.controllerId : undefined;
        if (!id) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        chooser = g.players[id]!;
      }
      // Fertilid : « Target player searches their library » : le joueur ciblé cherche dans sa bibliothèque et fait le choix.
      if (who && typeof who === "object" && "target" in who) {
        const t = targets[who.target];
        if (!legal[who.target] || t?.kind !== "player" || !g.players[t.id]) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        chooser = g.players[t.id]!;
      }
      const isBasic = (id: CardInstanceId) => /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      // Tuteurs filtrés (Sisay) : légendaire, valeur de mana bornée (calculée maintenant, à la résolution).
      const isLegendary = (id: CardInstanceId) => /\bLegendary\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      const mv = effect.mv;
      const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const sourceCard = card.ability ? g.cards[card.ability.sourceId] : card;
      const bound = mv?.ofSource
        ? (sourceCard ? (g.cardData[sourceCard.cardId]?.manaValue ?? 0) : 0)
        : mv
        ? resolveAmount(mv.amount, card.xValue ?? 0, 0, {
            quantity: (q) =>
              "of" in q && q.of === "self" && self?.zone === "battlefield"
                ? Math.max(0, creatureStats(g, self)[q.stat])
                : "sacrificed" in q
                  ? Math.max(0, (card.ability?.sacrificedStats ?? card.sacrificedStats ?? (card.ability ? g.cards[card.ability.sourceId]?.sacrificedStats : undefined))?.[q.sacrificed] ?? 0)
                  : 0,
          })
        : 0;
      const mvOk = (id: CardInstanceId) => {
        if (!mv) return true;
        const v = g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
        return mv.cmp === "lt" ? v < bound : mv.cmp === "eq" ? v === bound : v <= bound;
      };
      // Praetor's Grasp : on cherche dans la bibliothèque d'un joueur ciblé (le lanceur choisit).
      const libraryOwner = effect.libraryOf !== undefined && legal[effect.libraryOf] && targets[effect.libraryOf]?.kind === "player" ? g.players[targets[effect.libraryOf]!.id] : undefined;
      if (effect.libraryOf !== undefined && !libraryOwner) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      // Opposition Agent : un adversaire contrôle le joueur pendant sa recherche (il fait tous les choix) ; les cartes trouvées sont exilées.
      const searcher = chooser;
      const hijacker = g.settings.enforceRules && !libraryOwner ? searchHijacker(g, searcher.id) : undefined;
      if (hijacker) chooser = g.players[hijacker]!;
      const colorOk = (id: CardInstanceId) => !effect.colors || effect.colors.some((c) => g.cardData[g.cards[id]!.cardId]?.colors.includes(c));
      const nameOk = (id: CardInstanceId) => !effect.names || (g.cardData[g.cards[id]!.cardId]?.name ?? "").split(" // ").some((n) => effect.names!.includes(n));
      // Circuitous Route : « basic land cards and/or Gate cards » : `orTypes` (sans la restriction « de base »).
      // Imperial Recruiter : force ou endurance imprimée (un « * » vaut 0 dans la bibliothèque, 208.3).
      const statOk = (id: CardInstanceId) => {
        if (!effect.stat) return true;
        const d = g.cardData[g.cards[id]!.cardId];
        const printed = d?.faces?.[0]?.[effect.stat.stat] ?? d?.[effect.stat.stat];
        const v = parseInt(String(printed ?? "0"), 10) || 0;
        return effect.stat.cmp === "le" ? v <= effect.stat.n : v >= effect.stat.n;
      };
      const fits = (id: CardInstanceId) => ((typeOk(id, effect.types) && (!effect.basic || isBasic(id))) || (!!effect.orTypes && typeOk(id, effect.orTypes))) && nameOk(id) && (!effect.legendary || isLegendary(id)) && mvOk(id) && colorOk(id) && statOk(id);
      // Finale of Devastation : « Search your library and/or graveyard » : le joueur dit d'abord où il cherche (701.19 : seule une bibliothèque fouillée est mélangée).
      const zones = effect.alsoGraveyard && !libraryOwner ? searchZones(card, index) : "library";
      if (!zones) {
        card.cardChoice = { index: searchZoneKey(index), options: SEARCH_ZONE_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: "Où chercher : dans ta bibliothèque, dans ton cimetière, ou dans les deux ?", ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
        return true;
      }
      options = zones === "graveyard" ? [] : (libraryOwner ?? searcher).zones.library.filter(fits);
      if (zones !== "library") options.push(...searcher.zones.graveyard.filter(fits));
      const what = [
        effect.basic ? `terrain de base${effect.orTypes ? ` ou ${effect.orTypes.join(", ")}` : ""}` : [effect.legendary ? "légendaire" : "", effect.types.join(", "), effect.colors ? effect.colors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(" ou ") : ""].filter(Boolean).join(" "),
        effect.stat ? `${effect.stat.stat === "power" ? "force" : "endurance"} ${effect.stat.n} ou ${effect.stat.cmp === "le" ? "moins" : "plus"}` : "",
        mv ? `valeur de mana ${mv.cmp === "lt" ? "inférieure à" : mv.cmp === "eq" ? "égale à" : "au plus"} ${bound}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const n = effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, 0)) : (effect.count ?? 1);
      label = `Choisis ${effect.anyNumber ? "autant de cartes que tu veux" : n > 1 ? `jusqu'à ${n} cartes` : "une carte"}${what ? ` (${what})` : ""} de ${libraryOwner ? `la bibliothèque de ${libraryOwner.name}` : zones === "both" ? "ta bibliothèque ou ton cimetière" : zones === "graveyard" ? "ton cimetière" : "ta bibliothèque"}${effect.split ? " : la première va sur le champ de bataille engagée, les autres en main" : ""}`;
      for (const id of options) addRevealed(g.cards[id]!, [chooser.id]);
      if (hijacker) card.searchedBy = searcher.id;
    } else {
      const who = effect.who;
      const playerId = typeof who === "object" && "target" in who && legal[who.target] && targets[who.target]?.kind === "player" ? targets[who.target]!.id : undefined;
      const victim = playerId ? g.players[playerId] : undefined;
      // La main est révélée à tous avant le choix.
      for (const id of victim?.zones.hand ?? []) addRevealed(g.cards[id]!, g.turnOrder);
      options = victim ? victim.zones.hand.filter((id) => (effect.filter ? matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id) : typeOk(id, effect.types))) : [];
      label = `Choisis la carte que ${victim?.name ?? "le joueur"} défausse`;
      min = options.length > 0 ? 1 : 0;
    }
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    const maxPick = effect.type === "search" ? Math.min(effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, 0)) : (effect.count ?? 1), options.length) : 1;
    // « Jusqu'à 0 » (Oreskos Explorer, X = 0) : rien à choisir, la recherche se fait quand même (le mélange suit).
    if (maxPick === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    card.cardChoice = { index, options, min, max: maxPick, label, ...(effect.type === "search" && effect.sameLandType ? { sameLandType: true } : {}), ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
    // Le choix se fait pendant la résolution (608.2) : la résolution est annoncée d'abord, une seule fois.
    if (!card.resolveAnnounced) {
      log(g, null, card.ability ? `La capacité de ${card.ability.sourceName} se résout.` : `${cardName(g, card)} se résout.`);
      card.resolveAnnounced = true;
    }
    log(g, null, `${chooser.name} choisit une carte pour ${cardName(g, card)}.`);
    return true;
  }
  return false;
}

/** Les modes choisis, triés, s'ils respectent « Choose two — » et compagnie. */
function checkModes(spec: NonNullable<SpellEffects["modes"]>, modes: number[], withCommander: boolean, x = 0): number[] {
  // Planewide Celebration : le même mode peut être choisi plusieurs fois (700.2d), et le nombre de modes est exact.
  const chosen = (spec.repeat ? [...modes] : [...new Set(modes)]).sort((a, b) => a - b);
  // Doomsday Confluence : « Choose X » : exactement X modes.
  if (spec.countX) {
    if (chosen.length !== x || chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= spec.list.length)) throw new ActionError(`Choisis ${plural(x, "mode")} (X = ${x}).`);
    return chosen;
  }
  const max = modesMax(spec, withCommander);
  if (chosen.length < Math.max(1, spec.min) || chosen.length > max || chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= spec.list.length)) {
    throw new ActionError(spec.min === max ? `Choisis ${plural(spec.min, "mode")}.` : `Choisis entre ${Math.max(1, spec.min)} et ${max} modes.`);
  }
  return chosen;
}

/** Le joueur contrôle-t-il un commandant (le sien ou un autre) sur le champ de bataille ? */
/** Nombre de couleurs dans l'identité de couleur des commandants de ce joueur (903.4), où qu'ils soient. */
export function commanderColorCount(g: GameState, playerId: PlayerId): number {
  return commanderColors(g, playerId).length;
}

/** Les couleurs de l'identité des commandants de ce joueur (903.4), dans l'ordre WUBRG. */
export function commanderColors(g: GameState, playerId: PlayerId): ManaType[] {
  const colors = new Set<string>();
  for (const c of Object.values(g.cards)) {
    if (!c.isCommander || c.ownerId !== playerId) continue;
    for (const color of g.cardData[c.cardId]?.colorIdentity ?? []) colors.add(color);
  }
  return (["W", "U", "B", "R", "G"] as const).filter((m) => colors.has(m));
}

export function controlsCommander(g: GameState, playerId: PlayerId): boolean {
  return g.players[playerId]!.zones.battlefield.some((id) => g.cards[id]!.isCommander);
}

/** Donne des mots-clés à un permanent, jusqu'à la fin du tour ou (`untilTurnOf`) jusqu'au prochain tour de ce joueur. */
/**
 * Zimone, Mystery Unraveler : note qu'une capacité de ce permanent se résout ; `true` si c'est la première fois ce tour
 * (le même objet : un permanent revenu sur le champ de bataille est un nouvel objet, 400.7).
 */
export function noteAbilityResolution(g: GameState, ability: CardInstance["ability"]): boolean {
  const src = ability ? g.cards[ability.sourceId] : undefined;
  if (!ability || !src) return true;
  const moves = ability.sourceMoves ?? src.moves ?? 0;
  const rec: { turn: number; moves: number; indices: number[] } = src.resolvedAbilities?.turn === g.turn.number && src.resolvedAbilities.moves === moves ? src.resolvedAbilities : { turn: g.turn.number, moves, indices: [] };
  const first = !rec.indices.includes(ability.index);
  if (first) rec.indices.push(ability.index);
  src.resolvedAbilities = rec;
  return first;
}

/**
 * Retourne face visible un permanent face cachée par un effet (Zimone, Hauntwoods Shrieker) : 701.40g / 701.58g, un éphémère
 * ou un rituel manifesté ou masqué est seulement révélé et reste face cachée (aucun déclenchement). `false` s'il reste face cachée.
 */
export function turnFaceUpByEffect(g: GameState, card: CardInstance): boolean {
  if (card.zone !== "battlefield" || !card.faceDown) return false;
  const tl = faceTypeLine(g, card, 0);
  if (/\b(?:Instant|Sorcery)\b/.test(tl)) {
    addRevealed(card, g.turnOrder);
    log(g, null, `${g.players[card.controllerId]!.name} révèle ${cardName(g, card)} : un éphémère ou un rituel reste face cachée.`);
    return false;
  }
  card.faceDown = false;
  delete card.faceDownAs;
  delete card.manifested;
  card.revealedTo = [...g.turnOrder];
  log(g, null, `${cardName(g, card)} est retourné(e) face visible.`);
  emit(g, { type: "turnedFaceUp", cardId: card.instanceId, controllerId: card.controllerId });
  return true;
}

export function grantKeywords(g: GameState, card: CardInstance, keywords: string[], untilTurnOf?: PlayerId): void {
  if (keywords.length === 0) return;
  addContinuousEffect(g, { layer: 6, duration: untilTurnOf ? { type: "untilTurnOf", playerId: untilTurnOf } : { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "keywords", keywords: keywords.map((k) => k.toLowerCase()) } });
}

/** « Target creature loses flying until end of turn » : perte de mots-clés, y compris imprimés (couche 6, 613.1f). */
export function loseKeywordsUntil(g: GameState, card: CardInstance, keywords: string[], untilTurnOf?: PlayerId): void {
  if (keywords.length === 0) return;
  addContinuousEffect(g, { layer: 6, duration: untilTurnOf ? { type: "untilTurnOf", playerId: untilTurnOf } : { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "loseKeywords", keywords: keywords.map((k) => k.toLowerCase()) } });
}

/** Donne une capacité déclenchée (texte « At the beginning of … ») jusqu'à la fin du tour (couche 6, 613.1f). */
export function grantAbilityText(g: GameState, card: CardInstance, text: string, duration: EffectDuration = { type: "endOfTurn" }): void {
  addContinuousEffect(g, { layer: 6, duration, affected: [card.instanceId], mod: { kind: "ability", text } });
}

/**
 * Capacité retardée sur des objets précis (603.7) : « At the beginning of the next end step, exile / sacrifice / return that … ».
 * Une vraie capacité déclenchée, une par objet, qui passe par la pile à la prochaine étape de fin (ou celle de `player`).
 * Celle qui serait déclenchée pendant l'étape de fin elle-même attend la suivante (603.7b) ; elle disparaît avec son contrôleur (800.4a).
 */
export function addDelayedAction(g: GameState, action: { action: "exile" | "sacrifice" | "returnBattlefield" | "returnHand" | "phaseOut"; cardIds: CardInstanceId[]; controllerId: PlayerId; player: PlayerId | "any"; tapped?: boolean; sourceId?: CardInstanceId; unlessEnergyMv?: boolean; extraCounters?: boolean; /** Lukka : « at the beginning of your next upkeep » (l'entretien du contrôleur). */ atUpkeep?: boolean }): void {
  const inEnd = g.turn.step === "end" || g.turn.step === "cleanup";
  const next = g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId;
  const playerId = action.atUpkeep ? action.controllerId : action.player === "any" ? (inEnd ? next : g.turn.activePlayerId) : action.player;
  const text = `At the beginning of ${action.atUpkeep ? "your upkeep" : "the end step"}, ${{ exile: "exile", sacrifice: "sacrifice", returnHand: "return to hand", phaseOut: "phase out", returnBattlefield: action.tapped ? "return to the battlefield tapped" : "return to the battlefield" }[action.action]} those objects${action.unlessEnergyMv ? " unless you pay an amount of {E} equal to its mana value" : ""}${action.extraCounters ? ", each with an additional +1/+1 counter if it's a creature and an additional loyalty counter if it's a planeswalker" : ""}.`;
  if (action.cardIds.length === 0) return;
  (g.delayedTriggers ??= []).push({
    text,
    sourceId: action.sourceId ?? action.cardIds[0]!,
    controllerId: action.controllerId,
    cardId: action.cardIds[0]!,
    cardIds: [...action.cardIds],
    step: action.atUpkeep ? "upkeep" : "end",
    playerId,
    zone: action.action === "returnBattlefield" ? "exile" : "battlefield",
  });
}

/** Modes déjà pris par la source (Kimoyo Beads : pour toute la partie ; Parapet Thrasher : pour ce tour seulement). */
function modesAlreadyChosen(g: GameState, source: CardInstance | undefined, modes: { exclusiveThisTurn?: boolean }): number[] {
  if (!source?.modesChosen) return [];
  return modes.exclusiveThisTurn && source.modesChosenTurn !== g.turn.number ? [] : source.modesChosen;
}

/**
 * 700.2b : une capacité déclenchée modale attend le choix de ses modes dès sa mise sur la pile. Pas pour un mode tiré au
 * hasard (700.2) ni quand tous les modes « that hasn't been chosen » sont déjà pris (Kimoyo Beads) : la résolution s'en charge.
 */
export function modalAtStack(g: GameState, instance: CardInstance, effects: SpellEffects): boolean {
  const modes = effects.modes;
  if (!modes || modes.random) return false;
  if (modes.exclusive && instance.ability && modesAlreadyChosen(g, g.cards[instance.ability.sourceId], modes).length >= modes.list.length) return false;
  return true;
}

/** Un sort ou une capacité modale (« Choose one or more — ») attend le choix de son contrôleur. */
function startModes(g: GameState, card: CardInstance, effects: SpellEffects): boolean {
  if (!effects.modes || card.modes?.chosen) return false;
  // Kimoyo Beads : tous les modes ont déjà été choisis, rien à faire.
  const done = effects.modes.exclusive && card.ability ? modesAlreadyChosen(g, g.cards[card.ability.sourceId], effects.modes) : [];
  if (effects.modes.exclusive && done.length >= effects.modes.list.length) {
    card.modes = { chosen: [] };
    return false;
  }
  // Cult of Skaro : « choose one at random » (700.2 : le mode est tiré au hasard, sans choix du joueur).
  if (effects.modes.random) {
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    const i = Math.floor(r.value * effects.modes.list.length);
    card.modes = { chosen: [i] };
    log(g, null, `Mode tiré au hasard pour ${cardName(g, card)} : « ${effects.modes.list[i]!.label} ».`);
    return false;
  }
  card.modes = {};
  log(g, null, `${g.players[card.controllerId]!.name} choisit les modes de ${cardName(g, card)}.`);
  return true;
}

/** Les effets à appliquer : ceux du sort, puis ceux des modes choisis (dans l'ordre imprimé). */
function withModes(effects: SpellEffects, card: CardInstance): Effect[] {
  // Les effets des modes choisis sont déjà ajoutés (`flattenModes`) par `spellEffectsOf` et `abilityEffects`.
  void card;
  return effects.effects;
}

/** La carte exilée peut-elle encore être lancée (rebond, cascade) ? */
export function exilePermissionHolds(g: GameState, card: CardInstance): boolean {
  const p = card.castPermission;
  if (!p || (card.zone !== "exile" && card.zone !== "graveyard" && !(card.zone === "hand" && p.fromHand) && !(card.zone === "library" && p.fromLibrary))) return false;
  if (p.foretell) return g.turn.number > p.turn;
  if (p.plotted || p.warped) return card.zone === "exile" && g.turn.number > p.turn;
  if (p.lasting) return card.zone === "exile";
  if (p.whileOnBattlefield) return card.zone === "exile" && g.cards[p.whileOnBattlefield]?.zone === "battlefield";
  if (p.turn !== g.turn.number) return false;
  if (p.step && g.turn.step !== p.step) return false;
  return true;
}

/** 608.2g : met le sort `cardId` sous les objets arrivés sur la pile depuis `before` (capacités déclenchées pendant la résolution). */
function placeUnderNewTriggers(g: GameState, cardId: CardInstanceId, before: CardInstanceId[]): void {
  const at = g.stack.indexOf(cardId);
  if (at < 0) return;
  const first = g.stack.findIndex((id, i) => i < at && !before.includes(id));
  if (first < 0) return;
  g.stack.splice(at, 1);
  g.stack.splice(first, 0, cardId);
}

/** Improvisation Capstone : propose la carte suivante de la file (« any number of spells »), s'il en reste en exil. */
function promoteCastQueue(g: GameState, playerId: PlayerId, queue: CardInstanceId[] | undefined): void {
  const rest = [...(queue ?? [])];
  while (rest.length > 0) {
    const id = rest.shift()!;
    const c = g.cards[id];
    if (c && c.zone === "exile" && c.castPermission) {
      // Guff Rewrites History : chaque joueur peut lancer sa carte : la permission dit qui la lance.
      g.pendingCast = { cardId: id, playerId: c.castPermission.caster ?? playerId, declined: "stay", ...(rest.length > 0 ? { queue: rest } : {}) };
      return;
    }
  }
}

/** Paradigme : la première fois qu'un joueur résout un sort de ce nom, il pourra en lancer une copie au début de chacune de ses premières phases principales. */
function registerParadigm(g: GameState, card: CardInstance): void {
  const owner = g.players[card.controllerId]!;
  const name = cardName(g, card);
  if (owner.paradigms?.includes(name)) return;
  (owner.paradigms ??= []).push(name);
  (g.delayedTriggers ??= []).push({
    text: "At the beginning of your first main phase, you may cast a copy of that card without paying its mana cost.",
    sourceId: card.instanceId,
    controllerId: owner.id,
    cardId: card.instanceId,
    step: "main1",
    playerId: owner.id,
    repeat: true,
  });
  log(g, null, `${owner.name} met ${name} en paradigme : il pourra en lancer une copie gratuitement au début de chacune de ses premières phases principales.`);
}

/**
 * 715.3d : un sort lancé comme une Aventure qui se résout est exilé par son contrôleur au lieu d'aller au cimetière ;
 * tant que la carte reste exilée, ce joueur peut la lancer, mais pas comme une Aventure (seulement sa face normale).
 * Une copie (715.3c) n'est pas une carte : elle cesse d'exister comme toute copie, sans permission.
 * Un sort contrecarré ou qui quitte la pile sans se résoudre (608.2b) ne passe pas par ici : il va au cimetière.
 */
function exileResolvedAdventure(g: GameState, card: CardInstance, before?: string): boolean {
  if (card.ability || card.spellCopy || card.isToken) return false;
  if (!/\bAdventure\b/.test(g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? "")) return false;
  if (before) log(g, null, before);
  const controller = card.controllerId;
  const name = cardName(g, card);
  const exiled = moveCardTo(g, card.instanceId, "exile", "top");
  // Un remplacement (commandant renvoyé dans la zone de commandement, 903.9a) peut l'avoir mise ailleurs : pas de permission alors.
  if (exiled.zone !== "exile") return true;
  exiled.castPermission = { free: false, turn: g.turn.number, lasting: true, castFace: 0, reason: "aventure", caster: controller };
  log(g, null, `${name} est exilé(e) (aventure) : ${g.players[controller]!.name} pourra lancer ${cardName(g, exiled)} depuis l'exil.`);
  return true;
}

/** Un éphémère ou un rituel résolu va au cimetière, ou en exil avec le rebond ou l'aventure. */
function finishSpell(g: GameState, card: CardInstance): void {
  if (exileResolvedAdventure(g, card)) return;
  const data = g.cardData[card.cardId];
  if (card.castFromHand && g.settings.enforceRules && (card.gainsRebound || /^Rebound\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? ""))) {
    const owner = card.ownerId;
    const name = cardName(g, card);
    const exiled = moveCardTo(g, card.instanceId, "exile", "top");
    exiled.rebound = owner;
    log(g, null, `${name} est exilé (rebond) : ${g.players[owner]!.name} pourra le relancer gratuitement à son prochain entretien.`);
    return;
  }
  // Rachat (702.27a) : un sort dont le rachat a été payé revient dans la main de son propriétaire en se résolvant.
  if (g.settings.enforceRules && !card.ability && !card.spellCopy && !card.exileIfLeaves && card.kicked && kickerInfo(data, card.faceIndex)?.buyback) {
    const name = cardName(g, card);
    moveCardTo(g, card.instanceId, "hand", "top");
    log(g, null, `${name} revient dans la main de ${g.players[card.ownerId]!.name} (rachat).`);
    return;
  }
  // « Exile ~. » (Teferi's Protection).
  if (g.settings.enforceRules && !card.ability && spellEffectsOf(g, card)?.exileSelf) {
    const name = cardName(g, card);
    const copy = card.spellCopy;
    const exiled = moveCardTo(g, card.instanceId, "exile", "top");
    const withCounters = spellEffectsOf(g, card)?.exileSelfCounters;
    if (withCounters && !copy) {
      // « Exile ~ with three time counters on it » : la carte a la suspension, elle revient donc au bout du compte (702.62a).
      addCounters(g, exiled, withCounters.kind, withCounters.n);
      if (withCounters.kind === "time" && suspendInfo(data, card.faceIndex)) exiled.suspended = true;
      log(g, null, `${name} est exilé(e) avec ${plural(withCounters.n, "marqueur", "marqueurs")} ${counterLabel(withCounters.kind)}.`);
    } else log(g, null, `${name} est exilé(e).`);
    if (!copy && spellEffectsOf(g, card)?.paradigm) registerParadigm(g, card);
    return;
  }
  // Green Sun's Zenith : « Shuffle ~ into its owner's library. » (une copie cesse simplement d'exister).
  if (g.settings.enforceRules && !card.ability && !card.spellCopy && spellEffectsOf(g, card)?.shuffleSelf) {
    const name = cardName(g, card);
    const owner = g.players[card.ownerId]!;
    moveCardTo(g, card.instanceId, "library", "top");
    shuffleLibrary(g, owner);
    log(g, null, `${name} est mélangé(e) dans la bibliothèque de ${owner.name}.`);
    return;
  }
  moveCardTo(g, card.instanceId, "graveyard", "top");
}

/**
 * Met une copie du sort sur la pile (règle 707.10) : mêmes cibles, X et modes ; elle n'est pas lancée.
 * Une copie de sort de permanent devient un jeton en se résolvant ; une copie d'éphémère ou de rituel
 * cesse d'exister en quittant la pile. `newTargets` : son contrôleur peut lui choisir de nouvelles cibles.
 */
export function copySpellOnStack(g: GameState, spell: CardInstance, controllerId: PlayerId, newTargets?: boolean, except?: CopyExcept, targetsOverride?: Target[]): CardInstance {
  // 707.9 : « except the copy isn't legendary » (Storm of Saruman) : une donnée de carte modifiée, à une seule face.
  const copy = newInstance(g, except ? copyDataWith(g, spell.cardId, spell.faceIndex, except) : spell.cardId, controllerId, "stack");
  copy.faceIndex = except ? 0 : spell.faceIndex;
  copy.isToken = true;
  copy.spellCopy = true;
  if (spell.targets) copy.targets = spell.targets.map((t) => ({ ...t }));
  if (targetsOverride) copy.targets = targetsOverride.map((t) => ({ ...t }));
  if (spell.xValue !== undefined) copy.xValue = spell.xValue;
  if (spell.modes) copy.modes = structuredClone(spell.modes);
  if (spell.castWithCommander) copy.castWithCommander = true;
  // 707.10 : la copie reprend le cadeau promis (coût supplémentaire payé).
  if (spell.giftTo) copy.giftTo = spell.giftTo;
  // 707.10 : la copie reprend aussi le kicker payé (702.33d), et lequel (702.33f).
  if (spell.kicked) {
    copy.kicked = true;
    if (spell.kickCount !== undefined) copy.kickCount = spell.kickCount;
    if (spell.kickedWith) copy.kickedWith = [...spell.kickedWith];
  }
  if (spell.chapter !== undefined) copy.chapter = spell.chapter;
  g.stack.push(copy.instanceId);
  const specs = spell.targets && spell.targets.length > 0 ? spellEffectsOf(g, copy)?.targets : undefined;
  if (newTargets && specs && specs.length > 0) copy.newTargets = true;
  else emitTargeted(g, copy);
  // 707.10 : la copie n'est pas lancée, mais « cast or copy » (Magecraft) la voit.
  const data = g.cardData[spell.cardId];
  const face = data?.faces?.[spell.faceIndex];
  if (data) {
    const costText = face?.manaCost ?? data.manaCost;
    const typeLine = face?.typeLine ?? data.typeLine;
    const record: CastRecord = {
      cardId: copy.instanceId,
      typeLine,
      colors: face ? colorsOfCost(face.manaCost) : data.colors,
      manaValue: (face ? manaValueOfCost(face.manaCost) : data.manaValue) + (spell.xValue ?? 0) * (costText.match(/\{X\}/g)?.length ?? 0),
      fromHand: false,
      hasX: /\{X\}/.test(costText),
    };
    emit(g, { type: "cast", playerId: controllerId, cardId: copy.instanceId, typeLine, spell: record, copied: true });
  }
  return copy;
}

/** Les données d'un sort Arcane avec le texte des cartes raccordées (702.47b), sans leur ligne de raccord. */
function splicedData(g: GameState, dataId: string, faceIndex: number, spliced: string[]): string {
  const id = `splice:${dataId}@${faceIndex}+${spliced.join("+")}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const texts = spliced.map((s) => (g.cardData[s]?.oracleText ?? "").split("\n").filter((l) => !/^Splice onto Arcane\b/i.test(l)).join("\n").replaceAll(g.cardData[s]?.name ?? "\u0000", data.name));
  const base = data.faces?.[faceIndex]?.oracleText ?? data.oracleText;
  g.cardData[id] = { ...data, id, oracleText: [base, ...texts].join("\n"), faces: undefined };
  return id;
}

/** Fusion (702.102) : les données d'un sort scindé fusionné (coût total, texte des deux moitiés, gauche puis droite). */
function fusedData(g: GameState, dataId: string): string {
  const id = `fuse:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const faces = data.faces!;
  const text = faces.map((f) => (f.oracleText ?? "").split("\n").filter((l) => !/^Fuse\b/i.test(l)).join("\n").replaceAll(f.name, data.name)).join("\n");
  const typeLine = [...new Set(faces.map((f) => f.typeLine ?? ""))].join(" // ");
  g.cardData[id] = { ...data, id, oracleText: text, typeLine, manaCost: faces.map((f) => f.manaCost ?? "").join(""), faces: undefined };
  return id;
}

/** Grâce (702.103b) : les données d'Aura d'une carte lancée pour son coût de grâce (sans types ni sous-types de créature). */
function bestowData(g: GameState, dataId: string): string {
  const id = `bestow:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const [types] = data.typeLine.split(/\s+[—–-]\s+/);
  const typeLine = `${types!.replace(/\bCreature\s*/, "").trim()} — Aura`;
  const oracleText = `Enchant creature\n${data.oracleText}`;
  const { power: _p, toughness: _t, ...rest } = data;
  g.cardData[id] = { ...rest, id, typeLine, oracleText };
  return id;
}

/** Grâce (702.103e, f) : l'Aura cesse d'être « bestowed » et redevient une créature enchantement. */
function unbestow(g: GameState, card: CardInstance): void {
  if (!card.originalCardId) return;
  card.cardId = card.originalCardId;
  delete card.originalCardId;
  delete card.bestowed;
  log(g, null, `${cardName(g, card)} n'enchante plus rien : elle redevient une créature (grâce).`);
}

/** Les sous-types d'une ligne de type (après le tiret). */
function subtypesOf(typeLine: string): string[] {
  const part = typeLine.split(/\s+[—–-]\s+/)[1];
  return part ? part.split(/\s+/).filter(Boolean) : [];
}

/** Les données d'une carte lancée prototypée (702.160) : coût, couleur, valeur de mana, force et endurance du prototype. */
/** Salles (709.5) : une carte à deux moitiés qui partagent la ligne de type « Room ». */
export function isRoomData(d: CardData | undefined): boolean {
  return !!d && d.faces?.length === 2 && d.faces.every((f) => /\bRoom\b/.test(f.typeLine));
}

/**
 * Les caractéristiques d'une Salle sur le champ de bataille (709.5) : seulement le nom, le coût de mana et le texte des
 * portes déverrouillées, la ligne de type partagée. Données mises en cache par combinaison de portes.
 */
export function roomData(g: GameState, baseId: string, unlocked: [boolean, boolean]): string {
  const id = `salle:${baseId}:${unlocked.map((u) => (u ? 1 : 0)).join("")}`;
  if (g.cardData[id]) return id;
  const base = g.cardData[baseId]!;
  const faces = base.faces!;
  const costs = base.manaCost.split(" // ");
  const open = faces.map((f, i) => ({ f, cost: f.manaCost || costs[i] || "" })).filter((_, i) => unlocked[i]);
  const cost = open.map((o) => o.cost).join("");
  g.cardData[id] = {
    ...base,
    id,
    // Sans porte déverrouillée, la Salle n'a pas de nom (709.5) : le nom de la carte reste affiché.
    name: open.length > 0 ? open.map((o) => o.f.name).join(" // ") : base.name,
    typeLine: faces[0]!.typeLine,
    oracleText: open.map((o) => o.f.oracleText).join("\n"),
    manaCost: cost,
    manaValue: manaValueOfCost(cost),
    colors: colorsOfCost(cost),
    faces: undefined,
  };
  return id;
}

/** Donne à une Salle ses portes déverrouillées et les données de carte qui vont avec. */
function setRoomDoors(g: GameState, card: CardInstance, unlocked: [boolean, boolean]): void {
  const baseId = card.originalCardId ?? card.cardId;
  card.originalCardId = baseId;
  card.unlocked = unlocked;
  card.cardId = roomData(g, baseId, unlocked);
  card.faceIndex = 0;
}

/** Ce que coûte le déverrouillage d'une porte : son coût de mana, moins les réductions (Inquisitive Glimmer). */
export function unlockCost(g: GameState, card: CardInstance, door: 0 | 1): { cost: string; reduction: number } | null {
  const base = g.cardData[card.originalCardId ?? card.cardId];
  if (!isRoomData(base) || card.zone !== "battlefield" || card.unlocked?.[door]) return null;
  const cost = base!.faces![door]!.manaCost || base!.manaCost.split(" // ")[door] || "";
  return { cost, reduction: unlockReduction(g, card.controllerId) };
}

function prototypeData(g: GameState, dataId: string): string {
  const id = `proto:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const info = prototypeInfo(data);
  if (!info) return dataId;
  g.cardData[id] = { ...data, id, manaCost: info.cost, manaValue: manaValueOfCost(info.cost), colors: colorsOfCost(info.cost), power: info.power, toughness: info.toughness };
  return id;
}

/** Index du choix « enter as a copy » dans `choices` d'un sort de permanent. */
const COPY_CHOICE = -1;
/** Mutation : le propriétaire choisit de mettre la carte au-dessus ou au-dessous (702.140c). */
const MUTATE_CHOICE = -2;
/** Déchaîner, émeute : arriver avec un marqueur +1/+1 ou non. */
const ENTER_COUNTER_CHOICE = -3;


/** Les données d'un permanent fusionné : celles de la carte du dessus, avec les capacités de toutes ses cartes (702.140e). */
function mergedData(g: GameState, merged: NonNullable<CardInstance["merged"]>): string {
  const id = `mut:${merged.map((m) => `${m.cardId}@${m.faceIndex}`).join("|")}`;
  if (g.cardData[id]) return id;
  const faceOf = (m: (typeof merged)[number]) => {
    const d = g.cardData[m.cardId]!;
    const f = d.faces?.[m.faceIndex];
    return { d, f, text: f?.oracleText ?? d.oracleText };
  };
  const top = faceOf(merged[0]!);
  const base = top.d;
  g.cardData[id] = {
    ...base,
    id,
    oracleId: id,
    name: top.f?.name ?? base.name,
    manaCost: top.f?.manaCost ?? base.manaCost,
    typeLine: top.f?.typeLine ?? base.typeLine,
    oracleText: merged.map((m) => faceOf(m).text).filter(Boolean).join("\n"),
    keywords: [...new Set(merged.flatMap((m) => g.cardData[m.cardId]!.keywords))],
    ...(top.f?.power !== undefined ? { power: top.f.power, toughness: top.f.toughness } : {}),
  };
  delete g.cardData[id]!.faces;
  return id;
}

/** Fusionne le sort qui mute avec sa cible (702.140c) : un seul permanent, le même objet que la cible. */
function mergeOnto(g: GameState, spell: CardInstance, host: CardInstance, onTop: boolean): void {
  const own: NonNullable<CardInstance["merged"]> = host.merged ?? [{ cardId: host.cardId, faceIndex: host.faceIndex, ownerId: host.ownerId, isCommander: host.isCommander, isToken: host.isToken, self: true }];
  const added = { cardId: spell.cardId, faceIndex: spell.faceIndex, ownerId: spell.ownerId, isCommander: spell.isCommander, isToken: spell.isToken };
  const merged = onTop ? [added, ...own] : [...own, added];
  const name = cardName(g, spell);
  const hostName = cardName(g, host);
  removeFromZone(g, spell);
  delete g.cards[spell.instanceId];
  host.merged = merged;
  host.cardId = mergedData(g, merged);
  host.faceIndex = 0;
  host.timestamp = nextTimestamp(g);
  log(g, null, `${name} mute ${onTop ? "au-dessus" : "au-dessous"} de ${hostName} : ${cardName(g, host)} est fait de ${merged.length} cartes.`);
  emit(g, { type: "mutated", cardId: host.instanceId, controllerId: host.controllerId });
}

/**
 * Fusion (701.42, 712.4) : les deux cartes exilées deviennent un seul permanent, la carte résultat ; il arrive sur le champ de bataille
 * (c'est un nouvel objet). Comme un permanent muté, il part avec ses deux cartes.
 */
export function meldInto(g: GameState, a: CardInstance, b: CardInstance, data: CardData): CardInstance | undefined {
  g.cardData[data.id] ??= data;
  const first = moveCardTo(g, a.instanceId, "exile", "top");
  const second = moveCardTo(g, b.instanceId, "exile", "top");
  if (first.zone !== "exile" || second.zone !== "exile") return undefined;
  const entry = (c: CardInstance, self: boolean) => ({ cardId: c.cardId, faceIndex: c.faceIndex, ownerId: c.ownerId, isCommander: c.isCommander, isToken: c.isToken, ...(self ? { self: true } : {}) });
  const merged = [entry(first, true), entry(second, false)];
  removeFromZone(g, second);
  delete g.cards[second.instanceId];
  first.cardId = data.id;
  first.faceIndex = 0;
  first.merged = merged;
  const melded = moveCardTo(g, first.instanceId, "battlefield", "top", { controllerId: first.ownerId });
  log(g, null, `${g.cardData[merged[0]!.cardId]?.name ?? "?"} et ${g.cardData[merged[1]!.cardId]?.name ?? "?"} fusionnent en ${cardName(g, melded)}.`);
  return melded;
}

/** Un permanent fusionné quitte le champ de bataille : chacune de ses cartes va dans la même zone (702.140f) ; les jetons cessent d'exister. */
function splitMerged(g: GameState, card: CardInstance, to: Zone, position: "top" | "bottom" | number): void {
  const merged = card.merged!;
  delete card.merged;
  const self = merged.find((m) => m.self);
  if (self && /^(mut|meld):/.test(card.cardId)) {
    card.cardId = self.cardId;
    card.faceIndex = self.faceIndex;
  }
  for (const m of merged) {
    if (m.self || m.isToken || !g.players[m.ownerId]) continue;
    const c = newInstance(g, m.cardId, m.ownerId, to);
    c.isCommander = m.isCommander;
    c.revealedTo = HIDDEN_ORDERED_ZONES.has(to) ? [] : [...g.turnOrder];
    insertAt(zoneList(g, c), c.instanceId, to, position);
    log(g, null, `${cardName(g, c)} va ${zoneTo(to)}.`);
    if (to === "graveyard") emit(g, { type: "toGraveyard", playerId: c.ownerId, cardId: c.instanceId });
  }
}

function resolveTop(g: GameState, stackId?: CardInstanceId): void {
  const id = stackId ?? g.stack.at(-1)!;
  const card = g.cards[id]!;
  if (card.ability) return resolveAbility(g, card);
  const name = cardName(g, card);
  const typeLine = currentTypeLine(g, card);
  // Surveillance faite à la fin (Price of Fame) : les autres effets sont déjà appliqués.
  if (card.scry?.after && card.scry.done) {
    finishSpell(g, card);
    return;
  }
  if (/\b(Instant|Sorcery)\b/.test(typeLine)) {
    const effects = card.targets ? spellEffectsOf(g, card) : null;
    if (!effects || (effects.effects.length === 0 && !effects.modes)) {
      if (exileResolvedAdventure(g, card, `${name} se résout (appliquez son effet à la main).`)) return;
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} se résout et va au cimetière (appliquez son effet à la main).`);
      return;
    }
    const targets = card.targets!;
    const legal = targets.map((t, i) => isLegalTarget(g, specAt(effects.targets, i)!, t, card.controllerId, card.instanceId));
    // Toutes ses cibles sont devenues invalides : le sort ne fait rien (règle 608.2b).
    if (targets.length > 0 && legal.every((ok) => !ok)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : il ne fait rien.`);
      return;
    }
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    if (!card.resolveAnnounced) log(g, null, `${name} se résout.`);
    delete card.resolveAnnounced;
    applySpellEffects(g, card, withModes(effects, card), targets, legal);
    if (effects.unknown.length > 0) {
      log(g, null, `À appliquer à la main pour ${name} : « ${effects.unknown.join(" ")} »`);
    }
    if (lateSurveilPending(g.cards[id])) return;
    if (g.cards[id]?.zone === "stack") finishSpell(g, g.cards[id]!);
  } else {
    // Grâce (702.103e) : cible illégale → le sort cesse d'être une Aura et se résout comme une créature.
    if (card.bestowed) {
      const d = g.cardData[card.cardId];
      const spec = d ? auraTarget(currentTypeLine(g, card), d.oracleText) : null;
      const t = card.targets?.[0];
      if (!spec || !t || !isLegalTarget(g, spec, t, card.controllerId, id)) {
        unbestow(g, card);
        card.targets = [];
      }
    }
    // Une aura dont la cible est devenue invalide va au cimetière (règle 608.3b).
    const data0 = g.cardData[card.cardId];
    const aura = card.targets?.length && data0 ? auraTarget(typeLine, data0.faces?.[card.faceIndex]?.oracleText ?? data0.oracleText) : null;
    const host = aura ? card.targets![0]! : null;
    if (aura && host && !isLegalTarget(g, aura, host, card.controllerId, id)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : elle va au cimetière.`);
      return;
    }
    // Mutation (702.140b, c) : cible toujours légale → le propriétaire choisit dessus ou dessous, puis les cartes fusionnent ;
    // sinon le sort cesse de muter et arrive comme une créature.
    const mutateOn = card.castAlt === "mutate" && card.targets?.[0]?.kind === "card" ? card.targets[0] : undefined;
    if (mutateOn && isLegalTarget(g, mutateTarget(), mutateOn, card.ownerId, id)) {
      const pick = card.choices?.[MUTATE_CHOICE];
      const host = g.cards[mutateOn.id]!;
      if (!pick) {
        card.cardChoice = { index: MUTATE_CHOICE, options: [`${WORD_OPTION}Au-dessus`, `${WORD_OPTION}Au-dessous`], min: 1, max: 1, label: `Mets ${name} au-dessus ou au-dessous de ${cardName(g, host)}`, playerId: card.ownerId };
        return;
      }
      mergeOnto(g, card, host, pick[0] === `${WORD_OPTION}Au-dessus`);
      return;
    }
    if (mutateOn) delete card.targets;
    // « You may have ~ enter as a copy of … » (Clone, Sakashima) : son contrôleur choisit d'abord la créature copiée.
    const asCopy = !card.faceDown && g.settings.enforceRules ? enterAsCopyOf(g.cardData[card.cardId], card.faceIndex) : undefined;
    let copyDataId: string | undefined;
    // 616.1c : avec Essence of the Wild, la créature arrive de toute façon en copie d'Essence (appliquée en dernier, elle l'emporte) : pas de question.
    const start = { controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex };
    const forcedCopy = !!asCopy && entryEffects(g, card).some((r) => r.tier === "copy" && r.applies(start));
    if (asCopy && !forcedCopy) {
      const chosen = card.choices?.[COPY_CHOICE];
      if (!chosen) {
        const options = asCopy.exileCounter
          ? // The Master, Formed Anew : une carte de créature en exil (face visible) avec ce marqueur.
            Object.values(g.cards)
              .filter((c) => c.zone === "exile" && !c.faceDown && (c.counters[asCopy.exileCounter!] ?? 0) > 0 && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))
              .map((c) => c.instanceId)
          : Object.values(g.cards)
              .filter((c) => c.zone === "battlefield" && c.instanceId !== card.instanceId && (asCopy.filter ? matchesPermanent(g, c, asCopy.filter, card.controllerId) : isCreature(g, c)) && (!asCopy.yours || c.controllerId === card.controllerId) && (!asCopy.opponents || c.controllerId !== card.controllerId))
              .map((c) => c.instanceId);
        if (options.length > 0) {
          card.cardChoice = { index: COPY_CHOICE, options, min: 0, max: 1, label: `Choisis la créature que ${name} copie en arrivant (ou aucune)` };
          log(g, null, `${g.players[card.controllerId]!.name} choisit si ${name} arrive en copie d'une créature.`);
          return;
        }
      } else if (chosen[0]) {
        const copied = g.cards[chosen[0]];
        if (copied && (copied.zone === "battlefield" || (asCopy.exileCounter && copied.zone === "exile"))) {
          // Une carte en exil : ses valeurs imprimées (707.2).
          const values = copied.zone === "battlefield" ? copiable(g, copied) : { dataId: copied.cardId, faceIndex: copied.faceIndex };
          copyDataId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, asCopy.keepOthers, asCopy.vehicleCrew);
          if (asCopy.except) copyDataId = copyDataWith(g, copyDataId, 0, asCopy.except);
          // Spark Double : un marqueur en plus selon ce qu'est la copie (+1/+1 pour une créature, loyauté pour un planeswalker).
          if (asCopy.except?.extraX && (card.xValue ?? 0) > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: asCopy.except.extraX, n: card.xValue! }];
          if (asCopy.except?.extraCounters) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: 1, ifType: "Creature" }, { kind: "loyalty", n: 1, ifType: "Planeswalker" }];
          log(g, null, `${name} arrive en copie de ${cardName(g, copied)}.`);
        }
      }
    }
    // Déchaîner (702.98a), émeute (702.136a) : son contrôleur choisit d'avoir le marqueur +1/+1 (ou, pour l'émeute, la célérité).
    const optional = !card.faceDown && g.settings.enforceRules ? entersWithCounters(g.cardData[copyDataId ?? card.cardId], card.faceIndex).find((e) => e.condition === "chosen" || e.condition === "riot") : undefined;
    if (optional) {
      const pick = card.choices?.[ENTER_COUNTER_CHOICE];
      const yes = `${WORD_OPTION}Avec un marqueur +1/+1`;
      if (!pick) {
        card.cardChoice = { index: ENTER_COUNTER_CHOICE, options: [yes, `${WORD_OPTION}${optional.condition === "riot" ? "Avec la célérité" : "Sans marqueur"}`], min: 1, max: 1, label: `${name} arrive-t-elle avec un marqueur +1/+1 ?` };
        return;
      }
      card.enterWithCounter = pick[0] === yes;
    }
    const evoked = card.evoked;
    const castAlt = card.castAlt;
    // Imminence (702.176a) : il arrive avec N marqueurs de temps (remplacement, avant toute capacité d'arrivée).
    const impending = castAlt === "impending" ? impendingInfo(g.cardData[card.cardId], card.faceIndex) : null;
    if (impending) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "time", n: impending.count }];
    // Évoquée : elle se sacrifie en arrivant (une capacité déclenchée, en même temps que les siennes).
    // Blitz (702.152a) : « When this creature dies, draw a card » tant qu'elle reste sur le champ de bataille.
    const granted = [...(evoked ? [EVOKE_TRIGGER] : []), ...(castAlt === "blitz" ? [BLITZ_TRIGGER] : [])];
    const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: card.controllerId, copyDataId, ...(asCopy?.tapped && copyDataId ? { tapped: true } : {}), ...(granted.length > 0 ? { grantAbilities: granted } : {}), ...(card.faceDown ? { faceDown: true } : {}) });
    // Cursed Mirror : la copie dure jusqu'à la fin du tour (redevient elle-même au nettoyage, comme `becomeCopy`).
    if (asCopy?.untilEndOfTurn && copyDataId && entered.zone === "battlefield" && entered.copyBaseId) entered.tempCopyRevert ??= entered.copyBaseId;
    // Précipitation (702.109a) et blitz (702.152a) : célérité, puis renvoyée en main (ou sacrifiée) au début de la prochaine étape de fin.
    // Distorsion (702.185a) : exilé à la prochaine étape de fin ; son propriétaire peut le lancer plus tard, pour son coût normal.
    // Imminence : pas une créature tant qu'il a un marqueur de temps (statique lu sur la ligne « Impending ») ; un marqueur retiré à chaque étape de fin.
    if (impending && entered.zone === "battlefield") {
      entered.impending = true;
      grantAbilityText(g, entered, "At the beginning of your end step, remove a time counter from ~.", { type: "forever" });
    } else if (entered.zone === "battlefield") delete entered.impending;
    if (castAlt === "warp" && entered.zone === "battlefield") {
      entered.warped = g.turn.number;
      addDelayedAction(g, { action: "exile", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    } else delete entered.warped;
    if ((castAlt === "dash" || castAlt === "blitz") && entered.zone === "battlefield") {
      addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      addDelayedAction(g, { action: castAlt === "dash" ? "returnHand" : "sacrifice", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    }
    if (host?.kind === "card") {
      entered.attachedTo = host.id;
      entered.timestamp = nextTimestamp(g);
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    } else if (host?.kind === "player") {
      entered.attachedPlayer = host.id;
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    }
    const data = g.cardData[card.cardId];
    const manual = data && !card.faceDown && cardSupport(data).level !== "full";
    log(g, null, `${name} se résout et arrive sur le champ de bataille${manual ? " (ses capacités sont à gérer à la main)" : ""}.`);
  }
}

/**
 * Paie un coût de mana avec la réserve, en engageant des sources de mana
 * quand il en manque. `extraGeneric` : taxe (positive) ou réduction (négative).
 */
function payMana(
  g: GameState,
  actor: PlayerState,
  costText: string,
  x: number,
  extraGeneric: number,
  excludeId: CardInstanceId | undefined,
  what: string,
  spell?: { typeLine: string; oracleText: string; ability?: boolean; commander?: boolean },
  payWith?: ManaSource[],
): { spent: ManaType[]; life: number; riders: NonNullable<PlayerState["manaRiders"]> } {
  const cost = parseManaCost(costText);
  const xCost = /\{X\}/i.test(costText);
  // Le mana réservé (Primal Beyond…) compte seulement pour les sorts du bon type.
  const usable = () => (actor.restrictedMana ?? []).filter((r) => restrictionFits(r, spell, xCost));
  const poolWith = () => {
    const pool = { ...actor.manaPool };
    for (const r of usable()) pool[r.mana] += 1;
    return pool;
  };
  // Règles 601.2g-h : le joueur choisit lui-même les sources qu'il engage ; son choix n'est jamais complété
  // par le moteur (le mana en trop reste dans sa réserve jusqu'à la fin de l'étape).
  const manual = payWith !== undefined && payWith.length > 0;
  if (paymentRecorder) {
    const net = extraGeneric < 0 ? reduceGenericCost(costText, -extraGeneric) : extraGeneric > 0 ? `${costText}{${extraGeneric}}` : costText;
    paymentRecorder.cost = net.replace(/\{X\}/gi, `{${x}}`);
  }
  if (manual) {
    for (const src of payWith!) {
      const card = getCard(g, src.cardId);
      if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Tu ne peux engager que tes propres permanents pour payer.");
      if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
      if (card.instanceId === excludeId) throw new ActionError(`${cardName(g, card)} s'engage déjà pour le coût de la capacité : il ne peut pas aussi produire du mana.`);
      const choice = src.choice ?? 0;
      if (!cardManaOptions(g, card)[choice]) throw new ActionError(`${cardName(g, card)} ne produit pas ce mana : ajoute-le à la main.`);
      const only = cardManaRestrictions(g, card)[choice];
      if (only && !restrictionFits(only, spell, xCost)) throw new ActionError(`Le mana de ${cardName(g, card)} ne peut pas payer ${what}.`);
      tapForMana(g, actor, card, choice);
    }
  }
  let payment = payFromPool(poolWith(), cost, x, extraGeneric);
  // Essai sans copie : si même toutes les sources possibles ne suffisent pas, le paiement automatique échouera
  // (il n'engage que ces sources-là) ; inutile de les engager une à une.
  if (!payment.ok && !manual && g === dryState && manaSurelyShort(g, actor, poolWith(), cost, x, extraGeneric, excludeId ?? "", spell, xCost)) {
    throw new ActionError(`Pas assez de mana pour ${what}.`);
  }
  while (!payment.ok) {
    const source = manual ? null : findManaSource(g, actor, payment.need, excludeId ?? "", spell, xCost);
    if (source) paymentRecorder?.sources.push({ cardId: source.card.instanceId, choice: source.choice });
    if (!source) {
      const missing = payment.need.kind === "color" ? payment.need.options.map((m) => `{${m}}`).join(" ou ") : "du mana";
      throw new ActionError(`Pas assez de mana pour ${what} : il manque ${missing}.`);
    }
    tapForMana(g, actor, source.card, source.choice);
    payment = payFromPool(poolWith(), cost, x, extraGeneric);
  }
  // Le mana réservé est dépensé en premier.
  const reserved = usable();
  const before = poolWith();
  const newPool = { ...actor.manaPool };
  const riders: NonNullable<PlayerState["manaRiders"]> = [];
  for (const m of MANA_TYPES) {
    const used = before[m] - payment.pool[m];
    const fromReserved = Math.min(used, reserved.filter((r) => r.mana === m).length);
    newPool[m] -= used - fromReserved;
    // Opal Palace, Study Hall : pour le commandant, le mana qui porte un effet sert d'abord ; pour un autre coût,
    // le joueur garde ce mana-là tant qu'il en a d'autre de la même couleur.
    if (actor.manaRiders?.some((r) => r.mana === m)) {
      const mine = actor.manaRiders.filter((r) => r.mana === m);
      const creatureSpell = !!spell && !spell.ability && /\bCreature\b/.test(spell.typeLine);
      const spentRiders = spell?.commander ? Math.min(used - fromReserved, mine.length) : Math.max(0, mine.length - newPool[m]);
      const gone = mine.slice(0, spentRiders);
      if (spell?.commander) riders.push(...gone.filter((r) => r.rider !== "creatureHaste"));
      // Arena of Glory : le mana qui donne la célérité sert d'abord pour un sort de créature (approximation : le joueur ne choisit pas quel mana il dépense).
      const hasty = creatureSpell ? mine.filter((r) => r.rider === "creatureHaste").slice(0, Math.max(0, used - fromReserved)) : [];
      if (hasty.length > 0) {
        riders.push(...hasty);
        actor.manaRiders = actor.manaRiders.filter((r) => !hasty.includes(r));
      }
      actor.manaRiders = actor.manaRiders.filter((r) => !gone.includes(r));
    }
    let left = fromReserved;
    actor.restrictedMana = (actor.restrictedMana ?? []).filter((r) => {
      if (left > 0 && r.mana === m && reserved.includes(r)) {
        left--;
        return false;
      }
      return true;
    });
  }
  actor.manaPool = newPool;
  if (actor.manaRiders?.length === 0) delete actor.manaRiders;
  if (payment.life > 0) payLife(g, actor, payment.life);
  return { spent: payment.spent, life: payment.life, riders };
}

/** Dépenser N (700.14) : le mana dépensé ce tour pour lancer des sorts, et l'événement qui fait passer les seuils. */
function noteManaSpentCasting(g: GameState, actor: PlayerState, spent: number): void {
  if (spent <= 0) return;
  const before = actor.manaSpentCasting?.turn === g.turn.number ? actor.manaSpentCasting.amount : 0;
  actor.manaSpentCasting = { turn: g.turn.number, amount: before + spent };
  emit(g, { type: "manaSpentCasting", playerId: actor.id, before, after: before + spent });
}

/** Enregistreur du paiement automatique, actif seulement pendant `suggestPayment`. */
let paymentRecorder: { sources: ManaSource[]; cost: string } | null = null;

/**
 * Proposition de paiement pour une action `castSpell` ou `activateAbility` (sans `payWith`) : les sources que le
 * paiement automatique engagerait, avec le coût réellement payé (réductions, taxes, X, coût alternatif ou
 * d'évocation compris). Le moteur joue l'action sur une copie de l'état, qui n'est pas modifié. `null` si l'action
 * est refusée (mana insuffisant, mauvaise cible…) ; `sources` vide quand la réserve suffit.
 */
export function suggestPayment(state: GameState, playerId: PlayerId, action: GameAction): { sources: ManaSource[]; cost: string } | null {
  const draft = cloneState(state);
  const recorder = { sources: [] as ManaSource[], cost: "" };
  paymentRecorder = recorder;
  try {
    const actor = getPlayer(draft, playerId);
    if (action.type !== "castSpell" && action.type !== "activateAbility") return null;
    handlers[action.type](draft, actor, { ...action, payWith: undefined } as never);
    return recorder;
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  } finally {
    paymentRecorder = null;
  }
}

/**
 * Couche 2 (613.1b) : chaque permanent a pour contrôleur celui que désignent les effets de contrôle, dans l'ordre du
 * moteur de couches, sinon celui de son arrivée. À appeler après chaque ajout ou fin d'effet.
 */
function syncControl(g: GameState): void {
  for (const card of Object.values(g.cards)) if (card.zone === "battlefield") card.baseControllerId ??= card.controllerId;
  pruneContinuousEffects(g);
  for (const [id, playerId] of effectiveControllers(g)) {
    const card = g.cards[id];
    if (!card || card.controllerId === playerId) continue;
    const p = g.players[playerId];
    if (!p) continue;
    if (p.hasConceded) {
      // 800.4c : l'effet de contrôle a pris fin et le contrôleur par défaut a quitté la partie : le permanent est exilé.
      if (g.settings.enforceRules && !g.players[card.controllerId]?.hasConceded) {
        log(g, null, `${cardName(g, card)} est exilé : son contrôleur par défaut, ${p.name}, a quitté la partie (800.4c).`);
        moveCardTo(g, card.instanceId, "exile", "top");
      }
      continue;
    }
    setController(g, card, playerId);
  }
}

/** Un effet de contrôle (couche 2) donne le permanent à ce joueur, puis le contrôleur est recalculé. */
export function giveControl(g: GameState, card: CardInstance, playerId: PlayerId, duration: EffectDuration = { type: "forever" }): void {
  // 800.4b : un objet ne passe pas sous le contrôle d'un joueur qui a quitté la partie.
  if (g.players[playerId]?.hasConceded) return;
  card.baseControllerId ??= card.controllerId;
  addContinuousEffect(g, { layer: 2, duration, affected: [card.instanceId], mod: { kind: "control", playerId } });
  syncControl(g);
}

/** Tempête (702.40) : nombre de sorts lancés ce tour-ci par tous les joueurs. */
function spellsCastThisTurn(g: GameState): number {
  return Object.values(g.players).reduce((n, p) => n + (p.spellsCast?.turn === g.turn.number ? p.spellsCast.count : 0), 0);
}

/** Le permanent passe sous le contrôle d'un autre joueur (il a de nouveau le mal d'invocation). */
function setController(g: GameState, card: CardInstance, playerId: PlayerId): void {
  if (card.controllerId === playerId) return;
  removeFromZone(g, card);
  const previous = card.controllerId;
  card.controllerId = playerId;
  card.summoningSick = true;
  card.echoDue = true;
  if (g.combat) {
    removeAttacker(g.combat, card.instanceId);
    delete g.combat.blockers[card.instanceId];
  }
  g.players[playerId]!.zones.battlefield.push(card.instanceId);
  log(g, null, `${g.players[playerId]!.name} prend le contrôle de ${cardName(g, card)}.`);
  emit(g, { type: "controlChanged", cardId: card.instanceId, controllerId: playerId, previousControllerId: previous });
}

/** Payer des points de vie (une perte de points de vie). */
/** « … unless you control two or more basic lands », « you may reveal … / pay 2 life. If you don't, it enters tapped. » */
function entersUntapped(g: GameState, card: CardInstance, choice: boolean): boolean {
  const s = entersTappedStatic(g.cardData[card.cardId], card.faceIndex);
  if (!s) return false;
  const player = g.players[card.controllerId]!;
  if (s.unlessBasics !== undefined) {
    const basics = player.zones.battlefield.filter((id) => id !== card.instanceId && /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
    return basics >= s.unlessBasics;
  }
  if (s.unlessOpponents !== undefined) {
    return g.turnOrder.filter((id) => id !== player.id && !g.players[id]!.hasConceded && !areTeammates(g, id, player.id)).length >= s.unlessOpponents;
  }
  if (s.unlessOpponentLands !== undefined) {
    const lands = g.turnOrder
      .filter((id) => id !== player.id && !g.players[id]!.hasConceded && !areTeammates(g, id, player.id))
      .reduce((n, id) => n + g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(currentTypeLine(g, g.cards[c]!))).length, 0);
    return lands >= s.unlessOpponentLands;
  }
  if (s.unlessControl) {
    const types = s.unlessControl;
    return player.zones.battlefield.some((id) => id !== card.instanceId && types.some((t) => new RegExp(`\\b${t}\\b`).test(currentTypeLine(g, g.cards[id]!))));
  }
  if (s.unlessOthersOfType) {
    const { type, atLeast } = s.unlessOthersOfType;
    return player.zones.battlefield.filter((id) => id !== card.instanceId && new RegExp(`\\b${type}\\b`).test(currentTypeLine(g, g.cards[id]!))).length >= atLeast;
  }
  if (s.unlessLandsAtMost !== undefined || s.unlessLandsAtLeast !== undefined) {
    const lands = player.zones.battlefield.filter((id) => id !== card.instanceId && /\bLand\b/.test(currentTypeLine(g, g.cards[id]!))).length;
    return s.unlessLandsAtMost !== undefined ? lands <= s.unlessLandsAtMost : lands >= s.unlessLandsAtLeast!;
  }
  if (!choice) return false;
  const offer = entersUntappedChoice(g, player.id, card, card.faceIndex);
  if (!offer?.possible) return false;
  if (offer.life) {
    payLife(g, player, offer.life);
    log(g, player.id, `${player.name} paie ${offer.life} points de vie : ${cardName(g, card)} arrive dégagé.`);
    return true;
  }
  if (offer.reveal) {
    const lands = s.unlessRevealLand;
    const shown = player.zones.hand.find((id) => id !== card.instanceId && (lands ? lands.some((t) => new RegExp(`\\b${t}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) : typeLineHasCreatureType(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "", g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", offer.reveal!)));
    if (shown) log(g, player.id, `${player.name} révèle ${cardName(g, g.cards[shown]!)} : ${cardName(g, card)} arrive dégagé.`);
    return true;
  }
  return false;
}

export function payLife(g: GameState, actor: PlayerState, amount: number): void {
  // Règle 119.8 : un joueur dont les points de vie ne peuvent pas changer ne peut pas payer de PV.
  if (amount > 0 && lifeLocked(g, actor.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
  for (const p of lifeSharers(g, actor.id)) p.life -= amount;
  emit(g, { type: "lifeLoss", playerId: actor.id, amount });
}

/** « you may pay N {E} », « an amount of {E} equal to that permanent's mana value » : le nombre de {E} demandé (cible lue au début de la résolution). */
export function energyToPay(g: GameState, amount: Amount, targets: Target[], legal: boolean[], card?: CardInstance): number {
  if (typeof amount === "number") return amount;
  if (typeof amount === "object" && "q" in amount && "eventManaValue" in amount.q) {
    const e = card?.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    return e ? (g.cardData[e.cardId]?.manaValue ?? 0) : 0;
  }
  if (typeof amount === "object" && "q" in amount && "manaValueOf" in amount.q) {
    const t = targets[amount.q.manaValueOf];
    const c = legal[amount.q.manaValueOf] && t && t.kind !== "player" ? g.cards[t.id] : undefined;
    return c ? (g.cardData[c.cardId]?.manaValue ?? 0) : 0;
  }
  return 0;
}

/**
 * Énergie (107.14, 122.1b) : « you get {E} ». Aether Refinery (« twice that many ») et Izzet Generatorium (« that many plus one ») remplacent
 * le nombre reçu (614.1a) ; quand l'ordre change le résultat, le joueur qui reçoit l'énergie choisit (616.1e). Rend le nombre reçu.
 */
export function gainEnergy(g: GameState, player: PlayerState, n: number): number {
  if (n <= 0 || playersCantGetCounters(g)) return 0;
  const effects: Replacement<{ n: number }>[] = [];
  for (const id of player.zones.battlefield) {
    const source = g.cards[id]!;
    staticsOf(g, source).forEach((s, i) => {
      if (s.kind !== "energyModify") return;
      effects.push({
        id: `energyModify:${id}:${i}`,
        label: `${cardName(g, source)} : ${s.plusOne ? "un {E} de plus" : "deux fois plus de {E}"}`,
        applies: (e) => e.n > 0,
        apply: (e) => ({ n: s.plusOne ? e.n + 1 : e.n * 2 }),
      });
    });
  }
  const got = effects.length ? resolveReplacements({ n }, effects, { score: (e) => -e.n, chooser: { playerId: player.id, what: "Énergie reçue" } }).event.n : n;
  player.counters.energy = (player.counters.energy ?? 0) + got;
  return got;
}

/** Paie N marqueurs d'énergie (107.14) et les compte pour « {E} you've paid or lost this turn » (Blaster Hulk, Izzet Generatorium). */
export function spendEnergy(g: GameState, player: PlayerState, n: number): void {
  if (n <= 0) return;
  if ((player.counters.energy ?? 0) < n) throw new ActionError(`Tu n'as pas assez de marqueurs d'énergie (${n} requis).`);
  setPlayerCounter(player, "energy", (player.counters.energy ?? 0) - n);
  const before = player.energySpent?.turn === g.turn.number ? player.energySpent.amount : 0;
  player.energySpent = { turn: g.turn.number, amount: before + n };
}

/** Les marqueurs d'énergie payés ou perdus par ce joueur ce tour. */
export function energySpentThisTurn(g: GameState, player: PlayerState | undefined): number {
  return player?.energySpent?.turn === g.turn.number ? player.energySpent.amount : 0;
}

function setPlayerCounter(player: PlayerState, kind: string, value: number): void {
  if (value > 0) player.counters[kind] = value;
  else delete player.counters[kind];
}

/**
 * Active une capacité d'un permanent (ou d'une carte du cimetière) : vérifie
 * le moment et les cibles, paie le coût, puis met la capacité sur la pile
 * (ou l'applique tout de suite pour une capacité de mana).
 */
/** Évocation : la capacité déclenchée donnée au permanent évoqué. */
const EVOKE_TRIGGER = "When this permanent enters, sacrifice this permanent.";
const BLITZ_TRIGGER = "When this creature dies, draw a card.";

/** Sacrifie un permanent (« Whenever you sacrifice… » se déclenche : Ashling). */
/** The Toymaker's Trap : clés des choix (`step` 0 : le nombre secret, 1 : l'adversaire, 2 : sa réponse) ; la clé 0 est cachée aux autres joueurs. */
export function secretNumberKey(index: number, step: 0 | 1 | 2): number {
  return -(55000 + index * 10 + step);
}

/** La capacité déclenchée en cours de résolution : son contrôleur (The Master, Multiplied), ou `undefined`. */
let resolvingTriggerController: PlayerId | undefined;

/**
 * The Master, Multiplied : « Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control. »
 * Vrai si la capacité déclenchée qui se résout ne peut pas sacrifier ou exiler ce jeton.
 */
function tokenShielded(g: GameState, card: CardInstance): boolean {
  if (!resolvingTriggerController || card.zone !== "battlefield" || !card.isToken || card.controllerId !== resolvingTriggerController || !isCreature(g, card)) return false;
  const shielded = g.players[card.controllerId]!.zones.battlefield.some((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "triggersSpareTokens"));
  if (shielded) log(g, null, `${cardName(g, card)} reste sur le champ de bataille : une capacité déclenchée de son contrôleur ne peut pas sacrifier ou exiler ses jetons de créature.`);
  return shielded;
}

export function sacrificePermanent(g: GameState, card: CardInstance): void {
  if (tokenShielded(g, card)) return;
  const event: TriggerEvent = {
    type: "sacrificed",
    cardId: card.instanceId,
    controllerId: card.controllerId,
    dataId: card.cardId,
    faceIndex: card.faceIndex,
    isToken: card.isToken,
    typeLine: currentTypeLine(g, card),
  };
  moveCardTo(g, card.instanceId, "graveyard", "top");
  emit(g, event);
}

/** X d'un « unless … pays {X}, where X is this creature's power » : la force actuelle de la source (ou imprimée si elle est partie). */
export function unlessX(g: GameState, sourceId: CardInstanceId): number {
  const source = g.cards[sourceId];
  if (!source) return 0;
  if (source.zone === "battlefield") return Math.max(0, creatureStats(g, source).power);
  return Math.max(0, parseInt(g.cardData[source.cardId]?.power ?? "0", 10) || 0);
}

/** Dégage un permanent ; « Whenever ~ becomes untapped » (Daring Thief) se déclenche s'il était engagé. */
/** Engage un permanent et signale qu'il « devient engagé » (emblème de Tezzeret). */
export function tapCard(g: GameState, card: CardInstance, forMana = false): void {
  if (card.tapped) return;
  card.tapped = true;
  emit(g, { type: "tapped", cardId: card.instanceId, controllerId: card.controllerId, ...(forMana ? { forMana: true } : {}) });
}

/**
 * Dégage un permanent. 122.1g : s'il porte un marqueur d'étourdissement, il reste engagé et perd un de ces marqueurs
 * (`ignoreStun` : correction manuelle d'un joueur, qui n'est pas un dégagement du jeu).
 */
/** « …doesn't untap for as long as you control ~ / ~ remains tapped » : la source tient encore le permanent (les retenues périmées sont retirées). */
function untapHeld(g: GameState, card: CardInstance): boolean {
  if (!card.untapHold) return false;
  card.untapHold = card.untapHold.filter((h) => {
    const src = g.cards[h.source];
    return src?.zone === "battlefield" && (h.mode === "control" ? src.controllerId === h.controllerId : src.tapped);
  });
  if (card.untapHold.length === 0) {
    delete card.untapHold;
    return false;
  }
  return true;
}

export function untap(g: GameState, card: CardInstance, options?: { ignoreStun?: boolean }): void {
  if (!card.tapped) return;
  if (!options?.ignoreStun && (card.counters.stun ?? 0) > 0) {
    // 122.1d : l'action de dégager est remplacée par le retrait d'un marqueur ; s'il ne peut pas être retiré (Fear of Sleep Paralysis), le permanent reste engagé.
    if (counterRemovalLocked(g, card, "stun")) {
      log(g, null, `${cardName(g, card)} reste engagé : ses marqueurs d'étourdissement ne peuvent pas être retirés.`);
      return;
    }
    if (card.counters.stun! > 1) card.counters.stun!--;
    else delete card.counters.stun;
    log(g, null, `${cardName(g, card)} reste engagé : un marqueur d'étourdissement est retiré.`);
    return;
  }
  card.tapped = false;
  // The Pandorica : le permanent hors phase revient quand elle se dégage.
  releasePhased(g, card);
  emit(g, { type: "untapped", cardId: card.instanceId, ...(g.turn.step === "untap" && card.controllerId === g.turn.activePlayerId ? { untapStep: true } : {}) });
}

/** Les points de vie de ce joueur (ou de son équipe, s'ils sont partagés) ne peuvent pas changer (Teferi's Protection). */
/** Âme liée (702.95b) : la créature appariée, tant que les deux sont sur le champ de bataille sous le contrôle du même joueur. */
export function pairedPartner(g: GameState, card: CardInstance): CardInstance | undefined {
  const other = card.pairedWith ? g.cards[card.pairedWith] : undefined;
  if (!other || card.zone !== "battlefield" || other.zone !== "battlefield" || other.controllerId !== card.controllerId || other.pairedWith !== card.instanceId || !isCreature(g, card) || !isCreature(g, other)) return undefined;
  return other;
}

function lifeLocked(g: GameState, playerId: PlayerId): boolean {
  return lifeSharers(g, playerId).some((p) => p.untilNextTurn?.lifeCantChange);
}

/**
 * Met des permanents hors phase (règle 702.26) : ils restent les mêmes objets mais
 * sont traités comme s'ils n'existaient pas, sans quitter le champ de bataille (rien
 * ne se déclenche). Ce qui leur est attaché part avec eux (hors phase « indirecte »).
 */
export function phaseOut(g: GameState, cards: CardInstance[]): void {
  const done: CardInstance[] = [];
  const out = (c: CardInstance, indirect: boolean) => {
    if (c.zone !== "battlefield") return;
    removeFromZone(g, c);
    c.zone = "phasedOut";
    g.players[c.controllerId]!.zones.phasedOut.push(c.instanceId);
    if (indirect) c.phasedOutIndirectly = true;
    else delete c.phasedOutIndirectly;
    // Une créature hors phase est retirée du combat (règle 506.4).
    if (g.combat) {
      removeAttacker(g.combat, c.instanceId);
      delete g.combat.blockers[c.instanceId];
      g.combat.blocked = g.combat.blocked.filter((id) => id !== c.instanceId);
    }
    done.push(c);
    for (const other of Object.values(g.cards)) {
      if (other.attachedTo === c.instanceId) out(other, true);
    }
  };
  for (const c of cards) out(c, false);
  if (done.length === 0) return;
  for (const c of done) emit(g, { type: "phasedOut", cardId: c.instanceId });
  const names = done.filter((c) => !c.phasedOutIndirectly).map((c) => cardName(g, c));
  const extra = done.length - names.length;
  log(g, null, `${names.join(", ")}${extra > 0 ? ` (et ${plural(extra, "carte attachée", "cartes attachées")})` : ""} ${done.length > 1 ? "passent" : "passe"} hors phase.`);
}

/** Les permanents hors phase de ces joueurs reviennent, avec ce qui leur était attaché (règle 502.1). */
function phaseIn(g: GameState, players: PlayerState[], only?: CardInstance[]): void {
  const back: CardInstance[] = [];
  const bring = (c: CardInstance) => {
    if (c.zone !== "phasedOut") return;
    removeFromZone(g, c);
    c.zone = "battlefield";
    g.players[c.controllerId]!.zones.battlefield.push(c.instanceId);
    delete c.phasedOutIndirectly;
    // Il est resté sous le même contrôle : pas de mal d'invocation (règle 302.6).
    delete c.summoningSick;
    back.push(c);
    for (const other of Object.values(g.cards)) {
      if (other.attachedTo === c.instanceId && other.zone === "phasedOut" && other.phasedOutIndirectly) bring(other);
    }
  };
  for (const p of players) {
    for (const id of [...p.zones.phasedOut]) {
      const c = g.cards[id]!;
      if (c.phasedOutIndirectly || (only ? !only.includes(c) : phaseHeld(g, c))) continue;
      delete c.phasedUntil;
      bring(c);
    }
  }
  if (back.length > 0) log(g, null, `${back.map((c) => cardName(g, c)).join(", ")} ${back.length > 1 ? "reviennent" : "revient"} (fin de la mise hors phase).`);
}

/** Hors phase tenu par sa source (Out of Time, The Moment, The Pandorica) : la durée n'est pas finie. */
function phaseHeld(g: GameState, c: CardInstance): boolean {
  const src = c.phasedUntil ? g.cards[c.phasedUntil.sourceId] : undefined;
  return !!src && src.zone === "battlefield" && (!c.phasedUntil!.whileTapped || !!src.tapped);
}

/** Psychic Paper (614.12-like « as … becomes attached ») : l'Équipement vient de s'attacher à une créature : son contrôleur choisit un nom et un type. */
export function noteAttached(g: GameState, equipment: CardInstance): void {
  if (!equipment.attachedTo || equipment.zone !== "battlefield") return;
  if (!staticsOf(g, equipment).some((s) => s.kind === "chooseNameTypeOnAttach")) return;
  const host = g.cards[equipment.attachedTo];
  if (!host || !isCreature(g, host)) return;
  g.nameTypeChoice = { cardId: equipment.instanceId, playerId: equipment.controllerId };
}

/** La durée d'une mise hors phase tenue par `source` est finie (elle quitte le champ de bataille, ou se dégage) : ces permanents reviennent. */
export function releasePhased(g: GameState, source: CardInstance): void {
  const held = Object.values(g.cards).filter((c) => c.zone === "phasedOut" && c.phasedUntil?.sourceId === source.instanceId && !phaseHeld(g, c));
  if (held.length === 0) return;
  phaseIn(g, [...new Set(held.map((c) => c.controllerId))].map((id) => g.players[id]!), held);
}

/** Le type choisi en arrivant : un type de créature (un mot), ou un type de carte (Cloud Key). */
function checkChosenType(what: "creature" | "card" | "color" | "option", value: string | undefined, options: string[] | null = null): string | undefined {
  if (value === undefined || value === "") return undefined;
  const v = value.trim();
  if (what === "option") {
    const found = options?.find((o) => o.toLowerCase() === v.toLowerCase());
    if (!found) throw new ActionError(`Choisis : ${(options ?? []).join(" ou ")}.`);
    return found;
  }
  if (what === "color") {
    const c = COLOR_LETTERS[v.toLowerCase()] ?? v.toUpperCase();
    if (!["W", "U", "B", "R", "G"].includes(c)) throw new ActionError("Choisis une couleur : W, U, B, R ou G.");
    if (options && !options.includes(c)) throw new ActionError(`Choisis une couleur parmi : ${options.join(", ")}.`);
    return c;
  }
  if (what === "card") {
    const t = v.toLowerCase();
    if (!["artifact", "creature", "enchantment", "instant", "sorcery"].includes(t)) throw new ActionError("Choisis : artifact, creature, enchantment, instant ou sorcery.");
    return t;
  }
  if (!/^[A-Za-z][A-Za-z'’-]*$/.test(v)) throw new ActionError("Type de créature invalide (un seul mot, en anglais : Elemental, Elf…).");
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
}

const COLOR_LETTERS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", blanc: "W", bleu: "U", noir: "B", rouge: "R", vert: "G" };

export const COMBAT_STEPS: TurnStep[] = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];

const PERMANENT_TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
const CARD_TYPE_WORDS = [...PERMANENT_TYPES, "instant", "sorcery", "kindred", "tribal"];

/** Condition entre deux permanents échangés (Role Reversal, Daring Thief, Puca's Mischief, Modify Memory). */
/** Nombre de cibles obligatoires : les dernières « up to one target » peuvent manquer. */
/**
 * « For each player, choose target … that player controls » (601.2c) : un joueur qui contrôle un permanent valide
 * doit en avoir un ciblé. Renvoie le nom du premier joueur oublié.
 */
function missingPerPlayerTarget(g: GameState, specs: TargetSpec[], chosen: Target[], actorId: PlayerId, sourceId: CardInstanceId): string | undefined {
  const spec = specs.find((s) => s.perPlayer && s.eachRequired);
  if (!spec) return undefined;
  const covered = new Set(chosen.filter((t) => t.kind === "card").map((t) => g.cards[t.id]?.controllerId));
  const missing = g.turnOrder.find(
    (pid) => !g.players[pid]!.hasConceded && !covered.has(pid) && g.players[pid]!.zones.battlefield.some((id) => isLegalTarget(g, spec, { kind: "card", id }, actorId, sourceId)),
  );
  return missing ? g.players[missing]!.name : undefined;
}

function requiredTargets(specs: { upTo?: boolean; anyNumber?: boolean }[]): number {
  let n = specs.length;
  while (n > 0 && (specs[n - 1]!.upTo || specs[n - 1]!.anyNumber)) n--;
  return n;
}

export function exchangeRelationHolds(g: GameState, a: CardInstance, b: CardInstance, relation: ExchangeRelation): boolean {
  const typesOf = (c: CardInstance, list: string[]) => {
    const data = g.cardData[c.cardId];
    const line = (data?.faces?.[c.faceIndex]?.typeLine ?? data?.typeLine ?? "").toLowerCase().split("—")[0]!;
    return list.filter((t) => new RegExp(`\\b${t}\\b`).test(line));
  };
  const shares = (list: string[]) => typesOf(a, list).some((t) => typesOf(b, list).includes(t));
  switch (relation) {
    case "differentPlayers":
      return a.controllerId !== b.controllerId;
    case "sharePermanentType":
      return shares(PERMANENT_TYPES);
    case "shareCardType":
      return shares(CARD_TYPE_WORDS);
    case "lesserManaValue":
      return (g.cardData[b.cardId]?.manaValue ?? 0) <= (g.cardData[a.cardId]?.manaValue ?? 0);
  }
}

function activateAbility(
  g: GameState,
  actor: PlayerState,
  cardId: CardInstanceId,
  index: number,
  targets: Target[],
  sacrificeId: CardInstanceId | undefined,
  color: ManaType | undefined,
  exileIds: CardInstanceId[] = [],
  crewIds: CardInstanceId[] = [],
  moreSacrificeIds: CardInstanceId[] = [],
  discardIds: CardInstanceId[] = [],
  tapIds: CardInstanceId[] = [],
  payWith?: ManaSource[],
  xPaid = 0,
): void {
  if (!g.settings.enforceRules) throw new ActionError("L'hôte n'applique pas les règles : gère cette capacité à la main.");
  const card = getCard(g, cardId);
  const ability = card.faceDown ? undefined : abilitiesOfCard(g, card).activated[index];
  if (!ability) throw new ActionError("Capacité inconnue.");
  // Au-delà des capacités imprimées : une capacité activée gagnée (couche 6), dont le texte suit la capacité sur la pile.
  const grantedActivation = index >= abilitiesOf(g.cardData[card.cardId], card.faceIndex).activated.length || lostPrintedAbilities(g, card) || textBoxOf(g, card) ? ability.text : undefined;
  const name = cardName(g, card);
  if (ability.zone === "battlefield") {
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError(`Tu ne contrôles pas ${name}.`);
    const mute = grantedTo(g, card).keywords;
    if (mute.includes(DETAINED) || mute.includes(CANT_ACTIVATE) || mute.includes(CANT_ACTIVATE_NONMANA)) throw new ActionError(`${name} ne peut pas activer de capacité : ses capacités activées ne peuvent pas être activées.`);
  } else if ((card.zone !== ability.zone && !(ability.commandZone && card.zone === "command" && card.isCommander)) || card.ownerId !== actor.id) {
    throw new ActionError(ability.zone === "hand" ? "Cette capacité s'active depuis ta main." : `Cette capacité s'active depuis ton cimetière.`);
  }
  // Moment : vitesse de rituel, ou dès qu'on a la priorité (les capacités de mana, à tout moment).
  if (ability.ownTurn && !isActivePlayer(g, actor.id)) throw new ActionError("Cette capacité ne s'active que pendant ton tour.");
  if (ability.notInCombat && COMBAT_STEPS.includes(g.turn.step)) throw new ActionError("Cette capacité ne s'active pas pendant le combat.");
  if (ability.beforeAttackers && !["untap", "upkeep", "draw", "main1", "beginCombat"].includes(g.turn.step)) {
    throw new ActionError("Cette capacité ne s'active que pendant ton tour, avant la déclaration des attaquants.");
  }
  if (ability.onlyUpkeep && g.turn.step !== "upkeep") throw new ActionError("Cette capacité ne s'active que pendant ton entretien.");
  if (ability.ifCommander && !controlsCommander(g, actor.id)) throw new ActionError("Il faut contrôler ton commandant pour activer cette capacité.");
  if (ability.ifAttached && !(card.attachedTo && g.cards[card.attachedTo]?.zone === "battlefield")) throw new ActionError(`${name} n'est attaché à aucune créature.`);
  if (ability.ifBlessing && !actor.citysBlessing) throw new ActionError("Il faut avoir la bénédiction de la cité pour activer cette capacité.");
  if (ability.maxSpeed && (actor.speed ?? 0) < 4) throw new ActionError("Vitesse maximale : il faut que ta vitesse soit de 4 pour activer cette capacité.");
  if (ability.activateIf && !staticConditionHolds(g, ability.activateIf, card)) throw new ActionError("La condition d'activation n'est pas remplie.");
  if (ability.ifControls) {
    const need = ability.ifControls;
    const have = actor.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, { ...need.filter, controller: "you" }, actor.id)).length;
    if (have < need.atLeast) throw new ActionError(`Il faut contrôler ${need.atLeast} ${permanentLabel({ ...need.filter, controller: undefined })} ou plus pour activer cette capacité.`);
  }
  if (!ability.mana) {
    if (ability.sorcery) assertSorceryTiming(g, actor, "activer cette capacité");
    else if (g.priority && !samePriorityUnit(g, g.priority.playerId, actor.id)) {
      throw new ActionError(`Attends d'avoir la priorité (c'est à ${g.players[g.priority.playerId]!.name}).`);
    }
  }
  const { cost } = ability;
  const loyaltyAbility = cost.loyalty !== undefined;
  const usedKey = loyaltyAbility ? -1 : index;
  const used = card.usedAbilities?.turn === g.turn.number ? card.usedAbilities.indices : [];
  if (loyaltyAbility ? used.filter((i) => i === usedKey).length >= loyaltyActivationsAllowed(g, card) : ability.oncePerTurn && used.includes(usedKey)) {
    throw new ActionError(loyaltyAbility ? `${name} a déjà activé ${loyaltyActivationsAllowed(g, card) > 1 ? "toutes ses capacités de loyauté permises" : "une capacité de loyauté"} ce tour.` : "Cette capacité s'active une seule fois par tour.");
  }
  if (ability.maxPerTurn && used.filter((i) => i === usedKey).length >= ability.maxPerTurn) throw new ActionError(`Cette capacité ne s'active pas plus de ${ability.maxPerTurn === 1 ? "une fois" : `${ability.maxPerTurn} fois`} par tour.`);
  if (cost.tap) {
    if (card.tapped) throw new ActionError(`${name} est déjà engagé.`);
    if (card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste") && !abilitiesAsThoughHaste(g, card.controllerId)) {
      throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
    }
  }
  // Umbral Mantle : {Q} dégage la créature équipée, qui doit donc être engagée (et ne plus avoir le mal d'invocation, 302.6).
  const untapHost = cost.untapAttached && card.attachedTo ? g.cards[card.attachedTo] : undefined;
  if (cost.untapAttached) {
    if (!untapHost || untapHost.zone !== "battlefield") throw new ActionError(`${name} n'est attaché à aucune créature.`);
    if (!untapHost.tapped) throw new ActionError(`${cardName(g, untapHost)} n'est pas engagé(e) : {Q} impossible.`);
    if (untapHost.summoningSick && isCreature(g, untapHost) && !hasKeyword(g, untapHost, "Haste") && !abilitiesAsThoughHaste(g, untapHost.controllerId)) {
      throw new ActionError(`${cardName(g, untapHost)} vient d'arriver : mal d'invocation.`);
    }
  }
  if (cost.loyaltyX && (card.counters["loyalty"] ?? 0) < xPaid) throw new ActionError(`${name} n'a pas assez de loyauté pour retirer ${xPaid} marqueurs.`);
  if (cost.loyalty !== undefined && cost.loyalty < 0 && (card.counters["loyalty"] ?? 0) < -cost.loyalty) {
    throw new ActionError(`${name} n'a pas assez de loyauté.`);
  }
  // War Room : autant de PV que de couleurs dans l'identité de couleur de ses commandants.
  const lifeCost = cost.lifeCommanderColors ? commanderColorCount(g, actor.id) : cost.life;
  if (lifeCost > 0 && actor.life < lifeCost) throw new ActionError(`Tu n'as pas assez de points de vie.`);
  const energyCost = cost.energyX ? xPaid : (cost.energy ?? 0);
  if (energyCost && (actor.counters.energy ?? 0) < energyCost) throw new ActionError(`Tu n'as pas assez de marqueurs d'énergie (${energyCost} requis).`);
  let sacrificed: CardInstance | undefined;
  let alsoSacrificed: CardInstance[] = [];
  if (cost.sacrifice) {
    const count = cost.sacrificeCount ?? 1;
    const label = permanentLabel(cost.sacrifice);
    if (!sacrificeId) throw new ActionError(count > 1 ? `Choisis ${count} permanents (${label}) à sacrifier.` : `Choisis un(e) ${label} à sacrifier.`);
    // Metalwork Colossus : plusieurs permanents, tous différents.
    const ids = [...new Set([sacrificeId, ...moreSacrificeIds])];
    if (ids.length !== count || moreSacrificeIds.length !== count - 1) throw new ActionError(`Choisis ${count} permanents différents (${label}) à sacrifier.`);
    const chosen = ids.map((id) => getCard(g, id));
    // 118 / 602.2 : sauf « another » ou « other », la source peut être l'un des permanents sacrifiés (Bolas's Citadel, Phyrexian Ghoul).
    for (const c of chosen) {
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || (c.instanceId === card.instanceId && (cost.sacrificeOther || cost.sacrificeSelf || cost.exileSelf)) || !matchesPermanent(g, c, cost.sacrifice, actor.id)) {
        throw new ActionError(`Il faut sacrifier ${count > 1 ? `${count} permanents (${label})` : `un(e) ${label}`} que tu contrôles.`);
      }
    }
    [sacrificed, ...alsoSacrificed] = chosen;
  }
  // Kethis : les cartes du cimetière à exiler, toutes différentes et autres que la source.
  let toExile: CardInstance[] = [];
  if (cost.xMin !== undefined && xPaid < cost.xMin) throw new ActionError(`X ne peut pas être inférieur à ${cost.xMin}.`);
  if (cost.exileFromGraveyard) {
    const { filter } = cost.exileFromGraveyard;
    const count = cost.exileFromGraveyard.countX ? xPaid : cost.exileFromGraveyard.count;
    const label = graveyardLabel(filter).replace(/^carte/, "cartes").replace(/ légendaire/, " légendaires");
    const spec = { label, graveyard: filter };
    const ids = [...new Set(exileIds)];
    if (ids.length !== count || ids.length !== exileIds.length) throw new ActionError(`Choisis ${count} ${count > 1 ? label : graveyardLabel(filter)} à exiler.`);
    toExile = ids.map((id) => getCard(g, id));
    if (toExile.some((c) => c.instanceId === card.instanceId || !isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, actor.id))) {
      throw new ActionError(`Il faut exiler ${count} ${count > 1 ? label : graveyardLabel(filter)}.`);
    }
  }
  // Fabrication (702.167a) : les matériaux, parmi ses autres permanents et les cartes de son cimetière.
  let materials: CardInstance[] = [];
  if (cost.craft) {
    const need = cost.craft;
    const ids = [...new Set(exileIds)];
    if (ids.length !== exileIds.length || ids.length < need.count || (need.exact && ids.length !== need.count)) throw new ActionError(`Fabrication : choisis ${need.label} à exiler.`);
    materials = ids.map((id) => getCard(g, id));
    for (const c of materials) {
      const where = c.zone === "battlefield" ? c.controllerId === actor.id : c.zone === "graveyard" && c.ownerId === actor.id;
      const typeLine = c.zone === "battlefield" ? currentTypeLine(g, c) : (g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "");
      const fits = need.subtype ? new RegExp(`\\b${need.subtype}\\b`).test(typeLine.split("—")[1] ?? "") : need.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine.split("—")[0]!));
      if (c.instanceId === card.instanceId || !where || c.faceDown || !fits) throw new ActionError(`${cardName(g, c)} ne peut pas servir à fabriquer ${name} (${need.label}).`);
    }
  }
  // Trading Post : les cartes de la main à défausser pour le coût.
  let toDiscard: CardInstance[] = [];
  // « Discard your hand » (Null Brooch) : toute la main ; « Discard a card at random » (Ogre Shaman) : tirée au hasard, sans choix.
  if (cost.discardHand) toDiscard = actor.zones.hand.map((id) => getCard(g, id));
  else if (cost.discardCards && cost.discardRandom) {
    if (actor.zones.hand.length < cost.discardCards) throw new ActionError(`Il faut ${plural(cost.discardCards, "carte")} en main à défausser au hasard.`);
    const hand = [...actor.zones.hand];
    g.rngState = shuffleInPlace(hand, g.rngState);
    toDiscard = hand.slice(0, cost.discardCards).map((id) => getCard(g, id));
  } else if (cost.discardCards) {
    const ids = [...new Set(discardIds)];
    if (ids.length !== cost.discardCards || ids.length !== discardIds.length) throw new ActionError(`Choisis ${plural(cost.discardCards, "carte")} de ta main à défausser.`);
    toDiscard = ids.map((id) => getCard(g, id));
    if (toDiscard.some((c) => c.zone !== "hand" || c.ownerId !== actor.id)) throw new ActionError("Choisis des cartes de ta main.");
    // Fauna Shaman : « Discard a creature card ».
    if (cost.discardType && toDiscard.some((c) => !new RegExp(`\\b${cost.discardType}\\b`, "i").test(g.cardData[c.cardId]?.typeLine ?? ""))) {
      throw new ActionError(`Il faut défausser une carte ${{ creature: "créature", land: "terrain", artifact: "artefact", enchantment: "enchantement", instant: "éphémère", sorcery: "rituel", planeswalker: "planeswalker" }[cost.discardType]!}.`);
    }
    // Krovikan Sorcerer, Sanctum Spirit : « Discard a nonblack / historic card ».
    if (cost.discardFilter && toDiscard.some((c) => !matchesCardInHand(g, c, cost.discardFilter!, actor.id))) {
      throw new ActionError(`Il faut défausser une carte ${permanentLabel(cost.discardFilter).replace(/ que tu contrôles$/, "")}.`);
    }
    // Lys Alana Scarblade : « Discard an Elf card ».
    if (cost.discardSubtype && toDiscard.some((c) => !typeLineHasCreatureType(g.cardData[c.cardId]?.typeLine ?? "", g.cardData[c.cardId]?.oracleText ?? "", cost.discardSubtype!))) {
      throw new ActionError(`Il faut défausser une carte ${cost.discardSubtype}.`);
    }
  }
  // Gix : « Discard X cards » : X est le nombre de cartes défaussées.
  if (cost.discardX) {
    const ids = [...new Set(discardIds)];
    if (ids.length !== discardIds.length) throw new ActionError("Choisis des cartes différentes à défausser.");
    toDiscard = ids.map((id) => getCard(g, id));
    if (toDiscard.some((c) => c.zone !== "hand" || c.ownerId !== actor.id)) throw new ActionError("Choisis des cartes de ta main.");
  }
  // Nullmage Shepherd, Voice of the Woods : des permanents dégagés qu'on contrôle, engagés pour le coût.
  let tapped: CardInstance[] = [];
  if (cost.tapOthers) {
    const { count, filter } = cost.tapOthers;
    const label = permanentLabel(filter).replace(/ que tu contrôles$/, "").replace(/ dégagé\(e\)$/, "");
    const ids = [...new Set(tapIds)];
    if (ids.length !== tapIds.length || ids.length !== count) throw new ActionError(`Choisis ${count} ${label} dégagé(e)s différents à engager.`);
    tapped = ids.map((id) => getCard(g, id));
    for (const c of tapped) {
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, filter, actor.id)) throw new ActionError(`Il faut engager des ${label} dégagé(e)s que tu contrôles.`);
      if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
      if (cost.tap && c.instanceId === card.instanceId) throw new ActionError(`${name} s'engage déjà pour ce coût : choisis d'autres permanents.`);
    }
  }
  // Équipage : d'autres créatures dégagées qu'on contrôle, de force totale au moins N (le mal d'invocation n'empêche pas de piloter).
  let crew: CardInstance[] = [];
  if (cost.crew !== undefined) {
    const ids = [...new Set(crewIds)];
    if (ids.length !== crewIds.length) throw new ActionError("Chaque créature ne pilote qu'une fois.");
    if (cost.station && ids.length !== 1) throw new ActionError("Station : engage une autre créature que tu contrôles.");
    crew = ids.map((id) => getCard(g, id));
    for (const c of crew) {
      if (c.instanceId === card.instanceId || c.zone !== "battlefield" || c.controllerId !== actor.id || !isCreature(g, c)) {
        throw new ActionError(`${cardName(g, c)} ne peut pas piloter ${name} : il faut d'autres créatures que tu contrôles.`);
      }
      if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
    }
    const power = crew.reduce((n, c) => n + crewPower(g, c, creatureStats(g, c).power), 0);
    const needed = crewCost(g, card, cost.crew);
    if (power < needed) throw new ActionError(`Équipage ${needed} : il faut engager des créatures de force totale ${needed} ou plus (ici ${power}).`);
  }
  if (cost.removeCounter && (card.counters[cost.removeCounter.kind] ?? 0) < (cost.removeCounter.any ? xPaid : cost.removeCounter.count)) {
    throw new ActionError(`${name} n'a pas assez de marqueurs ${counterLabel(cost.removeCounter.kind)}.`);
  }
  // « Exile up to three target cards from a single graveyard » : un nombre libre de cibles, comme pour un sort (601.2c).
  // Vronos : « For each opponent, … up to one target … » : un emplacement par adversaire.
  const specs = ability.effects.targets.some((t) => t.anyNumber || t.perOpponent || t.perPlayer) ? expandTargetSpecs(ability.effects.targets, opponentsOf(g, actor.id).length, anyNumberSlots(g)) : ability.effects.targets;
  if (targets.length !== specs.length && !(targets.length >= requiredTargets(specs) && targets.length < specs.length)) {
    throw new ActionError(`Choisis ${specs.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
  }
  targets.forEach((t, i) => {
    if (!isLegalTarget(g, specs[i]!, t, actor.id, card.instanceId, xPaid)) throw new ActionError(`Cible invalide : il faut un(e) ${specs[i]!.label}.`);
  });
  const duplicate = targetSetError(g, specs, targets);
  if (duplicate) throw new ActionError(duplicate);
  const anyColor = ability.effects.effects.some((e) => e.type === "manaAny" || (e.type === "manaPer" && e.mana === "any"));
  if (anyColor && (!color || !isManaType(color) || color === "C")) throw new ActionError("Choisis la couleur du mana.");
  // Opal Palace : une couleur de l'identité des commandants (903.4) ; aucune s'il n'y en a pas (903.4f).
  if (ability.effects.effects.some((e) => e.type === "manaAny" && e.identity) && color && !commanderColors(g, actor.id).includes(color)) {
    throw new ActionError("Cette couleur n'est pas dans l'identité de couleur de ton commandant.");
  }

  // Paiement : mana d'abord (sans engager la source si elle s'engage pour le coût), puis le reste.
  const sourceData = g.cardData[card.cardId];
  const asSpell = { typeLine: currentTypeLine(g, card), oracleText: sourceData?.faces?.[card.faceIndex]?.oracleText ?? sourceData?.oracleText ?? "", ability: true };
  // Otawara : moins cher pour chaque permanent du filtre qu'on contrôle.
  // Tezzeret : la première capacité d'un artefact que l'on active chaque tour coûte {2} de moins.
  const abilityReduction = g.settings.enforceRules && !ability.mana ? abilityCostReduction(g, actor.id, asSpell.typeLine) : 0;
  const reducedMana = cost.reduction
    ? reduceGenericCost(cost.mana, cost.reduction.amount * actor.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, cost.reduction!.per, actor.id)).length)
    : cost.mana;
  const reducedAbility = abilityReduction > 0 ? reduceGenericCost(reducedMana, abilityReduction) : reducedMana;
  // Power-up : une seule fois par permanent ; le coût baisse de son coût de mana s'il est arrivé ce tour.
  if (ability.powerUp && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité power-up ne s'active qu'une seule fois.");
  if (ability.exhaust && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité d'épuisement ne s'active qu'une seule fois.");
  if (ability.onlyOnce && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité ne s'active qu'une seule fois.");
  if (cost.revealSecretPlayer && (!card.secretPlayer || card.secretRevealed)) throw new ActionError("Aucun joueur choisi en secret à révéler.");
  const manaCost = ability.powerUp && card.enteredTurn === g.turn.number ? subtractManaCost(reducedAbility, sourceData?.faces?.[card.faceIndex]?.manaCost ?? sourceData?.manaCost ?? "") : reducedAbility;
  const hasX = /\{X\}/.test(manaCost);
  if (!Number.isInteger(xPaid) || xPaid < 0 || xPaid > 100) throw new ActionError("Valeur de X invalide.");
  const paid = manaCost ? payMana(g, actor, manaCost, hasX ? xPaid : 0, 0, cost.tap ? card.instanceId : undefined, `activer ${name}`, asSpell, payWith) : null;
  {
    // Les types de permanents dont ce joueur a activé une capacité ce tour (« the first … each turn »).
    const seen = actor.activatedTypes?.turn === g.turn.number ? actor.activatedTypes.types : [];
    const types = ["artifact", "creature", "land", "enchantment", "planeswalker"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(asSpell.typeLine));
    actor.activatedTypes = { turn: g.turn.number, types: [...new Set([...seen, ...types])] };
  }
  if (cost.tap) tapCard(g, card);
  // Arena of Glory : la source épuisée ne se dégage pas à la prochaine étape de dégagement de son contrôleur.
  if (cost.exert) card.skipUntap = { player: actor.id, steps: (card.skipUntap?.player === actor.id ? card.skipUntap.steps : 0) + 1 };
  for (const c of crew) tapCard(g, c);
  for (const c of tapped) tapCard(g, c);
  spendEnergy(g, actor, energyCost);
  if (lifeCost > 0) payLife(g, actor, lifeCost);
  if (cost.loyalty !== undefined) {
    setCounter(card, "loyalty", (card.counters["loyalty"] ?? 0) + (cost.loyaltyX ? -xPaid : cost.loyalty));
    actor.loyaltyActivated = { turn: g.turn.number, count: (actor.loyaltyActivated?.turn === g.turn.number ? actor.loyaltyActivated.count : 0) + 1 };
  }
  if (cost.removeCounter) removeCounters(g, card, cost.removeCounter.kind, cost.removeCounter.any ? xPaid : cost.removeCounter.count);
  if (ability.oncePerTurn || ability.maxPerTurn) card.usedAbilities = { turn: g.turn.number, indices: [...used, usedKey] };
  if (ability.powerUp || ability.exhaust || ability.onlyOnce) card.powerUpUsed = [...(card.powerUpUsed ?? []), index];
  if (cost.revealSecretPlayer && card.secretPlayer) {
    card.secretRevealed = true;
    log(g, actor.id, `${actor.name} révèle le joueur choisi en secret pour ${cardName(g, card)} : ${g.players[card.secretPlayer]!.name}.`);
  }
  const costParts = [
    paid && paid.spent.length > 0 ? formatMana(paid.spent) : "",
    cost.tap ? "en l'engageant" : "",
    lifeCost > 0 ? `${lifeCost} PV` : "",
    energyCost ? `${energyCost} marqueur${energyCost > 1 ? "s" : ""} d'énergie` : "",
    cost.removeCounter ? `en retirant ${plural(cost.removeCounter.any ? xPaid : cost.removeCounter.count, `marqueur ${counterLabel(cost.removeCounter.kind)}`, `marqueurs ${counterLabel(cost.removeCounter.kind)}`)}` : "",
    cost.loyaltyX ? `−${xPaid} loyauté` : cost.loyalty !== undefined ? `${cost.loyalty > 0 ? "+" : ""}${cost.loyalty} loyauté` : "",
    crew.length > 0 ? `en engageant ${crew.map((c) => cardName(g, c)).join(", ")}` : "",
    tapped.length > 0 ? `en engageant ${tapped.map((c) => cardName(g, c)).join(", ")}` : "",
  ].filter(Boolean);
  const sourceName = g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? name;
  const stackAbility = {
    sourceId: card.instanceId,
    sourceName,
    text: ability.text,
    index,
    faceIndex: card.faceIndex,
    activated: true,
    // 608.2h : activée depuis le champ de bataille, sa source reste connue telle qu'elle était si elle part (sacrifiée pour le coût…).
    ...(card.zone === "battlefield" ? { sourceMoves: card.moves ?? 0 } : {}),
    ...(grantedActivation !== undefined ? { grantedText: grantedActivation } : {}),
    ...(anyColor ? { color: color! } : {}),
    // Pyre of Heroes : la créature sacrifiée, telle qu'elle était.
    ...(sacrificed ? { eventDataId: sacrificed.cardId, eventFaceIndex: sacrificed.faceIndex } : {}),
    // Demon of Fate's Design : la valeur de mana de n'importe quel permanent sacrifié ; force et endurance d'une créature.
    ...(sacrificed ? { sacrificedStats: { ...(isCreature(g, sacrificed) ? creatureStats(g, sacrificed) : { power: 0, toughness: 0 }), manaValue: sacrificed.faceDown || sacrificed.isToken ? 0 : (g.cardData[sacrificed.cardId]?.manaValue ?? 0) } } : {}),
    // La source sacrifiée pour le coût : sa dernière information connue (608.2h).
    ...(cost.sacrificeSelf ? { sourceCounters: { ...card.counters }, ...(isCreature(g, card) ? { sourceStats: creatureStats(g, card) } : {}) } : {}),
    ...(crew.length > 0 ? { crewIds: crew.map((c) => c.instanceId) } : {}),
    // Ninjutsu : le joueur (et le planeswalker ou la bataille) qu'attaquait la créature renvoyée.
    ...(cost.sacrificeReturn && sacrificed && g.combat?.attackers[sacrificed.instanceId] ? { attackAs: { player: g.combat.attackers[sacrificed.instanceId]!, ...(g.combat.attackTargets?.[sacrificed.instanceId] ? { target: g.combat.attackTargets[sacrificed.instanceId]! } : {}) } } : {}),
    ...(cost.station && crew[0] ? { stationPower: Math.max(0, creatureStats(g, crew[0]).power) } : {}),
  };
  if (sacrificed) {
    const sacNames = [sacrificed, ...alsoSacrificed].map((c) => cardName(g, c));
    for (const c of [sacrificed, ...alsoSacrificed]) {
      if (cost.sacrificeReturn) {
        moveCardTo(g, c.instanceId, "hand", "top");
      } else if (cost.sacrificeExile) {
        moveCardTo(g, c.instanceId, "exile", "top");
        c.exiledWith = card.instanceId;
      } else sacrificePermanent(g, c);
    }
    costParts.push(`en ${cost.sacrificeReturn ? "renvoyant en main" : cost.sacrificeExile ? "exilant" : "sacrifiant"} ${sacNames.join(" et ")}`);
  }
  if (untapHost) {
    untap(g, untapHost);
    costParts.push(`en dégageant ${cardName(g, untapHost)}`);
  }
  if (ability.mana && cost.exileSelf && card.zone === "hand") costParts.push("en l'exilant de sa main");
  const how = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  if (ability.mana) {
    // Capacité de mana : pas de pile.
    log(g, actor.id, `${actor.name} active ${name}${how}.`);
    const source = { ...card, controllerId: actor.id, ability: stackAbility, ...(cost.removeCounter?.any || hasX ? { xValue: xPaid } : {}) } as CardInstance;
    if (cost.sacrificeSelf) sacrificePermanent(g, card);
    // Elvish Spirit Guide : la carte est exilée de la main pour payer le coût.
    if (cost.exileSelf && card.zone === "hand") moveCardTo(g, card.instanceId, "exile", "top");
    applySpellEffects(g, source, ability.effects.effects, [], []);
    return;
  }
  if (cost.sacrificeSelf) {
    sacrificePermanent(g, card);
    costParts.push("en le sacrifiant");
  }
  if (cost.discardSelf) {
    discardCard(g, card.instanceId);
    costParts.push("en le défaussant");
    // Recyclage (702.29a) : défausser la carte est le coût ; « when you cycle this card » se déclenche (702.29d).
    if (/^(?:Basic land|[A-Za-z]+)?cycling\b/i.test(ability.text)) emit(g, { type: "cycled", playerId: actor.id, cardId: card.instanceId, x: hasX ? xPaid : 0 });
  }
  if (toDiscard.length > 0) {
    const names = toDiscard.map((c) => cardName(g, c));
    for (const c of toDiscard) discardCard(g, c.instanceId);
    costParts.push(`en défaussant ${names.join(" et ")}`);
  }
  if (toExile.length > 0) {
    const names = toExile.map((c) => cardName(g, c));
    for (const c of toExile) {
      const moved = moveCardTo(g, c.instanceId, "exile", "top");
      // Ludevic : les cartes exilées par le coût sont « exiled with » la source (607.2a), pour sa capacité de transformation.
      if (cost.exileFromGraveyard?.countX && moved.zone === "exile") moved.exiledWith = card.instanceId;
    }
    costParts.push(`en exilant ${names.join(" et ")} de son cimetière`);
  }
  if (materials.length > 0) {
    const names = materials.map((c) => cardName(g, c));
    for (const c of materials) moveCardTo(g, c.instanceId, "exile", "top");
    costParts.push(`en exilant ${names.join(", ")} (fabrication)`);
  }
  if (cost.exileSelf) {
    const fromGraveyard = card.zone === "graveyard";
    moveCardTo(g, card.instanceId, "exile", "top");
    costParts.push(fromGraveyard ? "en l'exilant de son cimetière" : "en l'exilant");
  }
  const instance = newInstance(g, card.cardId, actor.id, "stack");
  instance.faceIndex = card.faceIndex;
  instance.revealedTo = [...g.turnOrder];
  instance.ability = stackAbility;
  if (cost.discardX) instance.xValue = toDiscard.length;
  if (hasX || cost.removeCounter?.any || cost.energyX || cost.loyaltyX) instance.xValue = xPaid;
  instance.targets = targets.map((t) => ({ ...t }));
  g.stack.push(instance.instanceId);
  emitTargeted(g, instance);
  const aimed = instance.targets.length > 0 ? ` sur ${instance.targets.map((t) => targetName(g, t)).join(", ")}` : "";
  const how2 = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  log(g, actor.id, `${actor.name} active ${name}${aimed}${how2} : « ${ability.text} ».`);
  // Rings of Brighthearth : « Whenever you activate an ability » (602.2 : la capacité est activée une fois mise sur la pile et payée).
  emit(g, { type: "activated", playerId: actor.id, cardId: instance.instanceId, sourceId: card.instanceId, typeLine: currentTypeLine(g, card), ...(cost.loyalty !== undefined ? { loyalty: true } : {}), ...(/\{X\}/.test(ability.costText) ? { hasX: true } : {}) });
}

/** Mal d'invocation (302.6) : une créature arrivée ce tour ne peut pas s'engager ({T}) pour du mana, sauf célérité. */
function manaTapSick(g: GameState, card: CardInstance): boolean {
  return !!card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste") && !abilitiesAsThoughHaste(g, card.controllerId);
}

function tapForMana(g: GameState, actor: PlayerState, card: CardInstance, choice: number): void {
  const mana = cardManaOptions(g, card)[choice];
  if (!mana) throw new ActionError("Choix de mana invalide.");
  if (manaTapSick(g, card)) throw new ActionError(`${cardName(g, card)} vient d'arriver : mal d'invocation.`);
  const owner = g.players[card.controllerId]!;
  // Capacité de mana avec effet supplémentaire (Ancient Tomb, terrains de douleur, terrains de l'Horizon) : appliqué à l'activation (605.3).
  const detail = cardManaDetailed(g, card)[choice];
  if (detail?.life) {
    if (lifeLocked(g, owner.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
    if (detail.life > owner.life) throw new ActionError(`Tu n'as pas assez de points de vie pour engager ${cardName(g, card)}.`);
  }
  tapCard(g, card, true);
  // Mogg Hollows, Thalakos Lowlands : le terrain ne se dégage pas à la prochaine étape de dégagement de son contrôleur (502.3).
  if (detail?.noUntapNext) card.skipUntap = { player: owner.id, steps: (card.skipUntap?.player === owner.id ? card.skipUntap.steps : 0) + 1 };
  if (detail?.life) payLife(g, owner, detail.life);
  // Le coût en points de vie (Mana Confluence, City of Brass…) est dit dans le journal : sinon la perte est invisible.
  const lifeNote = detail?.life ? ` en payant ${detail.life} PV (${owner.life} PV)` : "";
  if (detail?.damage) dealDamage(g, cardName(g, card), { kind: "player", id: owner.id }, detail.damage, { controllerId: owner.id, spell: false, combat: false, colors: g.cardData[card.cardId]?.colors ?? [], sourceId: card.instanceId });
  const pool = owner.manaPool;
  const only = cardManaRestrictions(g, card)[choice];
  const typeLine = faceTypeLine(g, card, card.faceIndex);
  const effects = manaTapEffectsFor(g, owner.id, typeLine);
  // Mana Reflection, Nyxbloom Ancient : le mana produit est multiplié (remplacement).
  const factor = effects.reduce((f, e) => (e.add.kind === "multiply" ? f * e.add.factor : f), 1);
  const produced = Array.from({ length: factor }, () => mana).flat();
  // Mirari's Wake, Mana Flare, Crypt Ghast : du mana en plus (capacités de mana déclenchées, sans restriction).
  const extra: ManaType[] = [];
  for (const e of effects) {
    if (e.add.kind === "mana") extra.push(e.add.mana);
    // « one mana of any type that land produced » : le type le plus produit.
    else if (e.add.kind === "sameType" && mana.length > 0) extra.push([...mana].sort((a, b) => mana.filter((m) => m === b).length - mana.filter((m) => m === a).length)[0]!);
  }
  if (only) {
    for (const m of produced) (owner.restrictedMana ??= []).push({ mana: m, ...only });
    for (const m of extra) pool[m] += 1;
    const plus = extra.length > 0 ? `, plus ${formatMana(extra)}` : "";
    log(g, actor.id, `${actor.name} engage ${cardName(g, card)} pour ${formatMana(produced)} (réservé : ${manaRestrictionLabel(only)})${plus}${lifeNote}.`);
    return;
  }
  // Bubbling Muck : du mana en plus pour un terrain de ce type.
  const bonus = (g.manaBonuses ?? []).filter((b) => b.turn === g.turn.number && new RegExp(`\\b${b.subtype}\\b`).test(typeLine)).map((b) => b.mana);
  const all = [...produced, ...bonus, ...extra];
  for (const m of all) pool[m] += 1;
  log(g, actor.id, `${actor.name} engage ${cardName(g, card)} pour ${formatMana(all)}${lifeNote}.`);
}

/**
 * Choisit un permanent dégagé à engager pour couvrir un manque de mana : de
 * préférence un terrain, et la source la moins polyvalente (pour garder les
 * terrains qui donnent plusieurs couleurs pour plus tard).
 */
function findManaSource(
  g: GameState,
  actor: PlayerState,
  need: ManaNeed,
  exclude: CardInstanceId,
  spell?: { typeLine: string; oracleText: string; ability?: boolean },
  xCost = false,
): { card: CardInstance; choice: number } | null {
  // Lecture seule : une portée de couches pour toutes les sources de mana du joueur.
  return withLayerScope(g, () => findManaSourceIn(g, actor, need, exclude, spell, xCost));
}

function findManaSourceIn(
  g: GameState,
  actor: PlayerState,
  need: ManaNeed,
  exclude: CardInstanceId,
  spell: { typeLine: string; oracleText: string; ability?: boolean } | undefined,
  xCost: boolean,
): { card: CardInstance; choice: number } | null {
  let best: { card: CardInstance; choice: number; score: number } | null = null;
  for (const id of actor.zones.battlefield) {
    const card = g.cards[id]!;
    if (card.tapped || id === exclude || card.controllerId !== actor.id || manaTapSick(g, card)) continue;
    const options = cardManaOptions(g, card);
    const restrictions = cardManaRestrictions(g, card);
    options.forEach((mana, choice) => {
      const only = restrictions[choice];
      if (only && !restrictionFits(only, spell, xCost)) return;
      const fits = need.kind === "any" || mana.some((m: ManaType) => need.options.includes(m));
      if (!fits) return;
      const isLandCard = /\bLand\b/.test(faceTypeLine(g, card, card.faceIndex));
      // Pour le générique : l'incolore d'abord.
      const colorless = need.kind === "any" && mana.every((m) => m === "C");
      const score = options.length * 10 + (isLandCard ? 0 : 5) + (colorless ? 0 : 1);
      if (!best || score < best.score) best = { card, choice, score };
    });
  }
  return best;
}

/**
 * Le paiement automatique de `payMana` échouera-t-il à coup sûr ? Majorant du mana disponible : la réserve, plus, pour
 * chaque source que `findManaSource` pourrait engager, le plus de mana qu'elle peut produire (multiplicateurs, mana en
 * plus, bonus compris). Il manque du mana si ce majorant est sous le minimum à payer (au total, ou pour une couleur
 * exigée). Ne sert qu'à refuser plus tôt un essai ; dans le doute, le paiement normal décide.
 */
function manaSurelyShort(
  g: GameState,
  actor: PlayerState,
  pool: ManaPool,
  cost: CostSymbol[],
  x: number,
  extraGeneric: number,
  exclude: CardInstanceId,
  spell: { typeLine: string; oracleText: string; ability?: boolean } | undefined,
  xCost: boolean,
): boolean {
  // Minimum à payer en mana (`payFromPool`) : chaque symbole coloré ou hybride, et le générique s'il reste positif.
  // Un symbole phyrexian peut se payer en points de vie, un {2/W} vaut au moins un mana (compté dans le générique s'il est positif).
  const need: Record<ManaType, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  let total = 0;
  let generic = x * Math.max(1, cost.filter((s) => s.kind === "x").length) + extraGeneric;
  for (const s of cost) {
    if (s.kind === "color") {
      need[s.mana] += 1;
      total += 1;
    } else if (s.kind === "hybrid") total += 1;
    else if (s.kind === "generic") generic += s.amount;
  }
  total += Math.max(0, generic);
  const avail: Record<ManaType, number> = { ...pool };
  let all = MANA_TYPES.reduce((n, m) => n + pool[m], 0);
  for (const id of actor.zones.battlefield) {
    const card = g.cards[id]!;
    if (card.tapped || id === exclude || card.controllerId !== actor.id || manaTapSick(g, card)) continue;
    const options = cardManaOptions(g, card);
    const restrictions = cardManaRestrictions(g, card);
    let most = 0;
    const colors = new Set<ManaType>();
    options.forEach((mana, choice) => {
      const only = restrictions[choice];
      if (only && !restrictionFits(only, spell, xCost)) return;
      most = Math.max(most, mana.length);
      for (const m of mana) colors.add(m);
    });
    if (colors.size === 0) continue;
    const typeLine = faceTypeLine(g, card, card.faceIndex);
    // Comme `tapForMana` : le mana produit multiplié (Mana Reflection), puis le mana en plus (Mana Flare, Crypt Ghast).
    let factor = 1;
    let extra = 0;
    for (const e of manaTapEffectsFor(g, actor.id, typeLine)) {
      if (e.add.kind === "multiply") factor *= e.add.factor;
      else {
        extra += 1;
        if (e.add.kind === "mana") colors.add(e.add.mana);
      }
    }
    let amount = most * factor + extra;
    for (const b of g.manaBonuses ?? []) {
      if (b.turn !== g.turn.number || !new RegExp(`\\b${b.subtype}\\b`).test(typeLine)) continue;
      amount += 1;
      colors.add(b.mana);
    }
    all += amount;
    for (const m of colors) avail[m] += amount;
  }
  return all < total || MANA_TYPES.some((m) => avail[m] < need[m]);
}

/** Vitesse de rituel : son propre tour, phase principale, pile vide. */
/** Le joueur pourrait-il lancer un sort à vitesse de rituel maintenant ? */
function sorceryTimingNow(g: GameState, actor: PlayerState): boolean {
  try {
    assertSorceryTiming(g, actor, "lancer ce sort");
    return true;
  } catch {
    return false;
  }
}

function assertSorceryTiming(g: GameState, actor: PlayerState, what: string): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError(`Tu ne peux ${what} que pendant ton tour.`);
  assertNoResponseWindow(g);
  if (g.turn.step !== "main1" && g.turn.step !== "main2") {
    // Entretien ou pioche de son propre tour : le joueur a souvent juste oublié de passer à la phase principale.
    const early = g.turn.step === "untap" || g.turn.step === "upkeep" || g.turn.step === "draw";
    throw new ActionError(`Tu ne peux ${what} que pendant une phase principale${early ? " : passe d'abord à la phase principale (étape suivante)" : ""}.`);
  }
  if (g.stack.length > 0) throw new ActionError(`Tu ne peux ${what} que quand la pile est vide.`);
}

export function faceTypeLine(g: GameState, card: CardInstance, faceIndex: number): string {
  const data = g.cardData[card.cardId];
  if (!data) return "";
  return data.faces?.[faceIndex]?.typeLine ?? data.typeLine;
}

/** Mana que la carte (sur sa face visible) peut produire en s'engageant. */
/** Les restrictions des choix de mana de la carte (le type choisi remplacé par celui de la carte). */
function cardManaRestrictions(g: GameState, card: CardInstance): (ManaRestriction | undefined)[] {
  return cardManaDetailed(g, card).map((o) => o.only);
}

/**
 * Les choix de mana d'un permanent : ceux de son texte, la capacité « For each
 * color among permanents you control » (Faeburrow Elder, Bloom Tender), et le
 * mana en plus des auras (Utopia Sprawl, Fertile Ground : un choix par couleur).
 */
function cardManaDetailed(g: GameState, card: CardInstance, textOverride?: string): ManaOption[] {
  const data = g.cardData[card.cardId];
  if (!data) return [];
  const face = data.faces?.[card.faceIndex];
  // Les couches (613) : un terrain qui devient un type de terrain de base en prend la capacité de mana (305.6) et perd les siennes (305.7).
  const oracleText = textOverride ?? (lostPrintedAbilities(g, card) ? "" : (face?.oracleText ?? data.oracleText));
  const typeLine = cardTypeLine(g, card);
  let options: ManaOption[] = manaOptionsDetailed(typeLine, oracleText, commanderColors(g, card.controllerId)).map((o) => ({
    // 605.3b / 608.2e : « If you control a creature with power N or greater, add … instead » se juge à l'activation (Raucous Audience).
    mana: o.insteadIfPower && g.players[card.controllerId]!.zones.battlefield.some((id) => {
      const c = g.cards[id]!;
      return /\bCreature\b/.test(cardTypeLine(g, c)) && creatureStats(g, c).power >= o.insteadIfPower!.minPower;
    }) ? o.insteadIfPower.mana : o.mana,
    ...(o.damage ? { damage: o.damage } : {}),
    ...(o.life ? { life: o.life } : {}),
    ...(o.noUntapNext ? { noUntapNext: true } : {}),
    ...(o.only ? { only: { subtype: o.only.subtype === "chosen" ? (card.chosenType ?? "") : o.only.subtype, abilities: o.only.abilities, ...(o.only.anyAbility ? { anyAbility: true } : {}) } } : {}),
  }));
  // Chrome Mox : une couleur de la carte exilée avec l'empreinte (rien si elle est incolore ou n'existe plus).
  if (/^\{T\}: Add one mana of any of the exiled card's colors\.?$/m.test(oracleText)) {
    const imprinted = card.imprinted ? g.cards[card.imprinted] : undefined;
    const colors = imprinted ? (g.cardData[imprinted.cardId]?.colors ?? []).filter((c): c is ManaType => ["W", "U", "B", "R", "G"].includes(c)) : [];
    for (const c of colors) options.push({ mana: [c] });
  }
  // Reflecting Pool : « one mana of any type that a land you control could produce » (106.7 : ce que ces terrains pourraient produire maintenant).
  // Gond Gate : « that a Gate you control could produce », les seules Portes du joueur.
  const could = /^\{T\}: Add one mana of any (type|color) that a (land|Gate) (you control|an opponent controls) could produce\.?$/im.exec(oracleText);
  if (could) {
    for (const m of landsCouldProduce(g, card.controllerId, /opponent/i.test(could[3]!), /gate/i.test(could[2]!) ? "Gate" : undefined)) {
      if (could[1]!.toLowerCase() === "type" || m !== "C") options.push({ mana: [m] });
    }
  }
  // Plaza of Heroes, Mox Amber : les couleurs des permanents légendaires (ou créatures et planeswalkers légendaires) du joueur ;
  // The Grey Havens : celles des cartes de créature légendaires de son cimetière. Aucun mana s'il n'y en a pas.
  const among = /^\{T\}: Add one mana of any color among legendary (permanents|creatures and planeswalkers) you control\.?$/im.exec(oracleText);
  const amongGraveyard = /^\{T\}: Add one mana of any color among legendary creature cards in your graveyard\.?$/im.test(oracleText);
  if (among || amongGraveyard) {
    const found = new Set<string>();
    const player = g.players[card.controllerId]!;
    if (among) {
      for (const id of player.zones.battlefield) {
        const c = g.cards[id]!;
        const type = cardTypeLine(g, c);
        if (!/\bLegendary\b/.test(type) || (among[1]!.toLowerCase() !== "permanents" && !/\b(?:Creature|Planeswalker)\b/.test(type))) continue;
        for (const color of colorsOf(g, c)) found.add(color);
      }
    }
    if (amongGraveyard) {
      for (const id of player.zones.graveyard) {
        const data = g.cardData[g.cards[id]!.cardId];
        if (/\bLegendary\b/.test(data?.typeLine ?? "") && /\bCreature\b/.test(data?.typeLine ?? "")) for (const color of data?.colors ?? []) found.add(color);
      }
    }
    for (const m of ["W", "U", "B", "R", "G"] as const) if (found.has(m)) options.push({ mana: [m] });
  }
  if (/^(?:\w+ — )?\{T\}: For each color among permanents you control, add one mana of that color\.?$/m.test(oracleText)) {
    const colors = colorsAmongPermanents(g, card.controllerId);
    if (colors.length > 0) options.push({ mana: colors as ManaType[] });
  }
  // Capacités de mana données par d'autres permanents (Chromatic Lantern, Abundant Growth).
  for (const ability of grantedManaAbilities(g, card, typeLine)) {
    for (const o of manaOptionsDetailed("", ability, commanderColors(g, card.controllerId))) {
      const only = o.only ? { only: { subtype: o.only.subtype === "chosen" ? (card.chosenType ?? "") : o.only.subtype, abilities: o.only.abilities, ...(o.only.anyAbility ? { anyAbility: true } : {}) } } : {};
      if (!options.some((x) => x.mana.join() === o.mana.join() && !x.only && !o.only && (x.damage ?? 0) === (o.damage ?? 0) && (x.life ?? 0) === (o.life ?? 0))) {
        options.push({ mana: o.mana, ...only, ...(o.damage ? { damage: o.damage } : {}), ...(o.life ? { life: o.life } : {}) });
      }
    }
  }
  if (options.length === 0) return options;
  // Le bonus va au contrôleur du terrain enchanté (« its controller »), même si l'aura est à un autre joueur.
  for (const aura of Object.values(g.cards)) {
    if (aura.zone !== "battlefield" || aura.attachedTo !== card.instanceId) continue;
    for (const st of staticsOf(g, aura)) {
      if (st.kind !== "auraManaBonus") continue;
      if (st.color === "chosen") {
        const c = aura.chosenType;
        if (c && isManaType(c)) options = options.map((o) => ({ ...o, mana: [...o.mana, c] }));
      } else if (st.color === "any") {
        options = options.flatMap((o) => (["W", "U", "B", "R", "G"] as ManaType[]).map((c) => ({ ...o, mana: [...o.mana, c] })));
      } else {
        const fixed = st.color;
        options = options.map((o) => ({ ...o, mana: [...o.mana, fixed] }));
      }
    }
  }
  return options;
}


/** Les capacités de mana que d'autres permanents donnent à celui-ci (« Lands you control have "…" », « Enchanted land has "…" »). */
function grantedManaAbilities(g: GameState, card: CardInstance, typeLine: string): string[] {
  // Capacités de mana gagnées par les couches (Imprisoned in the Moon : « {T}: Add {C} »).
  const abilities: string[] = card.zone === "battlefield" && !card.faceDown ? characteristicsBeforePT(g, card).abilities.filter((t) => /^\{T\}: Add /.test(t)).map((t) => t.replace(/\.?$/, ".")) : [];
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      const other = g.cards[id]!;
      if (other.faceDown) continue;
      const data = g.cardData[other.cardId];
      const text = data?.faces?.[other.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      if (!text.includes(" ha")) continue;
      for (const line of text.split("\n")) {
        const grant = grantedManaAbility(line);
        if (!grant) continue;
        const fits =
          grant.to === "enchanted"
            ? other.attachedTo === card.instanceId
            : other.controllerId === card.controllerId && (grant.to === "permanent" || new RegExp(`\\b${grant.to}\\b`).test(typeLine));
        if (fits) abilities.push(grant.ability);
      }
    }
  }
  return abilities;
}

/** Les effets « quand vous engagez un terrain pour du mana » qui s'appliquent à ce permanent engagé par ce joueur. */
function manaTapEffectsFor(g: GameState, tapper: PlayerId, typeLine: string): ManaTapEffect[] {
  const effects: ManaTapEffect[] = [];
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      const other = g.cards[id]!;
      if (other.faceDown) continue;
      const data = g.cardData[other.cardId];
      const text = data?.faces?.[other.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      if (!text.includes("for mana")) continue;
      for (const line of text.split("\n")) {
        const effect = manaTapEffect(line);
        if (!effect || !manaTapSourceFits(effect, typeLine)) continue;
        if (effect.who === "you" && other.controllerId !== tapper) continue;
        effects.push(effect);
      }
    }
  }
  return effects;
}

const RESTRICTION_TYPE_WORDS = /^(Artifact|Creature|Enchantment|Instant|Sorcery|Planeswalker|Battle|Legendary|Kindred)$/i;

/** Ce mana réservé peut-il payer ce sort (ou cette capacité) ? */
function restrictionFits(r: ManaRestriction, spell: { typeLine: string; oracleText: string; ability?: boolean } | undefined, xCost = false): boolean {
  // Elementalist's Palette : seulement pour un coût qui contient {X} (601.2f : celui du sort ou de la capacité).
  if (r.xCost) return xCost;
  if (!spell || !r.subtype) return false;
  if (spell.ability && r.anyAbility) return true;
  if (spell.ability && !r.abilities) return false;
  // « Spend this mana only to cast noncreature spells » (Immortus) : tout sauf ce type.
  const non = /^Non(artifact|creature|enchantment|instant|sorcery|planeswalker|land)$/i.exec(r.subtype);
  if (non) return !new RegExp(`\\b${non[1]!}\\b`, "i").test(spell.typeLine.split("—")[0]!);
  // « Spend this mana only to cast creature spells » : un type de carte, lu avant le tiret.
  if (RESTRICTION_TYPE_WORDS.test(r.subtype)) return new RegExp(`\\b${r.subtype}\\b`, "i").test(spell.typeLine.split("—")[0]!);
  return typeLineHasCreatureType(spell.typeLine, spell.oracleText, r.subtype);
}

/**
 * Les types de mana que les terrains d'un joueur (ou de ses adversaires) pourraient produire (106.7), pour Reflecting Pool.
 * Toutes leurs capacités de mana comptent, coûts compris ; celles qui dépendent elles-mêmes de ce que d'autres terrains
 * pourraient produire sont ignorées (106.7), ce qui évite aussi de tourner en rond entre deux Reflecting Pool.
 */
function landsCouldProduce(g: GameState, playerId: PlayerId, opponents: boolean, subtype?: string): ManaType[] {
  const found = new Set<ManaType>();
  const players = opponents ? opponentsOf(g, playerId) : [g.players[playerId]!];
  for (const p of players) {
    for (const id of p.zones.battlefield) {
      const land = g.cards[id]!;
      const type = cardTypeLine(g, land);
      if (!/\bLand\b/.test(type) || (subtype && !new RegExp(`\\b${subtype}\\b`).test(type.split("—")[1] ?? ""))) continue;
      const data = g.cardData[land.cardId];
      const text = lostPrintedAbilities(g, land) ? "" : (data?.faces?.[land.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const filtered = text.split("\n").filter((l) => !/could produce/i.test(l)).join("\n");
      for (const o of cardManaDetailed(g, land, filtered)) for (const m of o.mana) found.add(m);
      // Capacités de mana avec un autre coût (« {1}, {T}: Add {W}{U} ») : les symboles qu'elles ajoutent.
      for (const line of filtered.split("\n")) {
        const add = /^[^:"]*: Add ([^.]+)\./.exec(line);
        if (!add) continue;
        // Command Tower adverse : l'identité des commandants de son contrôleur (903.4), pas les cinq couleurs.
        if (/any color in your commanders?'(?:s)? color identity/i.test(add[1]!)) for (const m of commanderColors(g, land.controllerId)) found.add(m);
        else if (/any color(?! among)/i.test(add[1]!)) for (const m of ["W", "U", "B", "R", "G"] as const) found.add(m);
        for (const sym of add[1]!.matchAll(/\{([WUBRGC])\}/g)) found.add(sym[1] as ManaType);
      }
    }
  }
  return (["W", "U", "B", "R", "G", "C"] as const).filter((m) => found.has(m));
}

export function cardManaOptions(g: GameState, card: CardInstance): ManaType[][] {
  return cardManaDetailed(g, card).map((o) => o.mana);
}

export function currentTypeLine(g: GameState, card: CardInstance): string {
  if (!g.cardData[card.cardId]) return "";
  return cardTypeLine(g, card);
}

function assertActive(g: GameState, actor: PlayerState): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError("Ce n'est pas ton tour.");
}

/** Faire avancer le tour : le joueur actif, ou le suivant en lice si le joueur actif a quitté la partie pendant son tour (800.4j). */
function assertTurnDriver(g: GameState, actor: PlayerState): void {
  if (isActivePlayer(g, actor.id)) return;
  if (g.players[g.turn.activePlayerId]!.hasConceded && turnDriverId(g) === actor.id) return;
  throw new ActionError("Ce n'est pas ton tour.");
}

/** Étapes où les autres joueurs peuvent répondre avant que le joueur actif avance. */
export const RESPONSE_STEPS: ReadonlySet<TurnStep> = new Set<TurnStep>([
  "upkeep",
  "draw",
  "beginCombat",
  "declareAttackers",
  "declareBlockers",
  "end",
]);

/** Arrêts d'un joueur : ceux qu'il a choisis, sinon toutes les étapes clés. */
export function priorityStopsOf(p: Pick<PlayerState, "priorityStops">): PriorityStops {
  return p.priorityStops ?? [...RESPONSE_STEPS];
}

/**
 * Le joueur s'arrête-t-il à cette étape du tour d'un autre ? Ne dépend que
 * de ses réglages, jamais de sa main.
 */
export function wantsToRespond(g: GameState, playerId: PlayerId, step: TurnStep = g.turn.step): boolean {
  if (!RESPONSE_STEPS.has(step)) return false;
  const p = g.players[playerId];
  if (!p || p.hasConceded) return false;
  return priorityStopsOf(p).includes(step);
}

function unitWantsToRespond(g: GameState, unit: PlayerId[], step: TurnStep): boolean {
  return unit.some((id) => wantsToRespond(g, id, step));
}

function assertNoResponseWindow(g: GameState): void {
  if (g.priority?.pending && g.stack.length === 0) {
    throw new ActionError(`${g.players[g.priority.playerId]!.name} peut encore répondre.`);
  }
}

/**
 * Ouvre une fenêtre de réponse à l'étape en cours si un autre joueur veut
 * répondre : il reçoit la priorité, pile vide. Retourne vrai si elle s'ouvre.
 */
function openResponseWindow(g: GameState, request: PendingAdvance): boolean {
  if (!g.settings.enforceRules) return false;
  const [active, ...others] = priorityUnits(g);
  const responder = others.find((u) => unitWantsToRespond(g, u, g.turn.step));
  if (!active || !responder) return false;
  g.priority = { playerId: responder[0]!, passed: [...active], pending: request };
  log(g, null, `${names(responder.map((id) => g.players[id]!))} peut répondre (${STEP_LABELS[g.turn.step]}).`);
  return true;
}

/**
 * Obligation d'attaquer non respectée (508.1d) : une créature de `actor` qui doit attaquer, qui le peut (sans payer de taxe,
 * jamais obligatoire) et qui ne fait pas partie des attaquants déclarés. Rien si une seule créature peut attaquer et qu'une
 * attaque a déjà lieu.
 */
/** Gideon Jura : le planeswalker que les créatures de ce joueur doivent attaquer pendant ce tour, s'il est encore là. */
/**
 * 508.1d : parmi les créatures provoquées qui doivent attaquer un autre joueur que leur provocateur, combien au plus peuvent le faire
 * quand chaque défenseur ne peut être attaqué que par une créature (Judoon Enforcers) ? Vrai si la déclaration viole l'obligation
 * autant que la meilleure répartition (affectation maximale créatures → défenseurs), donc si la violation est inévitable.
 */
function goadViolationUnavoidable(g: GameState, actor: PlayerState, attackers: { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[], foes: PlayerId[]): boolean {
  const duty: { id: CardInstanceId; others: PlayerId[] }[] = [];
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    const goaders = goadersOf(g, c);
    if (!goaders.length || !canAttack(g, c)) continue;
    const allowed = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0);
    const others = allowed.filter((f) => !goaders.includes(f));
    if (others.length > 0) duty.push({ id, others });
  }
  const capacity = (f: PlayerId) => (maxOneAttacksPlayer(g, f) ? 1 : Infinity);
  const taken = new Map<PlayerId, CardInstanceId[]>();
  const assign = (i: number, seen: Set<PlayerId>): boolean => {
    for (const f of duty[i]!.others) {
      if (seen.has(f)) continue;
      seen.add(f);
      const list = taken.get(f) ?? [];
      if (list.length < capacity(f)) { taken.set(f, [...list, duty[i]!.id]); return true; }
      for (const other of list) {
        const j = duty.findIndex((d) => d.id === other);
        if (j >= 0 && assign(j, seen)) { taken.set(f, [...list.filter((x) => x !== other), duty[i]!.id]); return true; }
      }
    }
    return false;
  };
  let matched = 0;
  duty.forEach((_, i) => { if (assign(i, new Set())) matched++; });
  const violations = duty.filter((d) => {
    const a = attackers.find((x) => x.cardId === d.id);
    return a && !d.others.includes(a.defender);
  }).length;
  return violations <= duty.length - matched;
}

export function forcedAttackFor(g: GameState, playerId: PlayerId, creatureId?: CardInstanceId): CardInstance | undefined {
  if (!isActivePlayer(g, playerId)) return undefined;
  for (const f of g.forcedAttacks ?? []) {
    if (f.playerId !== playerId || f.turn !== g.turn.number) continue;
    // Gideon, Battle-Forged : seulement la créature visée (ou, sans créature précisée, toutes les créatures du joueur).
    if (f.creatureId !== undefined && f.creatureId !== creatureId) continue;
    const pw = g.cards[f.permanentId];
    if (pw && pw.zone === "battlefield" && permanentDefender(g, pw) !== null && pw.controllerId !== playerId) return pw;
  }
  return undefined;
}

function attackDutyBreach(g: GameState, actor: PlayerState, declared: CardInstanceId[]): CardInstance | null {
  if (declared.length > 0 && maxOneCreature(g, true)) return null;
  if (declared.length === 0) {
    const must = actor.zones.battlefield.map((id) => g.cards[id]!).find((c) => { const forced = forcedAttackFor(g, actor.id, c.instanceId); return !!forced && canAttack(g, c) && !cantAttackPlayer(g, c, forced.controllerId) && attackTaxPerCreature(g, forced.controllerId, true) === 0; });
    if (must) return must;
  }
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    if (!(combatDuties(g, c).has(ATTACKS_EACH_COMBAT) || goadersOf(g, c).length > 0) || !canAttack(g, c) || declared.includes(id)) continue;
    if (!foes.some((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0)) continue;
    return c;
  }
  return null;
}

/**
 * Fait avancer le tour comme le demande le joueur actif. Avant de quitter
 * chaque étape clé, les autres joueurs qui le veulent peuvent répondre :
 * l'avancée reprend quand ils ont tous passé (`resumed` : la fenêtre de
 * l'étape en cours a déjà eu lieu).
 */
function advanceTurn(g: GameState, actor: PlayerState, request: PendingAdvance, resumed = false): void {
  let target: TurnStep = request.type === "passTurn" ? "cleanup" : request.to ?? followingStep(g);
  const start = g.turn.step;
  // Phase supplémentaire : la cible précède l'étape en cours dans l'ordre normal du tour (on reboucle).
  let wrapped = request.type === "nextStep" && stepIndex(target) <= stepIndex(start);
  let moved = false;
  while (wrapped ? !(moved && g.turn.step === target) : stepIndex(g.turn.step) < stepIndex(target)) {
    const first = !moved;
    if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared && g.settings.enforceRules) {
      const breach = attackDutyBreach(g, g.players[g.turn.activePlayerId] ?? actor, []);
      if (breach) {
        if (first) throw new ActionError(`${cardName(g, breach)} attaque à chaque combat si elle le peut : déclarez les attaquants.`);
        log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
        return;
      }
    }
    if (g.turn.step === "declareBlockers" && pendingBlockers(g).length > 0) {
      if (first) throw new ActionError(`En attente des bloqueurs de ${names(pendingBlockers(g))}.`);
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      logWaitingBlockers(g);
      return;
    }
    if (g.turn.step === "combatDamage") pruneDamagePending(g);
    if (g.turn.step === "combatDamage" && g.combat?.damagePending?.length) {
      if (first) throw new ActionError("En attente de la répartition des blessures de combat.");
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
    if (!(first && resumed) && openResponseWindow(g, request)) {
      if (!first) log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
    const before = stepIndex(g.turn.step);
    enterStep(g, followingStep(g));
    moved = true;
    if (stepIndex(g.turn.step) < before) wrapped = true;
    // Personne ne peut attaquer : le combat est sans objet, on va jusqu'à la seconde phase principale.
    if (g.turn.step === "declareAttackers" && noAttack(g) && request.type === "nextStep" && stepIndex(target) <= stepIndex("declareAttackers")) {
      target = "main2";
      request = { type: "nextStep", to: target };
    }
    // Des capacités se déclenchent (entretien, blessures, fin du tour…) : on s'arrête là pour les résoudre.
    checkStateBasedActions(g);
    if (flushTriggers(g)) {
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
  }
  if (request.type === "passTurn") passTurn(g, actor);
  else log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
}

function passTurn(g: GameState, actor: PlayerState): void {
  if (nextActivePlayer(g, g.turn.baseActiveId ?? g.turn.activePlayerId) === null) throw new ActionError("Plus aucun joueur en lice.");
  // Les étapes restantes ont lieu (le nettoyage rappelle la taille de main).
  if (advanceTo(g, "cleanup") !== "cleanup") {
    log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
    logWaitingBlockers(g);
    return;
  }
  for (;;) {
    // Une capacité s'est déclenchée pendant le nettoyage et a été résolue : nouvelle étape de nettoyage (514.3a).
    if (g.turn.cleanupAgain) {
      delete g.turn.cleanupAgain;
      log(g, null, "Nouvelle étape de nettoyage.");
      enterStep(g, "cleanup");
    }
    // Trop de cartes en main : le tour s'arrête au nettoyage le temps de choisir les défausses (règle 514.1)
    // (le rappel du nettoyage dit déjà combien de cartes défausser).
    if (activePlayers(g).some((p) => handSizeDiscards(g, p.id) > 0)) return;
    // Actions d'état et déclencheurs pendant le nettoyage : les joueurs reçoivent la priorité (514.3a).
    checkStateBasedActions(g);
    if (flushTriggers(g)) {
      g.turn.cleanupAgain = true;
      log(g, null, "Des capacités se déclenchent pendant le nettoyage : les joueurs reçoivent la priorité.");
      return;
    }
    break;
  }
  // Tour supplémentaire (500.7) : le dernier créé a lieu en premier ; sinon, le joueur suivant le dernier tour normal.
  g.turn.baseActiveId ??= g.turn.activePlayerId;
  let extra: PlayerId | undefined;
  while (g.extraTurns?.length) {
    const id = g.extraTurns.pop()!;
    if (g.players[id]!.hasConceded) continue;
    const skipper = extraTurnSkippedBy(g, id);
    if (skipper) {
      log(g, null, `${g.players[id]!.name} passe son tour supplémentaire (effet de ${g.players[skipper]!.name}).`);
      continue;
    }
    {
      extra = id;
      break;
    }
  }
  if (g.extraTurns && g.extraTurns.length === 0) delete g.extraTurns;
  if (extra !== undefined) {
    startTurn(g, extra, true);
    return;
  }
  const next = nextActivePlayer(g, g.turn.baseActiveId ?? g.turn.activePlayerId);
  if (next === null) throw new ActionError("Plus aucun joueur en lice.");
  startTurn(g, next);
}

/**
 * Avance d'étape en étape jusqu'à `target`, en s'arrêtant à l'étape des
 * bloqueurs tant que des joueurs attaqués n'ont pas déclaré leurs bloqueurs.
 * Retourne l'étape atteinte.
 */
function advanceTo(g: GameState, target: TurnStep): TurnStep {
  const start = g.turn.step;
  while (g.turn.step !== target) {
    if (g.turn.step === "declareBlockers" && pendingBlockers(g).length > 0) {
      if (start === "declareBlockers") {
        throw new ActionError(`En attente des bloqueurs de ${names(pendingBlockers(g))}.`);
      }
      break;
    }
    if (g.turn.step === "combatDamage") pruneDamagePending(g);
    if (g.turn.step === "combatDamage" && g.combat?.damagePending?.length) {
      if (start === "combatDamage") throw new ActionError("En attente de la répartition des blessures de combat.");
      break;
    }
    enterStep(g, followingStep(g));
  }
  return g.turn.step;
}

/**
 * L'étape suivante. Sans attaquant, les étapes des bloqueurs et des blessures
 * de combat n'ont pas lieu (règle 508.8).
 */
function followingStep(g: GameState): TurnStep {
  if (g.turn.step === "upkeep" && (g.turn.extraUpkeeps ?? 0) > 0) return "upkeep";
  const normal = g.turn.step === "declareAttackers" && noAttack(g) ? "endCombat" : TURN_STEPS[stepIndex(g.turn.step) + 1]!;
  // Fin d'une phase : les phases supplémentaires créées (500.8) ont lieu avant la phase normale suivante.
  if (PHASE_END_STEPS.includes(g.turn.step)) {
    const queue = g.turn.extraPhases ?? [];
    if (queue.length > 0) {
      g.turn.resumeStep ??= normal;
      return queue[0] === "combat" ? "beginCombat" : queue[0] === "beginning" ? "untap" : "main2";
    }
    if (g.turn.resumeStep) return g.turn.resumeStep;
  }
  return normal;
}

/** Dernières étapes de phase où une phase supplémentaire peut s'insérer. */
const PHASE_END_STEPS: TurnStep[] = ["draw", "main1", "endCombat", "main2"];

/** La prochaine étape est-elle celle d'une phase supplémentaire (ou le retour de l'une d'elles) ? */
function extraPhaseNext(g: GameState): boolean {
  return PHASE_END_STEPS.includes(g.turn.step) && ((g.turn.extraPhases?.length ?? 0) > 0 || !!g.turn.resumeStep);
}

/** Les attaquants sont déclarés, et il n'y en a aucun. */
function noAttack(g: GameState): boolean {
  return !!g.combat?.attackersDeclared && Object.keys(g.combat.attackers).length === 0;
}

function logWaitingBlockers(g: GameState): void {
  log(g, null, `En attente des bloqueurs de ${names(pendingBlockers(g))}.`);
}

/** Les joueurs qui peuvent bloquer pour `playerId` (lui, ou son équipe en tours partagés). */
function defendingSide(g: GameState, playerId: PlayerId): PlayerId[] {
  return g.settings.sharedTurns ? teamOf(g, playerId) : [playerId];
}

/** Joueurs attaqués (ou leurs coéquipiers en tours partagés) qui n'ont pas encore déclaré leurs bloqueurs. */
function pendingBlockers(g: GameState): PlayerState[] {
  const combat = g.combat;
  if (!combat) return [];
  const attacked = new Set(
    Object.entries(combat.attackers)
      .filter(([id]) => g.cards[id]?.zone === "battlefield")
      .flatMap(([, defender]) => defendingSide(g, defender)),
  );
  return [...attacked]
    .filter((id) => !combat.blocksDeclared.includes(id))
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded);
}

/**
 * Le joueur a déclaré ses bloqueurs (ou n'en a aucun). Quand tout le camp d'un joueur attaqué
 * l'a fait, ses attaquants non bloqués le font savoir (Coveted Jewel).
 */
function markBlocksDeclared(g: GameState, playerId: PlayerId): void {
  const combat = g.combat!;
  combat.blocksDeclared.push(playerId);
  for (const defender of new Set(Object.values(combat.attackers))) {
    const side = defendingSide(g, defender);
    if (!side.includes(playerId) || !side.every((id) => combat.blocksDeclared.includes(id) || g.players[id]?.hasConceded)) continue;
    const unblocked = Object.entries(combat.attackers)
      .filter(([id, d]) => d === defender && onBattlefield(g, id) && !combat.blocked.includes(id))
      .map(([id]) => id);
    if (unblocked.length > 0) emit(g, { type: "unblocked", playerId: g.cards[unblocked[0]!]!.controllerId, defender, cardIds: unblocked });
  }
}

function newCombat(): CombatState {
  return { attackersDeclared: false, attackers: {}, attackTargets: {}, blockers: {}, blocked: [], blocksDeclared: [] };
}

/** Une créature cesse d'attaquer (et de viser un planeswalker ou une bataille). */
export function removeAttacker(combat: CombatState, id: CardInstanceId): void {
  delete combat.attackers[id];
  delete combat.attackTargets?.[id];
}

/** Le joueur qui défend un permanent attaqué : le contrôleur d'un planeswalker, le protecteur d'une bataille. */
function permanentDefender(g: GameState, target: CardInstance): PlayerId | null {
  const type = currentTypeLine(g, target);
  if (/\bBattle\b/.test(type)) return target.protectorId ?? null;
  if (/\bPlaneswalker\b/.test(type)) return target.controllerId;
  return null;
}

function onBattlefield(g: GameState, id: CardInstanceId): boolean {
  return g.cards[id]?.zone === "battlefield";
}

function blockersOfAttacker(g: GameState, attackerId: CardInstanceId): CardInstanceId[] {
  return Object.entries(g.combat?.blockers ?? {})
    .filter(([blocker, attacker]) => attacker === attackerId && onBattlefield(g, blocker))
    .map(([blocker]) => blocker);
}

/** Répartition proposée : le létal à chaque bloqueur dans l'ordre de déclaration, le reste au dernier (ou au joueur attaqué avec le piétinement). */
function defaultDamageSplit(g: GameState, attackerId: CardInstanceId): { blockers: Record<CardInstanceId, number>; defender: number } {
  const attacker = g.cards[attackerId]!;
  const power = Math.max(0, creatureStats(g, attacker).power);
  const trample = hasKeyword(g, attacker, "Trample");
  const deathtouch = hasKeyword(g, attacker, "Deathtouch");
  const blockers = blockersOfAttacker(g, attackerId);
  const split: Record<CardInstanceId, number> = {};
  let left = power;
  blockers.forEach((b, i) => {
    const last = i === blockers.length - 1;
    const amount = last && !trample ? left : Math.min(left, lethalDamage(g, g.cards[b]!, deathtouch));
    split[b] = amount;
    left -= amount;
  });
  return { blockers: split, defender: trample ? left : 0 };
}

/** Pourquoi cette répartition est refusée (null si elle est valide) : règle 510.1c, sans ordre des bloqueurs. */
function damageSplitError(g: GameState, attackerId: CardInstanceId, split: { blockers: Record<CardInstanceId, number>; defender: number }): string | null {
  const attacker = g.cards[attackerId]!;
  const power = Math.max(0, creatureStats(g, attacker).power);
  const live = blockersOfAttacker(g, attackerId);
  const entries = Object.entries(split.blockers);
  if (entries.some(([b, n]) => !live.includes(b) || !Number.isInteger(n) || n < 0) || !Number.isInteger(split.defender) || split.defender < 0) {
    return "Répartition invalide : seuls les bloqueurs de cet attaquant reçoivent des nombres entiers positifs.";
  }
  const total = entries.reduce((sum, [, n]) => sum + n, 0) + split.defender;
  if (total !== power) return `Il faut répartir exactement ${power} blessure${power > 1 ? "s" : ""} (${total} réparties).`;
  if (split.defender > 0) {
    if (!hasKeyword(g, attacker, "Trample")) return `${cardName(g, attacker)} n'a pas le piétinement : tout va aux bloqueurs.`;
    const deathtouch = hasKeyword(g, attacker, "Deathtouch");
    for (const b of live) {
      if ((split.blockers[b] ?? 0) < lethalDamage(g, g.cards[b]!, deathtouch)) {
        return `Piétinement : il faut assigner des blessures mortelles à ${cardName(g, g.cards[b]!)} avant d'en envoyer au joueur.`;
      }
    }
  }
  return null;
}

/**
 * Blessures de combat (règle 510) : d'abord les créatures avec l'initiative
 * ou la double initiative, puis les autres (et de nouveau la double initiative).
 */
function dealCombatDamage(g: GameState): void {
  const combat = g.combat;
  if (!combat) return;
  const attackers = Object.keys(combat.attackers).filter((id) => onBattlefield(g, id));
  if (attackers.length === 0) return;
  const firstStriker = (id: CardInstanceId) => hasKeyword(g, g.cards[id]!, "First strike") || hasKeyword(g, g.cards[id]!, "Double strike");
  const participants = [...attackers, ...Object.keys(combat.blockers).filter((id) => onBattlefield(g, id))];
  const passes: ("first" | "regular")[] = participants.some(firstStriker) ? ["first", "regular"] : ["regular"];
  combat.damagePasses = passes;
  combat.damagePassTotal = passes.length;
  delete combat.damagePending;
  delete combat.damageConfirmed;
  continueCombatDamage(g);
}

/** La créature inflige-t-elle des blessures de combat pendant ce passage ? */
function strikesInPass(g: GameState, id: CardInstanceId, pass: "first" | "regular", total: number): boolean {
  const kw = (k: Parameters<typeof hasKeyword>[2]) => hasKeyword(g, g.cards[id]!, k);
  const firstStriker = kw("First strike") || kw("Double strike");
  return onBattlefield(g, id) && (pass === "first" ? firstStriker : !firstStriker || kw("Double strike") || total === 1);
}

/** Cet attaquant doit-il répartir ses blessures lui-même (plusieurs bloqueurs, ou piétinement) ? */
function needsDamageAssignment(g: GameState, attackerId: CardInstanceId, pass: "first" | "regular", total: number): boolean {
  const combat = g.combat!;
  if (!combat.blocked.includes(attackerId) || !strikesInPass(g, attackerId, pass, total)) return false;
  if (creatureStats(g, g.cards[attackerId]!).power <= 0) return false;
  const live = blockersOfAttacker(g, attackerId).length;
  return live > 1 || (live > 0 && hasKeyword(g, g.cards[attackerId]!, "Trample"));
}

/**
 * 506.4 / 800.4a : un attaquant qui attend la répartition de ses blessures mais a quitté le combat entre-temps (il a quitté le
 * champ de bataille, ou le joueur qu'il attaquait a quitté la partie) n'a plus rien à répartir. Si plus personne n'attend,
 * les blessures reprennent.
 */
function pruneDamagePending(g: GameState): boolean {
  const combat = g.combat;
  if (!combat?.damagePending || !combat.damagePasses?.length) return false;
  const pass = combat.damagePasses[0]!;
  const total = combat.damagePassTotal ?? 1;
  const still = combat.damagePending.filter((a) => a in combat.attackers && onBattlefield(g, a) && needsDamageAssignment(g, a, pass, total));
  if (still.length === combat.damagePending.length) return false;
  for (const a of combat.damagePending) if (!still.includes(a)) delete combat.damageSplit?.[a];
  if (still.length > 0) {
    combat.damagePending = still;
    return true;
  }
  delete combat.damagePending;
  continueCombatDamage(g);
  return true;
}

/**
 * Enchaîne les passages de blessures. S'arrête quand un attaquant doit répartir ses blessures
 * (règle 510.1c) : `damagePending` liste ces attaquants, avec la répartition proposée dans `damageSplit`.
 */
function continueCombatDamage(g: GameState): void {
  const combat = g.combat;
  if (!combat) return;
  while (combat.damagePasses && combat.damagePasses.length > 0) {
    const pass = combat.damagePasses[0]!;
    const total = combat.damagePassTotal ?? 1;
    if (g.settings.enforceRules) {
      const needing = Object.keys(combat.attackers).filter(
        (a) => onBattlefield(g, a) && !(combat.damageConfirmed ?? []).includes(a) && needsDamageAssignment(g, a, pass, total),
      );
      if (needing.length > 0) {
        combat.damagePending = needing;
        for (const a of needing) (combat.damageSplit ??= {})[a] = defaultDamageSplit(g, a);
        log(g, null, `Répartition des blessures de ${names(needing.map((a) => g.players[g.cards[a]!.controllerId]!).filter((p, i, all) => all.indexOf(p) === i))} : ${needing.map((a) => cardName(g, g.cards[a]!)).join(", ")}.`);
        return;
      }
    }
    runDamagePass(g, pass, total);
    combat.damagePasses.shift();
    delete combat.damageConfirmed;
  }
  delete combat.damagePasses;
  delete combat.damagePassTotal;
}

function runDamagePass(g: GameState, pass: "first" | "regular", total: number): void {
  const combat = g.combat!;
  const attackers = Object.keys(combat.attackers).filter((id) => onBattlefield(g, id));
  const blockersOf = (attackerId: CardInstanceId) => blockersOfAttacker(g, attackerId);
  const strikes = (id: CardInstanceId) => strikesInPass(g, id, pass, total);
  const kw = (id: CardInstanceId, k: Parameters<typeof hasKeyword>[2]) => hasKeyword(g, g.cards[id]!, k);
  {
    type Hit = { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number };
    const hits: Hit[] = [];
    for (const a of attackers) {
      if (!strikes(a)) continue;
      const power = creatureStats(g, g.cards[a]!).power;
      if (power <= 0) continue;
      const trample = kw(a, "Trample");
      const defender = combat.attackers[a]!;
      // Attaque d'un planeswalker ou d'une bataille : les blessures vont à ce permanent (rien s'il a quitté le champ de bataille).
      const targetId = combat.attackTargets?.[a];
      const toDefender = (amount: number): Hit | null =>
        targetId ? (onBattlefield(g, targetId) ? { source: a, card: targetId, amount } : null) : { source: a, player: defender, amount };
      if (!combat.blocked.includes(a)) {
        const hit = toDefender(power);
        if (hit) hits.push(hit);
        continue;
      }
      // Répartition choisie par l'attaquant si elle est encore valide (puissance, bloqueurs), sinon la proposée.
      const chosen = combat.damageSplit?.[a];
      const split = chosen && !damageSplitError(g, a, chosen) ? chosen : defaultDamageSplit(g, a);
      for (const b of blockersOf(a)) {
        const amount = split.blockers[b] ?? 0;
        if (amount > 0) hits.push({ source: a, card: b, amount });
      }
      if (split.defender > 0) {
        const hit = toDefender(split.defender);
        if (hit) hits.push(hit);
      }
    }
    for (const [b, a] of Object.entries(combat.blockers)) {
      if (!strikes(b) || !onBattlefield(g, a)) continue;
      const power = creatureStats(g, g.cards[b]!).power;
      if (power > 0) hits.push({ source: b, card: a, amount: power });
    }
    // Toutes les blessures d'un même passage sont infligées en même temps : un seul événement (615.8).
    withDamageEvent(g, () => {
      for (const hit of hits) applyCombatHit(g, hit);
    });
    destroyLethal(g);
  }
}

function combatDamageSource(g: GameState, source: CardInstance): DamageSource {
  return { controllerId: source.controllerId, spell: false, creature: source, combat: true, colors: colorsOf(g, source) };
}

function applyCombatHit(g: GameState, hit: { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number }): void {
  const source = g.cards[hit.source]!;
  const to: Target = hit.card ? { kind: "card", id: hit.card } : { kind: "player", id: hit.player! };
  for (const piece of routeDamage(g, cardName(g, source), combatDamageSource(g, source), to, hit.amount)) {
    applyRoutedCombatHit(g, { source: hit.source, ...(piece.t.kind === "card" ? { card: piece.t.id } : { player: piece.t.id }), amount: piece.amount });
  }
}

function applyRoutedCombatHit(g: GameState, hit: { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number }): void {
  const source = g.cards[hit.source]!;
  const sourceName = cardName(g, source);
  const infect = hasKeyword(g, source, "Infect");
  // Prévention et blessures doublées (Statecraft, Glacial Chasm, Goldnight Castigator…).
  const modified = modifyDamage(
    g,
    combatDamageSource(g, source),
    hit.card ? { card: g.cards[hit.card] } : { player: hit.player },
    hit.amount,
  );
  if (modified <= 0) {
    log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return;
  }
  hit = { ...hit, amount: modified };
  // 120.4a : le surplus au-delà des blessures mortelles (contact mortel : 1 suffit, 702.2c), compte tenu des blessures déjà marquées.
  const struck = hit.card ? g.cards[hit.card] : undefined;
  const excess = struck && isCreature(g, struck) ? Math.max(0, hit.amount - (hasKeyword(g, source, "Deathtouch") ? Math.min(1, Math.max(0, creatureStats(g, struck).toughness - (struck.damage ?? 0))) : Math.max(0, creatureStats(g, struck).toughness - (struck.damage ?? 0)))) : 0;
  emit(g, { type: "damageDealt", cardId: source.instanceId, controllerId: source.controllerId, amount: hit.amount, combat: true, ...(excess > 0 ? { excess } : {}), ...(hit.card ? { targetId: hit.card } : { playerId: hit.player! }), ...(!source.faceDown ? { was: { dataId: source.cardId, faceIndex: source.faceIndex } } : {}), ...attachmentsOf(g, source) });
  if (hit.card) {
    const target = g.cards[hit.card]!;
    // Planeswalker : les blessures retirent des marqueurs de loyauté ; bataille : des marqueurs de défense.
    if (target.hasLoyalty) target.counters["loyalty"] = Math.max(0, (target.counters["loyalty"] ?? 0) - hit.amount);
    if (target.hasDefense) target.counters["défense"] = Math.max(0, (target.counters["défense"] ?? 0) - hit.amount);
    if (isCreature(g, target) || (!target.hasLoyalty && !target.hasDefense)) {
      if (infect || hasKeyword(g, source, "Wither")) {
        addCounters(g, target, "-1/-1", hit.amount);
      } else {
        target.damage = (target.damage ?? 0) + hit.amount;
      }
      if (isCreature(g, target) && !target.damagedBy?.includes(source.instanceId)) (target.damagedBy ??= []).push(source.instanceId);
    }
    if (hasKeyword(g, source, "Deathtouch")) target.deathtouched = true;
    const partner = pairedPartner(g, target);
    emit(g, { type: "damaged", cardId: target.instanceId, amount: hit.amount, ...(partner ? { pairedWith: partner.instanceId } : {}), first: target.lastDamagedTurn !== g.turn.number, combat: true, ...(!target.faceDown ? { was: { controllerId: target.controllerId, dataId: target.cardId, faceIndex: target.faceIndex } } : {}) });
    target.lastDamagedTurn = g.turn.number;
    log(g, null, `${sourceName} inflige ${plural(hit.amount, "blessure")} à ${cardName(g, target)}.`);
  } else if (hit.player) {
    const sharers = lifeSharers(g, hit.player).filter((p) => !p.hasConceded);
    const locked = lifeLocked(g, hit.player);
    const loss = hit.amount * lifeLossMultiplier(g, hit.player);
    for (const p of sharers) {
      if (infect) addPoison(g, [p], hit.amount);
      else if (!locked) p.life -= loss;
      if (source.isCommander) {
        p.commanderDamage[source.instanceId] = (p.commanderDamage[source.instanceId] ?? 0) + hit.amount;
      }
    }
    if (!infect && !locked && sharers.length > 0) emit(g, { type: "lifeLoss", playerId: hit.player, amount: loss });
    // Toxique N (702.164) : le joueur blessé par cette créature au combat reçoit aussi N marqueurs poison (cumulatif).
    const toxic = staticsOf(g, source).reduce((n, s) => n + (s.kind === "toxic" ? s.n : 0), 0);
    if (toxic > 0 && hit.amount > 0 && sharers.length > 0) {
      addPoison(g, sharers, toxic);
      log(g, null, `${sourceName} (toxique ${toxic}) : ${names(sharers)} ${sharers.length > 1 ? "reçoivent" : "reçoit"} ${plural(toxic, "marqueur poison", "marqueurs poison")}.`);
    }
    if (sharers.length > 0) emit(g, { type: "combatDamage", cardId: source.instanceId, controllerId: source.controllerId, playerId: hit.player, amount: hit.amount });
    // Rôder (702.76a) : les types de créature des sources qui ont infligé des blessures de combat à un joueur ce tour.
    if (sharers.length > 0 && hit.amount > 0) {
      const ctrl = g.players[source.controllerId]!;
      const known = ctrl.combatDamageTypes?.turn === g.turn.number ? ctrl.combatDamageTypes.types : [];
      const types = isChangeling(g, source) ? ["*"] : subtypesOf(currentTypeLine(g, source));
      ctrl.combatDamageTypes = { turn: g.turn.number, types: [...new Set([...known, ...types])] };
    }
    if (sharers.length > 0 && hit.amount > 0) noteDamagedPlayer(g, source, hit.player, true);
    if (sharers.length > 0) emit(g, { type: "playerDamaged", playerId: hit.player, amount: hit.amount });
    const what = infect ? plural(hit.amount, "marqueur poison", "marqueurs poison") : plural(hit.amount, "blessure");
    log(g, null, `${sourceName} inflige ${what} à ${names(sharers)}${infect ? "" : ` (${sharers[0]?.life ?? 0} PV)`}.`);
    // Monarque : le contrôleur d'une créature qui inflige des blessures de combat au monarque le devient (règle 724.2).
    if (g.monarch && sharers.some((p) => p.id === g.monarch)) setMonarch(g, source.controllerId);
    // Initiative (725.2) : le joueur dont des créatures blessent au combat celui qui l'a la prend.
    // C'est une capacité déclenchée de la désignation (« Whenever one or more creatures a player controls deal combat damage to you »),
    // une seule fois par joueur et par étape de dégâts.
    if (g.initiative && g.initiative !== source.controllerId && sharers.some((p) => p.id === g.initiative) && g.settings.enforceRules) {
      const key = `${g.turn.number}:${g.turn.step}:${g.initiative}`;
      const marks = ((g.initiativeHitMarks ??= {}) as Record<string, string>);
      if (marks[source.controllerId] !== key) {
        marks[source.controllerId] = key;
        emit(g, { type: "initiativeHit", playerId: source.controllerId, holderId: g.initiative });
      }
    }
  }
  if (hasKeyword(g, source, "Lifelink") && (cantGainLife(g, source.controllerId) || lifeLocked(g, source.controllerId))) {
    log(g, null, `${g.players[source.controllerId]!.name} ne peut pas gagner de points de vie.`);
  } else if (hasKeyword(g, source, "Lifelink")) {
    const gainers = lifeSharers(g, source.controllerId);
    for (const p of gainers) p.life += hit.amount;
    emit(g, { type: "lifeGain", playerId: source.controllerId, amount: hit.amount });
    log(g, null, `${names(gainers)} ${gainers.length > 1 ? "gagnent" : "gagne"} ${hit.amount} PV (lien de vie).`);
  }
}

/**
 * Des joueurs quittent la partie (abandon ou défaite). Avec les règles, leurs
 * cartes la quittent aussi (règle 800.4a) : on les range dans leur exil ; les
 * effets qui leur donnaient le contrôle d'objets prennent fin ; leurs capacités
 * et copies sur la pile cessent d'exister ; ce qu'ils contrôlent encore est
 * exilé. Si c'était leur tour, le tour passe au suivant.
 */
/**
 * Rebond (702.88a) : une carte exilée par rebond est proposée à son propriétaire au début de son entretien,
 * une à la fois (`pendingCast`). Appelée à l'entrée de l'entretien puis après chaque réponse.
 */
function offerRebound(g: GameState): void {
  if (g.pendingCast || g.turn.step !== "upkeep") return;
  for (const p of activePlayers(g)) {
    for (const id of p.zones.exile) {
      const c = g.cards[id]!;
      if (c.rebound !== p.id) continue;
      delete c.rebound;
      c.castPermission = { free: true, turn: g.turn.number, step: "upkeep", ignoreTiming: true, reason: "rebond" };
      g.pendingCast = { cardId: c.instanceId, playerId: p.id, declined: "stay" };
      log(g, null, `${p.name} peut relancer ${cardName(g, c)} depuis l'exil sans payer son coût (rebond) ; sinon elle reste exilée.`);
      return;
    }
  }
}

/**
 * Everybody Lives! (104.3, 104.2) : les joueurs qui ne peuvent pas perdre la partie ce tour restent en lice ; si le gagnant
 * annoncé (`winner`) ne peut pas gagner, personne ne perd. La concession reste toujours possible (104.3a).
 */
export function gameLosers(g: GameState, losers: PlayerState[], winner?: PlayerState): PlayerState[] {
  if (winner && winner.cantWinGameTurn === g.turn.number) {
    if (losers.length > 0) log(g, null, `${winner.name} ne peut pas gagner la partie ce tour.`);
    return [];
  }
  const kept = losers.filter((p) => p.cantLoseGameTurn === g.turn.number);
  if (kept.length > 0) log(g, null, `${names(kept)} ne ${kept.length > 1 ? "peuvent" : "peut"} pas perdre la partie ce tour.`);
  return losers.filter((p) => p.cantLoseGameTurn !== g.turn.number);
}

export function leaveGame(g: GameState, leaving: PlayerState[]): void {
  for (const p of leaving) p.hasConceded = true;
  for (const p of leaving) emit(g, { type: "playerLost", playerId: p.id });
  // Dernière équipe en lice : la victoire est dite dans le journal (le joueur n'a pas à la deviner).
  const over = evaluateOutcomeOver(g);
  if (over) {
    const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => g.players[id]!);
    if (alive.length > 0) log(g, null, `${names(alive)} ${alive.length > 1 ? "gagnent" : "gagne"} la partie.`);
  }
  // Le monarque quitte la partie : le joueur actif le devient, ou le suivant dans l'ordre du tour si c'est lui qui part (règle 724.4).
  // L'initiative quitte la partie avec son joueur : le joueur actif la prend, ou le suivant (725.4).
  // La partie est finie (104.1) : plus rien ne passe d'un joueur à l'autre (sinon « X devient le monarque » suit l'annonce de la victoire).
  if (over) {
    if (g.initiative && leaving.some((p) => p.id === g.initiative)) delete g.initiative;
    if (g.monarch && leaving.some((p) => p.id === g.monarch)) delete g.monarch;
  }
  if (g.initiative && leaving.some((p) => p.id === g.initiative)) {
    const from = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const next = [...g.turnOrder.slice(from), ...g.turnOrder.slice(0, from)].map((id) => g.players[id]!).find((p) => !p.hasConceded);
    delete g.initiative;
    if (next) takeInitiative(g, next.id);
  }
  if (g.monarch && leaving.some((p) => p.id === g.monarch)) {
    const from = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const next = [...g.turnOrder.slice(from), ...g.turnOrder.slice(0, from)].map((id) => g.players[id]!).find((p) => !p.hasConceded);
    delete g.monarch;
    if (next) setMonarch(g, next.id);
  }
  if (g.settings.enforceRules) {
    const ids = new Set(leaving.map((p) => p.id));
    for (const card of Object.values(g.cards)) {
      // Un objet peut cesser d'exister en route (un jeton, une copie ou une capacité liée à une carte déjà partie) : on ne le revoit pas.
      if (g.cards[card.instanceId] !== card) continue;
      if (card.zone === "exile" || card.zone === "planarDeck" || card.zone === "plane") continue;
      if (ids.has(card.ownerId)) {
        // Ses capacités et copies sur la pile cessent d'exister plus bas (dites dans le journal).
        if (card.zone === "stack" && (card.ability || card.spellCopy) && ids.has(card.controllerId)) continue;
        if (card.zone !== "library" && card.zone !== "schemes") moveCardTo(g, card.instanceId, "exile", "top");
      }
    }
    // 800.4a : les effets qui donnent à un joueur qui part le contrôle d'objets prennent fin ; les permanents reviennent au contrôleur suivant.
    if (g.continuousEffects) g.continuousEffects = g.continuousEffects.filter((e) => !(e.mod.kind === "control" && ids.has(e.mod.playerId)));
    // 800.4a : les capacités déclenchées retardées que contrôlait un joueur qui part cessent d'exister.
    if (g.delayedTriggers) g.delayedTriggers = g.delayedTriggers.filter((d) => !ids.has(d.controllerId));
    if (g.delayedTriggers?.length === 0) delete g.delayedTriggers;
    // Les permanents qu'un effet de contrôle avait donnés à un joueur qui part reviennent au contrôleur suivant (couche 2).
    syncControl(g);
    // 800.4a : les objets de la pile qui ne sont pas des cartes (capacités, copies) et que contrôlait un joueur qui part cessent d'exister ;
    // les autres objets qu'il contrôle encore (sorts d'un autre propriétaire, permanents mis sous son contrôle sans effet de contrôle) sont exilés.
    const gone: string[] = [];
    const exiled: string[] = [];
    for (const card of Object.values(g.cards)) {
      if (g.cards[card.instanceId] !== card) continue;
      if ((card.zone !== "stack" && card.zone !== "battlefield") || !ids.has(card.controllerId)) continue;
      (card.ability || card.spellCopy ? gone : exiled).push(cardName(g, card));
      moveCardTo(g, card.instanceId, "exile", "top");
    }
    if (gone.length > 0) log(g, null, `${names(leaving)} ${leaving.length > 1 ? "quittent" : "quitte"} la partie : ${gone.join(", ")} ${gone.length > 1 ? "cessent" : "cesse"} d'exister (800.4a).`);
    if (exiled.length > 0) log(g, null, `${names(leaving)} ${leaving.length > 1 ? "quittent" : "quitte"} la partie : ${exiled.join(", ")} ${exiled.length > 1 ? "sont exilés" : "est exilé"} (800.4a).`);
    if (g.combat) {
      for (const [id, defender] of Object.entries(g.combat.attackers)) {
        if (ids.has(defender)) removeAttacker(g.combat, id);
      }
    }
  }
  const active = g.players[g.turn.activePlayerId]!;
  if (active.hasConceded) {
    const stillActive = g.settings.sharedTurns
      ? teamOf(g, active.id).find((id) => !g.players[id]!.hasConceded)
      : undefined;
    if (stillActive) {
      g.turn.activePlayerId = stillActive;
    } else {
      const next = nextActivePlayer(g, active.id);
      // Partie finie : on donne la main sans dérouler de nouveau tour.
      if (next !== null && evaluateOutcomeOver(g)) g.turn.activePlayerId = next;
      else if (next !== null && g.settings.enforceRules) {
        // 800.4j : le tour continue jusqu'au bout sans joueur actif ; le suivant dans l'ordre du tour reçoit la priorité et fait avancer les étapes.
        log(g, null, `Le tour de ${active.name} continue sans joueur actif : ${g.players[turnDriverId(g)]!.name} reçoit la priorité à sa place (800.4j).`);
        if (g.priority && g.players[g.priority.playerId]!.hasConceded) g.priority.playerId = turnDriverId(g);
      } else if (next !== null) startTurn(g, next);
    }
  }
}

/**
 * 800.4g : un objet demande un choix à un joueur qui a quitté la partie. Si ce choix ne porte que sur des objets de ce joueur
 * (sa main, ses permanents, son vote), il n'a plus d'objet et l'effet reprend sans lui ; sinon, le contrôleur de l'objet choisit
 * un autre joueur pour le faire (un autre adversaire si le joueur parti était son adversaire, si possible).
 */
function settleLeftChoices(g: GameState): void {
  if (!g.settings.enforceRules) return;
  const retried = new Set<string>();
  for (let guard = 0; guard < 20; guard++) {
    const card = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice && g.players[c.cardChoice.playerId ?? c.controllerId]?.hasConceded);
    if (!card) return;
    const pending = card.cardChoice!;
    const gone = g.players[pending.playerId ?? card.controllerId]!;
    const controller = g.players[card.controllerId]!;
    if (controller.hasConceded) return;
    // 800.4f : un coût que le joueur parti devait payer (ou choisir de payer) n'est pas payé.
    if (pending.payMana) {
      log(g, null, `${gone.name} a quitté la partie : le coût de ${cardName(g, card)} n'est pas payé (800.4f).`);
      card.choices = { ...(card.choices ?? {}), [pending.index]: [] };
      delete card.cardChoice;
      if (card.ability) resolveAbility(g, card);
      else resolveTop(g, card.instanceId);
      continue;
    }
    const live = pending.options.filter((id) => {
      if (id.startsWith(PROLIFERATE_PLAYER)) return !g.players[id.slice(PROLIFERATE_PLAYER.length)]?.hasConceded;
      const c = g.cards[id];
      if (!c) return id.includes(":");
      return !g.players[c.ownerId]?.hasConceded;
    });
    if (pending.kind === "vote" || live.length === 0) {
      // L'effet reprend sans lui (les joueurs encore en lice sont recomptés) ; si la même question lui revient, elle reste sans réponse.
      const key = `${card.instanceId}:${pending.index}`;
      if (!retried.has(key)) log(g, null, `${gone.name} a quitté la partie : son choix pour ${cardName(g, card)} n'a plus d'objet (800.4a).`);
      if (retried.has(key)) card.choices = { ...(card.choices ?? {}), [pending.index]: [] };
      retried.add(key);
      delete card.cardChoice;
      if (card.ability) resolveAbility(g, card);
      else resolveTop(g, card.instanceId);
      continue;
    }
    const inGame = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
    const wasOpponent = gone.id !== controller.id && !areTeammates(g, gone.id, controller.id);
    const foes = opponentsOf(g, controller.id);
    const candidates = wasOpponent && foes.length > 0 ? foes : inGame;
    const original = { ...pending, options: live };
    if (candidates.length === 1) {
      card.cardChoice = { ...original, playerId: candidates[0]!.id };
      log(g, null, `${gone.name} a quitté la partie : ${candidates[0]!.name} fait son choix pour ${cardName(g, card)} (800.4g).`);
      return;
    }
    card.cardChoice = {
      index: pending.index,
      options: candidates.map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
      min: 1,
      max: 1,
      label: `${gone.name} a quitté la partie : choisis ${wasOpponent && foes.length > 0 ? "l'adversaire" : "le joueur"} qui fait son choix à sa place (« ${pending.label} »)`,
      playerId: controller.id,
      reassign: original,
    };
    log(g, null, `${gone.name} a quitté la partie : ${controller.name} choisit qui fait son choix pour ${cardName(g, card)} (800.4g).`);
    return;
  }
}

/** La partie est-elle finie (une seule équipe en lice) ? */
function evaluateOutcomeOver(g: GameState): boolean {
  const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
  return alive.length === 0 || g.teams.filter((t) => t.some((id) => alive.includes(id))).length <= 1;
}

/**
 * Actions d'état (règle 704), vérifiées après chaque action jusqu'à ce que
 * plus rien ne change. Les blessures mortelles s'appliquent toujours ; le
 * reste seulement quand l'hôte fait respecter les règles.
 */
/**
 * Vitesse (702.179) : une fois par tour, quand un adversaire du joueur actif perd des points de vie pendant son tour,
 * la vitesse du joueur actif (de 1 à 3) augmente de 1. La vitesse ne diminue jamais.
 */
function speedUp(g: GameState, loserId: PlayerId): void {
  const active = g.players[g.turn.activePlayerId];
  if (!active || !g.settings.enforceRules || active.speed === undefined || active.speed < 1 || active.speed >= 4 || active.speedUpTurn === g.turn.number) return;
  if (loserId === active.id || areTeammates(g, loserId, active.id)) return;
  // « This ability triggers only once each turn » : c'est une capacité déclenchée de la désignation de vitesse.
  active.speedUpTurn = g.turn.number;
  emit(g, { type: "speedTrigger", playerId: active.id });
}

/** Start your engines! (702.179a) : un joueur sans vitesse qui contrôle un permanent avec ce mot-clé a une vitesse de 1. */
function startEngines(g: GameState): void {
  for (const card of Object.values(g.cards)) {
    if (card.zone !== "battlefield" || card.faceDown) continue;
    const p = g.players[card.controllerId];
    if (!p || p.speed !== undefined) continue;
    const data = g.cardData[card.cardId];
    if (!/^Start your engines!/im.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "")) continue;
    p.speed = 1;
    log(g, null, `${p.name} démarre ses moteurs : sa vitesse est de 1 (${cardName(g, card)}).`);
  }
}

/**
 * 615.5 : la suite d'une prévention a lieu juste après l'événement de blessures (pas de pile) : « that much » vaut les blessures prévenues,
 * « that source's controller » le contrôleur de leur source. Les cibles choisies à la résolution doivent être encore là.
 */
function runPreventionFollowUps(g: GameState): void {
  const queue = g.preventionFollowUps;
  if (!queue?.length) return;
  delete g.preventionFollowUps;
  for (const { followUp, amount, sourcePlayerId, sourceCardId } of queue) {
    const base = followUp.source;
    const ability = base.ability ?? { sourceId: base.instanceId, sourceName: cardName(g, base), text: "", index: -1, faceIndex: 0 };
    const src: CardInstance = { ...base, ability: { ...ability, eventAmount: amount, eventPlayerId: sourcePlayerId, ...(sourceCardId ? { eventCardId: sourceCardId } : {}) } };
    const legal = followUp.targets.map((t, i) => followUp.legal[i] === true && (t.kind === "player" ? !!g.players[t.id] && !g.players[t.id]!.hasConceded : g.cards[t.id]?.zone === "battlefield" || g.cards[t.id]?.zone === "stack"));
    log(g, null, `${ability.sourceName} : ${amount} blessure${amount > 1 ? "s" : ""} prévenue${amount > 1 ? "s" : ""}.`);
    applySpellEffects(g, src, followUp.effects, followUp.targets, legal);
  }
}

/**
 * Emblème de Tibalt, Cosmic Impostor : « You may play cards exiled with Tibalt » : chaque carte exilée avec l'objet lié à l'emblème (`exileLink`)
 * reçoit la permission de son propriétaire d'emblème (jouer, terrains compris ; mana de n'importe quelle couleur), tant qu'elle reste exilée.
 */
function emblemExilePermissions(g: GameState): void {
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.command) {
      const emblem = g.cards[id];
      if (!emblem?.exileLink) continue;
      const st = staticsOfData(g.cardData[emblem.cardId], 0).find((s) => s.kind === "playExiledLinked");
      if (st?.kind !== "playExiledLinked") continue;
      for (const c of Object.values(g.cards)) {
        if (c.zone !== "exile" || c.exiledWith !== emblem.exileLink || c.faceDown || c.castPermission) continue;
        c.castPermission = { free: false, turn: g.turn.number, reason: cardName(g, emblem), lands: true, lasting: true, caster: p.id, ...(st.anyColor ? { anyColor: true } : {}) };
      }
    }
  }
}

function checkStateBasedActions(g: GameState): void {
  const outerBatch = g.zoneBatch;
  try {
    checkStateBasedActionsInner(g);
  } finally {
    if (outerBatch === undefined) delete g.zoneBatch;
    else g.zoneBatch = outerBatch;
  }
}

function checkStateBasedActionsInner(g: GameState): void {
  if (g.settings.enforceRules) startEngines(g);
  if (g.settings.enforceRules) emblemExilePermissions(g);
  // 704.5t : un donjon dont le marqueur est sur la dernière salle est terminé, une fois la capacité de cette salle partie de la pile.
  for (const p of Object.values(g.players)) {
    const d = p.dungeon;
    if (!d || !atBottomRoom(p)) continue;
    const pending = (g.events ?? []).some((e) => e.type === "roomEntered" && e.cardId === d.cardId) || g.stack.some((id) => g.cards[id]?.ability?.sourceId === d.cardId);
    if (!pending) completeDungeon(g, p);
  }
  for (let guard = 0; guard < 20; guard++) {
    const before = g.log.length;
    // 704.3 : les actions d'état d'un même passage ont lieu en même temps (603.10a : départs simultanés).
    g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
    g.zoneBatch = g.damageEventSeq;
    syncControl(g);
    // Khârn the Betrayer : l'adversaire choisi pendant la prévention prend le contrôle.
    for (const card of Object.values(g.cards)) {
      if (!card.betrayedTo) continue;
      const to = card.betrayedTo;
      delete card.betrayedTo;
      if (card.zone === "battlefield" && g.players[to] && !g.players[to]!.hasConceded) giveControl(g, card, to);
    }
    // Zygon Infiltrator : la copie prend fin quand la créature copiée n'est plus engagée (ou plus sur le champ de bataille).
    for (const card of Object.values(g.cards)) {
      const w = card.copyWhileTapped;
      if (!w || card.zone !== "battlefield") continue;
      const of = g.cards[w.of];
      if (of && of.zone === "battlefield" && of.tapped) continue;
      const before = cardName(g, card);
      card.cardId = w.revert;
      delete card.copyWhileTapped;
      if (card.copyBaseId === card.cardId) delete card.copyBaseId;
      log(g, null, `${before} n'est plus une copie : ${cardName(g, card)}.`);
    }
    // Weeping Angel : la créature dont les blessures ont été prévenues est mélangée dans la bibliothèque de son propriétaire.
    for (const card of Object.values(g.cards)) {
      if (!card.shuffleIntoLibrary) continue;
      delete card.shuffleIntoLibrary;
      if (card.zone !== "battlefield") continue;
      const owner = g.players[card.ownerId]!;
      const name = cardName(g, card);
      moveCardTo(g, card.instanceId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
    }
    runPreventionFollowUps(g);
    // 704.3 : toutes les actions d'état applicables sont repérées sur le même état (une seule portée des couches), puis faites
    // ensemble : une créature qui meurt ne change pas ce que voient les autres vérifications du même passage (son effet
    // statique compte encore) ; ce qui devient applicable après coup l'est au passage suivant.
    const sba = withLayerScope(g, () => scanStateBasedActions(g));
    if (sba.legendPending) {
      // 704.5j : le choix de la règle des légendes fait partie du passage : rien n'a lieu avant que chacun ait choisi.
      g.legendChoices = sba.legendPending;
      return;
    }
    delete g.legendChoices;
    delete g.legendKept;
    for (const run of sba.actions) run();
    if (g.settings.enforceRules) {
      // Déclencheurs d'état (603.8) : « When you have 20 or more life » (Transcendence) ; pas de nouveau déclenchement
      // tant que la capacité est encore sur la pile (ou en attente d'y être mise).
      // Seulement des événements ajoutés (rien que les couches lisent) : une seule évaluation des couches par permanent.
      withLayerScope(g, () => {
        for (const card of Object.values(g.cards)) {
          if (card.zone !== "battlefield" || card.faceDown) continue;
          // Les capacités déclenchées vues à travers les couches sont au plus les imprimées (`abilitiesWithLayers`) :
          // sans déclencheur d'état imprimé, inutile de calculer les couches du permanent.
          if (!abilitiesOf(g.cardData[card.cardId], card.faceIndex).triggers.some((t) => t.condition.on === "stateHolds" || t.condition.on === "lifeAtLeast")) continue;
          for (const t of abilitiesOfCard(g, card).triggers) {
            if (t.condition.on === "stateHolds") {
              if (!staticConditionHolds(g, t.condition.condition, card)) continue;
            } else if (t.condition.on !== "lifeAtLeast" || (g.players[card.controllerId]?.life ?? 0) < t.condition.amount) continue;
            if ((g.events ?? []).some((e) => e.type === "lifeState" && e.cardId === card.instanceId)) continue;
            if (g.stack.some((id) => g.cards[id]!.ability?.sourceId === card.instanceId && g.cards[id]!.ability?.text === t.text)) continue;
            if (g.triggerOrder?.some((o) => o.ids.some((id) => g.cards[id]?.ability?.sourceId === card.instanceId))) continue;
            emit(g, { type: "lifeState", cardId: card.instanceId });
          }
        }
      });
      ascendCheck(g);
      // Un commandant au cimetière ou en exil retourne dans la zone de commandement (règle 903.9a).
      for (const card of Object.values(g.cards)) {
        if (card.isCommander && (card.zone === "graveyard" || card.zone === "exile") && !card.faceDown) {
          if (g.players[card.ownerId]!.hasConceded || card.commanderDeclined) continue;
          askCommanderZone(g, card);
        }
      }
    }
    if (g.log.length === before) return;
  }
}

/** Met des marqueurs sur un permanent (rien si Solemnity l'interdit) ; rend le nombre de marqueurs mis. */
export function addCounters(g: GameState, card: CardInstance, kind: string, n: number): number {
  if (n <= 0 || countersForbiddenOn(g, card)) return 0;
  if (card.zone === "battlefield") n = counterCount(g, card, kind, n);
  const before = card.counters[kind] ?? 0;
  card.counters[kind] = before + n;
  if (card.zone === "battlefield") {
    const first = card.countersPutTurn !== g.turn.number;
    card.countersPutTurn = g.turn.number;
    emit(g, { type: "countersPut", cardId: card.instanceId, kind, amount: n, before, ...(first ? { first } : {}), ...(countersActor ? { by: countersActor } : {}) });
  }
  return n;
}

/**
 * Retire des marqueurs d'un permanent ou d'une carte en exil ; rend le nombre retiré. Émet `countersRemoved` et, pour le dernier marqueur
 * de temps, `lastTimeCounter` (702.62a, 702.63a).
 */
export function removeCounters(g: GameState, card: CardInstance, kind: string, n: number): number {
  const had = card.counters[kind] ?? 0;
  const k = Math.min(had, Math.max(0, n));
  if (k === 0) return 0;
  setCounter(card, kind, had - k);
  if (card.zone === "battlefield" || card.zone === "exile") emit(g, { type: "countersRemoved", cardId: card.instanceId, kind, amount: k, zone: card.zone });
  if (kind === "time" && had - k === 0) emit(g, { type: "lastTimeCounter", cardId: card.instanceId });
  return k;
}

/**
 * Hardened Scales, Corpsejack Menace, Doubling Season : le nombre de marqueurs réellement mis (614, 616). Quand l'ordre change
 * le résultat (Hardened Scales et un doublement), le contrôleur du permanent choisit (616.1).
 */
function counterCount(g: GameState, card: CardInstance, kind: string, n: number): number {
  const owner = g.players[card.controllerId];
  if (!owner) return n;
  const effects: Replacement<{ n: number }>[] = [];
  for (const id of owner.zones.battlefield) {
    const source = g.cards[id]!;
    staticsOf(g, source).forEach((s, i) => {
      if (s.kind !== "counterModify" || (s.counter && s.counter !== kind) || (s.creature && !isCreature(g, card))) return;
      if (s.other && id === card.instanceId) return;
      if (s.anyTypes && !s.anyTypes.some((t) => (t === "creature" ? isCreature(g, card) : currentTypeLine(g, card).toLowerCase().includes(t)))) return;
      effects.push({
        id: `counterModify:${id}:${i}`,
        label: `${cardName(g, source)} : ${s.plusOne ? "un marqueur de plus" : "deux fois plus de marqueurs"}`,
        applies: (e) => e.n > 0,
        apply: (e) => ({ n: s.plusOne ? e.n + 1 : e.n * 2 }),
      });
    });
  }
  if (effects.length === 0) return n;
  const harmful = kind === "-1/-1";
  return resolveReplacements({ n }, effects, { score: (e) => (harmful ? e.n : -e.n), chooser: { playerId: owner.id, what: `Marqueurs ${kind} sur ${cardName(g, card)}` } }).event.n;
}

/** Parallel Lives, Anointed Procession, Doubling Season : le nombre de jetons réellement créés par ce joueur (chaque doublement s'applique une fois, 614.5). */
export function tokenCount(g: GameState, playerId: PlayerId, n: number): number {
  const player = g.players[playerId];
  if (!player || n <= 0) return n;
  const effects: Replacement<{ n: number }>[] = [];
  for (const id of player.zones.battlefield) {
    staticsOf(g, g.cards[id]!).forEach((s, i) => {
      if (s.kind === "tokenDouble") effects.push({ id: `tokenDouble:${id}:${i}`, label: `${cardName(g, g.cards[id]!)} : deux fois plus de jetons`, applies: () => true, apply: (e) => ({ n: e.n * 2 }) });
    });
  }
  return effects.length ? resolveReplacements({ n }, effects, { score: (e) => -e.n }).event.n : n;
}

/** Donne des marqueurs poison (rien si Solemnity l'interdit : « Players can't get counters »). */
function addPoison(g: GameState, players: PlayerState[], n: number): void {
  if (n <= 0 || playersCantGetCounters(g)) return;
  for (const p of players) p.poison += n;
}

export function setCounter(card: CardInstance, kind: string, value: number): void {
  if (value > 0) card.counters[kind] = value;
  else delete card.counters[kind];
}

/**
 * Les données d'une copie modifiée (Ratadrabik : « except it's not legendary
 * and it's a 2/2 black Zombie in addition to its other colors and types »),
 * ajoutées une fois pour toutes à `g.cardData` ; rend leur identifiant.
 */
function stripPTDefinition(text: string, name: string, strip: boolean): string {
  if (!strip) return text;
  const short = name.split(",")[0]!;
  return text
    .split("\n")
    .filter((line) => !((line.startsWith(name) || line.startsWith(short) || /^~/.test(line)) && /\bpower (?:and toughness )?(?:is|are)(?: each)? equal to\b/i.test(line)))
    .join("\n");
}

export function copyDataWith(g: GameState, dataId: string, faceIndex: number, except: CopyExcept): string {
  const id = `${dataId}#copie:${faceIndex}:${JSON.stringify(except)}`;
  if (g.cardData[id]) return id;
  const base = g.cardData[dataId]!;
  const face = base.faces?.[faceIndex];
  let typeLine = face?.typeLine ?? base.typeLine;
  if (except.nonLegendary) typeLine = typeLine.replace(/\bLegendary\s+/, "");
  if (except.legendary && !/\bLegendary\b/.test(typeLine)) typeLine = `Legendary ${typeLine}`;
  let [types, subs] = typeLine.split(/\s+—\s+/) as [string, string | undefined];
  // 707.9b : « it's a legendary Alien » : les sous-types sont remplacés.
  if (except.setSubtypes) subs = except.setSubtypes.join(" ");
  for (const t of except.types ?? []) {
    if (!new RegExp(`\\b${t}\\b`).test(types)) types = /\bCreature\b/.test(types) ? types.replace(/\bCreature\b/, `${t} Creature`) : `${types} ${t}`;
  }
  const subList = (subs ?? "").split(/\s+/).filter(Boolean);
  for (const sub of except.subtypes ?? []) if (!subList.includes(sub)) subList.push(sub);
  typeLine = subList.length > 0 ? `${types} — ${subList.join(" ")}` : types;
  const oldName = face?.name ?? base.name;
  let text = stripPTDefinition(face?.oracleText ?? base.oracleText, oldName, except.power !== undefined);
  // 707.9d : une exception qui fixe les couleurs (« it's white ») ou remplace les sous-types (« it's a legendary Alien ») retire la capacité
  // caractéristique de l'original qui les définit (Devoid, « ~ is all colors », Changeling) ; pas une exception « in addition to ».
  const dropped = [
    ...(except.setColors ? [/^Devoid\b/i, /^(?:~|this \w+|.+?) is (?:all colors|colorless)\.?$/i] : []),
    ...(except.setSubtypes ? [/^Changeling\b/i] : []),
  ];
  if (dropped.length > 0) text = text.split("\n").filter((line) => !dropped.some((re) => re.test(line))).join("\n");
  const keptKeywords = base.keywords.filter((k) => !(except.setColors && /^Devoid$/i.test(k)) && !(except.setSubtypes && /^Changeling$/i.test(k)));
  // 201.5 : la copie renommée parle d'elle-même sous son nouveau nom.
  if (except.name) text = text.split(oldName).join(except.name);
  // Flesh Duplicate : la disparition, seulement si l'original ne l'a pas.
  const vanishing = except.vanishingIfNone && !/^Vanishing\b/m.test(text) ? [`Vanishing ${except.vanishingIfNone}`] : [];
  g.cardData[id] = {
    ...base,
    id,
    name: except.name ?? oldName,
    manaCost: except.noManaCost ? "" : (face?.manaCost ?? base.manaCost),
    ...(except.noManaCost ? { manaValue: 0 } : {}),
    typeLine,
    // 707.9d : une exception qui fixe la force et l'endurance retire la capacité caractéristique de l'original qui les définit.
    oracleText: [text, ...vanishing, ...(except.keywords ?? []).map((k) => k.replace(/^\w/, (c) => c.toUpperCase())), ...(except.abilities ?? [])].filter(Boolean).join("\n"),
    keywords: [...new Set([...keptKeywords, ...(except.keywords ?? []).map((k) => k.replace(/^\w/, (c) => c.toUpperCase()))])],
    ...(except.startingLoyalty ? { loyalty: except.startingLoyalty } : {}),
    power: except.power ?? face?.power ?? base.power,
    toughness: except.toughness ?? face?.toughness ?? base.toughness,
    colors: except.setColors ? [...except.setColors] : [...new Set([...base.colors, ...(except.colors ?? [])])],
    faces: undefined,
  } as CardData;
  return id;
}

/** Une Classe prend les données de son niveau : le texte des niveaux atteints (elle redevient elle-même hors du champ de bataille). */
export function setClassLevel(g: GameState, card: CardInstance, level: number): void {
  const baseId = card.copyBaseId ?? card.cardId;
  const base = g.cardData[baseId];
  if (!base) return;
  const id = `${baseId}#niveau:${level}`;
  g.cardData[id] ??= { ...base, id, oracleText: classLevelText(base.oracleText, level) };
  card.copyBaseId ??= card.cardId;
  card.cardId = id;
  card.counters["niveau"] = level;
}

/**
 * Improvise : les artefacts engagés pour payer le sort. Ils doivent être à son lanceur, dégagés, et
 * ne pas dépasser le mana générique du coût.
 */
/** Lancer depuis le cimetière : le coût et la face, ou `undefined` si ce n'est pas demandé (ou refusé avec un message). */
function graveyardCastOption(
  g: GameState,
  card: CardInstance,
  actor: PlayerState,
  kind: "flashback" | "disturb" | "escape" | "discard" | "aftermath" | "counters" | undefined,
  permission: CardInstance["castPermission"],
): { mana: string; reason: string; face?: number; exile: boolean; escapeN?: number; discard?: boolean; discardLand?: boolean; removeCounters?: number } | undefined {
  if (!kind || permission) return undefined;
  if (card.zone !== "graveyard" || card.ownerId !== actor.id) throw new ActionError("Cette carte n'est pas dans ton cimetière.");
  const data = g.cardData[card.cardId]!;
  const name = cardName(g, card);
  if (kind === "flashback") {
    const cost = flashbackCost(data, 0);
    if (!cost) throw new ActionError(`${name} n'a pas de rétrospective (flashback).`);
    return { mana: cost, reason: "rétrospective", exile: true };
  }
  // Après-coup (aftermath, 702.127a) : la seconde moitié se lance depuis le cimetière, puis est exilée.
  if (kind === "aftermath") {
    const face = aftermathFace(data);
    if (face === null) throw new ActionError(`${name} n'a pas d'après-coup (aftermath).`);
    return { mana: data.faces![face]!.manaCost ?? "", reason: "après-coup (aftermath)", face, exile: true };
  }
  if (kind === "disturb") {
    const cost = disturbCost(data);
    if (!cost) throw new ActionError(`${name} n'a pas de perturbation (disturb).`);
    return { mana: cost, reason: "perturbation", face: 1, exile: true };
  }
  // Quilled Greatwurm : « You may cast this card from your graveyard by removing six counters from among creatures you control in addition to paying its other costs. »
  if (kind === "counters") {
    const n = graveyardCounterCost(data);
    if (!n) throw new ActionError(`${name} ne se lance pas depuis le cimetière en retirant des marqueurs.`);
    return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: `retrait de ${n} marqueurs`, exile: false, removeCounters: n };
  }
  // Dragon Man : « You may cast this card from your graveyard by discarding a card in addition to paying its other costs. »
  if (kind === "discard") {
    const text = data.faces?.[0]?.oracleText ?? data.oracleText;
    const mana = data.faces?.[0]?.manaCost ?? data.manaCost;
    // Saut (jump-start, 702.133a) : défausser une carte en plus ; exilée ensuite si elle devait quitter la pile.
    if (/^Jump-start\b/m.test(text) || card.jumpStartTurn === g.turn.number) return { mana, reason: "saut (jump-start)", exile: true, discard: true };
    // Retracer (retrace, 702.81a) : défausser une carte de terrain en plus.
    if (/^Retrace\b/m.test(text)) return { mana, reason: "retracer (retrace)", exile: false, discard: true, discardLand: true };
    if (!/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/im.test(data.faces?.[0]?.oracleText ?? data.oracleText)) {
      throw new ActionError(`${name} ne se lance pas depuis le cimetière en défaussant une carte.`);
    }
    return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: "défausse d'une carte", exile: false, discard: true };
  }
  // Échappée imprimée (702.138a) : son propre coût ; sinon celle donnée par Underworld Breach (coût de mana de la carte).
  const printed = escapeCost(data, 0);
  if (printed) return { mana: printed.mana, reason: "échappée", exile: false, escapeN: printed.n };
  const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
  const n = escapeGranted(g, actor.id, typeLine);
  if (!n || /\bLand\b/.test(typeLine)) throw new ActionError(`${name} n'a pas l'échappée (escape).`);
  return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: "échappée", exile: false, escapeN: n };
}

/** Échappée : les `n` autres cartes du cimetière à exiler pour le coût. */
function escapeCards(g: GameState, actor: PlayerState, spell: CardInstance, ids: CardInstanceId[], n: number): CardInstance[] {
  const unique = [...new Set(ids)];
  if (unique.length !== n) throw new ActionError(`Échappée : choisis exactement ${n} autres cartes de ton cimetière à exiler.`);
  return unique.map((id) => {
    const c = getCard(g, id);
    if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === spell.instanceId) throw new ActionError("Échappée : il faut exiler d'autres cartes de ton cimetière.");
    return c;
  });
}

/** Convocation (702.51) : les créatures engagées paient {1} ou un mana de leur couleur ; renvoie le coût restant et le nombre de {1} payés. */
function convokeCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number): { cards: CardInstance[]; cost: string; generic: number } {
  if (ids.length === 0) return { cards: [], cost, generic: 0 };
  const name = cardName(g, spell);
  if (!/^Convoke\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas Convoke.`);
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  let left = cost;
  let generic = 0;
  let genericRoom = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0);
  for (const c of cards) {
    if (c.zone !== "battlefield" || c.controllerId !== actor.id || !isCreature(g, c)) throw new ActionError("Convoke : il faut engager des créatures que tu contrôles.");
    if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
    // Un symbole de sa couleur d'abord (il paie un mana de sa couleur), sinon {1}.
    const color = colorsOf(g, c).map((k) => `{${k}}`).find((sym) => left.includes(sym));
    if (color) left = left.replace(color, "");
    else if (genericRoom > 0) {
      genericRoom--;
      generic++;
    } else throw new ActionError("Convoke : plus rien à payer avec cette créature.");
  }
  return { cards, cost: left, generic };
}

function improviseCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number): CardInstance[] {
  if (ids.length === 0) return [];
  const name = cardName(g, spell);
  if (!/^Improvise\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas Improvise.`);
  const unique = [...new Set(ids)];
  const cards = unique.map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "battlefield" || c.controllerId !== actor.id) throw new ActionError("Improvise : il faut engager des artefacts que tu contrôles.");
    if (!/\bArtifact\b/.test(currentTypeLine(g, c))) throw new ActionError(`${cardName(g, c)} n'est pas un artefact.`);
    if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
  }
  const generic = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0);
  if (cards.length > generic) throw new ActionError(`Improvise : seulement ${generic} mana générique à payer.`);
  return cards;
}

/** Fouille (702.66a) : les cartes du cimetière exilées, chacune payant {1} du coût générique (taxes comprises). */
function delveCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number, extraGeneric: number): CardInstance[] {
  if (ids.length === 0) return [];
  const name = cardName(g, spell);
  if (!/^Delve\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas la fouille.`);
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === spell.instanceId) throw new ActionError("Fouille : il faut exiler des cartes de ton cimetière.");
  }
  const generic = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0) + Math.max(0, extraGeneric);
  if (cards.length > generic) throw new ActionError(`Fouille : seulement ${generic} mana générique à payer.`);
  return cards;
}

/** Les valeurs copiables d'une créature face cachée (707.2, 708.2) : une créature 2/2 incolore, sans nom, sans capacités. */
function faceDownCopyData(g: GameState): string {
  const id = "#face-cachee";
  g.cardData[id] ??= { id, oracleId: id, name: "", manaCost: "", manaValue: 0, typeLine: "Creature", oracleText: "", power: "2", toughness: "2", colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "", collectorNumber: "" };
  return id;
}

/**
 * Les valeurs copiables d'un permanent (707.2) : ses données, modifiées par les effets de copie seulement. Le niveau
 * d'une Classe n'en fait pas partie (la copie arrive au niveau 1), et face cachée le permanent est la créature 2/2 sans nom.
 */
export function copiable(g: GameState, card: CardInstance): { dataId: string; faceIndex: number } {
  if (card.faceDown) return { dataId: faceDownCopyData(g), faceIndex: 0 };
  return { dataId: card.cardId.replace(/#niveau:\d+$/, ""), faceIndex: card.faceIndex };
}

/**
 * Les données d'une créature arrivée en copie d'une autre (Clone) ; avec
 * `keepOthers`, elle garde aussi ses autres capacités (Sakashima).
 */
function enterCopyData(g: GameState, selfDataId: string, copiedId: string, copiedFace: number, keepOthers: boolean, vehicleCrew?: number): string {
  const copied = g.cardData[copiedId]!;
  const face = copied.faces?.[copiedFace];
  if (!keepOthers && !face && !vehicleCrew) return copiedId;
  const id = `${copiedId}#copie:${copiedFace}${keepOthers ? `+${selfDataId}` : ""}${vehicleCrew ? `+vehicule${vehicleCrew}` : ""}`;
  if (g.cardData[id]) return id;
  const self = g.cardData[selfDataId]!;
  const name = face?.name ?? copied.name;
  // Ses autres capacités : toutes ses lignes sauf « enter as a copy », son nom remplacé par celui de la copie.
  const others = keepOthers
    ? self.oracleText
        .split("\n")
        .filter((line) => !/enter as a copy of/i.test(line))
        .map((line) => [self.name, self.name.split(",")[0]!].reduce((t, n) => t.split(n).join(name), line))
    : [];
  g.cardData[id] = {
    ...copied,
    id,
    name,
    manaCost: face?.manaCost ?? copied.manaCost,
    // Imposter Mech : « except it's a Vehicle artifact with crew 3 and it loses all other card types ».
    typeLine: vehicleCrew ? "Artifact — Vehicle" : (face?.typeLine ?? copied.typeLine),
    oracleText: [face?.oracleText ?? copied.oracleText, ...others, ...(vehicleCrew ? [`Crew ${vehicleCrew}`] : [])].filter(Boolean).join("\n"),
    power: face?.power ?? copied.power,
    toughness: face?.toughness ?? copied.toughness,
    colors: copied.colors,
    keywords: [...new Set([...copied.keywords, ...(keepOthers ? self.keywords : [])])],
    faces: undefined,
  } as CardData;
  return id;
}

/** Ascension (702.131b) : un joueur qui contrôle un permanent avec l'ascension et dix permanents ou plus obtient la bénédiction de la cité. */
function ascendCheck(g: GameState): void {
  for (const p of Object.values(g.players)) {
    if (p.citysBlessing || p.hasConceded || p.zones.battlefield.length < 10) continue;
    const hasAscend = p.zones.battlefield.some((id) => {
      return staticsOf(g, g.cards[id]!).some((s) => s.kind === "ascend");
    });
    if (hasAscend) grantCitysBlessing(g, p);
  }
}

export function grantCitysBlessing(g: GameState, p: PlayerState): void {
  if (p.citysBlessing) return;
  p.citysBlessing = true;
  log(g, null, `${p.name} obtient la bénédiction de la cité.`);
}

type StateBasedScan = {
  /** Les actions d'état repérées, à faire ensemble (704.3). */
  actions: (() => void)[];
  /** 704.5j : des joueurs doivent encore choisir la légende qu'ils gardent : le passage attend leur choix. */
  legendPending?: NonNullable<GameState["legendChoices"]>;
};

/**
 * 704.3 : repère, sans rien modifier, toutes les actions d'état applicables au même état ; elles sont faites ensuite, ensemble.
 * À appeler dans une portée des couches (`withLayerScope`).
 */
function scanStateBasedActions(g: GameState): StateBasedScan {
  const actions: (() => void)[] = [];
  const present = (id: CardInstanceId) => g.cards[id]?.zone === "battlefield";
  actions.push(...lethalActions(g));
  if (!g.settings.enforceRules) return { actions };
  // 704.5a/b/c, 903.10a : défaites (points de vie, bibliothèque vide, poison, blessures de commandant).
  const losers = g.turnOrder
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded)
    .map((p) => [p, eliminationReason(g, p, noLoseAtZeroLife(g, p.id))] as const)
    .filter(([p, reason]) => reason !== null && p.cantLoseGameTurn !== g.turn.number);
  if (losers.length > 0 && !evaluateOutcomeOver(g)) {
    actions.push(() => {
      const still = losers.filter(([p]) => !p.hasConceded);
      if (still.length === 0) return;
      for (const [p, reason] of still) {
        p.lostReason = reason!;
        log(g, null, `${p.name} perd la partie (${reason}).`);
      }
      leaveGame(g, still.map(([p]) => p));
    });
  }
  for (const card of Object.values(g.cards)) {
    if (card.zone !== "battlefield") continue;
    const id = card.instanceId;
    // 704.5q : marqueurs +1/+1 et -1/-1 : ils s'annulent.
    const plus = card.counters["+1/+1"] ?? 0;
    const minus = card.counters["-1/-1"] ?? 0;
    if (plus > 0 && minus > 0) {
      actions.push(() => {
        const c = g.cards[id]!;
        const n = Math.min(c.counters["+1/+1"] ?? 0, c.counters["-1/-1"] ?? 0);
        if (n <= 0) return;
        setCounter(c, "+1/+1", (c.counters["+1/+1"] ?? 0) - n);
        setCounter(c, "-1/-1", (c.counters["-1/-1"] ?? 0) - n);
      });
    }
    // 704.5i : planeswalker sans loyauté.
    if (card.hasLoyalty && (card.counters["loyalty"] ?? 0) <= 0 && /\bPlaneswalker\b/.test(currentTypeLine(g, card))) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${name} n'a plus de loyauté et va au cimetière.`);
      });
    }
    // Bataille sans marqueur de défense (704.5v, 704.5w). Un Siège dont la capacité inhérente s'est déclenchée
    // (310.12b) reste jusqu'à ce qu'elle ait quitté la pile ; sinon il va au cimetière de son propriétaire.
    if (card.hasDefense && /\bBattle\b/.test(currentTypeLine(g, card))) {
      if ((card.counters["défense"] ?? 0) > 0) {
        if (card.defeatTriggered) actions.push(() => void delete g.cards[id]!.defeatTriggered);
      } else {
        const name = cardName(g, card);
        const siege = /\bSiege\b/.test(currentTypeLine(g, card));
        if (siege && !card.defeatTriggered) {
          actions.push(() => {
            if (!present(id)) return;
            g.cards[id]!.defeatTriggered = true;
            emit(g, { type: "defeated", cardId: id });
            log(g, null, `${name} n'a plus de marqueurs de défense : sa capacité « vaincu » se déclenche.`);
          });
        } else if (!siege || !((g.events ?? []).some((e) => e.type === "defeated" && e.cardId === id) || g.stack.some((sid) => g.cards[sid]?.ability?.sourceId === id))) {
          actions.push(() => {
            if (!present(id)) return;
            moveCardTo(g, id, "graveyard", "top");
            log(g, null, `${name} n'a plus de marqueurs de défense : elle est vaincue.`);
          });
        }
      }
    }
    if (card.faceDown) continue;
    // Une saga à son dernier chapitre est sacrifiée une fois ce chapitre parti de la pile (règle 714.4).
    const last = sagaChapters(g.cardData[card.cardId], card.faceIndex);
    if (last > 0 && (card.counters["lore"] ?? 0) >= last && !(g.events ?? []).some((e) => e.type === "lore" && e.cardId === id) && !g.stack.some((sid) => g.cards[sid]!.ability?.sourceId === id)) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        sacrificePermanent(g, g.cards[id]!);
        log(g, null, `${name} a fini son dernier chapitre : elle est sacrifiée.`);
      });
    }
    // Nine Lives : exilée à neuf marqueurs.
    const rule = staticsOf(g, card).find((st) => st.kind === "exileAtCounters");
    if (rule && rule.kind === "exileAtCounters" && (card.counters[rule.counter] ?? 0) >= rule.count) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        moveCardTo(g, id, "exile", "top");
        log(g, null, `${name} a ${rule.count} marqueurs ${rule.counter} : elle est exilée.`);
      });
    }
  }
  // 704.5j : règle des légendes ; le choix de chaque joueur (`keepLegend`, noté dans `legendKept`) est appliqué avec les autres actions d'état.
  const groups: NonNullable<GameState["legendChoices"]> = [];
  legendGroups(g, groups);
  const pending: NonNullable<GameState["legendChoices"]> = [];
  for (const group of groups) {
    const kept = group.ids.find((id) => g.legendKept?.includes(id));
    if (!kept) {
      pending.push(group);
      continue;
    }
    const player = g.players[group.playerId]!;
    actions.push(() => {
      for (const id of group.ids) if (id !== kept && present(id)) moveCardTo(g, id, "graveyard", "top");
      log(g, player.id, `Règle des légendes : ${player.name} garde ${group.name} ; les autres vont au cimetière.`);
    });
  }
  if (pending.length > 0) return { actions: [], legendPending: pending };
  illegalAttachmentActions(g, actions);
  roleRuleActions(g, actions);
  return { actions };
}

function legendGroups(g: GameState, groups: NonNullable<GameState["legendChoices"]>): void {
  for (const player of Object.values(g.players)) {
    const byName = new Map<string, CardInstanceId[]>();
    for (const id of player.zones.battlefield) {
      const card = g.cards[id]!;
      if (card.faceDown || !/\bLegendary\b/.test(currentTypeLine(g, card))) continue;
      // Sakashima (tous ses permanents), Cadric (ses jetons) : la règle ne s'applique pas.
      if (!legendRuleApplies(g, card)) continue;
      const name = cardName(g, card);
      byName.set(name, [...(byName.get(name) ?? []), id]);
    }
    for (const [name, ids] of byName) {
      if (ids.length < 2 || player.hasConceded) continue;
      groups.push({ playerId: player.id, name, ids });
    }
  }
}

/**
 * Aura attachée à un objet illégal (704.5m : hôte qui ne correspond plus à « Enchant … », protection
 * contre la couleur de l'aura) → cimetière ; Équipement attaché à un permanent qui n'est plus une
 * créature ou qui en est protégé (704.5n) → il se détache et reste sur le champ de bataille.
 */
function illegalAttachmentActions(g: GameState, actions: (() => void)[]): void {
  for (const card of Object.values(g.cards)) {
    const id = card.instanceId;
    // Aura attachée à un joueur (704.5m) : « Enchant player / opponent ». Elle va au cimetière si le joueur
    // a quitté la partie ou ne correspond plus à la restriction (« Enchant opponent » dont le contrôleur change).
    if (card.zone === "battlefield" && !card.faceDown && card.attachedPlayer && /\bAura\b/.test(currentTypeLine(g, card))) {
      const hostPlayer = g.players[card.attachedPlayer];
      const data = g.cardData[card.cardId];
      const spec = auraTarget(currentTypeLine(g, card), data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const illegal = !hostPlayer || hostPlayer.hasConceded || !spec?.player || (spec.opponent && (hostPlayer.id === card.controllerId || areTeammates(g, hostPlayer.id, card.controllerId)));
      if (illegal) {
        const name = cardName(g, card);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} est attachée à un joueur illégal et va au cimetière.`);
        });
      }
      continue;
    }
    if (card.zone !== "battlefield" || card.faceDown || !card.attachedTo) continue;
    const host = g.cards[card.attachedTo];
    // Animate Dead : « Enchant creature card in a graveyard » : l'Aura attachée à une carte de cimetière reste tant que la carte y est (303.4a, 704.5m).
    if (host && host.zone !== "battlefield" && /\bAura\b/.test(currentTypeLine(g, card))) {
      const data = g.cardData[card.cardId];
      const spec = auraTarget(currentTypeLine(g, card), data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const legalHere = !!spec?.graveyard && !card.reanimated && host.zone === "graveyard" && isLegalTarget(g, spec, { kind: "card", id: host.instanceId }, card.controllerId, card.instanceId);
      if (!legalHere && (spec?.graveyard || card.reanimated)) {
        const name = cardName(g, card);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} n'enchante plus une carte légale et va au cimetière.`);
        });
      }
      continue;
    }
    if (!host || host.zone !== "battlefield") continue;
    const hostId = host.instanceId;
    const typeLine = currentTypeLine(g, card);
    const name = cardName(g, card);
    // L'objet est encore sur le champ de bataille, attaché au même hôte, au moment d'agir.
    const unchanged = () => g.cards[id]?.zone === "battlefield" && g.cards[id]!.attachedTo === hostId;
    if (/\bAura\b/.test(typeLine)) {
      const data = g.cardData[card.cardId];
      const oracle = data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      const spec = auraTarget(typeLine, oracle);
      // Animate Dead, Necromancy : « enchant creature put onto the battlefield with ~ » remplace l'enchantement imprimé (la même créature, toujours une créature).
      const link = card.reanimated;
      const illegal = link
        ? link.id !== host.instanceId || (host.moves ?? 0) !== link.moves || !isCreature(g, host) || protectedFromObject(g, host, card)
        : (spec?.graveyard && !card.bestowed) || (spec?.permanent && !matchesPermanent(g, host, spec.permanent, card.controllerId)) || protectedFromObject(g, host, card);
      if (illegal && card.bestowed) {
        // Grâce (702.103f) : elle se détache et reste sur le champ de bataille, comme une créature.
        actions.push(() => {
          if (!unchanged()) return;
          const c = g.cards[id]!;
          delete c.attachedTo;
          emitUnattached(g, c, hostId);
          unbestow(g, c);
        });
      } else if (illegal) {
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} est attachée à un objet illégal et va au cimetière.`);
        });
      }
    } else if (/\bEquipment\b/.test(typeLine) || /\bFortification\b/.test(typeLine)) {
      // Équipement : créature ; Fortification : terrain.
      const legalHost = /\bFortification\b/.test(typeLine) ? /\bLand\b/.test(currentTypeLine(g, host)) : isCreature(g, host);
      if (!legalHost || protectedFromObject(g, host, card)) {
        actions.push(() => {
          if (!unchanged()) return;
          delete g.cards[id]!.attachedTo;
          emitUnattached(g, g.cards[id]!, hostId);
          log(g, null, `${name} n'est plus attaché à un permanent légal : il se détache.`);
        });
      }
    }
  }
}

/**
 * Rôles (303.7a) : si plusieurs Rôles du même contrôleur sont attachés à un même permanent, tous sauf le plus récent
 * (le dernier arrivé sur le champ de bataille) vont au cimetière de leur propriétaire.
 */
function roleRuleActions(g: GameState, actions: (() => void)[]): void {
  for (const player of Object.values(g.players)) {
    const byHost = new Map<CardInstanceId, CardInstance[]>();
    for (const id of player.zones.battlefield) {
      const card = g.cards[id];
      if (!card || card.zone !== "battlefield" || !card.attachedTo || card.controllerId !== player.id) continue;
      if (!/\bAura\b/.test(currentTypeLine(g, card)) || !/\bRole\b/.test(currentTypeLine(g, card))) continue;
      byHost.set(card.attachedTo, [...(byHost.get(card.attachedTo) ?? []), card]);
    }
    for (const roles of byHost.values()) {
      for (const old of roles.slice(0, -1)) {
        const id = old.instanceId;
        const name = cardName(g, old);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} (Rôle) va au cimetière : un Rôle plus récent est attaché au même permanent.`);
        });
      }
    }
  }
}

/**
 * 704.5f/g/h : les créatures d'endurance nulle ou négative vont au cimetière, celles qui ont des blessures mortelles (ou
 * infligées par une source avec le contact mortel) sont détruites. Toutes sont repérées avant que la première parte.
 */
function lethalActions(g: GameState): (() => void)[] {
  const actions: (() => void)[] = [];
  for (const p of Object.values(g.players)) {
    for (const id of p.zones.battlefield) {
      const card = g.cards[id];
      if (!card || card.zone !== "battlefield" || !isCreature(g, card) || !hasLethalDamage(g, card)) continue;
      const positive = creatureStats(g, card).toughness > 0;
      const name = cardName(g, card);
      actions.push(() => {
        const c = g.cards[id];
        if (c?.zone !== "battlefield") return;
        // Des blessures mortelles détruisent la créature (704.5g) ; une endurance nulle ou négative ne la détruit pas (704.5f) : aucun remplacement de destruction.
        if (positive && replaceDestruction(g, c)) return;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${name} meurt.`);
      });
    }
  }
  return actions;
}

/** Les créatures blessées mortellement (ou d'endurance nulle) vont au cimetière, toutes en même temps (704.3, 603.10a). */
function destroyLethal(g: GameState): void {
  const actions = withLayerScope(g, () => lethalActions(g));
  if (actions.length === 0) return;
  const outer = g.zoneBatch;
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  g.zoneBatch ??= g.damageEventSeq;
  try {
    for (const run of actions) run();
  } finally {
    if (outer === undefined) delete g.zoneBatch;
    else g.zoneBatch = outer;
  }
}

/** Joueurs actifs encore en lice (plusieurs en tours partagés). */
function activePlayers(g: GameState): PlayerState[] {
  const ids = g.settings.sharedTurns ? teamOf(g, g.turn.activePlayerId) : [g.turn.activePlayerId];
  return ids.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
}

/**
 * Début d'un tour : l'étape de dégagement n'a pas de priorité (règle 502.4),
 * on enchaîne donc directement sur l'entretien.
 */
function startTurn(g: GameState, playerId: PlayerId, extra = false): void {
  // Sorts lancés pendant le tour qui se termine (726.3a, loups-garous d'Innistrad).
  const counts = Object.values(g.players).map((p) => ({ id: p.id, n: p.castHistory?.turn === g.turn.number ? p.castHistory.spells.length : 0 }));
  const previousActive = g.turn.activePlayerId;
  g.lastTurnSpells = { turn: g.turn.number, total: counts.reduce((s, c) => s + c.n, 0), max: Math.max(0, ...counts.map((c) => c.n)), byActive: counts.find((c) => c.id === previousActive)?.n ?? 0 };
  // 800.4m : les effets « jusqu'au prochain tour » d'un joueur parti durent jusqu'au moment où son tour aurait commencé.
  if (!extra) {
    const order = g.turnOrder;
    const from = order.indexOf(g.turn.baseActiveId ?? previousActive);
    for (let i = 1; from >= 0 && i < order.length; i++) {
      const id = order[(from + i) % order.length]!;
      if (id === playerId) break;
      if (!g.players[id]!.hasConceded) continue;
      const before = g.continuousEffects?.length ?? 0;
      endEffectsUntilTurnOf(g, id);
      if ((g.continuousEffects?.length ?? 0) < before) log(g, null, `Les effets « jusqu'au prochain tour de ${g.players[id]!.name} » prennent fin : son tour aurait commencé (800.4m).`);
    }
  }
  g.turn.number += 1;
  g.turn.activePlayerId = playerId;
  // Gideon Jura : « during target opponent's next turn » : ce tour-ci est le sien ; une obligation d'un tour passé prend fin.
  if (g.forcedAttacks) {
    g.forcedAttacks = g.forcedAttacks.filter((f) => f.turn === undefined || f.turn === g.turn.number);
    for (const f of g.forcedAttacks) if (f.turn === undefined && f.playerId === playerId) f.turn = g.turn.number;
    if (g.forcedAttacks.length === 0) delete g.forcedAttacks;
  }
  // Un tour supplémentaire n'avance pas l'ordre du tour (500.7).
  if (!extra) g.turn.baseActiveId = playerId;
  delete g.turn.extraPhases;
  delete g.turn.resumeStep;
  delete g.turn.cleanupAgain;
  g.turn.planarDieRolls = 0;
  // 722 : le contrôle d'un tour finit avec lui ; un nouvel effet prend le relais si le joueur qui commence son tour en subit un (le dernier résolu l'emporte).
  delete g.turnControl;
  const taken = (g.turnControlPending ?? []).filter((c) => c.controlledId === playerId);
  if (g.turnControlPending) {
    g.turnControlPending = g.turnControlPending.filter((c) => c.controlledId !== playerId);
    if (g.turnControlPending.length === 0) delete g.turnControlPending;
  }
  const control = taken.reverse().find((c) => !g.players[c.controllerId]?.hasConceded);
  if (control) {
    g.turnControl = control;
    // Emrakul, the Promised End : le tour supplémentaire suit le tour contrôlé (il n'est pas contrôlé, 500.7).
    if (control.extraTurnAfter) (g.extraTurns ??= []).push(playerId);
    log(g, null, `${g.players[control.controllerId]!.name} contrôle le tour de ${g.players[playerId]!.name} : il prend toutes ses décisions.`);
  }
  delete g.turn.extraUpkeeps;
  delete g.turn.upkeeps;
  for (const p of Object.values(g.players)) p.landsPlayed = 0;
  g.combat = null;
  // Les permanents des joueurs actifs ne sont plus « malades » (règle 302.6).
  for (const p of activePlayers(g)) {
    for (const id of p.zones.battlefield) delete g.cards[id]!.summoningSick;
  }
  log(g, null, `Tour ${g.turn.number}${extra ? " (supplémentaire)" : ""} : c'est à ${activeNames(g)}.`);
  enterStep(g, "untap");
  enterStep(g, "upkeep");
}

/** Entre dans une étape et fait ses actions obligatoires (actions de tour). */
function enterStep(g: GameState, step: TurnStep): void {
  // Phases supplémentaires (500.8) : on consomme celle qui commence, ou le retour à la suite normale du tour.
  if (PHASE_END_STEPS.includes(g.turn.step)) {
    const queue = g.turn.extraPhases ?? [];
    if (queue.length > 0 && step === (queue[0] === "combat" ? "beginCombat" : queue[0] === "beginning" ? "untap" : "main2")) {
      const kind = queue.shift();
      if (queue.length === 0) delete g.turn.extraPhases;
      if (kind === "beginning") g.turn.extraBeginning = true;
      else delete g.turn.extraBeginning;
      log(g, null, kind === "combat" ? "Phase de combat supplémentaire." : kind === "beginning" ? "Phase de début supplémentaire." : "Phase principale supplémentaire.");
    } else if (queue.length === 0 && g.turn.resumeStep === step) {
      delete g.turn.resumeStep;
      delete g.turn.extraBeginning;
    }
  }
  if (step === "upkeep") {
    if (g.turn.step === "upkeep") {
      g.turn.extraUpkeeps = Math.max(0, (g.turn.extraUpkeeps ?? 0) - 1);
      log(g, null, "Étape d'entretien supplémentaire.");
    }
    g.turn.upkeeps = (g.turn.upkeeps ?? 0) + 1;
  }
  g.turn.step = step;
  // Mise hors phase : les permanents du joueur actif reviennent avant son dégagement (règle 502.1).
  if (step === "untap") phaseIn(g, activePlayers(g));
  // Jour et nuit (726.3a) : le joueur actif du tour précédent n'a lancé aucun sort → la nuit ; deux ou plus → le jour.
  // Une phase de début supplémentaire (Sphinx of the Second Sun) n'est pas le début d'un tour : ni jour / nuit, ni fin des effets « until your next turn ».
  const turnStart = step === "untap" && !g.turn.extraBeginning;
  if (turnStart && g.dayNight && g.lastTurnSpells?.turn === g.turn.number - 1) {
    if (g.dayNight === "day" && g.lastTurnSpells.byActive === 0) setDayNight(g, "night");
    else if (g.dayNight === "night" && g.lastTurnSpells.byActive >= 2) setDayNight(g, "day");
  }
  // Provocation : elle dure jusqu'au prochain tour du joueur qui a provoqué.
  if (turnStart) {
    const active = activePlayers(g).map((p) => p.id);
    if (g.attackBans) {
      g.attackBans = g.attackBans.filter((b) => !active.includes(b.protectedId));
      if (g.attackBans.length === 0) delete g.attackBans;
    }
    if (g.attackDirection && active.includes(g.attackDirection.controllerId)) delete g.attackDirection;
    for (const pid of g.turnOrder) {
      for (const id of g.players[pid]!.zones.battlefield) {
        const c = g.cards[id]!;
        if (!c.goadedBy) continue;
        c.goadedBy = c.goadedBy.filter((by) => !active.includes(by));
        if (c.goadedBy.length === 0) delete c.goadedBy;
      }
    }
  }
  // L'Anneau (niveau 3) : les bloqueurs du porteur sont sacrifiés à la fin du combat.
  if ((step === "endCombat" || step === "main2" || step === "end") && g.endOfCombatSacrifice?.length) {
    for (const id of g.endOfCombatSacrifice) {
      const c = g.cards[id];
      if (c?.zone !== "battlefield") continue;
      const name = cardName(g, c);
      sacrificePermanent(g, c);
      log(g, null, `${g.players[c.controllerId]?.name ?? ""} sacrifie ${name} (fin du combat).`);
    }
    delete g.endOfCombatSacrifice;
  }
  // Myriade : les jetons sont exilés à la fin du combat.
  if ((step === "endCombat" || step === "main2" || step === "end") && g.endOfCombatExile?.length) {
    for (const id of g.endOfCombatExile) {
      const c = g.cards[id];
      if (c?.zone === "battlefield") moveCardTo(g, id, "exile", "top");
    }
    delete g.endOfCombatExile;
  }
  // Actions retardées (603.7) : au début de la prochaine étape de fin (The Eternal Wanderer, Flickerwisp, Chandra…).
  if (step === "upkeep" || step === "draw" || step === "main1" || step === "main2" || step === "beginCombat" || step === "endCombat" || step === "end") {
    // 800.4j : le tour d'un joueur parti continue ; ses étapes déclenchent encore les capacités « each … step » des autres.
    const stepPlayers = activePlayers(g);
    for (const p of stepPlayers.length > 0 ? stepPlayers : [g.players[g.turn.activePlayerId]!]) emit(g, { type: "step", step, playerId: p.id });
  }
  // Monarque : il pioche une carte au début de son étape de fin (règle 724.2).
  if (step === "end" && g.monarch && g.settings.enforceRules) {
    const monarch = activePlayers(g).find((p) => p.id === g.monarch);
    if (monarch) {
      log(g, null, `${monarch.name} est le monarque.`);
      drawCards(g, monarch, 1);
    }
  }
  // Rebond (702.88a) : au début de l'entretien, chaque sort exilé se relance gratuitement ou jamais.
  if (step === "upkeep" && (g.turn.upkeeps ?? 1) <= 1) offerRebound(g);
  // Herald's Horn : la carte du dessus va en main si c'est une créature du type choisi.
  if (step === "upkeep" && g.settings.enforceRules) {
    for (const p of activePlayers(g)) {
      for (const id of p.zones.battlefield) {
        const horn = g.cards[id]!;
        if (!horn.chosenType || !staticsOf(g, horn).some((st) => st.kind === "heraldsHorn")) continue;
        const topId = p.zones.library[0];
        const top = topId ? g.cards[topId] : undefined;
        if (!top) continue;
        const data = g.cardData[top.cardId];
        const typeLine = data?.typeLine ?? "";
        if (/\bCreature\b/.test(typeLine) && typeLineHasCreatureType(typeLine, data?.oracleText ?? "", horn.chosenType)) {
          addRevealed(top, g.turnOrder);
          moveCardTo(g, top.instanceId, "hand", "top");
          log(g, null, `${p.name} révèle ${cardName(g, top)} avec ${cardName(g, horn)} et le met dans sa main.`);
        } else {
          log(g, null, `${p.name} regarde la carte du dessus de sa bibliothèque (${cardName(g, horn)}).`);
        }
      }
    }
  }
  // Au début de la première phase principale, un marqueur de savoir sur chaque saga (règle 714.3b).
  if (step === "main1" && g.settings.enforceRules) {
    for (const p of activePlayers(g)) {
      for (const id of p.zones.battlefield) {
        const card = g.cards[id]!;
        if (card.faceDown || sagaChapters(g.cardData[card.cardId], card.faceIndex) === 0) continue;
        const from = card.counters["lore"] ?? 0;
        if (addCounters(g, card, "lore", 1) === 0) continue;
        log(g, null, `${cardName(g, card)} reçoit un marqueur de savoir (${from + 1}).`);
        emit(g, { type: "lore", cardId: id, from, to: from + 1 });
      }
    }
  }
  // « Until your next turn » : les effets du joueur actif prennent fin au début de son tour.
  if (turnStart) {
    const active = new Set(activePlayers(g).map((p) => p.id));
    for (const id of active) endEffectsUntilTurnOf(g, id);
    // Jace, Architect of Thought : les capacités « until your next turn » (objets de la zone de commandement) prennent fin.
    for (const p of Object.values(g.players)) {
      for (const cid of [...p.zones.command]) {
        const c = g.cards[cid]!;
        if (!c.expiresTurnOf || !active.has(c.expiresTurnOf)) continue;
        p.zones.command = p.zones.command.filter((x) => x !== cid);
        delete g.cards[cid];
        log(g, null, `« ${g.cardData[c.cardId]?.oracleText ?? ""} » prend fin.`);
      }
    }
    for (const id of active) {
      const p = g.players[id]!;
      if (!p.untilNextTurn) continue;
      delete p.untilNextTurn;
      log(g, null, `Les effets « jusqu'à son prochain tour » sur ${p.name} prennent fin.`);
    }
  }
  // Le mana inutilisé disparaît entre deux étapes (règle 500.4).
  for (const p of Object.values(g.players)) {
    // Colossal Plow : le mana « gardé » survit aux changements d'étape jusqu'à la fin du tour.
    const kept = emptyPool();
    if (p.manaPersist?.turn === g.turn.number) {
      for (const k of Object.keys(kept) as ManaType[]) kept[k] = Math.min(p.manaPool[k], p.manaPersist.mana[k]);
      p.manaPersist = { turn: g.turn.number, mana: { ...kept } };
    } else delete p.manaPersist;
    p.manaPool = kept;
    delete p.restrictedMana;
    delete p.manaRiders;
  }
  switch (step) {
    case "beginCombat":
      g.combat = newCombat();
      break;
    case "declareAttackers": {
      // Aucune créature ne peut attaquer : la déclaration (vide) se fait d'office.
      const combat = g.combat;
      if (!combat || !g.settings.enforceRules) break;
      const players = activePlayers(g);
      const able = players.some((p) => p.zones.battlefield.some((id) => canAttack(g, g.cards[id]!)));
      const foes = g.turnOrder.some((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
      if (!able || !foes) {
        combat.attackersDeclared = true;
        if (players.length === 0) log(g, null, "Personne n'attaque : le joueur actif a quitté la partie (800.4j).");
        else log(g, null, `${names(players)} n'${players.length > 1 ? "ont" : "a"} aucune créature pouvant attaquer.`);
      }
      break;
    }
    case "declareBlockers": {
      // Ceux qui n'ont aucune créature capable de bloquer un attaquant n'ont rien à déclarer.
      const combat = g.combat;
      if (!combat) break;
      for (const p of pendingBlockers(g)) {
        const attackers = Object.entries(combat.attackers)
          .filter(([, d]) => defendingSide(g, d).includes(p.id))
          .map(([id]) => g.cards[id]!)
          .filter((c) => c?.zone === "battlefield");
        const able = p.zones.battlefield.some((id) => attackers.some((a) => canBlock(g, g.cards[id]!, a)));
        if (!able) {
          markBlocksDeclared(g, p.id);
          if (g.settings.enforceRules) log(g, null, `${p.name} n'a aucune créature pouvant bloquer.`);
        }
      }
      break;
    }
    case "combatDamage":
      dealCombatDamage(g);
      break;
    case "main2":
      g.combat = null;
      break;
    case "cleanup":
      // Spider Climb, Lightning Reflexes : lancé hors vitesse de rituel, le permanent est sacrifié au prochain nettoyage.
      for (const card of Object.values(g.cards)) {
        if (!card.sacrificeAtCleanup) continue;
        delete card.sacrificeAtCleanup;
        if (card.zone === "battlefield") {
          log(g, null, `${cardName(g, card)} est sacrifié (lancé avec le flash hors vitesse de rituel).`);
          sacrificePermanent(g, card);
        }
      }
      // Les blessures et les effets « jusqu'à la fin du tour » disparaissent (règle 514.2).
      for (const card of Object.values(g.cards)) {
        delete card.damage;
        delete card.deathtouched;
        delete card.damagedBy;
        delete card.blockRequirements;
        delete card.regenerationShield;
        { delete card.ptBoost; delete card.ptBoostFrom; }
        delete card.ptSwitches;
        delete card.crewed;
        delete card.crewedBy;
        delete card.saddled;
        delete card.saddledBy;
        if (card.tempCopyRevert) {
          card.cardId = card.tempCopyRevert;
          delete card.tempCopyRevert;
          if (card.copyBaseId === card.cardId) delete card.copyBaseId;
        }
        if (card.animated && !card.animated.forever) delete card.animated;
      }
      delete g.damagePreventions;
      delete g.damageModifiers;
      delete g.graveyardReplaces;
      delete g.enterControls;
      delete g.drawShields;
      delete g.damageUnpreventableTurn;
      delete g.damageRedirects;
      // Fin des effets « jusqu'à la fin du tour » (514.2), contrôle compris (Dihada −11) : le contrôleur est recalculé.
      endTurnEffects(g);
      syncControl(g);
      delete g.manaBonuses;
      break;
  }
  if (!g.settings.autoTurnActions) return;
  const players = activePlayers(g);
  switch (step) {
    case "untap":
      // Brine Elemental : « skips their next untap step » : rien ne se dégage pour ce joueur à cette étape (500.11).
      for (const p of players.filter((x) => (x.skipUntapSteps ?? 0) > 0)) {
        if (--p.skipUntapSteps! <= 0) delete p.skipUntapSteps;
        log(g, null, `${p.name} passe son étape de dégagement.`);
        players.splice(players.indexOf(p), 1);
      }
      // « doesn't untap during its controller's next untap step » : l'étape de ces joueurs est consommée, même pour un permanent déjà dégagé.
      const skippedNow = new Set<string>();
      for (const other of Object.values(g.cards)) {
        if (other.zone !== "battlefield" || !other.skipUntap || !players.some((p) => p.id === other.skipUntap!.player)) continue;
        skippedNow.add(other.instanceId);
        if (other.skipUntap.steps > 1) other.skipUntap.steps--;
        else delete other.skipUntap;
      }
      for (const p of players) {
        for (const id of p.zones.battlefield) {
          const c = g.cards[id]!;
          // « doesn't untap during your untap step » (Traxos, Claustrophobia), « …next untap step » (Ojutai's Breath).
          if (c.tapped && g.settings.enforceRules && (doesntUntap(g, c) || skippedNow.has(id) || untapHeld(g, c))) {
            log(g, null, `${cardName(g, c)} ne se dégage pas.`);
            continue;
          }
          // 502.3 : le contrôleur a choisi de le laisser engagé (The Pandorica).
          if (c.tapped && c.stayTapped && mayStayTapped(g, c)) {
            log(g, null, `${p.name} choisit de ne pas dégager ${cardName(g, c)}.`);
            continue;
          }
          untap(g, c);
        }
      }
      if (players.length > 0) log(g, null, `${names(players)} ${players.length > 1 ? "dégagent leurs" : "dégage ses"} permanents.`);
      // Drumbellower, Unwinding Clock : les autres joueurs dégagent aussi ces permanents.
      if (g.settings.enforceRules) {
        for (const id of g.turnOrder) {
          const other = g.players[id]!;
          if (other.hasConceded || players.some((p) => p.id === id)) continue;
          const list = untapDuringOthers(g, id);
          for (const c of list) {
            if (doesntUntap(g, c)) continue;
            untap(g, c);
          }
          if (list.length > 0) log(g, null, `${other.name} dégage ${list.map((c) => cardName(g, c)).join(", ")} pendant l'étape de dégagement de ${names(players)}.`);
        }
      }
      break;
    case "draw":
      if (skipsFirstDraw(g)) {
        log(g, null, `${names(players)} ne ${players.length > 1 ? "piochent" : "pioche"} pas au premier tour.`);
      } else {
        for (const p of players) {
          // Solitary Confinement : « Skip your draw step ».
          if (g.settings.enforceRules && skipsDrawStep(g, p.id)) log(g, null, `${p.name} passe son étape de pioche.`);
          else drawCards(g, p, 1);
        }
      }
      break;
    case "cleanup":
      for (const p of players) {
        const excess = p.zones.hand.length - maxHandSizeOf(g, p.id);
        if (excess > 0 && !hasNoMaxHandSize(g, p.id)) {
          log(g, null, `${p.name} a ${p.zones.hand.length} cartes en main et doit en défausser ${excess} (maximum ${maxHandSizeOf(g, p.id)}).`);
        }
      }
      break;
  }
}

/**
 * Cartes que le joueur doit encore défausser à l'étape de nettoyage pour
 * revenir à la taille maximale de main (règle 514.1). Le tour ne passe pas
 * avant. Sans « actions du tour automatiques », rien n'est imposé ; défausser
 * à la main (glisser au cimetière) compte aussi.
 */
export function handSizeDiscards(g: GameState, playerId: PlayerId): number {
  if (!g.settings.autoTurnActions || g.turn.step !== "cleanup") return 0;
  const player = activePlayers(g).find((p) => p.id === playerId);
  if (!player || player.lostReason || hasNoMaxHandSize(g, playerId)) return 0;
  return Math.max(0, player.zones.hand.length - maxHandSizeOf(g, playerId));
}

/**
 * Le premier joueur ne pioche pas à son premier tour dans une partie à deux
 * (règle 103.8a), ni l'équipe qui commence en Géant à deux têtes (103.8b).
 * En multijoueur, tout le monde pioche.
 */
function skipsFirstDraw(g: GameState): boolean {
  if (g.turn.number !== 1) return false;
  return g.turnOrder.length === 2 || g.settings.mode === "twoHeadedGiant";
}

/**
 * Un joueur devient le monarque (règle 724). Les cartes exilées par Palace Jailer
 * reviennent quand un adversaire de celui qui les a exilées le devient.
 */
/** Le donjon en cours du joueur est-il sur sa dernière salle ? */
function atBottomRoom(player: PlayerState): boolean {
  const d = player.dungeon;
  return !!d && (dungeonRooms(d.name).find((r) => r.name === d.room)?.leadsTo.length ?? 0) === 0;
}

/**
 * Ce que le joueur choisit en s'aventurant (701.49) : le donjon où entrer (s'il n'est dans aucun, ou s'il est sur la
 * dernière salle : le donjon est alors terminé d'abord), sinon la salle suivante.
 */
export function ventureOptions(g: GameState, player: PlayerState, undercity?: boolean): string[] {
  if (!player.dungeon || atBottomRoom(player)) return undercity ? ["Undercity"] : VENTURE_DUNGEONS;
  return dungeonRooms(player.dungeon.name).find((r) => r.name === player.dungeon!.room)?.leadsTo ?? [];
}

/** Retire le donjon terminé (309.7, 704.5t). */
function completeDungeon(g: GameState, player: PlayerState): void {
  const d = player.dungeon;
  if (!d) return;
  delete g.cards[d.cardId];
  delete player.dungeon;
  (player.completedDungeons ??= []).push(d.name);
  log(g, null, `${player.name} termine le donjon ${d.name}.`);
  emit(g, { type: "dungeonCompleted", playerId: player.id, name: d.name });
}

/** S'aventurer (701.49) : entrer dans un donjon ou avancer d'une salle ; la capacité de la salle se déclenche. */
export function ventureInto(g: GameState, player: PlayerState, chosen: string | undefined, undercity?: boolean): void {
  if (player.dungeon && atBottomRoom(player)) completeDungeon(g, player);
  const options = ventureOptions(g, player, undercity);
  const pick = chosen && options.includes(chosen) ? chosen : options[0];
  if (!pick) return;
  if (!player.dungeon) {
    const dataId = `dungeon:${pick}`;
    g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: pick, manaCost: "", manaValue: 0, typeLine: "Dungeon", oracleText: DUNGEON_TEXTS[pick] ?? "", colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
    const card = newInstance(g, dataId, player.id, "command");
    const first = dungeonRooms(pick)[0]!;
    player.dungeon = { cardId: card.instanceId, name: pick, room: first.name };
    log(g, null, `${player.name} entre dans le donjon ${pick} : ${first.name}.`);
  } else {
    player.dungeon.room = pick;
    log(g, null, `${player.name} avance dans ${player.dungeon.name} : ${pick}.`);
  }
  emit(g, { type: "roomEntered", playerId: player.id, cardId: player.dungeon.cardId, room: player.dungeon.room });
}

const RADIATION_TEXT = "At the beginning of your precombat main phase, you resolve radiation.";
const SPEED_TEXT = "Whenever an opponent loses life during your turn, increase your speed by 1.";

/** Une désignation d'un joueur (« Radiation », « Vitesse ») : source de ses capacités déclenchées, créée à la demande. */
function designationCard(g: GameState, kind: "radiation" | "speed", playerId: PlayerId): CardInstance {
  const existing = g.designationCardIds?.[`${kind}:${playerId}`];
  if (existing && g.cards[existing]) return g.cards[existing]!;
  const dataId = `designation:${kind}`;
  g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: kind === "radiation" ? "Radiation" : "Speed", manaCost: "", manaValue: 0, typeLine: "Card", oracleText: kind === "radiation" ? RADIATION_TEXT : SPEED_TEXT, colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
  const card = newInstance(g, dataId, playerId, "command");
  (g.designationCardIds ??= {})[`${kind}:${playerId}`] = card.instanceId;
  return card;
}

/** Prendre l'initiative (725.2) : ses capacités se déclenchent (« Whenever you take the initiative, venture into Undercity »). */
export function takeInitiative(g: GameState, playerId: PlayerId): void {
  g.initiative = playerId;
  if (!g.initiativeCardId || !g.cards[g.initiativeCardId]) {
    const dataId = "designation:initiative";
    g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: "The Initiative", manaCost: "", manaValue: 0, typeLine: "Card", oracleText: INITIATIVE_TEXT, colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
    g.initiativeCardId = newInstance(g, dataId, playerId, "command").instanceId;
  }
  const card = g.cards[g.initiativeCardId]!;
  card.ownerId = playerId;
  card.controllerId = playerId;
  log(g, null, `${g.players[playerId]!.name} prend l'initiative.`);
  emit(g, { type: "tookInitiative", playerId });
}

/** Le mot-clé jour/nuit d'une face (« Daybound », « Nightbound », 702.145). */
export function dayNightBound(g: GameState, card: CardInstance, faceIndex = card.faceIndex): "day" | "night" | undefined {
  const data = g.cardData[card.cardId];
  const text = data?.faces?.[faceIndex]?.oracleText ?? (faceIndex === 0 ? data?.oracleText : undefined) ?? "";
  return /^Daybound\b/m.test(text) ? "day" : /^Nightbound\b/m.test(text) ? "night" : undefined;
}

/**
 * Transforme un permanent (701.28) : seulement une carte double à transformer (sa face arrière n'a pas de coût de mana, 701.28c :
 * pas une carte modale). `dayNight` : la transformation vient du jour ou de la nuit (702.145 : seule à pouvoir transformer un
 * permanent « daybound » ou « nightbound »). Rend vrai si le permanent s'est transformé.
 */
export function transformPermanent(g: GameState, card: CardInstance, dayNight = false): boolean {
  const faces = g.cardData[card.cardId]?.faces;
  if (card.zone !== "battlefield" || card.faceDown || !faces || faces.length !== 2 || faces[1]!.manaCost !== "") return false;
  if (!dayNight && dayNightBound(g, card)) return false;
  const before = cardName(g, card);
  card.faceIndex = card.faceIndex === 0 ? 1 : 0;
  log(g, null, `${before} se transforme en ${cardName(g, card)}.`);
  // Olag, Ludevic's Hubris : « As this creature transforms into ~, it becomes a copy of a creature card exiled with it, except … » (614.1c).
  const asCopy = staticsOfData(g.cardData[card.cardId], card.faceIndex).find((s) => s.kind === "transformCopyExiled");
  if (asCopy?.kind === "transformCopyExiled") {
    const faceName = cardName(g, card);
    const exiled = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === card.instanceId && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""));
    const pickId = exiled.length <= 1 ? exiled[0]?.instanceId : askReplacementChoice(card.controllerId, `${faceName} : de quelle carte exilée devenir une copie ?`, exiled.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), exiled[0]!.instanceId);
    const pick = pickId ? g.cards[pickId] : undefined;
    if (pick) {
      const except = { ...asCopy.except, ...(asCopy.except.name === "~" ? { name: faceName } : {}) };
      const copyId = copyDataWith(g, pick.cardId, 0, except);
      card.copyBaseId ??= card.cardId;
      card.cardId = copyId;
      card.faceIndex = 0;
      log(g, null, `${faceName} devient une copie de ${cardName(g, pick)} (${except.name ?? faceName}).`);
    }
    if (asCopy.counters && exiled.length > 0) addCounters(g, card, asCopy.counters, exiled.length);
  }
  emit(g, { type: "transformed", cardId: card.instanceId, controllerId: card.controllerId });
  return true;
}

/** Le jour ou la nuit commence (726.2) : les permanents « daybound » ou « nightbound » de l'autre côté se transforment (702.145). */
export function setDayNight(g: GameState, to: "day" | "night"): void {
  if (g.dayNight === to) return;
  const was = g.dayNight;
  g.dayNight = to;
  log(g, null, to === "day" ? "Il fait jour." : "La nuit tombe.");
  for (const pid of g.turnOrder) {
    for (const id of [...g.players[pid]!.zones.battlefield]) {
      const c = g.cards[id]!;
      const bound = dayNightBound(g, c);
      if (bound && bound !== to) transformPermanent(g, c, true);
    }
  }
  if (was) emit(g, { type: "dayNightChanged", to });
}

export function setMonarch(g: GameState, playerId: PlayerId): void {
  const p = g.players[playerId];
  if (!p || p.hasConceded) return;
  if (g.monarch !== playerId) {
    g.monarch = playerId;
    log(g, null, `${p.name} devient le monarque.`);
  }
  for (const card of Object.values(g.cards)) {
    const jailer = card.exiledUntilMonarch;
    if (!jailer || card.zone !== "exile" || jailer === playerId || areTeammates(g, jailer, playerId)) continue;
    const back = moveCardTo(g, card.instanceId, "battlefield", "top", { controllerId: card.ownerId });
    log(g, null, `${cardName(g, back)} revient sur le champ de bataille.`);
  }
}

/** Ce que devient une pioche : `replaced` = remplacée par `then` (614.11, exécuté avant de reprendre la suite des pioches, 614.11a). */
type DrawEvent = {
  result: "draw" | "win" | "skip" | "replaced";
  thief?: PlayerId;
  via?: string;
  /** Sans l'identifiant ni le nom de la source : deux effets identiques (deux Thought Reflection) ne posent pas de question d'ordre inutile. */
  then?: { draw?: number; loseLife?: number; counter?: { cardId: string; kind: string }; shield?: DrawShield; /** Abundance : révéler jusqu'à une carte de ce genre. */ reveal?: "land" | "nonland" };
  /** L'effet qui a remplacé la pioche et le nom de sa source (rempli après la résolution). */
  rid?: string;
  sourceName?: string;
};

/**
 * Laboratory Maniac, Notion Thief, Thought Reflection, Words of Worship : ce que devient une pioche (614, 616 ; chaque carte piochée est un événement, 121.2).
 * `stolen` : les remplacements déjà appliqués dans cette chaîne de pioches (614.5 : une pioche née d'un remplacement n'est pas remplacée à nouveau par le même effet).
 */
function drawReplacement(g: GameState, player: PlayerState, stolen: Set<string>): DrawEvent {
  const effects: Replacement<DrawEvent>[] = [];
  const firstInDrawStep = g.turn.step === "draw" && g.turn.activePlayerId === player.id && !(player.drawStepDraws?.turn === g.turn.number && player.drawStepDraws.count > 0);
  const usedThisTurn = player.drawReplacedOnce?.turn === g.turn.number ? player.drawReplacedOnce.ids : [];
  const sourceNames = new Map<string, string>();
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id]!;
      staticsOf(g, source).forEach((s, i) => {
        const rid = `${s.kind}:${id}:${i}`;
        if (s.kind === "drawEmptyWins" && p.id === player.id) {
          effects.push({ id: rid, label: `${cardName(g, source)} : gagner la partie`, applies: (e) => e.result === "draw" && player.zones.library.length === 0, apply: () => ({ result: "win", via: cardName(g, source) }) });
        }
        if (s.kind === "stealDraws" && p.id !== player.id && !areTeammates(g, p.id, player.id) && !firstInDrawStep && !stolen.has(rid)) {
          effects.push({ id: rid, label: `${cardName(g, source)} : ${p.name} pioche à la place`, applies: (e) => e.result === "draw", apply: () => ({ result: "skip", thief: p.id, via: rid }) });
        }
        if (s.kind === "drawReplace") {
          const r = s.rep;
          if (stolen.has(rid) || !replaceWhoMatches(g, r.who, p.id, player.id) || (r.exceptFirst && firstInDrawStep) || (r.firstEachTurn && usedThisTurn.includes(rid))) return;
          if (r.libraryEmpty && player.zones.library.length > 0) return;
          if (s.when && !staticConditionHolds(g, s.when, source)) return;
          const name = cardName(g, source);
          sourceNames.set(rid, name);
          const label = r.draw ? `${name} : piocher ${r.draw} cartes à la place` : r.skip ? `${name} : ne pas piocher` : r.revealKind ? `${name} : révéler jusqu'à un terrain ou un non-terrain à la place` : `${name} : marqueur ${r.counter} à la place`;
          // Abundance : le joueur choisit d'appliquer ou non le remplacement, et le genre de carte (terrain ou non-terrain).
          let kind: "land" | "nonland" | undefined;
          if (r.revealKind) {
            const answer = askReplacementChoice(player.id, `${name} : au lieu de piocher, révéler jusqu'à quel genre de carte ?`, [{ id: "no", label: "Piocher normalement" }, { id: "land", label: "Un terrain" }, { id: "nonland", label: "Un non-terrain" }], "no");
            if (answer === "no") return;
            kind = answer as "land" | "nonland";
          }
          // Remplacement facultatif (« you may … instead ») : le joueur concerné décide de l'appliquer ou non.
          if (r.may && !r.revealKind && askReplacementChoice(player.id, `${name} : ${label.slice(name.length + 3)} ?`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], r.skip && player.zones.library.length === 0 ? "yes" : "no") !== "yes") return;
          effects.push({
            id: rid,
            label,
            applies: (e) => e.result === "draw",
            apply: () =>
              r.skip && !r.counter && !r.draw
                ? { result: "skip", via: name }
                : { result: "replaced", then: { ...(r.draw ? { draw: r.draw } : {}), ...(r.loseLife ? { loseLife: r.loseLife } : {}), ...(r.counter ? { counter: { cardId: id, kind: r.counter } } : {}), ...(kind ? { reveal: kind } : {}) } },
            ...(r.firstEachTurn ? { commit: () => void (player.drawReplacedOnce = { turn: g.turn.number, ids: [...usedThisTurn, rid] }) } : {}),
          });
        }
      });
    }
  }
  // « The next time you would draw a card this turn, … instead » (Words of Worship, Words of Wilding) : consommé par la pioche qu'il remplace.
  for (const shield of g.drawShields ?? []) {
    if (shield.playerId !== player.id) continue;
    const rid = `drawShield:${shield.id}`;
    sourceNames.set(rid, shield.sourceName);
    effects.push({
      id: rid,
      label: `${shield.sourceName} : ${shield.label}`,
      applies: (e) => e.result === "draw",
      apply: () => ({ result: "replaced", then: { shield } }),
      commit: () => void g.drawShields?.splice(g.drawShields.indexOf(shield), 1),
    });
  }
  if (effects.length === 0) return { result: "draw" };
  const rank = { win: -2, replaced: -1, draw: 0, skip: 1 };
  const out = resolveReplacements<DrawEvent>({ result: "draw" }, effects, { score: (e) => rank[e.result], chooser: { playerId: player.id, what: `Pioche de ${player.name}` } });
  const rid = out.applied.at(-1);
  return out.event.result === "replaced" && rid ? { ...out.event, rid, sourceName: sourceNames.get(rid) ?? "" } : out.event;
}

/**
 * 401.4 hors de la pile (pendant un remplacement) : le joueur range des cartes une place après l'autre, de la plus haute à la plus basse.
 * Des cartes toutes du même nom n'appellent pas de question.
 */
export function askOrderByChoice(g: GameState, playerId: PlayerId, ids: CardInstanceId[], what: string): CardInstanceId[] {
  const left = [...ids];
  const out: CardInstanceId[] = [];
  while (left.length > 1 && new Set(left.map((id) => cardName(g, g.cards[id]!))).size > 1) {
    const options = left.map((id) => ({ id, label: cardName(g, g.cards[id]!) }));
    const pick = askReplacementChoice(playerId, `${what} : choisis la carte la plus haute parmi celles qui restent (place ${out.length + 1} sur ${ids.length})`, options, left[0]!);
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return [...out, ...left];
}

/** 614.11a : le remplacement d'une pioche est exécuté entièrement avant de reprendre la suite des pioches. */
function runDrawReplacement(g: GameState, player: PlayerState, rep: DrawEvent, stolen: Set<string>): void {
  const then = { ...rep.then!, rid: rep.rid!, sourceName: rep.sourceName! };
  if (then.shield) {
    log(g, null, `${then.sourceName} : ${player.name} ne pioche pas, ${then.shield.label} à la place.`);
    const base = g.cards[then.shield.source.instanceId] ?? then.shield.source;
    applySpellEffects(g, { ...base, controllerId: then.shield.controllerId }, then.shield.effects, [], []);
    return;
  }
  if (then.draw) {
    log(g, null, `${then.sourceName} : ${player.name} pioche ${plural(then.draw, "carte")} à la place.`);
    drawCards(g, player, then.draw, new Set([...stolen, then.rid]));
  }
  if (then.loseLife) changeLife(g, player.id, -then.loseLife);
  if (then.reveal) {
    // Abundance : on révèle jusqu'à une carte du genre choisi ; elle va en main (ce n'est pas une pioche), les autres au-dessous de la bibliothèque.
    // « in any order » (401.4) : le joueur range les cartes révélées, une question par place (de la plus haute à la plus basse).
    const revealed: string[] = [];
    let found: string | undefined;
    for (const id of [...player.zones.library]) {
      const c = g.cards[id]!;
      addRevealed(c, g.turnOrder);
      const typeLine = g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "";
      if (/\bLand\b/.test(typeLine) === (then.reveal === "land")) {
        found = id;
        break;
      }
      revealed.push(id);
    }
    const names = revealed.map((id) => cardName(g, g.cards[id]!));
    if (found) moveCardTo(g, found, "hand", "top");
    for (const id of askOrderByChoice(g, player.id, revealed, `${then.sourceName} : cartes révélées au-dessous de la bibliothèque`)) moveCardTo(g, id, "library", "bottom");
    log(g, null, `${then.sourceName} : au lieu de piocher, ${player.name} révèle ${[...names, ...(found ? [cardName(g, g.cards[found]!)] : [])].join(", ") || "aucune carte"}${found ? ` et met ${cardName(g, g.cards[found]!)} dans sa main` : ""} (${then.reveal === "land" ? "terrain" : "non-terrain"} choisi)${revealed.length > 0 ? ", les autres vont au-dessous de sa bibliothèque" : ""}.`);
  }
  if (then.counter) {
    const c = g.cards[then.counter.cardId];
    log(g, null, `${then.sourceName} : ${player.name} ne pioche pas.`);
    if (c && c.zone === "battlefield") addCounters(g, c, then.counter.kind, 1);
  }
}

export function drawCards(g: GameState, player: PlayerState, count: number, stolen: Set<string> = new Set()): void {
  const library = player.zones.library;
  let drawn = 0;
  let empty = false;
  for (let i = 0; i < count; i++) {
    if (player.hasConceded) break;
    // Narset, Parter of Veils : au-delà de la première carte du tour, la pioche n'a pas lieu (et ne peut donc pas être remplacée).
    if ((player.drawsThisTurn?.turn === g.turn.number ? player.drawsThisTurn.count : 0) >= 1 && drawsLimitedToOne(g, player.id)) {
      log(g, null, `${player.name} ne peut pas piocher plus d'une carte ce tour.`);
      break;
    }
    const rep = drawReplacement(g, player, stolen);
    if (rep.result === "win") {
      const losers = gameLosers(g, opponentsOf(g, player.id), player);
      if (losers.length === 0) continue;
      for (const p of losers) p.lostReason = `${player.name} gagne avec ${rep.via}`;
      log(g, null, `${player.name} gagne la partie grâce à ${rep.via} !`);
      leaveGame(g, losers);
      break;
    }
    if (rep.result === "replaced") {
      runDrawReplacement(g, player, rep, stolen);
      continue;
    }
    if (rep.result === "skip" && !rep.thief) {
      log(g, null, `${rep.via} : ${player.name} passe une pioche.`);
      continue;
    }
    if (rep.result === "skip" && rep.thief) {
      log(g, null, `${player.name} ne pioche pas : ${g.players[rep.thief]!.name} pioche à sa place.`);
      drawCards(g, g.players[rep.thief]!, 1, new Set([...stolen, rep.via!]));
      continue;
    }
    if (library.length === 0) {
      empty = true;
      continue;
    }
    drawn++;
    const drawnId = library[0]!;
    moveCardTo(g, drawnId, "hand", "top");
    const before = player.drawsThisTurn?.turn === g.turn.number ? player.drawsThisTurn.count : 0;
    player.drawsThisTurn = { turn: g.turn.number, count: before + 1 };
    player.drawnThisTurn = { turn: g.turn.number, ids: [...(player.drawnThisTurn?.turn === g.turn.number ? player.drawnThisTurn.ids : []), drawnId] };
    // Orcish Bowmasters : combientième carte piochée pendant l'étape de pioche de ce tour.
    const inStep = g.turn.step === "draw" ? (player.drawStepDraws?.turn === g.turn.number ? player.drawStepDraws.count : 0) + 1 : 0;
    if (inStep > 0) player.drawStepDraws = { turn: g.turn.number, count: inStep };
    emit(g, { type: "draw", playerId: player.id, nth: before + 1, ...(inStep > 0 ? { drawStepNth: inStep } : {}) });
    // Miracle (702.94a) : la première carte piochée du tour peut être révélée (choix caché du joueur, action « revealMiracle »).
    if (before === 0 && g.settings.enforceRules && miracleCostFor(g, g.cards[drawnId]!)) player.miracleOffer = { cardId: drawnId, turn: g.turn.number };
  }
  // « pioche X cartes » avec X = 0 (Zedruu sans permanent donné) : « ne pioche aucune carte » plutôt que « pioche 0 carte ».
  if (drawn > 0 || empty || count === 0) log(g, player.id, drawn === 0 ? `${player.name} ne pioche aucune carte.` : `${player.name} pioche ${plural(drawn, "carte")}.`);
  if (empty) {
    player.drewFromEmpty = true;
    log(g, player.id, `${player.name} tente de piocher dans une bibliothèque vide.`);
  }
}

function activeNames(g: GameState): string {
  const active = g.settings.sharedTurns ? teamOf(g, g.turn.activePlayerId) : [g.turn.activePlayerId];
  return names(active.map((id) => g.players[id]!).filter((p) => !p.hasConceded));
}

/** Le plan actif retourne au-dessous de la pioche de plans, et on révèle le suivant. */
function planeswalk(g: GameState, actor: PlayerState): void {
  if (g.planarDeck.length + g.plane.length === 0) throw new ActionError("La pioche de plans est vide.");
  // Susan Foreman (614.1a) : au lieu de changer de plan, le joueur regarde les deux plans du dessus, en met un dessous et l'autre dessus, puis change de plan.
  const susan = g.settings.enforceRules ? actor.zones.battlefield.map((id) => g.cards[id]!).find((c) => staticsOf(g, c).some((s) => s.kind === "planeswalkLook")) : undefined;
  if (susan && g.planarDeck.length >= 2) {
    const [a, b] = [g.planarDeck[0]!, g.planarDeck[1]!];
    const keep = askReplacementChoice(actor.id, `${cardName(g, susan)} : quel plan mets-tu sur le dessus de la pioche de plans (l'autre va dessous) ?`, [a, b].map((id) => ({ id, label: cardName(g, g.cards[id]!) })), a, true);
    const bottom = keep === a ? b : a;
    g.planarDeck = [keep, ...g.planarDeck.filter((id) => id !== a && id !== b), bottom];
    log(g, actor.id, `${cardName(g, susan)} : ${actor.name} regarde les deux plans du dessus de la pioche de plans, en met un dessous et l'autre dessus.`);
  }
  for (const id of [...g.plane]) moveCardTo(g, id, "planarDeck", "bottom");
  // Le dessus a pu changer si la pioche ne contenait qu'un plan.
  const plane = moveCardTo(g, g.planarDeck[0]!, "plane", "top");
  log(g, actor.id, `${actor.name} se rend sur le plan ${cardName(g, plane)}.`);
}

export function names(players: PlayerState[]): string {
  const list = players.map((p) => p.name);
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} et ${list.at(-1)}`;
}

export function cardName(g: GameState, card: CardInstance): string {
  const data: CardData | undefined = g.cardData[card.cardId];
  if (!data) return "une carte";
  // Un effet qui donne un nom (Witness Protection) joue dans les couches.
  if (card.zone === "battlefield" && !card.faceDown) {
    const named = characteristicsBeforePT(g, card).name;
    if (named) return named;
  }
  return data.faces?.[card.faceIndex]?.name ?? data.name;
}

export function log(g: GameState, actorId: PlayerId | null, message: string): void {
  const seq = (g.log[g.log.length - 1]?.seq ?? 0) + 1;
  g.log.push({ seq, actorId, message });
}

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 1 || count > 200) {
    throw new ActionError("Nombre de cartes invalide.");
  }
}

/** « de Bruno », « d'Alice ». */
function deName(name: string): string {
  return /^[aeiouyhàâéèêëîïôöûüæœ]/i.test(name) ? `d'${name}` : `de ${name}`;
}

export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}

const ZONE_NAMES: Record<Zone, { from: string; to: string }> = {
  library: { from: "de la bibliothèque", to: "dans la bibliothèque" },
  hand: { from: "de la main", to: "en main" },
  battlefield: { from: "du champ de bataille", to: "sur le champ de bataille" },
  graveyard: { from: "du cimetière", to: "au cimetière" },
  exile: { from: "de l'exil", to: "en exil" },
  command: { from: "de la zone de commandement", to: "dans la zone de commandement" },
  stack: { from: "de la pile", to: "sur la pile" },
  schemes: { from: "de la pioche de machinations", to: "dans la pioche de machinations" },
  planarDeck: { from: "de la pioche de plans", to: "dans la pioche de plans" },
  plane: { from: "du plan actif", to: "sur le plan actif" },
  phasedOut: { from: "de la zone hors phase", to: "hors phase" },
};

function zoneFrom(zone: Zone): string {
  return ZONE_NAMES[zone].from;
}

function zoneTo(zone: Zone): string {
  return ZONE_NAMES[zone].to;
}

/**
 * « Defending player » d'une capacité : celui qu'attaque la source, sinon celui
 * d'un autre attaquant du joueur, sinon son seul adversaire. `undefined` hors combat.
 */
export function defendingPlayerOf(g: GameState, sourceId: CardInstanceId | undefined, playerId: PlayerId): PlayerId | undefined {
  if (!g.combat) return undefined;
  const bySource = sourceId ? g.combat.attackers[sourceId] : undefined;
  if (bySource) return bySource;
  const other = Object.entries(g.combat.attackers).find(([id]) => g.cards[id]?.controllerId === playerId)?.[1];
  if (other) return other;
  const opponents = opponentsOf(g, playerId);
  return opponents.length === 1 ? opponents[0]!.id : undefined;
}

/**
 * Joueur attaqué par une créature qui arrive « tapped and attacking » (508.4) :
 * son contrôleur choisit parmi les joueurs qu'il peut attaquer ; proposé par
 * défaut : celui qu'attaque la source (Kari Zev, Shadowfax), sinon celui d'un
 * autre attaquant du joueur. Seul adversaire : pas de question. `undefined`
 * hors combat. Approximation : les planeswalkers et batailles ne sont pas proposés.
 */
export function attackDefender(g: GameState, sourceId: CardInstanceId | undefined, playerId: PlayerId, name?: string): PlayerId | undefined {
  if (!g.combat) return undefined;
  const opponents = opponentsOf(g, playerId).map((p) => p.id);
  if (opponents.length <= 1) return opponents[0];
  const bySource = sourceId ? g.combat.attackers[sourceId] : undefined;
  const other = Object.entries(g.combat.attackers).find(([id]) => g.cards[id]?.controllerId === playerId)?.[1];
  const recommended = [bySource, other].find((p) => p && opponents.includes(p)) ?? opponents[0]!;
  return askReplacementChoice(
    playerId,
    `${name ?? "Créature arrivant attaquante"} : quel joueur attaque-t-elle ?`,
    opponents.map((pid) => ({ id: pid, label: g.players[pid]!.name })),
    recommended,
  );
}

/** Divine Visitation : le jeton qui remplace les jetons de créature que ce joueur crée. */
export function tokenReplacement(g: GameState, playerId: PlayerId): TokenSpec | undefined {
  // Chaque effet « that many … are created instead » est un remplacement ; il ne s'applique qu'une fois (614.5).
  const effects: Replacement<{ token: TokenSpec | undefined }>[] = [];
  for (const id of g.players[playerId]!.zones.battlefield) {
    staticsOf(g, g.cards[id]!).forEach((s, i) => {
      if (s.kind !== "tokenReplace") return;
      const t = parseToken(s.token);
      if (t) effects.push({ id: `tokenReplace:${id}:${i}`, label: s.token, applies: (e) => e.token === undefined, apply: () => ({ token: t }) });
    });
  }
  return resolveReplacements<{ token: TokenSpec | undefined }>({ token: undefined }, effects, { chooser: { playerId, what: "Création de jetons" } }).event.token;
}

/** Pioche faite avant un choix (Growth Spiral : 1 ; Last March : la plus grande endurance parmi vos créatures). */
/** Oreskos Explorer : le nombre de joueurs qui contrôlent plus de terrains que ce joueur. */
export function playersWithMoreLands(g: GameState, playerId: PlayerId): number {
  const lands = (id: PlayerId) => g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(currentTypeLine(g, g.cards[c]!))).length;
  const mine = lands(playerId);
  return g.turnOrder.filter((id) => id !== playerId && !g.players[id]!.hasConceded && lands(id) > mine).length;
}

function drawFirstCount(g: GameState, controller: PlayerState, count: Amount, x: number, sacrificedStats?: { power: number; toughness: number; manaValue?: number }, source?: CardInstance): number {
  const mine = () => controller.zones.battlefield.map((id) => g.cards[id]!);
  return resolveAmount(count, x, 0, {
    count: (filter) => mine().filter((c) => matchesPermanent(g, c, { ...filter, controller: "you" }, controller.id)).length,
    // Thassa's Oracle : « where X is your devotion to blue » (décompte de statique, avec la source pour son contrôleur).
    quantity: (q) => ("count" in q && source ? countValue(g, q.count, source) : "playersMoreLands" in q ? playersWithMoreLands(g, controller.id) : "sacrificed" in q ? Math.max(0, sacrificedStats?.[q.sacrificed] ?? 0) : "greatest" in q ? (q.greatest === "manaValue" ? Math.max(0, ...mine().filter((c) => matchesPermanent(g, c, q.filter, controller.id)).map((c) => g.cardData[c.cardId]?.manaValue ?? 0)) : Math.max(0, ...mine().filter((c) => isCreature(g, c) && matchesPermanent(g, c, q.filter, controller.id)).map((c) => creatureStats(g, c)[q.greatest as "power" | "toughness"]))) : 0),
  });
}

/** Une créature meurt : le tour de la dernière mort (« if a creature died this turn ») et la liste des morts de ce tour. */
function noteDeath(g: GameState, controllerId: PlayerId, subtypes: string[], power: number): void {
  g.creatureDiedTurn = g.turn.number;
  const list = g.deathsThisTurn?.turn === g.turn.number ? g.deathsThisTurn.list : [];
  g.deathsThisTurn = { turn: g.turn.number, list: [...list, { controllerId, subtypes, power }] };
}

/** 722.2 : la face « sort préparé » d'une carte de préparation (un permanent avec un éphémère ou un rituel incrusté, ni aventure ni présage). */
export function prepareSpellFace(data: CardData | undefined): number | null {
  const faces = data?.faces;
  if (!faces || faces.length !== 2) return null;
  if (/\b(?:Instant|Sorcery)\b/.test(faces[0]!.typeLine) || !/^(?:Instant|Sorcery)$/.test(faces[1]!.typeLine.trim())) return null;
  return 1;
}

/** 722.3a, 722.3c : le permanent devient préparé et son contrôleur crée en exil une copie du sort préparé, qu'il peut lancer. */
export function prepare(g: GameState, card: CardInstance): boolean {
  const face = prepareSpellFace(g.cardData[card.cardId]);
  if (face === null || card.prepared || card.zone !== "battlefield") return false;
  const copy = newInstance(g, card.cardId, card.controllerId, "exile");
  copy.faceIndex = face;
  copy.isToken = true;
  copy.spellCopy = true;
  copy.prepareCopyOf = card.instanceId;
  copy.castPermission = { free: false, turn: g.turn.number, lasting: true, whileOnBattlefield: card.instanceId, castFace: face, reason: `${cardName(g, card)} préparé`, caster: card.controllerId };
  g.players[card.controllerId]!.zones.exile.push(copy.instanceId);
  card.prepared = copy.instanceId;
  log(g, null, `${cardName(g, card)} devient préparé : ${g.cardData[card.cardId]!.faces![face]!.name} peut être lancé.`);
  return true;
}

/** 722.3b : le permanent perd la désignation « préparé » ; la copie restée en exil cesse d'exister. */
export function unprepare(g: GameState, card: CardInstance): void {
  const copy = card.prepared ? g.cards[card.prepared] : undefined;
  delete card.prepared;
  if (!copy || copy.zone !== "exile") return;
  removeFromZone(g, copy);
  delete g.cards[copy.instanceId];
}

/**
 * Opal Palace, Study Hall : le mana dépensé pour lancer le commandant portait un effet.
 * « it enters with additional +1/+1 counters » : remplacement à son arrivée (614.1c) ; « When you spend this mana … scry X » :
 * capacité déclenchée, mise sur la pile au-dessus du sort (603.3). X : les lancements depuis la zone de commandement, celui-ci compris.
 */
/**
 * The Fourth Doctor, The Eighth Doctor : une permission « une fois par tour » de jouer depuis le dessus de la bibliothèque ou le cimetière
 * est consommée ; « When you do, create a Food token » (603.12, capacité réflexe mise sur la pile) ; « it gains "If this permanent would
 * leave the battlefield, exile it instead…" » (sur le sort, puis sur le permanent qu'il devient).
 */
function usePlayPermission(g: GameState, actor: PlayerState, played: CardInstance, top: ReturnType<typeof topPlayOption>, gy: ReturnType<typeof graveyardPlayOption>): void {
  const sourceId = top?.onceSource ?? gy?.sourceId;
  const source = sourceId ? g.cards[sourceId] : undefined;
  if (!source) return;
  source.altGrantTurn = g.turn.number;
  const where = top ? "du dessus de sa bibliothèque" : "de son cimetière";
  log(g, actor.id, `${cardName(g, source)} : ${actor.name} joue ${cardName(g, played)} ${where} (une fois par tour).`);
  if (gy?.exileIfLeaves) played.exileIfLeavesBattlefield = true;
  if (top?.whenYouDo) {
    const parsed = parseSpellEffects(top.whenYouDo, cardName(g, source));
    const trigger = newInstance(g, source.cardId, actor.id, "stack");
    trigger.faceIndex = source.faceIndex;
    trigger.ownerId = actor.id;
    trigger.revealedTo = [...g.turnOrder];
    trigger.ability = { sourceId: source.instanceId, sourceName: cardName(g, source), text: `When you do, ${top.whenYouDo.charAt(0).toLowerCase()}${top.whenYouDo.slice(1)}`, index: -1, faceIndex: source.faceIndex, reflexive: parsed };
    g.stack.push(trigger.instanceId);
    log(g, actor.id, `${cardName(g, source)} se déclenche.`);
  }
}

function applyCommanderManaRiders(g: GameState, actor: PlayerState, cast: CardInstance, riders: NonNullable<PlayerState["manaRiders"]>): void {
  const casts = actor.commanderCasts[cast.instanceId] ?? 0;
  for (const r of riders) {
    if (r.rider === "creatureHaste") {
      cast.enterHaste = true;
      log(g, actor.id, `${r.sourceName} : ${cardName(g, cast)} aura la célérité jusqu'à la fin du tour à son arrivée.`);
      continue;
    }
    if (r.rider === "commanderCounters") {
      if (casts > 0) cast.enterExtraCounters = [...(cast.enterExtraCounters ?? []), { kind: "+1/+1", n: casts }];
      log(g, actor.id, `${r.sourceName} : ${cardName(g, cast)} arrivera avec ${casts} marqueur${casts > 1 ? "s" : ""} +1/+1 de plus.`);
      continue;
    }
    const source = g.cards[r.sourceId] ?? cast;
    const trigger = newInstance(g, source.cardId, actor.id, "stack");
    trigger.faceIndex = source.faceIndex;
    trigger.ownerId = actor.id;
    trigger.revealedTo = [...g.turnOrder];
    trigger.ability = { sourceId: r.sourceId, sourceName: r.sourceName, text: "When you spend this mana to cast your commander, scry X.", index: -1, faceIndex: source.faceIndex, reflexive: { targets: [], effects: [{ type: "scry", count: casts }], unknown: [] } };
    g.stack.push(trigger.instanceId);
    log(g, actor.id, `${r.sourceName} se déclenche : ${actor.name} regarde les ${casts} cartes du dessus de sa bibliothèque (regard ${casts}) à sa résolution.`);
  }
}
