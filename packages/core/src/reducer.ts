import { MANUAL_ACTIONS, type ActionEnvelope, type GameAction, type ManaSource } from "./actions.js";
import { classLevelText, isClassText, OPPONENT_UNTARGETABLE, ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED } from "./text.js";
import { nextRandom, shuffleInPlace } from "./rng.js";
import { reduceGenericCost, subtractManaCost } from "./activated.js";
import { eliminationReason, isActivePlayer, lifeSharers, areTeammates, teamOf, playersChoosingOpeningHand } from "./modes.js";
import {
  MANA_LABELS,
  emptyPool,
  formatMana,
  isManaType,
  manaOptions,
  manaOptionsDetailed,
  type ManaOption,
  type ManaRestriction,
  grantedManaAbility,
  manaTapEffect,
  manaTapSourceFits,
  type ManaTapEffect,
  MANA_TYPES,
  parseManaCost,
  payFromPool,
  type ManaNeed,
  type ManaType,
} from "./mana.js";
import {
  KEYWORD_HELP,
  cardSupport,
  isLegalTarget,
  duplicateTargetError,
  expandTargetSpecs,
  parseToken,
  specAt,
  matchesPermanent,
  resolveAmount,
  type Amount,
  spellEffectsOf,
  flattenModes,
  modesAtCast,
  modesCost,
  modesMax,
  modesTargeted,
  auraTarget,
  permanentLabel,
  type Effect,
  type ExchangeRelation,
  type SpellEffects,
  type Target,
  type TargetSpec,
  type Who,
  type PermanentFilter,
  type TokenSpec,
  graveyardLabel,
  type CopyExcept,
  type DigPick,
  typeLineMatches,
} from "./effects.js";
import { abilitiesOf, abilitiesOfCard, colorsOfCost, manaValueOfCost, triggerConditionHolds, ifStateHolds, conditionMatches, parsePermanentAbilities, sagaChapters, stackTrigger, type TriggeredAbility, type TriggerEvent } from "./triggers.js";
import {
  attackTaxPerCreature,
  cantGainLife,
  countersForbiddenOn,
  playersCantGetCounters,
  noLoseAtZeroLife,
  lifeLossMultiplier,
  cantPlayLands,
  landsFromGraveyard,
  flashAllowed,
  castRestriction,
  costReduction,
  doesntUntap,
  untapDuringOthers,
  entersTapped,
  entersTappedStatic,
  entersInstead,
  entersWithCounters,
  morphInfo,
  suspendInfo,
  kickerCost,
  flashbackCost,
  disturbCost,
  escapeGranted,
  canAttackAsThoughHaste,
  landPlaysAllowed,
  entersUntappedChoice,
  hasNoMaxHandSize,
  maxOneCreature,
  modifyDamage,
  skipsDrawStep,
  staticsOf,
  staticsOfData,
  cardTypeLine,
  lostPrintedAbilities,
  isCreatureSubtype,
  type StaticAbility,
  type DamageSource,
  evokeOptions,
  type EvokeCost,
  chooseTypeOf,
  choosePlayersOf,
  searchHijacker,
  chooseOptionsOf,
  foretellCost,
  colorsAmongPermanents,
  costReductions,
  selfCostReduction,
  mostCommonCreatureType,
  hasCreatureType,
  greatestCommonTypeCount,
  typeLineHasCreatureType,
  sharesCreatureType,
  cantBeCountered,
  legendRuleApplies,
  enterAsCopyOf,
  crewCost,
  crewPower,
  abilityCostReduction,
  combatDuties,
} from "./statics.js";
import { addContinuousEffect, parseTypeLine, characteristics, effectiveControllers, endEffectsUntilTurnOf, endTurnEffects, grantedAbilityTexts, forgetEffectsOn, layeredAbilityLines, nextTimestamp, pruneContinuousEffects, textBoxOf } from "./layers.js";
import { askReplacementChoice, ReplacementChoiceNeeded, resolveReplacements, runWithReplacementAnswers, type Replacement } from "./replacement.js";
import { blockRestriction, protectedFrom, protectedFromObject, canAttack, canBlock, cantAttack, cantAttackPlayer, cantBlock, unblockableBy, colorsOf, creatureStats, hasKeyword, hasLethalDamage, isCreature, lethalDamage, type CombatKeyword, type CombatState } from "./combat.js";
import { MAX_HAND_SIZE, STEP_LABELS, STEP_PHRASES, TURN_STEPS, isTurnStep, stepIndex, type TurnStep } from "./turn.js";
import {
  HIDDEN_ORDERED_ZONES,
  PUBLIC_ZONES,
  type CardData,
  type CardInstance,
  type CardInstanceId,
  type CastRecord,
  type EffectDuration,
  type GameState,
  type PlayerId,
  type PendingAdvance,
  type PlayerState,
  type PriorityStops,
  type Zone,
} from "./types.js";

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };

/** Erreur de validation d'une action ; son message est affiché au joueur. */
export class ActionError extends Error {}

/**
 * Applique une action à la partie. Ne modifie jamais `state` : retourne un
 * nouvel état, ou une erreur si l'action est refusée.
 */
export function applyAction(state: GameState, envelope: ActionEnvelope): ActionResult {
  // Règle 616.1 : la réponse du joueur concerné relance l'action qui lui a posé la question, avec sa réponse.
  if (envelope.action.type === "chooseReplacement") {
    const pending = state.replacementChoice;
    if (!pending) return { ok: false, error: "Aucun choix d'effet de remplacement n'est en attente." };
    if (pending.playerId !== envelope.actorId) return { ok: false, error: `En attente du choix de ${state.players[pending.playerId]?.name ?? "un joueur"}.` };
    const { optionId } = envelope.action;
    if (!pending.options.some((o) => o.id === optionId)) return { ok: false, error: "Cet effet ne fait pas partie des choix possibles." };
    const base = structuredClone(state);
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
    const waiting = structuredClone(state);
    waiting.replacementChoice = { playerId: err.playerId, what: err.what, options: err.options, recommended: err.recommended, ...(err.kind === "choice" ? { kind: "choice" as const } : {}), envelope, answers };
    waiting.version += 1;
    return { ok: true, state: waiting };
  }
}

function applyActionBody(state: GameState, envelope: ActionEnvelope): ActionResult {
  const draft = structuredClone(state);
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
    if (draft.replacementChoice && !REPLACEMENT_CHOICE_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du choix de ${draft.players[draft.replacementChoice.playerId]!.name} pour l'ordre des effets de remplacement.`);
    }
    if (draft.pendingCast && !PENDING_CAST_ACTIONS.has(envelope.action.type)) {
      throw new ActionError(`En attente du lancer gratuit de ${draft.players[draft.pendingCast.playerId]!.name} (${cardName(draft, draft.cards[draft.pendingCast.cardId]!)}).`);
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
    handlers[envelope.action.type](draft, actor, envelope.action as never);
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
    }
    // Le joueur qui devait choisir l'ordre a abandonné : la question n'a plus d'objet.
    if (draft.replacementChoice && draft.players[draft.replacementChoice.playerId]!.hasConceded) delete draft.replacementChoice;
    const pendingZone = draft.pendingCast ? draft.cards[draft.pendingCast.cardId]?.zone : undefined;
    if (draft.pendingCast && (draft.players[draft.pendingCast.playerId]!.hasConceded || (pendingZone !== "exile" && !(pendingZone === "hand" && draft.cards[draft.pendingCast.cardId]?.castPermission?.fromHand)))) {
      const done = draft.pendingCast;
      delete draft.pendingCast;
      if (!draft.players[done.playerId]!.hasConceded) promoteCastQueue(draft, done.playerId, done.queue);
    }
    if (!draft.pendingCast) offerRebound(draft);
    checkStateBasedActions(draft);
    flushTriggers(draft);
    if (envelope.action.type !== "passPriority") updatePriority(state, draft, actor);
    // Des capacités déclenchées à la résolution : le joueur actif reçoit la priorité.
    else if (draft.stack.length > 0 && !draft.priority) draft.priority = { playerId: draft.turn.activePlayerId, passed: [] };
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
      else untap(g, card);
      names.push(cardName(g, card));
    }
    log(g, actor.id, `${actor.name} ${tapped ? "engage" : "dégage"} ${names.join(", ")}.`);
  },

  tapForMana(g, actor, { cardId, choice }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents produisent du mana.");
    if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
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
    const seen = new Set<CardInstanceId>();
    for (const { cardId, defender, permanent } of attackers) {
      const card = getCard(g, cardId);
      const name = cardName(g, card);
      if (seen.has(cardId)) throw new ActionError(`${name} est déclaré deux fois.`);
      seen.add(cardId);
      if (card.zone !== "battlefield" || !isActivePlayer(g, card.controllerId)) {
        throw new ActionError(`${name} n'est pas une de tes créatures sur le champ de bataille.`);
      }
      if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
      if (card.tapped) throw new ActionError(`${name} est engagé.`);
      if (card.summoningSick && !hasKeyword(g, card, "Haste") && !canAttackAsThoughHaste(g, card)) {
        throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
      }
      if (hasKeyword(g, card, "Defender")) throw new ActionError(`${name} a le défenseur et ne peut pas attaquer.`);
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
    if (g.settings.enforceRules && attackers.length > 1 && maxOneCreature(g, true)) throw new ActionError("Une seule créature peut attaquer à chaque combat.");
    // Provocation : la créature doit attaquer, et un autre joueur que celui qui l'a provoquée si elle le peut.
    if (g.settings.enforceRules) {
      const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
      for (const id of actor.zones.battlefield) {
        const c = g.cards[id]!;
        if (!c.goadedBy?.length || !canAttack(g, c)) continue;
        // Queen Mother Ramonda : seulement les joueurs que la créature a le droit d'attaquer.
        const allowed = foes.filter((f) => !cantAttackPlayer(g, c, f));
        if (allowed.length === 0) continue;
        const declared = attackers.find((a) => a.cardId === id);
        const name = cardName(g, c);
        if (!declared) throw new ActionError(`${name} est provoqué(e) : elle doit attaquer.`);
        const others = allowed.filter((f) => !c.goadedBy!.includes(f));
        if (others.length > 0 && c.goadedBy.includes(declared.defender)) {
          throw new ActionError(`${name} est provoqué(e) : elle doit attaquer un autre joueur que ${names(c.goadedBy.map((p) => g.players[p]!))}.`);
        }
      }
    }
    // « Attacks each combat if able » (508.1d) : la créature attaque si elle le peut ; une taxe d'attaque n'est jamais obligatoire.
    if (g.settings.enforceRules) {
      const breach = attackDutyBreach(g, actor, attackers.map((a) => a.cardId));
      if (breach) throw new ActionError(`${cardName(g, breach)} attaque à chaque combat si elle le peut.`);
    }
    // Taxes d'attaque (Ghostly Prison, Propaganda…) : payées d'office, en engageant des terrains au besoin.
    if (g.settings.enforceRules) {
      let tax = 0;
      for (const { defender } of attackers) tax += attackTaxPerCreature(g, defender);
      if (tax > 0) {
        const paid = payMana(g, actor, "", 0, tax, undefined, `attaquer (taxe de {${tax}})`);
        log(g, actor.id, `${actor.name} paie ${formatMana(paid.spent)} pour attaquer.`);
      }
    }
    const combat = g.combat;
    combat.attackersDeclared = true;
    combat.attackTargets ??= {};
    for (const { cardId, defender, permanent } of attackers) {
      combat.attackers[cardId] = defender;
      if (permanent) combat.attackTargets[cardId] = permanent;
      const card = g.cards[cardId]!;
      card.attackedTurn = g.turn.number;
      if (!hasKeyword(g, card, "Vigilance")) tapCard(g, card);
      emit(g, { type: "attacks", cardId });
    }
    if (attackers.length === 0) {
      log(g, actor.id, `${actor.name} n'attaque pas.`);
      return;
    }
    emit(g, { type: "attackDeclared", playerId: actor.id, attackers: Object.fromEntries(attackers.map((a) => [a.cardId, a.defender])) });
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
      if (count === 1 && hasKeyword(g, g.cards[attackerId]!, "Menace")) {
        throw new ActionError(`${cardName(g, g.cards[attackerId]!)} a la menace : il faut au moins deux bloqueurs.`);
      }
    }
    // Exigences de blocage (509.1c) : la déclaration est illégale si elle en respecte moins que le maximum possible sans enfreindre de restriction.
    const requirements = blockRequirementsOf(g, actor.id);
    if (requirements.length > 0) {
      const obeyed = requirements.filter((r) => requirementObeyed(combat.blockers, r)).length;
      const best = planBlockRequirements(g, actor.id, requirements, g.settings.enforceRules && maxOneCreature(g, false)).best;
      if (obeyed < best) {
        const missing = requirements.find((r) => !requirementObeyed(combat.blockers, r))!;
        const who = missing.blockerId ? cardName(g, g.cards[missing.blockerId]!) : "";
        const what = missing.attackerId ? cardName(g, g.cards[missing.attackerId]!) : "";
        const why = missing.blockerId && missing.attackerId ? `${who} doit bloquer ${what} si elle le peut` : missing.blockerId ? `${who} doit bloquer à ce combat si elle le peut` : `${what} doit être bloqué(e) si possible`;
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
    if (boost.power === 0 && boost.toughness === 0) delete card.ptBoost;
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
    if (!fromExile && (card.ownerId !== actor.id || (card.zone !== "hand" && !fromGraveyard))) throw new ActionError("Joue un terrain de ta main.");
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
    emit(g, { type: "landPlayed", playerId: actor.id, cardId: played.instanceId });
  },

  foretell(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Présage : la carte doit être dans ta main.");
    const cost = foretellCost(g.cardData[card.cardId]);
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
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), ""];
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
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
    const info = morphInfo(g.cardData[card.cardId], card.faceIndex);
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
    card.revealedTo = [...g.turnOrder];
    // Mégamorphe : un marqueur +1/+1 de plus (702.37b).
    if (info.mega) addCounters(g, card, "+1/+1", 1);
    log(g, actor.id, `${actor.name} retourne ${cardName(g, card)} face visible pour ${info.cost}${info.mega ? " (mégamorphe : un marqueur +1/+1)" : ""}.`);
    emit(g, { type: "turnedFaceUp", cardId: card.instanceId, controllerId: card.controllerId });
  },

  castSpell(g, actor, { cardId, face, x, targets, sacrifice, tapCost, escalateTap, discardCost, alternative, chapter, evoke, evokeExile, lifeOpponent, chosenType, protector, modes, improvise, convoke, graveyardCast, escapeExile, kicked, bargain, payWith }) {
    const card = getCard(g, cardId);
    const fromCommand = card.zone === "command" && card.isCommander;
    // Rebond, cascade : lancée depuis l'exil, avec la permission notée sur la carte.
    // Etali : la permission peut aller à un autre joueur que le propriétaire de la carte.
    const permitted = (card.castPermission?.caster ?? card.ownerId) === actor.id;
    const permission = (card.zone === "exile" || card.zone === "graveyard" || (card.zone === "hand" && card.castPermission?.fromHand)) && permitted && exilePermissionHolds(g, card) ? card.castPermission : undefined;
    // Rétrospective, perturbation, échappée : lancer sa carte depuis son cimetière pour un autre coût (702.34, 702.146, 702.138).
    const gyCast = graveyardCastOption(g, card, actor, graveyardCast, permission);
    if ((card.ownerId !== actor.id && !permission) || (card.zone !== "hand" && !fromCommand && !permission && !gyCast)) {
      // Une autorisation notée sur la carte mais plus valable (Conduit of Worlds : valable seulement à l'étape où elle a été donnée).
      const expired = card.castPermission;
      if ((card.zone === "exile" || card.zone === "graveyard") && expired && permitted && !expired.lands && !expired.foretell && !expired.lasting) {
        const when = expired.step && expired.turn === g.turn.number && g.turn.step !== expired.step ? ` : elle ne valait que pendant l'étape « ${expired.step} »` : expired.turn !== g.turn.number ? " : elle ne valait que pour le tour où elle a été donnée" : "";
        throw new ActionError(`L'autorisation de lancer ${cardName(g, card)} (${expired.reason}) n'est plus valable${when}.`);
      }
      throw new ActionError("Lance un sort de ta main ou ton commandant depuis la zone de commandement.");
    }
    if ((permission?.free || permission?.foretell) && (evoke || alternative)) throw new ActionError("Ce sort se lance sans payer son coût : pas d'évocation ni de coût alternatif.");
    if (gyCast && (evoke || alternative)) throw new ActionError("Ce sort se lance pour son coût de cimetière : pas d'évocation ni de coût alternatif.");
    const faceIndex = permission?.castFace ?? gyCast?.face ?? face ?? 0;
    const data = g.cardData[card.cardId]!;
    const faceData = data.faces?.[faceIndex];
    if ((face !== undefined || permission?.castFace !== undefined) && !faceData) throw new ActionError("Cette carte n'a pas cette face.");
    const typeLine = faceData?.typeLine ?? data.typeLine;
    if (/\bLand\b/.test(typeLine)) throw new ActionError("Un terrain se joue, il ne se lance pas.");
    const fast = /\bInstant\b/.test(typeLine) || data.keywords.includes("Flash") || (g.settings.enforceRules && flashAllowed(g, actor.id, typeLine));
    if (g.pendingCast?.cardId === cardId) {
      // Lancé pendant la résolution de la capacité (608.2g) : pas de priorité à avoir.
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
    // Cibles des effets que le moteur sait appliquer.
    const parsedEffects = g.settings.enforceRules ? spellEffectsOf(g, card, faceIndex, alternative ?? false) : null;
    // Modes avec des cibles (Ashling's Command), un coût (Spree) ou un commandant (Akroma's Will) : choisis en lançant le sort,
    // leurs cibles s'ajoutent à celles du sort. Sans choix envoyé, un sort comme Akroma's Will les choisit à la résolution.
    const withCommander = controlsCommander(g, actor.id);
    const spec = parsedEffects?.modes;
    const atCast = !!spec && (modesTargeted(parsedEffects) || spec.list.some((m) => m.cost) || !!parsedEffects?.escalate || (modesAtCast(parsedEffects) && modes !== undefined));
    const earlyModes = atCast ? checkModes(spec!, modes ?? [], withCommander) : undefined;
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
    if (effects?.castOnly === "opponentCombat" && (isActivePlayer(g, actor.id) || !["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"].includes(g.turn.step))) {
      throw new ActionError("Ce sort ne se lance que pendant le combat, au tour d'un adversaire.");
    }
    // Berserk : seulement avant l'étape des blessures de combat (début du tour, première phase principale, début du combat, attaquants, bloqueurs).
    if (g.settings.enforceRules && effects?.castOnly === "beforeCombatDamage" && !["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers", "declareBlockers"].includes(g.turn.step)) {
      throw new ActionError("Ce sort ne se lance qu'avant l'étape des blessures de combat.");
    }
    const chosen = targets ?? [];
    if (effects && effects.targets.length > 0) {
      // « up to one target » (ou « Choose a Dwarf » sans Nain) : les dernières cibles facultatives peuvent manquer ; « any number of target » : de zéro à autant que d'objets légaux (601.2c).
      const capacity = expandTargetSpecs(effects.targets, 1, anyNumberSlots(g)).length;
      if (chosen.length > capacity || chosen.length < requiredTargets(effects.targets)) {
        throw new ActionError(`Choisis ${effects.targets.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
      }
      chosen.forEach((tgt, i) => {
        const spec = specAt(effects.targets, i)!;
        if (!isLegalTarget(g, spec, tgt, actor.id, card.instanceId)) {
          throw new ActionError(`Cible invalide : il faut ${spec.label === "n'importe quelle cible" ? "une créature, un planeswalker ou un joueur" : `un(e) ${spec.label}`}.`);
        }
      });
    }
    const duplicate = effects ? duplicateTargetError(effects.targets, chosen) : null;
    if (duplicate) throw new ActionError(duplicate);
    // Une aura enchante ce qu'on choisit en la lançant (« Enchant creature you control »).
    const auraSpec = g.settings.enforceRules && !effects ? auraTarget(typeLine, faceData?.oracleText ?? data.oracleText) : null;
    const aura = auraSpec?.permanent || auraSpec?.player ? auraSpec : null;
    if (aura && (chosen.length !== 1 || !isLegalTarget(g, aura, chosen[0]!, actor.id, card.instanceId))) {
      throw new ActionError(`Choisis ce que l'aura enchante : un(e) ${aura.label}.`);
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
    }
    if (exileColor) {
      exiled = evokeExile ? g.cards[evokeExile] : undefined;
      const colorName = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" }[exileColor] ?? exileColor;
      if (!exiled || exiled.zone !== "hand" || exiled.ownerId !== actor.id || exiled.instanceId === card.instanceId || !g.cardData[exiled.cardId]?.colors.includes(exileColor)) {
        throw new ActionError(`Choisis une carte ${colorName} de ta main à exiler.`);
      }
    }
    const costText = permission?.free ? "" : permission?.foretell ? permission.foretell : gyCast ? gyCast.mana : evokeCost ? evokeCost.mana : alternative ? effects!.alternativeCost! : faceData?.manaCost || data.manaCost;
    const tax = fromCommand ? 2 * (actor.commanderCasts[card.instanceId] ?? 0) : 0;
    const name = cardName(g, card);
    // Coût supplémentaire : sacrifier un permanent (Village Rites…).
    let sacrificed: CardInstance | undefined;
    if (effects?.sacrifice) {
      if (!sacrifice) throw new ActionError(`Choisis un(e) ${permanentLabel(effects.sacrifice)} à sacrifier pour lancer ${name}.`);
      sacrificed = getCard(g, sacrifice);
      if (!matchesPermanent(g, sacrificed, effects.sacrifice, actor.id) || sacrificed.controllerId !== actor.id) {
        throw new ActionError(`Il faut sacrifier un(e) ${permanentLabel(effects.sacrifice)}.`);
      }
    }
    // Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). Ce n'est pas le symbole {T} : le mal d'invocation ne compte pas.
    let tappedForCost: CardInstance | undefined;
    if (effects?.tapCost) {
      if (!tapCost) throw new ActionError(`Choisis un(e) ${permanentLabel(effects.tapCost)} dégagé(e) à engager pour lancer ${name}.`);
      tappedForCost = getCard(g, tapCost);
      if (tappedForCost.zone !== "battlefield" || tappedForCost.controllerId !== actor.id || tappedForCost.tapped || !matchesPermanent(g, tappedForCost, effects.tapCost, actor.id)) {
        throw new ActionError(`Il faut engager un(e) ${permanentLabel(effects.tapCost)} dégagé(e).`);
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
      ? costReductions(g, actor.id, { typeLine, colors: data.colors, oracleText: faceData?.oracleText ?? data.oracleText })
      : { generic: 0, colored: [] as string[] };
    // Le sort lui-même (The Great Henge, Blasphemous Act) ; rien quand il est lancé sans payer son coût.
    const selfReduction = g.settings.enforceRules && !permission?.free && !alternative && !evokeCost ? selfCostReduction(g, actor.id, card, faceIndex) : 0;
    const reduction = permission?.free || (alternative && effects?.alternativeIf) ? 0 : reductions.generic + selfReduction;
    // Morophon : retire du coût le mana coloré indiqué (une fois chaque symbole).
    // Spree : le coût supplémentaire de chaque mode choisi.
    let paidCost = costText + modesCost(parsedEffects, earlyModes);
    // Bargain (702.166) : sacrifier un artefact, un enchantement ou un jeton en coût supplémentaire facultatif.
    let bargained: CardInstance | undefined;
    if (bargain) {
      if (!/^Bargain\b/m.test(faceData?.oracleText ?? data.oracleText)) throw new ActionError("Cette carte n'a pas la capacité Bargain.");
      bargained = getCard(g, bargain);
      if (bargained.zone !== "battlefield" || bargained.controllerId !== actor.id || !(bargained.isToken || /\b(Artifact|Enchantment)\b/.test(currentTypeLine(g, bargained)))) {
        throw new ActionError("Bargain : il faut sacrifier un artefact, un enchantement ou un jeton que tu contrôles.");
      }
    }
    // Kicker : coût supplémentaire facultatif, payé en même temps que le coût du sort (601.2b, 601.2f).
    const kickCost = kicked ? kickerCost(data, faceIndex) : null;
    if (kicked && !kickCost) throw new ActionError("Cette carte n'a pas de kicker.");
    if (kickCost) paidCost += kickCost;
    for (const c of reductions.colored) paidCost = paidCost.replace(`{${c}}`, "");
    // Toxic Deluge : X PV payés en coût supplémentaire (on ne peut pas payer plus de PV qu'on n'en a).
    const lifeX = effects?.payLifeX ? xValue : 0;
    if (effects?.payLifeX && x === undefined) throw new ActionError(`Choisis X, les PV à payer pour lancer ${name}.`);
    if (lifeX > actor.life) throw new ActionError(`Tu n'as que ${actor.life} PV : X ne peut pas dépasser ${actor.life}.`);
    // Improvise : chaque artefact engagé paie {1} du coût générique.
    const improvised = improviseCards(g, actor, card, faceData?.oracleText ?? data.oracleText, improvise ?? [], paidCost, xValue);
    for (const c of improvised) tapCard(g, c);
    if (improvised.length > 0) log(g, actor.id, `${actor.name} engage ${improvised.map((c) => cardName(g, c)).join(", ")} (amélioration).`);
    // Convoke : chaque créature engagée paie {1} ou un mana de sa couleur.
    const convoked = convokeCards(g, actor, card, faceData?.oracleText ?? data.oracleText, convoke ?? [], paidCost, xValue);
    paidCost = convoked.cost;
    for (const c of convoked.cards) tapCard(g, c);
    if (convoked.cards.length > 0) log(g, actor.id, `${actor.name} engage ${convoked.cards.map((c) => cardName(g, c)).join(", ")} (convocation).`);
    // Dragon Man : on défausse une carte de sa main en plus du coût de mana (601.2b, 601.2h).
    let discardedForCost: CardInstance | undefined;
    if (gyCast?.discard) {
      const c = discardCost ? getCard(g, discardCost) : undefined;
      if (!c || c.zone !== "hand" || c.ownerId !== actor.id) throw new ActionError(`Choisis une carte de ta main à défausser pour lancer ${name}.`);
      discardedForCost = c;
    }
    // Échappée : on exile d'autres cartes de son cimetière en plus du coût de mana.
    const escaped = gyCast?.escapeN ? escapeCards(g, actor, card, escapeExile ?? [], gyCast.escapeN) : [];
    // Opposition Agent : le mana se dépense comme s'il était de n'importe quelle couleur (tout symbole coloré devient générique).
    const payableCost = permission?.anyColor ? paidCost.replace(/\{[^}]*[WUBRG][^}]*\}/g, "{1}") : paidCost;
    const payment = payMana(g, actor, payableCost, effects?.payLifeX ? 0 : xValue, tax - reduction - improvised.length - convoked.generic, card.instanceId, `lancer ${name}`, { typeLine, oracleText: faceData?.oracleText ?? data.oracleText }, payWith);
    if (lifeX > 0) payLife(g, actor, lifeX);
    if (alternative && effects?.alternativeLife) {
      payLife(g, actor, effects.alternativeLife);
      log(g, actor.id, `${actor.name} paie ${effects.alternativeLife} PV à la place du coût de mana.`);
    }
    if (tappedForCost) {
      tapCard(g, tappedForCost);
      log(g, actor.id, `${actor.name} engage ${cardName(g, tappedForCost)} pour lancer ${name}.`);
    }
    if (discardedForCost) {
      log(g, actor.id, `${actor.name} défausse ${cardName(g, discardedForCost)} pour lancer ${name}.`);
      discardCard(g, discardedForCost.instanceId);
    }
    for (const c of escalateTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (escalade de ${name}).`);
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
    if (escaped.length > 0) {
      for (const c of escaped) moveCardTo(g, c.instanceId, "exile", "top");
      log(g, actor.id, `${actor.name} exile ${escaped.map((c) => cardName(g, c)).join(", ")} de son cimetière (échappée).`);
    }
    // Conduit of Worlds : plus aucun autre sort ce tour.
    if (permission?.alone) actor.noMoreSpellsTurn = g.turn.number;
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), faceData?.name ?? data.name];
    const fromHand = card.zone === "hand";
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
    if (fromHand) cast.castFromHand = true;
    const castCost = faceData?.manaCost ?? data.manaCost;
    const record: CastRecord = {
      cardId: cast.instanceId,
      typeLine,
      colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors,
      manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * (castCost.match(/\{X\}/g)?.length ?? 0),
      fromHand,
      hasX: /\{X\}/.test(castCost),
      ...(/^Changeling\b/m.test(faceData?.oracleText ?? data.oracleText) ? { changeling: true } : {}),
    };
    const history = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    actor.castHistory = { turn: g.turn.number, spells: [...history, record] };
    emit(g, { type: "cast", playerId: actor.id, cardId: cast.instanceId, typeLine, spell: record });
    cast.faceIndex = faceIndex;
    if (alternative) cast.alternative = true;
    if (evokeCost) cast.evoked = true;
    if (kickCost) cast.kicked = true;
    if (sacrificedStats) cast.sacrificedStats = sacrificedStats;
    if (bargained) cast.bargained = true;
    if (permission?.foretell) cast.foretold = true;
    if (gyCast?.exile || permission?.exileInstead) cast.exileIfLeaves = true;
    if (gyCast) log(g, actor.id, `${actor.name} lance ${name} depuis son cimetière (${gyCast.reason}) pour ${gyCast.mana}${gyCast.escapeN ? ` et ${gyCast.escapeN} cartes exilées` : ""}.`);
    if (permission?.suspend) cast.suspendCast = true;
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
    if (chapter !== undefined && chapters > 0 && /\bRead ahead\b/i.test(faceData?.oracleText ?? data.oracleText)) {
      if (!Number.isInteger(chapter) || chapter < 1 || chapter > chapters) throw new ActionError(`Choisis un chapitre entre 1 et ${chapters}.`);
      cast.chapter = chapter;
    }
    if (aura) cast.targets = [{ ...chosen[0]! }];
    if (effects) cast.targets = effects.targets.length > 0 ? chosen.map((t) => ({ ...t })) : [];
    // Aussi pour un permanent : « enters with X +1/+1 counters on it ».
    if (x !== undefined && (effects || xValue > 0)) cast.xValue = xValue;
    emitTargeted(g, cast);
    const paid = [payment.spent.length > 0 ? formatMana(payment.spent) : "rien", payment.life + lifeX > 0 ? `${payment.life + lifeX} PV` : ""]
      .filter(Boolean)
      .join(" et ");
    const details = [
      x !== undefined ? `X = ${xValue}` : "",
      alternative ? (effects?.overload ? "surcharge" : "coût alternatif") : "",
      evokeCost ? "évocation" : "",
      kickCost ? `kicker ${kickCost}` : "",
      permission ? `${permission.reason}${permission.free ? ", sans payer son coût" : permission.foretell ? ` pour ${permission.foretell}` : ""}` : "",
      tax > 0 ? `taxe de commandant {${tax}}` : "",
      reduction > 0 ? `réduction de {${reduction}}` : "",
      reduction < 0 ? `surcoût de {${-reduction}}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const aimed = cast.targets && cast.targets.length > 0 ? ` sur ${cast.targets.map((t) => targetName(g, t)).join(", ")}` : "";
    log(g, actor.id, `${actor.name} lance ${cardName(g, cast)}${aimed}${details ? ` (${details})` : ""} en payant ${paid}.`);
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
    for (const id of actor.zones.battlefield) untap(g, g.cards[id]!);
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

  adjustCardCounter(g, actor, { cardId, kind, delta }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (!kind.trim()) throw new ActionError("Type de marqueur vide.");
    const value = Math.max(0, (card.counters[kind] ?? 0) + delta);
    if (value === 0) delete card.counters[kind];
    else card.counters[kind] = value;
    log(g, actor.id, `${actor.name} ${delta >= 0 ? "ajoute" : "retire"} ${plural(Math.abs(delta), `marqueur ${kind}`)} ${delta >= 0 ? "sur" : "de"} ${cardName(g, card)}.`);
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
    assertActive(g, actor);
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
    assertActive(g, actor);
    assertStackEmpty(g);
    assertMulligansDone(g);
    assertNoResponseWindow(g);
    assertHandSizeRespected(g);
    if (nextActivePlayer(g, g.turn.activePlayerId) === null) throw new ActionError("Plus aucun joueur en lice.");
    advanceTurn(g, actor, { type: "passTurn" });
  },

  setPriorityStops(g, actor, { stops }) {
    if (!Array.isArray(stops) || !stops.every((s) => RESPONSE_STEPS.has(s))) {
      throw new ActionError("On ne peut s'arrêter qu'aux étapes clés.");
    }
    actor.priorityStops = TURN_STEPS.filter((s) => stops.includes(s));
  },

  chooseTargets(g, actor, { cardId, targets }) {
    const card = getCard(g, cardId);
    if (card.newTargets && !card.ability) return chooseCopyTargets(g, actor, card, targets);
    const ability = card.ability;
    if (!ability || card.zone !== "stack" || !ability.needsTargets) throw new ActionError("Cette capacité n'attend pas de cibles.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur de la capacité choisit ses cibles.");
    const effects = abilityEffects(g, card);
    const maxTargets = effects ? expandTargetSpecs(effects.targets, opponentsOf(g, actor.id).length, anyNumberSlots(g)).length : 0;
    if (!effects || targets.length > maxTargets || targets.length < requiredTargets(effects.targets)) throw new ActionError("Nombre de cibles invalide.");
    // « Pour chaque adversaire » : une cible au plus par adversaire.
    if (effects.targets.some((s) => s.perOpponent)) {
      const owners = targets.filter((t) => t.kind === "card").map((t) => g.cards[t.id]?.controllerId);
      if (new Set(owners).size !== owners.length) throw new ActionError("Une seule cible par adversaire.");
    }
    targets.forEach((t, i) => {
      const spec = specAt(effects.targets, i)!;
      if (!isLegalTarget(g, spec, t, actor.id, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${spec.label}.`);
    });
    const dup = duplicateTargetError(effects.targets, targets);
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
      const age = u.perAge ? Math.max(1, g.cards[ability.sourceId]?.counters["âge"] ?? 1) : 1;
      if (accept) {
        if (u.discard) {
          const chosen = choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.zone !== "hand" || chosen.ownerId !== actor.id) throw new ActionError("Choisis une carte de ta main à défausser.");
          const name = cardName(g, chosen);
          discardCard(g, chosen.instanceId);
          log(g, actor.id, `${actor.name} défausse ${name}.`);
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
          const max = ability.eventAmount ?? 100;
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
    if (pending.declined === "bottom") moveCardTo(g, cardId, "library", "bottom");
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
    for (const m of mana) actor.manaPool[m] += 1;
    log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName}).`);
    delete g.pendingMana;
  },

  keepLegend(g, actor, { cardId }) {
    const choice = g.legendChoices?.find((c) => c.playerId === actor.id && c.ids.includes(cardId));
    if (!choice) throw new ActionError("Ce permanent n'est pas à choisir pour la règle des légendes.");
    // Les autres vont au cimetière en même temps (règle 704.5j).
    for (const id of choice.ids) {
      if (id !== cardId) moveCardTo(g, id, "graveyard", "top");
    }
    log(g, actor.id, `Règle des légendes : ${actor.name} garde ${choice.name} ; les autres vont au cimetière.`);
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
    const chosen = checkModes(spec, modes, card.ability ? controlsCommander(g, actor.id) : !!card.castWithCommander);
    if (spec.exclusive && card.ability) {
      const source = g.cards[card.ability.sourceId];
      if (source?.modesChosen && chosen.some((i) => source.modesChosen!.includes(i))) throw new ActionError("Ce mode a déjà été choisi.");
      if (source?.zone === "battlefield") source.modesChosen = [...(source.modesChosen ?? []), ...chosen];
    }
    card.modes.chosen = chosen;
    log(g, actor.id, `${actor.name} choisit : ${chosen.map((i) => `« ${spec.list[i]!.label} »`).join(", ")}.`);
    // Capacité déclenchée aux modes ciblés (Titan of Industry) : les modes sont choisis en la mettant sur la pile, puis ses cibles.
    if (card.ability && modesTargeted(effects)) {
      assignAbilityTargets(g, card, abilityEffects(g, card)!.targets);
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
      library.push(...bottom);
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
    if (picking) throw new ActionError(`${g.players[picking.controllerId]!.name} doit d'abord choisir une carte pour ${cardName(g, picking)}.`);
    const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
    if (choosing) throw new ActionError(`${g.players[choosing.controllerId]!.name} doit d'abord choisir les modes de ${cardName(g, choosing)}.`);
    const scrying = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scrying) throw new ActionError(`${g.players[scrying.controllerId]!.name} doit d'abord ranger les cartes de son regard.`);
    const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (deciding) {
      throw new ActionError(`${g.players[deciding.controllerId]!.name} doit d'abord décider pour la capacité de ${deciding.ability!.sourceName}.`);
    }
    const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copying) throw new ActionError(`${g.players[copying.controllerId]!.name} doit d'abord choisir les cibles de la copie de ${cardName(g, copying)}.`);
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
      advanceTurn(g, g.players[g.turn.activePlayerId]!, pending, true);
      return;
    }
    if (units.every((u) => u.some((id) => priority.passed.includes(id)))) {
      resolveTop(g);
      g.priority = g.stack.length > 0 ? { playerId: g.turn.activePlayerId, passed: [] } : null;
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
export const FINALITY = "finalité";

/** Défausse une carte de la main (701.9) : elle va au cimetière de son propriétaire, puis l'événement « discarded » est émis. */
export function discardCard(g: GameState, cardId: CardInstanceId): void {
  const c = getCard(g, cardId);
  const playerId = c.ownerId;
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
  options: { controllerId?: PlayerId | undefined; tapped?: boolean | undefined; faceDown?: boolean | undefined; untapChoice?: boolean | undefined; copyDataId?: string | undefined; /** Capacités déclenchées données en arrivant (évocation) : couche 6, 613.1f. */ grantAbilities?: string[] | undefined } = {},
): CardInstance {
  const card = getCard(g, cardId);
  const from = card.zone;
  // Rétrospective, perturbation (702.34a, 702.146a) : un sort lancé depuis le cimetière qui quitterait la pile est exilé à la place.
  if (from === "stack" && card.exileIfLeaves && to === "graveyard") {
    log(g, null, `${cardName(g, card)} est exilé(e) à la place.`);
    to = "exile";
  }
  // Benevolent Geist : « If ~ would be put into a graveyard from anywhere, exile it instead » (de n'importe quelle zone, pas seulement le champ de bataille).
  if (to === "graveyard" && !card.ability && !card.isToken) {
    const own = from === "battlefield" ? staticsOf(g, card) : staticsOfData(g.cardData[card.cardId], card.faceIndex);
    if (own.some((s) => s.kind === "exileInsteadOfGraveyard")) {
      const selfExile: Replacement<{ to: Zone }> = {
        id: "exil-à-la-place",
        label: `${cardName(g, card)} : exilé(e) à la place`,
        self: true,
        applies: (e) => e.to === "graveyard",
        apply: () => ({ to: "exile" }),
        commit: () => log(g, null, `${cardName(g, card)} est exilé(e) à la place.`),
      };
      to = resolveReplacements({ to }, [selfExile]).event.to;
    }
  }
  // Marqueur de finalité : un permanent qui irait au cimetière est exilé à la place (remplacement, il ne « meurt » pas).
  if (from === "battlefield" && (card.counters[FINALITY] ?? 0) > 0) {
    const finality: Replacement<{ to: Zone }> = {
      id: "finalité",
      label: "Marqueur de finalité",
      self: true,
      applies: (e) => e.to === "graveyard",
      apply: () => ({ to: "exile" }),
      commit: () => log(g, null, `${cardName(g, card)} est exilé à la place (marqueur de finalité).`),
    };
    to = resolveReplacements({ to }, [finality]).event.to;
  }
  // Mox Diamond, Lake of the Dead (614.12) : « If this would enter, … instead » : le coût remplace l'arrivée, sinon la carte va au cimetière.
  if (to === "battlefield" && from !== "battlefield" && g.settings.enforceRules && !card.ability) {
    const instead = entersInstead(g.cardData[card.cardId], card.faceIndex);
    if (instead && !paidEntersInstead(g, card, instead, options.controllerId ?? card.controllerId)) to = "graveyard";
  }
  // Ses valeurs copiables au moment où il part (une copie reste une copie : Ratadrabik).
  const lastDataId = card.cardId;
  // Les capacités déclenchées qu'il avait gagnées, vues avant que les effets ne le quittent (dernière information connue).
  const grantedTexts = from === "battlefield" ? grantedAbilityTexts(g, card) : [];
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
        } as const)
      : null;

  if (to === "battlefield" && from !== "battlefield") {
    if (options.copyDataId && g.cardData[options.copyDataId]) {
      card.copyBaseId = card.cardId;
      card.cardId = options.copyDataId;
    }
    card.summoningSick = true;
    card.enteredTurn = g.turn.number;
    delete card.powerUpUsed;
    for (const text of options.grantAbilities ?? []) addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "ability", text } });
    // Un planeswalker arrive avec ses marqueurs de loyauté.
    const data = g.cardData[card.cardId];
    const loyalty = parseInt(data?.faces?.[card.faceIndex]?.loyalty ?? data?.loyalty ?? "", 10);
    if (!card.faceDown && Number.isFinite(loyalty) && /\bPlaneswalker\b/.test(currentTypeLine(g, card))) {
      card.counters["loyauté"] = loyalty;
      card.hasLoyalty = true;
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
      if (!countersForbiddenOn(g, card)) card.counters["savoir"] = start;
      emit(g, { type: "lore", cardId: card.instanceId, from: start - 1, to: start });
    }
    delete card.chapter;
    // Une Classe arrive au niveau 1 : seules les capacités de ce niveau comptent.
    if (!card.faceDown && g.settings.enforceRules && isClassText(data?.oracleText ?? "")) setClassLevel(g, card, 1);
    // « This Vehicle enters with X +1/+1 counters on it » : X est la valeur payée en le lançant (0 sinon).
    if (!card.faceDown && g.settings.enforceRules) {
      for (const { counter, count, condition } of entersWithCounters(data, card.faceIndex)) {
        if (condition === "kicked" && !(from === "stack" && card.kicked)) continue;
        if (condition === "revolt" && g.players[card.controllerId]?.leftBattlefieldTurn !== g.turn.number) continue;
        const n = count === "X" ? (from === "stack" ? (card.xValue ?? 0) : 0) : count;
        addCounters(g, card, counter, n);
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
    // Mysterious Limousine : les cartes exilées « jusqu'à ce que ~ quitte le champ de bataille » reviennent.
    for (const other of Object.values(g.cards)) {
      if (other.zone !== "exile" || other.exiledUntilLeaves !== card.instanceId) continue;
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
        ...(grantedTexts.length > 0 ? { granted: grantedTexts } : {}),
        ...(card.exileLink ? { exileLink: card.exileLink } : {}),
        ...(auras.length > 0 ? { auras } : {}),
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
    delete card.ptBoost;
    delete card.ptSwitches;
    delete card.crewed;
    delete card.crewedBy;
    delete card.tempCopyRevert;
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
      // Une aura sans hôte va au cimetière (règle 704.5m).
      if (g.settings.enforceRules && other.zone === "battlefield" && /\bAura\b/.test(currentTypeLine(g, other))) {
        moveCardTo(g, other.instanceId, "graveyard", "top");
        log(g, null, `${cardName(g, other)} n'est plus attachée et va au cimetière.`);
      }
    }
    if (card.isToken) {
      if (dies) {
        g.creatureDiedTurn = g.turn.number;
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
    delete card.scry;
    delete card.modes;
    delete card.castWithCommander;
    delete card.alternative;
    delete card.castFromHand;
    delete card.bargained;
    delete card.foretold;
    delete card.suspendCast;
    if (to !== "battlefield") {
      delete card.evoked;
      delete card.kicked;
    }
  }
  if (from === "battlefield" && to !== "battlefield") {
    delete card.imprinted;
    delete card.chosenPlayers;
    delete card.goadedBy;
    delete card.kicked;
    delete card.attackedTurn;
  }
  if ((from === "exile" || from === "graveyard") && to !== from) {
    delete card.castPermission;
    delete card.exiledWith;
    delete card.rebound;
    delete card.suspended;
    delete card.counters["time"];
  }
  card.controllerId = to === "battlefield" || to === "stack" ? (options.controllerId ?? card.controllerId) : card.ownerId;
  if (from === "battlefield" && to !== "battlefield") {
    card.controllerId = card.ownerId;
    // Un nouvel objet (400.7) : les effets continus qui le touchaient ne lui sont plus liés.
    delete card.baseControllerId;
    forgetEffectsOn(g, card.instanceId);
  }
  card.zone = to;
  if (to === "battlefield" && from !== "battlefield") {
    card.timestamp = nextTimestamp(g);
    card.baseControllerId = card.controllerId;
  }
  card.faceDown = (to === "battlefield" || to === "exile") && (options.faceDown ?? false);
  if (to !== "battlefield") card.faceIndex = 0;
  if (to === "battlefield") card.tapped = options.tapped ?? false;
  // « This land enters tapped », éventuellement « unless … ».
  if (to === "battlefield" && from !== "battlefield" && g.settings.enforceRules && !card.faceDown && entersTapped(g.cardData[card.cardId], card.faceIndex)) {
    card.tapped = !entersUntapped(g, card, options.untapChoice ?? false);
  }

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
  // Une carte (pas un jeton) est mise dans un cimetière, de n'importe où (Bloodchief Ascension).
  if (to === "graveyard" && from !== "graveyard") emit(g, { type: "toGraveyard", playerId: card.ownerId, cardId: id });
  if (dies) {
    g.creatureDiedTurn = g.turn.number;
    emit(g, dies);
  }
  if (to === "battlefield" && from !== "battlefield") {
    // « As ~ enters, choose a creature type » : sans choix (posée à la main, copie), le type le plus courant.
    const entered = g.cards[id]!;
    const what = !entered.faceDown && chooseTypeOf(g.cardData[entered.cardId], entered.faceIndex);
    if (what && !entered.chosenType) entered.chosenType = what === "card" ? "creature" : what === "color" ? "G" : what === "option" ? (chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)?.[0] ?? "") : mostCommonCreatureType(g, entered.controllerId);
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
    emitEnters(g, entered, from === "stack");
  }
  const result = g.cards[id]!;
  if (from !== to) delete result.commanderDeclined;
  // Règle 903.9b : un commandant qui irait en main ou en bibliothèque peut aller en zone de commandement à la place.
  if (result.isCommander && from !== to && (to === "hand" || to === "library")) askCommanderZone(g, result);
  return result;
}

/** Le propriétaire du commandant doit choisir : zone de commandement ou non (règles 903.9a et 903.9b). */
function askCommanderZone(g: GameState, card: CardInstance): void {
  g.commanderChoices ??= [];
  if (g.commanderChoices.some((c) => c.cardId === card.instanceId)) return;
  g.commanderChoices.push({ cardId: card.instanceId, zone: card.zone, ownerId: card.ownerId });
}

function shuffleLibrary(g: GameState, player: PlayerState): void {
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

function addRevealed(card: CardInstance, players: PlayerId[]): void {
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
    `${names(waiting)} ${waiting.length > 1 ? "doivent" : "doit"} d'abord défausser jusqu'à ${MAX_HAND_SIZE} cartes en main.`,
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
    g.priority = { playerId: g.turn.activePlayerId, passed: [] };
    return;
  }
  const changed = g.stack.length !== before.stack.length || g.stack.some((id, i) => before.stack[i] !== id);
  if (added) g.priority = { playerId: actor.id, passed: [] };
  else if (changed || !g.priority) g.priority = { playerId: g.turn.activePlayerId, passed: [] };
  // Un joueur qui abandonne en tenant la priorité la laisse au suivant.
  if (g.players[g.priority.playerId]!.hasConceded) {
    const from = g.turnOrder.indexOf(g.priority.playerId);
    const next = g.turnOrder.map((_, i) => g.turnOrder[(from + 1 + i) % g.turnOrder.length]!).find((id) => !g.players[id]!.hasConceded);
    g.priority.playerId = next ?? g.turn.activePlayerId;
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
function emitUnattached(g: GameState, card: CardInstance, hostId: CardInstanceId | undefined): void {
  if (!hostId || card.attachedTo === hostId) return;
  emit(g, { type: "unattached", cardId: card.instanceId, hostId, controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex });
}

function emit(g: GameState, event: TriggerEvent): void {
  if (event.type === "lifeLoss") noteLifeLost(g, event.playerId, event.amount);
  if (!g.settings.enforceRules) return;
  (g.events ??= []).push(event);
}

function emitEnters(g: GameState, card: CardInstance, cast = false): void {
  emit(g, {
    type: "enters",
    cardId: card.instanceId,
    controllerId: card.controllerId,
    creature: !card.faceDown && isCreature(g, card),
    ...(cast ? { cast } : {}),
    ...(!card.faceDown && /\bLand\b/.test(currentTypeLine(g, card)) ? { land: true } : {}),
  });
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
};

/** Index des capacités déclenchées données (Malakir Rebirth), pour les distinguer de celles de la carte. */
const GRANTED_KEY = 2000;
/** Les deux capacités déclenchées d'une carte suspendue (702.62a), lues comme des capacités données. */
/** Déguisement (702.168a) : la capacité de la créature face cachée. */
const DISGUISE_WARD = "Ward {2}";
const SUSPEND_TICK = "At the beginning of your upkeep, remove a time counter from ~.";
const SUSPEND_CAST = "When the last time counter is removed from ~, cast ~ without paying its mana cost.";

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
      if (st.entering && event.type === "enters") extra++;
      // Un déclencheur « dies » / « leaves » se lit sur le permanent tel qu'il était sur le champ de bataille (603.10a) : il est déjà au cimetière.
      const wasOnBattlefield = source.zone === "battlefield" || ((event.type === "dies" || event.type === "leaves") && event.cardId === source.instanceId);
      if (st.legendaryCreature && wasOnBattlefield && isCreature(g, source) && /\bLegendary\b/.test(currentTypeLine(g, source))) extra++;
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
    }
    // Déguisement (702.168a) : la créature face cachée a la garde {2} (sa seule capacité).
    for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) {
      const hidden = g.cards[id]!;
      if (hidden.faceDown && morphInfo(g.cardData[hidden.cardId], hidden.faceIndex)?.disguise) sources.push({ card: hidden, dataId: hidden.cardId, faceIndex: hidden.faceIndex, granted: [DISGUISE_WARD], suspendOnly: true });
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
        if (sus.suspended && suspendInfo(g.cardData[sus.cardId])) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_TICK], suspendOnly: true });
      }
    }
    if (event.type === "lastTimeCounter") {
      const sus = g.cards[event.cardId];
      if (sus?.zone === "exile") sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_CAST], suspendOnly: true });
    }
    // Deathmist Raptor : une capacité qui fonctionne depuis le cimetière (113.6).
    for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard)) {
      const gy = g.cards[id]!;
      const text = g.cardData[gy.cardId]?.oracleText ?? "";
      if (/from your graveyard to the battlefield/i.test(text)) sources.push({ card: gy, dataId: gy.cardId, faceIndex: 0, graveyard: true });
    }
    // « When you cast this spell » : le sort lui-même, sur la pile.
    if (event.type === "cast") {
      const spell = g.cards[event.cardId];
      if (spell?.zone === "stack" && !spell.faceDown) sources.push({ card: spell, dataId: spell.cardId, faceIndex: spell.faceIndex, spell: true });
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
        if (trigger.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, "cardId" in event ? event.cardId : undefined)) return;
        if (trigger.ifState && !ifStateHolds(g, trigger.ifState, card.controllerId, card.instanceId)) return;
        // Résurrection, persistance : marqueurs de la créature au moment où elle est morte (603.10a).
        if (trigger.ifNoCounters && (event.type !== "dies" || (event.counters?.[trigger.ifNoCounters] ?? 0) > 0)) return;
        if (trigger.ifControls && g.players[card.controllerId]!.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, trigger.ifControls!.filter, card.controllerId)).length < trigger.ifControls.atLeast) return;
        if (trigger.onlyChosen && card.chosenType !== trigger.onlyChosen) return;
        // Cosima exilée en voyage : seule sa capacité « exiledOnly » compte ; sur le champ de bataille, elle ne compte pas.
        if (!suspendOnly && (card.zone === "exile" ? !trigger.exiledOnly : !!trigger.exiledOnly)) return;
        // « One or more … » et « only once each turn » : une seule fois pour cette action (et ce tour).
        // « One or more creatures you control deal combat damage » : une seule fois, avec toutes les créatures.
        if (trigger.condition.on === "combatDamage" && trigger.condition.batched && event.type === "combatDamage") {
          const already = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index);
          if (already.length > 0) {
            for (const p of already) if (!p.batch!.includes(event.cardId)) p.batch!.push(event.cardId);
            return;
          }
          const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event);
          for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [event.cardId] });
          return;
        }
        const once = trigger.oncePerTurn || ((trigger.condition.on === "dies" || trigger.condition.on === "enters") && trigger.condition.batched);
        if (once && pending.some((p) => p.source.instanceId === card.instanceId && p.index === index)) return;
        if (trigger.oncePerTurn) {
          const live = g.cards[card.instanceId];
          const used = live?.usedAbilities?.turn === g.turn.number ? live.usedAbilities.indices : [];
          if (used.includes(TRIGGER_KEY + index)) return;
          if (live) live.usedAbilities = { turn: g.turn.number, indices: [...used, TRIGGER_KEY + index] };
        }
        const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event);
        for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, ...(grantedText ? { grantedText } : {}) });
      });
    }
  }
  // Capacités déclenchées retardées (603.7) : « At the beginning of your next end step, … » (Necropotence) : elles existent sans leur source.
  if (g.delayedTriggers?.length) {
    const fired = new Set<number>();
    // Galvanic Iteration : la capacité retardée « next cast » ne dure que ce tour.
    g.delayedTriggers = g.delayedTriggers.filter((d) => d.step !== "cast" || d.turn === g.turn.number);
    g.delayedTriggers.forEach((d, i) => {
      if (d.step === "cast") {
        const cast = events.find((e): e is Extract<TriggerEvent, { type: "cast" }> => e.type === "cast" && e.playerId === d.playerId && (d.castTypes ?? []).some((t) => new RegExp(`\\b${t}\\b`, "i").test(e.typeLine)));
        const src = g.cards[d.sourceId];
        const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
        if (!cast) return;
        fired.add(i);
        if (!src || !trigger) return;
        pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: cast, trigger, grantedText: d.text });
        return;
      }
      if (!events.some((e) => e.type === "step" && e.step === d.step && e.playerId === d.playerId)) return;
      const src = g.cards[d.sourceId];
      const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
      // Paradigme : la capacité revient à chaque tour, tant que la carte est exilée.
      if (!d.repeat || !src || src.zone !== "exile") fired.add(i);
      if (!src || !trigger) return;
      const event = events.find((e) => e.type === "step" && e.step === d.step && e.playerId === d.playerId)!;
      pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event, trigger, grantedText: d.text, delayedCardId: d.cardId });
    });
    g.delayedTriggers = g.delayedTriggers.filter((_, i) => !fired.has(i));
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
    } else if (ev.type === "unattached") {
      // « that permanent » : celui dont l'Équipement s'est détaché.
      instance.ability.eventCardId = ev.hostId;
      instance.ability.eventZone = "battlefield";
    } else if (ev.type === "blockedBy") {
      // « that creature » : le bloqueur.
      instance.ability.eventCardId = ev.blockerId;
    } else if (ev.type === "targeted") {
      instance.ability.eventCardId = ev.spellId;
    } else if (ev.type === "sacrificed") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventDataId = ev.dataId;
      instance.ability.eventFaceIndex = ev.faceIndex;
    }
    if (p.batch) instance.ability.batch = [...p.batch];
    if (p.delayedCardId) {
      instance.ability.eventCardId = p.delayedCardId;
      instance.ability.eventZone = "exile";
    }
    if ("playerId" in ev) instance.ability.eventPlayerId = ev.playerId;
    if ("amount" in ev) instance.ability.eventAmount = ev.amount;
    // Modes ciblés (Titan of Industry) : le contrôleur choisit les modes, puis les cibles.
    if (modesTargeted(trigger.effects)) {
      instance.modes = {};
      instance.targets = [];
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

/** Effets de la capacité déclenchée sur la pile, relus depuis le texte de sa source. */
function abilityEffects(g: GameState, card: CardInstance): SpellEffects | undefined {
  const ability = card.ability;
  if (!ability) return undefined;
  // Une capacité activée gagnée (« Crew 5 » d'une Aura) garde son texte sur la pile ; une imprimée se relit depuis la carte.
  const effects = ability.activated
    ? (ability.grantedText !== undefined ? parsePermanentAbilities(ability.grantedText, ability.sourceName).activated[0] : abilitiesOf(g.cardData[card.cardId], ability.faceIndex).activated[ability.index])?.effects
    : stackTrigger(g.cardData[card.cardId], ability)?.effects;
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
  if (trigger?.ifState && !ifStateHolds(g, trigger.ifState, card.controllerId, ability.sourceId ?? card.instanceId)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « if an opponent controls more lands than you » : revérifié à la résolution (règle 603.4).
  if (trigger?.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, ability.eventCardId)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « … unless that player pays » : le payeur répond d'abord (entretien cumulatif : un marqueur d'âge avant).
  if (trigger?.unless && ability.unlessPaid === undefined) {
    const source = g.cards[ability.sourceId];
    if (trigger.unless.perAge && !ability.aged && source?.zone === "battlefield") {
      addCounters(g, source, "âge", 1);
      ability.aged = true;
    }
    const payerId = trigger.unless.payer === "event" ? ability.eventPlayerId : card.controllerId;
    if (payerId && !g.players[payerId]!.hasConceded) {
      ability.awaitingDecision = true;
      if (payerId !== card.controllerId) ability.decider = payerId;
      log(g, null, `${g.players[payerId]!.name} choisit s'il paie pour la capacité de ${ability.sourceName}.`);
      return;
    }
    ability.unlessPaid = false;
  }
  if (ability.unlessPaid) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien (le coût a été payé).`);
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
  const legal = targets.map((t, i) => isLegalTarget(g, specAt(effects.targets, i)!, t, card.controllerId, card.instanceId));
  if (targets.length > 0 && legal.every((ok) => !ok)) {
    log(g, null, `La capacité de ${ability.sourceName} n'a plus de cible valide : elle ne fait rien.`);
  } else {
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    log(g, null, `La capacité de ${ability.sourceName} se résout.`);
    applySpellEffects(g, card, withModes(effects, card), targets, legal);
    if (effects.unknown.length > 0) log(g, null, `À appliquer à la main pour ${ability.sourceName} : « ${effects.unknown.join(" ")} »`);
    if (lateSurveilPending(g.cards[card.instanceId])) return;
  }
  if (g.cards[card.instanceId]) moveCardTo(g, card.instanceId, "graveyard", "top");
}

/** « You may choose new targets for the copy » : le contrôleur garde ou change les cibles de la copie. */
function chooseCopyTargets(g: GameState, actor: PlayerState, card: CardInstance, targets: Target[]): void {
  if (card.zone !== "stack") throw new ActionError("Cette copie n'est plus sur la pile.");
  if (card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur de la copie choisit ses cibles.");
  const effects = spellEffectsOf(g, card);
  const specs = effects?.targets ?? [];
  if (targets.length !== (card.targets?.length ?? 0) || targets.length > specs.length) throw new ActionError("Nombre de cibles invalide.");
  targets.forEach((t, i) => {
    if (!isLegalTarget(g, specs[i]!, t, actor.id, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${specs[i]!.label}.`);
  });
  card.targets = targets.map((t) => ({ ...t }));
  delete card.newTargets;
  emitTargeted(g, card);
  log(g, actor.id, `${actor.name} vise ${targets.map((t) => targetName(g, t)).join(", ")} avec la copie de ${cardName(g, card)}.`);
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

function assignAbilityTargets(g: GameState, instance: CardInstance, specs: TargetSpec[], effects?: SpellEffects): boolean {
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

function targetName(g: GameState, t: Target): string {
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
}

/** La déclaration respecte-t-elle cette exigence ? */
function requirementObeyed(blockers: Record<CardInstanceId, CardInstanceId>, r: BlockRequirement): boolean {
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
  const combat = g.combat;
  if (!combat) return [];
  const out: BlockRequirement[] = [];
  const add = (r: BlockRequirement) => {
    if (!out.some((o) => o.blockerId === r.blockerId && o.attackerId === r.attackerId)) out.push(r);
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
  const menace = (a: CardInstance) => hasKeyword(g, a, "Menace");
  /** Affecte un bloqueur libre distinct à chaque emplacement (un attaquant à bloquer). */
  const assign = (slots: CardInstance[], used: CardInstance[] = []): CardInstance[] | null => {
    if (slots.length === 0) return [];
    const [first, ...rest] = slots;
    for (const c of free) {
      if (used.includes(c) || blockRestriction(g, c, first!)) continue;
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
    const needy = attackers.filter((a) => menace(a) && count(a) === 1);
    if (oneOnly && needy.length > 0) return;
    const bearerObeyed = requirements.filter((r) => r.blockerId).filter((r) => (r.attackerId ? choice[bearers.indexOf(r.blockerId!)]?.instanceId === r.attackerId : choice[bearers.indexOf(r.blockerId!)] !== null)).length;
    const mustBeBlocked = (a: CardInstance) => requirements.filter((r) => !r.blockerId && r.attackerId === a.instanceId).length;
    const covered = attackers.filter((a) => count(a) > 0).reduce((n, a) => n + mustBeBlocked(a), 0);
    // Les attaquants à bloquer qui n'ont encore aucun bloqueur : un bloqueur libre (deux avec la menace) les couvre.
    const optional = attackers.filter((a) => count(a) === 0 && mustBeBlocked(a) > 0);
    for (let mask = 0; mask < 1 << optional.length; mask++) {
      const chosen = optional.filter((_, k) => mask & (1 << k));
      const slots = [...needy, ...chosen.flatMap((a) => (menace(a) ? [a, a] : [a]))];
      if (oneOnly && picked.length + slots.length > 1) continue;
      const gain = chosen.reduce((n, a) => n + mustBeBlocked(a), 0);
      if (bearerObeyed + covered + gain <= best) continue;
      const who = assign(slots);
      if (!who) continue;
      best = bearerObeyed + covered + gain;
      bestBlocks = [...picked, ...who.map((c, k) => ({ cardId: c.instanceId, attackerId: slots[k]!.instanceId }))];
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

function dealDamage(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource): number {
  if (raw <= 0) return 0;
  const target = t.kind === "player" ? { player: t.id } : { card: g.cards[t.id] };
  const amount = modifyDamage(g, from, target, raw);
  if (amount <= 0) {
    log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return 0;
  }
  // Infection et flétrissure (120.3) valent aussi hors combat : marqueurs poison pour un joueur, marqueurs -1/-1 pour une créature.
  const dealer = from.sourceId ? g.cards[from.sourceId] : undefined;
  const onBattlefield = dealer?.zone === "battlefield" && !dealer.faceDown;
  const infect = onBattlefield && hasKeyword(g, dealer!, "Infect");
  const wither = infect || (onBattlefield && hasKeyword(g, dealer!, "Wither"));
  if (t.kind === "player") {
    if (infect) {
      const sharers = lifeSharers(g, t.id).filter((p) => !p.hasConceded);
      addPoison(g, sharers, amount);
      if (onBattlefield && sharers.length > 0 && isCreature(g, dealer!)) emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount });
      log(g, null, `${sourceName} inflige ${plural(amount, "marqueur poison", "marqueurs poison")} à ${names(sharers)}.`);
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
    emit(g, { type: "playerDamaged", playerId: t.id, amount });
    return amount;
  }
  const card = g.cards[t.id];
  if (!card || card.zone !== "battlefield") return 0;
  if (card.hasLoyalty) card.counters["loyauté"] = Math.max(0, (card.counters["loyauté"] ?? 0) - amount);
  if (card.hasDefense) card.counters["défense"] = Math.max(0, (card.counters["défense"] ?? 0) - amount);
  if (isCreature(g, card)) {
    if (wither) addCounters(g, card, "-1/-1", amount);
    else card.damage = (card.damage ?? 0) + amount;
    if (from.sourceId && !card.damagedBy?.includes(from.sourceId)) (card.damagedBy ??= []).push(from.sourceId);
  }
  emit(g, { type: "damaged", cardId: card.instanceId, amount });
  log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${cardName(g, card)}.`);
  return amount;
}

/** Les blessures d'une créature (fight, morsure) : contact mortel retenu sur la créature blessée ; renvoie le montant infligé. */
function creatureDamage(g: GameState, from: CardInstance, to: Target, power: number): number {
  const source: DamageSource = { controllerId: from.controllerId, spell: false, combat: false, colors: g.cardData[from.cardId]?.colors ?? [], sourceId: from.instanceId };
  const done = dealDamage(g, cardName(g, from), to, power, source);
  const victim = to.kind === "card" ? g.cards[to.id] : undefined;
  if (done > 0 && victim && hasKeyword(g, from, "Deathtouch")) victim.deathtouched = true;
  return done;
}

/** Lien de vie : le contrôleur de la source gagne autant de points de vie que de blessures infligées. */
function lifelinkGain(g: GameState, from: CardInstance, dealt: number): void {
  if (dealt > 0 && hasKeyword(g, from, "Lifelink")) changeLife(g, from.controllerId, dealt);
}

/** Donne des marqueurs poison à un joueur (et à son équipe quand les coéquipiers partagent le poison). */
function givePoison(g: GameState, playerId: PlayerId, count: number): void {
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
function replaceDestruction(g: GameState, card: CardInstance): boolean {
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
  if (card.regenerationShield) {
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
  if (effects.length === 0) return false;
  return !resolveReplacements({ destroyed: true }, effects, { score: (e) => (e.destroyed ? 1 : 0), chooser: { playerId: card.controllerId, what: `Destruction de ${cardName(g, card)}` } }).event.destroyed;
}

function changeLife(g: GameState, playerId: PlayerId, delta: number): number {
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
  // Bloodletter of Aclazotz : la perte est doublée (remplacement).
  if (delta < 0) delta *= lifeLossMultiplier(g, playerId);
  const sharers = lifeSharers(g, playerId);
  for (const p of sharers) p.life += delta;
  emit(g, delta > 0 ? { type: "lifeGain", playerId, amount: delta } : { type: "lifeLoss", playerId, amount: -delta });
  const verb = sharers.length > 1 ? (delta > 0 ? "gagnent" : "perdent") : delta > 0 ? "gagne" : "perd";
  log(g, null, `${names(sharers)} ${verb} ${Math.abs(delta)} PV (${sharers[0]!.life}).`);
  return delta;
}

function opponentsOf(g: GameState, playerId: PlayerId): PlayerState[] {
  return g.turnOrder
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded && p.id !== playerId && !areTeammates(g, p.id, playerId));
}

/** Jetons prédéfinis (Treasure, Food, Clue, Blood, Vibranium) créés sous le contrôle du joueur. */
function createNamedTokens(g: GameState, owner: PlayerState, name: string, n: number, tapped: boolean): void {
  if (n <= 0) return;
  const id = `token:${name}`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name,
    manaCost: "",
    manaValue: 0,
    typeLine: `Token Artifact — ${name}`,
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

/** Applique les effets reconnus d'un sort qui se résout. Les cibles devenues invalides sont ignorées. */
function applySpellEffects(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): void {
  const caster = g.players[source.controllerId]!;
  const x = source.xValue ?? 0;
  const ability = source.ability;
  const sourceName = ability?.sourceName ?? cardName(g, source);
  const eventAmount = ability?.eventAmount ?? 0;
  const eventPlayer = ability?.eventPlayerId ? g.players[ability.eventPlayerId] : undefined;
  // D'où viennent les blessures : un éphémère ou un rituel, ou un permanent (pour les effets qui les modifient).
  const damageFrom: DamageSource = {
    controllerId: caster.id,
    spell: !ability && /\b(Instant|Sorcery)\b/.test(currentTypeLine(g, source)),
    combat: false,
    colors: g.cardData[source.cardId]?.colors ?? [],
    // Le permanent qui inflige les blessures (capacité d'une créature : Keen Sense).
    sourceId: ability ? ability.sourceId : source.instanceId,
  };
  let dealt = 0;
  // Gix : les cartes exilées par l'effet précédent (« cards exiled this way »).
  let exiledThisWay: CardInstanceId[] = [];
  // Finale of Devastation : la carte trouvée vient du cimetière (pas de mélange « if you search your library this way »).
  let foundInGraveyard = false;
  const given = () =>
    Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.ownerId === caster.id && opponentsOf(g, caster.id).some((p) => p.id === c.controllerId)).length;
  let lost = 0;
  // Dévotion au noir : les {B} des coûts des permanents qu'on contrôle (hybrides compris).
  const devotionTo = (color: string) =>
    caster.zones.battlefield
      .map((id) => g.cards[id]!)
      .filter((c) => !c.faceDown)
      .reduce((n, c) => {
        const data = g.cardData[c.cardId];
        const cost = data?.faces?.[c.faceIndex]?.manaCost || data?.manaCost || "";
        return n + [...cost.matchAll(/\{([^}]+)\}/g)].filter((m) => m[1]!.toUpperCase().split("/").includes(color)).length;
      }, 0);
  const devotion = () => devotionTo("B");
  const amountOf = (a: Parameters<typeof resolveAmount>[0]) =>
    resolveAmount(a, x, eventAmount, {
      dealt,
      lost,
      hand: caster.zones.hand.length,
      given: a === "given" ? given() : 0,
      devotion: a === "devotion" || a === "-devotion" ? devotion() : 0,
      count: (filter, all) => (all ? allMatching(filter) : controlledMatching(filter)).length,
      quantity: (q) => {
        if ("counters" in q) return self?.counters[q.counters] ?? 0;
        if ("devotionToChosen" in q) return ability?.color && isManaType(ability.color) && ability.color !== "C" ? devotionTo(ability.color) : 0;
        if ("greatest" in q) return Math.max(0, ...allMatching(q.filter).filter((c) => isCreature(g, c)).map((c) => creatureStats(g, c)[q.greatest]));
        if ("sacrificed" in q) return Math.max(0, (ability?.sacrificedStats ?? source.sacrificedStats)?.[q.sacrificed] ?? 0);
        if ("commonType" in q) return greatestCommonTypeCount(g, caster.id);
        if ("opponentsFewerCreatures" in q) {
          const mine = caster.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length;
          return opponentsOf(g, caster.id).filter((p) => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length < mine).length;
        }
        if ("eventAmount" in q) return eventAmount;
        if ("drawnThisTurn" in q) return caster.drawsThisTurn?.turn === g.turn.number ? caster.drawsThisTurn.count : 0;
        if ("handOf" in q) return player(q.handOf)?.zones.hand.length ?? 0;
        if ("eventSpell" in q) {
          const record = ability?.eventCardId ? caster.castHistory?.spells.find((r) => r.cardId === ability.eventCardId) : undefined;
          return record ? (q.eventSpell === "colors" ? record.colors.length : record.manaValue) : 0;
        }
        if ("colorsAmong" in q) {
          const found = new Set<string>(colorsAmongPermanents(g, caster.id));
          const spells = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
          for (const r of spells) for (const c of r.colors) found.add(c);
          return found.size;
        }
        if ("graveyard" in q) {
          return caster.zones.graveyard.filter((id) => {
            const data = g.cardData[g.cards[id]!.cardId];
            const typeLine = data?.typeLine ?? "";
            const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
            return (q.graveyard.types.length === 0 || q.graveyard.types.some(has)) && !q.graveyard.notTypes.some(has);
          }).length;
        }
        if ("chosenTypeOf" in q) {
          const who = player(q.chosenTypeOf);
          const type = source.chosenType;
          if (!who || !type) return 0;
          return who.zones.battlefield.filter((id) => {
            const c = g.cards[id]!;
            const data = g.cardData[c.cardId];
            return isCreature(g, c) && typeLineHasCreatureType(currentTypeLine(g, c), data?.faces?.[c.faceIndex]?.oracleText ?? data?.oracleText ?? "", type);
          }).length;
        }
        if (q.of === "self") return self ? Math.max(0, creatureStats(g, self)[q.stat]) : 0;
        if (q.of === "event") {
          const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          return e && e.zone === "battlefield" && isCreature(g, e) ? Math.max(0, creatureStats(g, e)[q.stat]) : 0;
        }
        return Math.max(0, statsAtStart[q.of]?.[q.stat] ?? 0);
      },
    });
  // Force et endurance des cibles au début de la résolution (« Exile target creature. Its controller gains life equal to its power. »).
  const statsAtStart = targets.map((t, i) => {
    const c = legal[i] && t.kind === "card" ? g.cards[t.id] : undefined;
    return c && c.zone === "battlefield" && isCreature(g, c) ? creatureStats(g, c) : undefined;
  });
  const controlledMatching = (filter: PermanentFilter) => caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, { ...filter, controller: "you" }, caster.id));
  // Contrôleurs des cibles au début de la résolution (« its controller » après « destroy target creature »).
  const controllers = targets.map((t) => (t.kind === "card" ? g.cards[t.id]?.controllerId : undefined));
  const self = ability ? g.cards[ability.sourceId] : undefined;
  const whoOf = (who: Who): PlayerState[] => {
    if (who === "you") return [caster];
    if (who === "opponents") return opponentsOf(g, caster.id);
    if (who === "all") return g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
    if (who === "event") return eventPlayer && !eventPlayer.hasConceded ? [eventPlayer] : [];
    if ("controllerOf" in who) {
      const id = legal[who.controllerOf] ? controllers[who.controllerOf] : undefined;
      const p = id ? g.players[id] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    const p = player(who.target);
    return p ? [p] : [];
  };
  const card = (i: number) => (legal[i] && targets[i]?.kind === "card" ? g.cards[targets[i]!.id] : undefined);
  const player = (i: number) => (legal[i] && targets[i]?.kind === "player" ? g.players[targets[i]!.id] : undefined);
  const destroy = (c: CardInstance): boolean => {
    if (hasKeyword(g, c, "Indestructible")) {
      log(g, null, `${cardName(g, c)} est indestructible.`);
      return false;
    }
    if (replaceDestruction(g, c)) return false;
    const name = cardName(g, c);
    moveCardTo(g, c.instanceId, "graveyard", "top");
    log(g, null, `${name} est détruit(e).`);
    return true;
  };
  const allMatching = (filter: Parameters<typeof matchesPermanent>[2]) =>
    g.turnOrder
      .flatMap((id) => g.players[id]!.zones.battlefield)
      .map((id) => g.cards[id]!)
      .filter((c) => matchesPermanent(g, c, filter, caster.id));

  const created = new Set<CardInstanceId>();
  const makeTokens = (original: TokenSpec, owners: PlayerState[], n: number, tapped: boolean, combat: { attacking?: boolean; exileEndOfCombat?: boolean; hasteEOT?: boolean; sizeX?: number } = {}) => {
    // Divine Visitation : un seul propriétaire à la fois ; on traite les autres un par un.
    if (owners.length > 1) {
      for (const o of owners) makeTokens(original, [o], n, tapped, combat);
      return;
    }
    let token = original;
    const replacement = owners[0] ? tokenReplacement(g, owners[0].id) : undefined;
    if (replacement && n > 0) token = replacement;
    const sizeX = combat.sizeX ?? x;
    const power = token.power === "X" ? String(sizeX) : token.power;
    const toughness = token.toughness === "X" ? String(sizeX) : token.toughness;
    const kind = token.subtypes.join(" ") || "Créature";
    const name = token.name ?? kind;
    const id = `token:${power}/${toughness}:${token.colors.join("")}:${name}:${token.keywords.join(",")}${token.abilities ? `:${token.abilities.join("|")}` : ""}:${token.artifact ? "a" : ""}${token.legendary ? ":l" : ""}`;
    g.cardData[id] ??= {
      id,
      oracleId: id,
      name,
      manaCost: "",
      manaValue: 0,
      typeLine: `${token.legendary ? "Legendary " : ""}Token ${token.artifact ? "Artifact " : ""}Creature — ${kind}`,
      oracleText: [token.keywords.join(", "), ...(token.abilities ?? [])].filter(Boolean).join("\n"),
      colors: token.colors,
      colorIdentity: token.colors,
      keywords: token.keywords,
      power,
      toughness,
      commanderLegality: "legal",
      set: "tok",
      collectorNumber: "0",
    };
    for (const owner of owners) {
      for (let i = 0; i < n; i++) {
        const instance = newInstance(g, id, owner.id, "battlefield");
        instance.isToken = true;
        if (token.linkExile && ability) instance.exileLink = ability.sourceId;
        instance.tapped = tapped;
        instance.summoningSick = true;
        owner.zones.battlefield.push(instance.instanceId);
        // « Enters tapped and attacking » : attaque sans avoir été déclaré attaquant (pas de déclencheur « attacks »).
        const defender = combat.attacking ? attackDefender(g, self?.instanceId, owner.id) : undefined;
        if (defender && g.combat) g.combat.attackers[instance.instanceId] = defender;
        if (combat.exileEndOfCombat && g.combat) (g.endOfCombatExile ??= []).push(instance.instanceId);
        if (combat.hasteEOT) grantKeywords(g, instance, ["haste"]);
        created.add(instance.instanceId);
        emitEnters(g, instance);
      }
      if (n > 0) log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${name} ${power}/${toughness}${combat.attacking && g.combat ? ", engagé(s) et attaquant(s)" : ""}.`);
    }
  };
  // Ephemerate : « Exile target creature you control, then return it… » (la carte exilée par ce sort).
  let lastExiled: { id: CardInstanceId; zone: Zone } | undefined;
  // Fractured Identity : ses valeurs copiables et son contrôleur juste avant l'exil (dernières informations connues, 608.2h).
  let lastExiledInfo: { values: { dataId: string; faceIndex: number }; controllerId: PlayerId; name: string } | undefined;
  let exiledWithSource = false;
  for (const effect of effects) {
    if (effect.ifXAtLeast !== undefined && x < effect.ifXAtLeast) continue;
    if (effect.ifTargetIs) {
      const back = card(effect.ifTargetIs.target);
      if (!back || !hasCreatureType(g, back, effect.ifTargetIs.subtype)) continue;
    }
    if (effect.ifControls && controlledMatching(effect.ifControls.filter).length < effect.ifControls.atLeast) continue;
    if (effect.ifGraveyard) {
      const need = effect.ifGraveyard;
      const n = caster.zones.graveyard.filter((id) => need.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))).length;
      if (n < need.atLeast) continue;
    }
    if (effect.ifSelfNoCounters && (self?.counters[effect.ifSelfNoCounters] ?? 0) > 0) continue;
    // Addendum : le sort se résout dans l'étape où il a été lancé ; une phase principale de son lanceur.
    if (effect.ifOpponentCast) {
      const wanted = effect.ifOpponentCast.colors;
      const cast = opponentsOf(g, caster.id).some((o) => (o.castHistory?.turn === g.turn.number ? o.castHistory.spells : []).some((r) => r.colors.some((c) => wanted.includes(c))));
      if (!cast) continue;
    }
    if (effect.ifKicked && !source.kicked) continue;
    if (effect.ifMainPhase && !(isActivePlayer(g, caster.id) && (g.turn.step === "main1" || g.turn.step === "main2"))) continue;
    switch (effect.type) {
      case "draw":
        for (const p of whoOf(effect.who)) drawCards(g, p, amountOf(effect.count));
        break;
      case "destroy": {
        const c = card(effect.target);
        if (c) destroy(c);
        break;
      }
      case "destroyAll": {
        let destroyed = 0;
        for (const c of allMatching(effect.filter)) if (!(effect.exceptCreated && created.has(c.instanceId)) && destroy(c)) destroyed++;
        if (effect.countersOnSelf && self?.zone === "battlefield" && destroyed > 0 && addCounters(g, self, "+1/+1", destroyed) > 0) {
          log(g, null, `${cardName(g, self)} reçoit ${plural(destroyed, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        }
        break;
      }
      case "livingDeath": {
        const players = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
        const exiled = new Map<PlayerId, CardInstanceId[]>();
        for (const p of players) {
          const ids = p.zones.graveyard.filter((id) => /\bCreature\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
          exiled.set(p.id, ids.map((id) => moveCardTo(g, id, "exile", "top").instanceId));
        }
        for (const p of players) for (const id of [...p.zones.battlefield]) if (isCreature(g, g.cards[id]!)) sacrificePermanent(g, g.cards[id]!);
        for (const p of players) for (const id of exiled.get(p.id) ?? []) if (g.cards[id]?.zone === "exile") moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
        log(g, null, "Living Death : les créatures des cimetières remplacent celles du champ de bataille.");
        break;
      }
      case "graveyardToBottom":
        for (const p of whoOf(effect.who)) {
          const ids = [...p.zones.graveyard];
          g.rngState = shuffleInPlace(ids, g.rngState);
          for (const id of ids) moveCardTo(g, id, "library", "bottom");
          log(g, null, `${p.name} met ${plural(ids.length, "carte")} de son cimetière au-dessous de sa bibliothèque.`);
        }
        break;
      case "revealLandRestGraveyard": {
        const top = caster.zones.library.slice(0, effect.count);
        for (const id of top) addRevealed(g.cards[id]!, g.turnOrder);
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        for (const id of top) {
          const c = g.cards[id];
          if (!c || c.zone !== "library") continue;
          if (chosen.includes(id)) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
          else moveCardTo(g, id, "graveyard", "top");
        }
        log(g, null, `${caster.name} révèle ${plural(top.length, "carte")}, met ${chosen.length > 0 ? "un terrain sur le champ de bataille" : "aucun terrain en jeu"} et le reste au cimetière.`);
        break;
      }
      case "randomSacrificeLoop": {
        const victim = player(effect.player);
        if (!victim) break;
        for (let i = 0; i < 1000 && victim.zones.battlefield.length > 0; i++) {
          const r = nextRandom(g.rngState);
          g.rngState = r.state;
          const c = g.cards[victim.zones.battlefield[Math.floor(r.value * victim.zones.battlefield.length)]!]!;
          const land = /\bLand\b/.test(currentTypeLine(g, c));
          const name = cardName(g, c);
          sacrificePermanent(g, c);
          log(g, null, `${victim.name} sacrifie ${name} (au hasard).`);
          if (land) break;
        }
        break;
      }
      case "exileEventCard": {
        const id = ability?.eventCardId;
        const c = id ? g.cards[id] : undefined;
        if (c && c.zone === (ability?.eventZone ?? "graveyard")) {
          moveCardTo(g, c.instanceId, "exile", "top");
          if (ability) c.exiledWith = ability.sourceId;
          log(g, null, `${cardName(g, c)} est exilé(e).`);
        }
        break;
      }
      case "destroyEvent": {
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (c && effect.ifAttacked && c.attackedTurn !== g.turn.number) {
          if (c.zone === "battlefield") log(g, null, `${cardName(g, c)} n'a pas attaqué ce tour : elle n'est pas détruite.`);
          break;
        }
        if (c && c.zone === "battlefield") destroy(c);
        break;
      }
      case "sacrificeEvent": {
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        // On ne sacrifie que ce que l'on contrôle (701.21a).
        if (!c || c.zone !== "battlefield" || c.controllerId !== caster.id) break;
        const name = cardName(g, c);
        sacrificePermanent(g, c);
        log(g, null, `${caster.name} sacrifie ${name} (${sourceName}).`);
        break;
      }
      case "delayedDestroyTarget": {
        // Berserk : capacité retardée au début de la prochaine étape de fin (celle de ce tour, sauf si on y est déjà).
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        const playerId = g.turn.step === "end" || g.turn.step === "cleanup" ? (g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId) : g.turn.activePlayerId;
        (g.delayedTriggers ??= []).push({
          text: `At the beginning of the end step, destroy that creature${effect.ifAttacked ? " if it attacked this turn" : ""}.`,
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: c.instanceId,
          step: "end",
          playerId,
        });
        log(g, null, `${cardName(g, c)} sera détruite au début de la prochaine étape de fin${effect.ifAttacked ? " si elle a attaqué ce tour" : ""} (${sourceName}).`);
        break;
      }
      case "castExiledWith": {
        const src = ability?.sourceId;
        const granted: string[] = [];
        for (const c of Object.values(g.cards)) {
          if (c.zone !== "exile" || !src || c.exiledWith !== src) continue;
          const line = g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "";
          if (!typeLineMatches(line, effect.types)) continue;
          c.castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id };
          granted.push(cardName(g, c));
        }
        log(g, null, `${caster.name} peut lancer ce tour ${granted.length > 0 ? granted.join(", ") : "aucune carte"} depuis l'exil (${sourceName}).`);
        break;
      }
      case "shuffleEventCard": {
        const id = ability?.eventCardId;
        const c = id ? g.cards[id] : undefined;
        if (!c || c.zone !== (ability?.eventZone ?? "graveyard")) break;
        const owner = g.players[c.ownerId]!;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "library", "top");
        shuffleLibrary(g, owner);
        log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
        break;
      }
      case "sacrificeReturn": {
        const chosen = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
        if (!chosen || chosen.zone !== "battlefield" || chosen.controllerId !== caster.id) break;
        const name = cardName(g, chosen);
        const { cardId, ownerId, isToken } = chosen;
        sacrificePermanent(g, chosen);
        log(g, null, `${caster.name} sacrifie ${name}.`);
        const back = !isToken && g.cards[chosen.instanceId]?.zone === "graveyard" ? moveCardTo(g, chosen.instanceId, "battlefield", "top", { controllerId: ownerId }) : undefined;
        if (back && back.cardId === cardId) {
          addCounters(g, back, "+1/+1", effect.counters);
          log(g, null, `${name} revient avec ${plural(effect.counters, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        }
        if (effect.monarch && (back || isToken)) setMonarch(g, caster.id);
        break;
      }
      case "discardChoose": {
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
        for (const id of chosen) discardCard(g, id);
        if (chosen.length > 0) log(g, null, `${caster.name} défausse ${plural(chosen.length, "carte")}.`);
        if (effect.thenDraw && chosen.length > 0) drawCards(g, caster, effect.thenDraw);
        break;
      }
      case "handToTop": {
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
        // Le premier choisi finit sur le dessus.
        for (const id of [...chosen].reverse()) moveCardTo(g, id, "library", "top");
        log(g, null, `${caster.name} met ${plural(chosen.length, "carte")} de sa main sur le dessus de sa bibliothèque.`);
        break;
      }
      case "chooseDrawn":
        break;
      case "payLifeOrTop": {
        const index = effects.indexOf(effect);
        const chosen = (source.choices?.[index - 1] ?? []).filter((id) => g.cards[id]?.zone === "hand");
        const kept = (source.choices?.[index] ?? []).filter((id) => chosen.includes(id));
        if (kept.length > 0) {
          payLife(g, caster, effect.life * kept.length);
          log(g, null, `${caster.name} paie ${effect.life * kept.length} points de vie pour garder ${plural(kept.length, "carte")}.`);
        }
        const back = chosen.filter((id) => !kept.includes(id));
        // La première choisie finit sur le dessus.
        for (const id of [...back].reverse()) moveCardTo(g, id, "library", "top");
        if (back.length > 0) log(g, null, `${caster.name} remet ${plural(back.length, "carte")} sur le dessus de sa bibliothèque.`);
        break;
      }
      case "searchSharingType": {
        const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
        const c = id ? g.cards[id] : undefined;
        if (c && c.zone === "library") {
          const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
          log(g, null, `${caster.name} cherche ${cardName(g, entered)} et le met sur le champ de bataille.`);
        } else log(g, null, `${caster.name} ne trouve aucune créature.`);
        shuffleLibrary(g, caster);
        break;
      }
      case "sacrificeOneReveal": {
        const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
        const victim = id ? g.cards[id] : undefined;
        if (!victim || victim.zone !== "battlefield" || victim.controllerId !== caster.id) break;
        const vData = g.cardData[victim.cardId];
        const vFace = vData?.faces?.[victim.faceIndex] ?? vData;
        const victimName = cardName(g, victim);
        sacrificePermanent(g, victim);
        log(g, null, `${caster.name} sacrifie ${victimName}.`);
        const revealed: CardInstanceId[] = [];
        let hit: CardInstanceId | undefined;
        for (const libId of [...caster.zones.library]) {
          revealed.push(libId);
          addRevealed(g.cards[libId]!, g.turnOrder);
          const d = g.cardData[g.cards[libId]!.cardId];
          const f = d?.faces?.[0] ?? d;
          if (f && vFace && /\bCreature\b/.test(f.typeLine) && sharesCreatureType({ typeLine: f.typeLine, oracleText: f.oracleText ?? "" }, { typeLine: vFace.typeLine, oracleText: vFace.oracleText ?? "" })) {
            hit = libId;
            break;
          }
        }
        if (hit) {
          const entered = moveCardTo(g, hit, "battlefield", "top", { controllerId: caster.id });
          log(g, null, `${caster.name} révèle ${plural(revealed.length, "carte")} et met ${cardName(g, entered)} sur le champ de bataille.`);
        } else log(g, null, `${caster.name} révèle toute sa bibliothèque sans trouver de créature du même type.`);
        const rest = revealed.filter((x) => x !== hit && g.cards[x]?.zone === "library");
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const x of rest) moveCardTo(g, x, "library", "bottom");
        break;
      }
      case "revealUntil": {
        const revealed: CardInstanceId[] = [];
        let hit: CardInstanceId | undefined;
        for (const libId of [...caster.zones.library]) {
          revealed.push(libId);
          addRevealed(g.cards[libId]!, g.turnOrder);
          const d = g.cardData[g.cards[libId]!.cardId];
          const f = d?.faces?.[0] ?? d;
          const has = f ? effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(f.typeLine)) : false;
          if (effect.not ? !has : has) {
            hit = libId;
            break;
          }
        }
        const kind = effect.types[0]!;
        if (hit) {
          const taken = moveCardTo(g, hit, effect.to, "top", { controllerId: caster.id });
          log(g, null, `${caster.name} révèle ${plural(revealed.length, "carte")} jusqu'à ${effect.not ? `une carte non-${kind}` : `une carte de type ${kind}`} : ${cardName(g, taken)} ${effect.to === "hand" ? "va dans sa main" : "arrive sur le champ de bataille"}.`);
        } else log(g, null, `${caster.name} révèle toute sa bibliothèque sans trouver de carte voulue.`);
        const rest = revealed.filter((x) => x !== hit && g.cards[x]?.zone === "library");
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const x of rest) moveCardTo(g, x, "library", "bottom");
        break;
      }
      case "returnCards": {
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && g.cards[id]!.ownerId === caster.id);
        const names: string[] = [];
        for (const id of chosen) {
          const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
          if (effect.bigX && (source.xValue ?? 0) >= 6) entered.animated = { power: 4, toughness: 4, forever: true };
          if (effect.sacrificeAtEnd) grantAbilityText(g, entered, "At the beginning of each end step, sacrifice this permanent.");
          names.push(cardName(g, entered));
        }
        log(g, null, names.length > 0 ? `${caster.name} remet ${names.join(", ")} de son cimetière sur le champ de bataille.` : `${caster.name} ne remet aucune créature sur le champ de bataille.`);
        break;
      }
      case "castFromHandFree": {
        const c = g.cards[(source.choices?.[effects.indexOf(effect)] ?? [])[0] ?? ""];
        if (!c || c.zone !== "hand" || c.ownerId !== caster.id) {
          log(g, null, `${caster.name} ne lance aucun sort de sa main (${sourceName}).`);
          break;
        }
        c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, reason: sourceName, caster: caster.id };
        g.pendingCast = { cardId: c.instanceId, playerId: caster.id, declined: "stay" };
        log(g, null, `${caster.name} peut lancer un sort de sa main sans payer son coût de mana (${sourceName}).`);
        break;
      }
      case "putFromHand": {
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        // Shadowfax : le défenseur est fixé avant que les créatures n'arrivent.
        const defender = effect.attacking ? attackDefender(g, self?.instanceId, caster.id) : undefined;
        for (const id of effect.any ? chosen : chosen.slice(0, 1)) {
          const c = g.cards[id];
          if (!c || c.zone !== "hand") continue;
          const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (effect.haste) grantKeywords(g, entered, ["haste"]);
          if (effect.sacrificeAtEnd) grantAbilityText(g, entered, "At the beginning of your end step, sacrifice this permanent.");
          if (effect.attacking) entered.tapped = true;
          if (defender && g.combat && entered.zone === "battlefield") g.combat.attackers[entered.instanceId] = defender;
          const how = effect.haste ? " avec la célérité" : defender && g.combat ? `, engagé(e) et attaquant ${g.players[defender]!.name}` : effect.attacking ? ", engagé(e)" : "";
          log(g, null, `${caster.name} met ${cardName(g, entered)} sur le champ de bataille${how}.`);
        }
        break;
      }
      case "extraLand": {
        const prev = caster.extraLands?.turn === g.turn.number ? caster.extraLands.count : 0;
        caster.extraLands = { turn: g.turn.number, count: prev + effect.count };
        log(g, null, `${caster.name} peut jouer ${effect.count === 1 ? "un terrain supplémentaire" : `${effect.count} terrains supplémentaires`} ce tour-ci.`);
        break;
      }
      case "castFromGraveyardTurn": {
        const c = legal[effect.target] ? card(effect.target) : undefined;
        if (!c || c.zone !== "graveyard") break;
        c.castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, caster: caster.id };
        log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis son cimetière ce tour-ci.`);
        break;
      }
      case "playFromGraveyard": {
        const c = card(effect.target);
        if (!c || c.zone !== "graveyard") break;
        c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: "Horde of Notions" };
        log(g, null, `${caster.name} peut jouer ${cardName(g, c)} depuis son cimetière sans payer son coût ce tour-ci.`);
        break;
      }
      case "castFromGraveyardAlone": {
        const c = card(effect.target);
        if (!c || c.zone !== "graveyard") break;
        const cast = caster.spellsCast?.turn === g.turn.number ? caster.spellsCast.count : 0;
        if (cast > 0) {
          log(g, null, `${caster.name} a déjà lancé un sort ce tour : ${cardName(g, c)} reste au cimetière.`);
          break;
        }
        c.castPermission = { free: false, turn: g.turn.number, step: g.turn.step, reason: sourceName, alone: true };
        log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis son cimetière maintenant ; ce sera son seul sort du tour.`);
        break;
      }
      case "graveyardPlayable": {
        // Seules les cartes déjà au cimetière à la résolution sont concernées (règle 611.2c).
        const spec = { label: graveyardLabel(effect.filter), graveyard: effect.filter };
        const names: string[] = [];
        for (const id of caster.zones.graveyard) {
          const c = g.cards[id]!;
          if (!isLegalTarget(g, spec, { kind: "card", id }, caster.id)) continue;
          if (!effect.lands && /\bLand\b/.test(faceTypeLine(g, c, 0))) continue;
          c.castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, ...(effect.lands ? { lands: true } : {}) };
          names.push(cardName(g, c));
        }
        log(g, null, names.length > 0 ? `${caster.name} peut ${effect.lands ? "jouer" : "lancer"} ce tour-ci depuis son cimetière : ${names.join(", ")}.` : `${caster.name} n'a aucune carte concernée dans son cimetière.`);
        break;
      }
      case "exile":
      case "bounce": {
        const c = card(effect.target);
        if (!c) break;
        const name = cardName(g, c);
        if (effect.type === "exile" && c.zone === "battlefield") lastExiledInfo = { values: copiable(g, c), controllerId: c.controllerId, name };
        const moved = moveCardTo(g, c.instanceId, effect.type === "exile" ? "exile" : "hand", "top");
        if (effect.type === "exile") lastExiled = { id: moved.instanceId, zone: "exile" };
        if (effect.type === "exile" && effect.untilMonarch && !moved.isToken && moved.zone === "exile") {
          moved.exiledUntilMonarch = caster.id;
          log(g, null, `${name} reviendra quand un adversaire de ${caster.name} deviendra le monarque.`);
        }
        if (effect.type === "exile" && effect.withSource && ability && moved.zone === "exile") moved.exiledWith = ability.sourceId;
        if (effect.type === "exile" && effect.untilLeaves && moved.zone === "exile") {
          exiledWithSource = true;
          const holder = ability ? g.cards[ability.sourceId] : undefined;
          if (!moved.isToken && holder?.zone === "battlefield") {
            moved.exiledUntilLeaves = holder.instanceId;
            log(g, null, `${name} reviendra quand ${cardName(g, holder)} quittera le champ de bataille.`);
          }
        }
        if (effect.type === "exile" && effect.returnAtEnd && !moved.isToken) {
          (g.delayedReturns ??= []).push({ cardId: moved.instanceId, playerId: moved.ownerId });
          log(g, null, `${name} reviendra au début de la prochaine étape de fin de ${g.players[moved.ownerId]!.name}.`);
        }
        log(g, null, effect.type === "exile" ? `${name} est exilé(e).` : `${name} retourne dans la main de son propriétaire.`);
        break;
      }
      case "voyageStart": {
        const self = ability ? g.cards[ability.sourceId] : undefined;
        if (!self || self.zone !== "battlefield" || !ability?.accepted) break;
        const moved = moveCardTo(g, self.instanceId, "exile", "top");
        moved.voyage = 0;
        log(g, null, `${cardName(g, moved)} s'exile et part en voyage.`);
        break;
      }
      case "voyage": {
        const self = ability ? g.cards[ability.sourceId] : undefined;
        if (!self || self.zone !== "exile" || self.voyage === undefined) break;
        if (ability?.accepted) {
          self.voyage += 1;
          log(g, null, `${cardName(g, self)} reçoit un marqueur voyage (${self.voyage}).`);
          break;
        }
        const x = self.voyage;
        delete self.voyage;
        const back = moveCardTo(g, self.instanceId, "battlefield", "top", { controllerId: self.ownerId });
        addCounters(g, back, "+1/+1", x);
        log(g, null, `${cardName(g, back)} revient du voyage avec ${plural(x, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        drawCards(g, g.players[back.controllerId]!, x);
        break;
      }
      case "emblem": {
        const dataId = `emblem-${sourceName}-${effect.text.length}`;
        g.cardData[dataId] ??= {
          id: dataId,
          oracleId: dataId,
          name: `Emblème de ${sourceName}`,
          manaCost: "",
          manaValue: 0,
          typeLine: "Emblem",
          oracleText: effect.text,
          colors: [],
          colorIdentity: [],
          keywords: [],
          commanderLegality: "legal",
          set: "emb",
          collectorNumber: "0",
        };
        const emblem = newInstance(g, dataId, caster.id, "command");
        caster.zones.command.push(emblem.instanceId);
        emblem.revealedTo = [...g.turnOrder];
        log(g, null, `${caster.name} obtient un emblème : « ${effect.text} »`);
        break;
      }
      case "manifest": {
        for (const p of whoOf(effect.who)) {
          const top = p.zones.library[0];
          if (!top) continue;
          const moved = moveCardTo(g, top, "battlefield", "top", { controllerId: p.id, faceDown: true });
          moved.revealedTo = [p.id];
          log(g, null, `${p.name} manifeste la carte du dessus de sa bibliothèque (créature 2/2 face cachée).`);
        }
        break;
      }
      case "returnLinkedExile": {
        // Mechtitan : les cartes exilées avec la Véhicule (hors elle-même) reviennent engagées sous le contrôle de leur propriétaire.
        const link = ability?.exileLink ?? self?.exileLink;
        if (!link) break;
        for (const other of Object.values(g.cards)) {
          if (other.zone !== "exile" || other.exiledWith !== link || other.instanceId === link) continue;
          const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
          back.tapped = true;
          log(g, null, `${cardName(g, back)} revient sur le champ de bataille engagé(e), sous le contrôle de son propriétaire.`);
        }
        break;
      }
      case "returnExiledWith": {
        // Mysterious Limousine : les autres cartes exilées par la source reviennent si une créature vient d'être exilée.
        if (!exiledWithSource || !ability) break;
        const newest = lastExiled?.id;
        for (const other of Object.values(g.cards)) {
          if (other.zone !== "exile" || other.exiledUntilLeaves !== ability.sourceId || other.instanceId === newest) continue;
          const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
          log(g, null, `${cardName(g, back)} revient sur le champ de bataille sous le contrôle de son propriétaire.`);
        }
        break;
      }
      case "bounceAll":
        for (const c of allMatching(effect.filter)) {
          const name = cardName(g, c);
          moveCardTo(g, c.instanceId, "hand", "top");
          log(g, null, `${name} retourne dans la main de son propriétaire.`);
        }
        break;
      case "exileAll":
        for (const c of allMatching(effect.filter)) {
          const name = cardName(g, c);
          moveCardTo(g, c.instanceId, "exile", "top");
          log(g, null, `${name} est exilé(e).`);
        }
        break;
      case "phaseOut": {
        if (effect.fromIndex) {
          const list = targets.flatMap((tgt, i) => (i >= effect.target && legal[i] && tgt.kind === "card" && g.cards[tgt.id]?.zone === "battlefield" ? [g.cards[tgt.id]!] : []));
          if (list.length > 0) phaseOut(g, list);
          break;
        }
        const c = card(effect.target);
        if (c?.zone === "battlefield") phaseOut(g, [c]);
        break;
      }
      case "phaseOutAll":
        phaseOut(g, allMatching(effect.filter));
        break;
      case "playerUntilNextTurn": {
        const shield = (caster.untilNextTurn ??= {});
        if (effect.lifeCantChange) shield.lifeCantChange = true;
        if (effect.protection) shield.protection = true;
        if (effect.protectionFromOpponents) shield.protectionFromOpponents = true;
        const parts = [
          effect.lifeCantChange ? "ses points de vie ne peuvent pas changer" : "",
          effect.protection ? "il a la protection contre tout" : "",
          effect.protectionFromOpponents ? "il a la protection contre chaque adversaire" : "",
        ].filter(Boolean);
        log(g, null, `Jusqu'au prochain tour de ${caster.name}, ${parts.join(" et ")}.`);
        break;
      }
      case "damage":
        if (effect.target === "event") {
          if (eventPlayer && !eventPlayer.hasConceded) dealt += dealDamage(g, sourceName, { kind: "player", id: eventPlayer.id }, amountOf(effect.amount), damageFrom);
        } else if (effect.target === "you") {
          dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, amountOf(effect.amount), damageFrom);
        } else if (effect.target === "eventCard") {
          // Storm : la créature de l'événement, si elle est toujours là.
          const victim = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          if (victim?.zone === "battlefield") dealt += dealDamage(g, sourceName, { kind: "card", id: victim.instanceId }, amountOf(effect.amount), damageFrom);
        } else if (legal[effect.target]) dealt += dealDamage(g, sourceName, targets[effect.target]!, amountOf(effect.amount), damageFrom);
        break;
      case "damageEach": {
        const n = amountOf(effect.amount);
        if (effect.who === "creatures" || effect.who === "yourOtherCreatures") {
          const others = effect.who === "yourOtherCreatures";
          for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
            if (others && (c.controllerId !== caster.id || c.instanceId === ability?.sourceId)) continue;
            dealt += dealDamage(g, sourceName, { kind: "card", id: c.instanceId }, n, damageFrom);
          }
        } else {
          const players = effect.who === "otherOpponents" ? opponentsOf(g, caster.id).filter((p) => p.id !== ability?.eventPlayerId) : effect.who === "opponents" ? opponentsOf(g, caster.id) : g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
          for (const p of players) dealt += dealDamage(g, sourceName, { kind: "player", id: p.id }, n, damageFrom);
        }
        break;
      }
      case "life": {
        // « the life they lost this turn » : relevé pour chacun avant d'appliquer les pertes.
        const amounts = whoOf(effect.who).map((p) => ({
          p,
          n: effect.amount === "-lostThisTurn" ? -(p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0) : amountOf(effect.amount),
        }));
        for (const { p, n } of amounts) {
          // « that much » / « the life lost this way » : la perte réelle (doublée par Bloodletter, nulle si les PV sont bloqués).
          const applied = changeLife(g, p.id, n);
          if (applied < 0) lost += -applied;
        }
        break;
      }
      case "spellsUncounterable":
        caster.uncounterableTurn = g.turn.number;
        log(g, null, `Les sorts de ${caster.name} ne peuvent pas être contrés ce tour-ci.`);
        break;
      case "hexproofFromColors": {
        const names: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
        const en: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
        caster.hexproofFrom = { turn: g.turn.number, colors: [...new Set([...(caster.hexproofFrom?.turn === g.turn.number ? caster.hexproofFrom.colors : []), ...effect.colors])] };
        // 611.2c : seulement les permanents qu'il contrôle maintenant.
        for (const id of caster.zones.battlefield) grantKeywords(g, g.cards[id]!, effect.colors.map((c) => `hexproof from ${en[c]}`));
        log(g, null, `${caster.name} et ses permanents ont la défense talismanique contre ${effect.colors.map((c) => names[c]).join(" et ")} jusqu'à la fin du tour.`);
        break;
      }
      case "shuffleHandGraveyard": {
        // Immortus : chaque joueur met sa main et son cimetière dans sa bibliothèque, puis la mélange.
        for (const p of whoOf(effect.who)) {
          const ids = [...p.zones.hand, ...p.zones.graveyard];
          for (const id of ids) moveCardTo(g, id, "library", "top");
          shuffleLibrary(g, p);
          log(g, null, `${p.name} mélange sa main et son cimetière (${plural(ids.length, "carte")}) dans sa bibliothèque.`);
        }
        break;
      }
      case "wheelHand": {
        for (const p of whoOf(effect.who)) {
          const n = p.zones.hand.length;
          for (const id of [...p.zones.hand]) moveCardTo(g, id, "library", "bottom");
          log(g, null, `${p.name} met ${plural(n, "carte")} de sa main au-dessous de sa bibliothèque.`);
          drawCards(g, p, n);
        }
        break;
      }
      case "scry":
        // En premier effet : déjà fait avant la résolution (voir startScry).
        // Surveillance en dernier (Price of Fame), ou mode choisi après un autre : la résolution s'arrête à la fin en attendant le choix du joueur.
        if (effect.surveil && !source.scry) startLateSurveil(g, source, caster, effect.count);
        break;
      case "returnEventCard": {
        const id = ability?.eventCardId ?? lastExiled?.id;
        const back = id ? g.cards[id] : undefined;
        // La carte doit être restée là où l'événement l'a mise (sinon c'est un nouvel objet, règle 400.7).
        if (!back || back.zone !== (ability?.eventCardId ? ability.eventZone : lastExiled?.zone) || back.ability) break;
        const controllerId = effect.owner ? back.ownerId : caster.id;
        const returned = moveCardTo(g, back.instanceId, "battlefield", "top", { controllerId, tapped: effect.tapped });
        log(g, null, `${cardName(g, back)} revient sur le champ de bataille${effect.tapped ? " engagé(e)" : ""} sous le contrôle de ${g.players[controllerId]!.name}.`);
        // Résurrection, persistance : elle revient avec un marqueur (posé à l'arrivée, avant toute action d'état).
        if (effect.counters && returned.zone === "battlefield") {
          const n = addCounters(g, returned, effect.counters.kind, effect.counters.count);
          if (n > 0) log(g, null, `${cardName(g, returned)} reçoit ${plural(n, `marqueur ${effect.counters.kind}`, `marqueurs ${effect.counters.kind}`)}.`);
        }
        break;
      }
      case "search": {
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        const finder = effect.who ? (whoOf(effect.who)[0] ?? caster) : caster;
        if (effect.to === "exile") exiledThisWay = [];
        for (const id of chosen) {
          const c = g.cards[id];
          if (!c || (c.zone !== "library" && !(effect.alsoGraveyard && c.zone === "graveyard" && c.ownerId === finder.id))) continue;
          if (c.zone === "graveyard") foundInGraveyard = true;
          const name = cardName(g, c);
          const owner = g.players[c.ownerId]!;
          if (source.searchedBy && c.ownerId === source.searchedBy && g.settings.enforceRules) {
            // Opposition Agent : le joueur contrôlé exile chaque carte qu'il trouve ; son contrôleur peut la jouer (mana de toute couleur).
            const boss = searchHijacker(g, source.searchedBy) ?? caster.id;
            const exiled = moveCardTo(g, id, "exile", "top");
            addRevealed(exiled, g.turnOrder);
            exiled.castPermission = { free: false, turn: g.turn.number, lasting: true, ignoreTiming: false, lands: true, anyColor: true, caster: boss, reason: "Opposition Agent" };
            log(g, null, `${g.players[boss]!.name} contrôle ${g.players[source.searchedBy]!.name} pendant sa recherche : ${name} est exilée, ${g.players[boss]!.name} peut la jouer en dépensant du mana comme s'il était de n'importe quelle couleur.`);
            continue;
          }
          if (effect.to === "libraryTop") {
            // Vampiric Tutor : on mélange la bibliothèque, puis la carte trouvée est mise dessus (701.19 : mélanger, puis la mettre sur le dessus).
            const rest = owner.zones.library.filter((x) => x !== id);
            g.rngState = shuffleInPlace(rest, g.rngState);
            owner.zones.library = [id, ...rest];
            log(g, null, `${owner.name} prend une carte dans sa bibliothèque, la mélange et met la carte trouvée sur le dessus.`);
            continue;
          }
          if (effect.to === "graveyard") moveCardTo(g, id, "graveyard", "top");
          else if (effect.to === "exile") {
            // Face cachée : seul le lanceur voit la carte.
            const exiled = moveCardTo(g, id, "exile", "top");
            exiled.revealedTo = [caster.id];
            exiledThisWay.push(id);
            exiled.exiledWith = ability?.sourceId ?? source.instanceId;
          } else if (effect.to === "hand" || (effect.split && id !== chosen[0])) moveCardTo(g, id, "hand", "top");
          else {
            const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: owner.id, tapped: effect.tapped ?? false });
            // Fabled Passage : quatre terrains ou plus après l'arrivée → la terre est dégagée.
            if (effect.untapIfLands !== undefined && entered.tapped) {
              const lands = Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.controllerId === owner.id && /\bLand\b/.test(faceTypeLine(g, x, x.faceIndex))).length;
              if (lands >= effect.untapIfLands) {
                untap(g, entered);
                log(g, null, `${owner.name} contrôle ${lands} terrains : ${name} est dégagée.`);
              }
            }
          }
          const taken = effect.to === "graveyard" ? "met une carte de sa bibliothèque au cimetière" : effect.to === "exile" ? `exile une carte de la bibliothèque de ${owner.name} face cachée` : effect.reveal || effect.to === "battlefield" ? `prend ${name}` : "prend une carte";
          log(g, null, `${effect.to === "exile" ? caster.name : owner.name} ${taken}${effect.to === "exile" || effect.to === "graveyard" ? "" : foundInGraveyard ? " dans son cimetière" : " dans sa bibliothèque"}.`);
        }
        if (chosen.length === 0) log(g, null, `${finder.name} ne prend aucune carte dans sa bibliothèque.`);
        break;
      }
      case "shuffle": {
        if (effect.ifLibrarySearched && foundInGraveyard) break;
        const who = effect.who ? (whoOf(effect.who)[0] ?? caster) : caster;
        shuffleLibrary(g, who);
        log(g, null, `${who.name} mélange sa bibliothèque.`);
        break;
      }
      case "revealHand":
        for (const p of whoOf(effect.who)) {
          for (const id of p.zones.hand) addRevealed(g.cards[id]!, g.turnOrder);
          log(g, null, `${p.name} révèle sa main : ${p.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
        }
        break;
      case "chooseDiscard": {
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        for (const id of chosen) {
          const c = g.cards[id];
          if (!c || c.zone !== "hand") continue;
          const name = cardName(g, c);
          discardCard(g, id);
          log(g, null, `${g.players[c.ownerId]!.name} défausse ${name}.`);
        }
        break;
      }
      case "siegeDefeated": {
        const siege = ability ? g.cards[ability.sourceId] : undefined;
        if (siege?.zone === "battlefield") {
          const name = cardName(g, siege);
          const hasBack = Boolean(g.cardData[siege.cardId]?.faces?.[1]);
          moveCardTo(g, siege.instanceId, "exile", "top");
          if (hasBack && g.cards[siege.instanceId]?.zone === "exile") {
            g.cards[siege.instanceId]!.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: `${name} vaincue`, caster: caster.id, castFace: 1 };
            log(g, null, `${name} est vaincue : exilée, ${caster.name} peut la lancer transformée sans payer son coût.`);
          } else {
            log(g, null, `${name} est vaincue : exilée.`);
          }
        }
        break;
      }
      case "sacrificeSelf": {
        const self2 = ability ? g.cards[ability.sourceId] : undefined;
        if (self2?.zone === "battlefield") {
          const name = cardName(g, self2);
          const victim = self2.controllerId;
          sacrificePermanent(g, self2);
          log(g, null, `${g.players[victim]?.name ?? caster.name} sacrifie ${name}.`);
          // Bronze Bombshell : « If the player does, ~ deals 7 damage to the player. »
          if (effect.thenDamage) dealt += dealDamage(g, name, { kind: "player", id: victim }, effect.thenDamage, damageFrom);
        }
        break;
      }
      case "discardHand":
        for (const p of whoOf(effect.who)) {
          const n = p.zones.hand.length;
          for (const id of [...p.zones.hand]) discardCard(g, id);
          if (n > 0) log(g, null, `${p.name} défausse sa main (${plural(n, "carte")}).`);
        }
        break;
      case "revealTopLoseLifeRepeat":
      case "lifeUnlessSacrificeOrDiscard":
        // Déjà joués pendant la résolution (voir startCardChoice).
        break;
      case "discardHandDraw": {
        // Tous défaussent d'abord, puis tous piochent autant de cartes moins `minus` (au moins zéro).
        const counts = whoOf(effect.who).map((p) => {
          const n = p.zones.hand.length;
          for (const id of [...p.zones.hand]) discardCard(g, id);
          if (n > 0) log(g, null, `${p.name} défausse sa main (${plural(n, "carte")}).`);
          return { p, n };
        });
        for (const { p, n } of counts) drawCards(g, p, Math.max(0, n - effect.minus));
        break;
      }
      case "coinFlipDamage": {
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        const won = r.value < 0.5;
        log(g, null, `${caster.name} lance une pièce pour ${sourceName} : ${won ? "gagné" : "perdu"}.`);
        if (!won) dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, effect.amount, damageFrom);
        break;
      }
      case "shuffleSelfAndGraveyard": {
        const self2 = ability ? g.cards[ability.sourceId] : undefined;
        const owner = self2 ? g.players[self2.ownerId]! : caster;
        if (self2 && (self2.zone === "battlefield" || self2.zone === "graveyard")) moveCardTo(g, self2.instanceId, "library", "top");
        for (const id of [...owner.zones.graveyard]) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, owner);
        log(g, null, `${owner.name} mélange son cimetière dans sa bibliothèque.`);
        break;
      }
      case "exileGraveyards":
        for (const id of g.turnOrder) {
          const p = g.players[id]!;
          for (const cid of [...p.zones.graveyard]) moveCardTo(g, cid, "exile", "top");
        }
        log(g, null, "Tous les cimetières sont exilés.");
        break;
      case "exileGraveyard":
        for (const p of whoOf(effect.who)) {
          const n = p.zones.graveyard.length;
          for (const cid of [...p.zones.graveyard]) moveCardTo(g, cid, "exile", "top");
          log(g, null, `Le cimetière de ${p.name} est exilé (${plural(n, "carte")}).`);
        }
        break;
      case "mill":
        for (const p of whoOf(effect.who)) {
          const n = effect.count === "theirHand" ? p.zones.hand.length : amountOf(effect.count);
          let milled = 0;
          for (let i = 0; i < n && p.zones.library.length > 0; i++) {
            moveCardTo(g, p.zones.library[0]!, "graveyard", "top");
            milled++;
          }
          log(g, null, `${p.name} meule ${plural(milled, "carte")}.`);
        }
        break;
      case "untapLands": {
        const lands = caster.zones.battlefield
          .map((id) => g.cards[id]!)
          .filter((c) => c.tapped && /\bLand\b/.test(currentTypeLine(g, c)))
          .slice(0, effect.count);
        for (const c of lands) untap(g, c);
        if (lands.length > 0) log(g, null, `${caster.name} dégage ${lands.map((c) => cardName(g, c)).join(", ")}.`);
        break;
      }
      case "fromGraveyard": {
        const c = card(effect.target);
        if (!c || c.zone !== "graveyard") break;
        const name = cardName(g, c);
        if (effect.to === "libraryTop") {
          moveCardTo(g, c.instanceId, "library", "top");
          log(g, null, `${name} est mise sur le dessus de la bibliothèque de ${g.players[c.ownerId]!.name}.`);
        } else if (effect.to === "libraryBottom") {
          moveCardTo(g, c.instanceId, "library", "bottom");
          log(g, null, `${name} est mise au-dessous de la bibliothèque de ${g.players[c.ownerId]!.name}.`);
        } else if (effect.to === "hand") {
          moveCardTo(g, c.instanceId, "hand", "top");
          log(g, null, `${name} retourne dans la main de ${g.players[c.ownerId]!.name}.`);
        } else {
          const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (effect.finality) setCounter(entered, FINALITY, (entered.counters[FINALITY] ?? 0) + 1);
          log(g, null, `${name} arrive sur le champ de bataille sous le contrôle de ${caster.name}${effect.finality ? " avec un marqueur de finalité" : ""}.`);
        }
        break;
      }
      case "namedToken": {
        const n = amountOf(effect.count);
        for (const owner of effect.who ? whoOf(effect.who) : [caster]) createNamedTokens(g, owner, effect.name, n, effect.tapped);
        break;
      }
      case "manaBonus":
        (g.manaBonuses ??= []).push({ turn: g.turn.number, subtype: effect.subtype, mana: effect.mana as ManaType });
        log(g, null, `Jusqu'à la fin du tour, chaque ${effect.subtype} engagé pour du mana donne {${effect.mana}} en plus.`);
        break;
      case "monarch": {
        const [p] = effect.who === "you" ? [caster] : whoOf(effect.who);
        if (p) setMonarch(g, p.id);
        break;
      }
      case "grantTrigger": {
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        grantAbilityText(g, c, effect.text);
        log(g, null, `${cardName(g, c)} gagne « ${effect.text} » jusqu'à la fin du tour.`);
        break;
      }
      case "grantTriggerSelf": {
        const c = ability ? g.cards[ability.sourceId] : undefined;
        if (!c || c.zone !== "battlefield") break;
        grantAbilityText(g, c, effect.text);
        log(g, null, `${cardName(g, c)} gagne « ${effect.text} » jusqu'à la fin du tour.`);
        break;
      }
      case "keepOnePerPlayer": {
        const types = effect.types ?? ["creature"];
        const index = effects.indexOf(effect);
        const kept = new Set(types.flatMap((_, ti) => source.choices?.[keepKey(index, ti)] ?? []));
        for (const p of g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded)) {
          const doomed = p.zones.battlefield
            .map((id) => g.cards[id]!)
            .filter((c) => (effect.allNonland ? !/\bLand\b/.test(currentTypeLine(g, c)) : isCreature(g, c)) && !kept.has(c.instanceId));
          for (const c of doomed) sacrificePermanent(g, c);
          if (doomed.length > 0) log(g, null, `${p.name} sacrifie ${doomed.map((c) => cardName(g, c)).join(", ")}.`);
        }
        break;
      }
      case "returnControlAll": {
        for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
          if (c.controllerId !== c.ownerId && !g.players[c.ownerId]?.hasConceded) giveControl(g, c, c.ownerId);
        }
        log(g, null, "Chaque joueur reprend le contrôle des créatures dont il est propriétaire.");
        break;
      }
      case "selfToLibraryBottom": {
        if (source.zone === "stack" && !source.ability) {
          const owner = g.players[source.ownerId]!;
          moveCardTo(g, source.instanceId, "library", "bottom");
          log(g, null, `${cardName(g, source)} va au fond de la bibliothèque de ${owner.name}.`);
        }
        break;
      }
      case "extraTurn": {
        const players = effect.who === "you" ? [caster] : whoOf(effect.who);
        for (const p of players) {
          if (p.hasConceded) continue;
          (g.extraTurns ??= []).push(p.id);
          log(g, null, `${p.name} prendra un tour supplémentaire après celui-ci.`);
        }
        break;
      }
      case "extraPhases": {
        const step = g.turn.step;
        const inMain = step === "main1" || step === "main2";
        const inCombat = COMBAT_STEPS.includes(step);
        const ok = effect.during === "main" ? inMain : effect.during === "combat" ? inCombat : inMain || inCombat || step === "untap" || step === "upkeep" || step === "draw";
        if (!ok) {
          log(g, null, "Les phases supplémentaires n'ont pas lieu : l'effet doit se résoudre pendant la phase indiquée.");
          break;
        }
        // Les phases créées plus tard ont lieu avant celles créées plus tôt (500.8).
        g.turn.extraPhases = [...effect.phases, ...(g.turn.extraPhases ?? [])];
        log(g, null, `Après cette phase : ${effect.phases.map((p) => (p === "combat" ? "une phase de combat supplémentaire" : "une phase principale supplémentaire")).join(", puis ")}.`);
        break;
      }
      case "extraUpkeep":
        g.turn.extraUpkeeps = (g.turn.extraUpkeeps ?? 0) + 1;
        log(g, null, `${g.players[g.turn.activePlayerId]!.name} aura une étape d'entretien supplémentaire.`);
        break;
      case "copyEventCard": {
        // Ashling : un jeton copie de l'Élémental sacrifié, avec la célérité, sacrifié à la fin du tour sauf paiement.
        // Cadric : une copie du permanent arrivé (ses données actuelles).
        const entered = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        const dataId = ability?.eventDataId ?? (entered && !entered.faceDown ? entered.cardId : undefined);
        if (!dataId || !g.cardData[dataId]) break;
        const faceIndex = ability?.eventFaceIndex ?? entered?.faceIndex ?? 0;
        const copyId = effect.except ? copyDataWith(g, dataId, faceIndex, effect.except) : dataId;
        const instance = newInstance(g, copyId, caster.id, "battlefield");
        instance.faceIndex = copyId === dataId ? faceIndex : 0;
        instance.isToken = true;
        instance.summoningSick = true;
        if (effect.haste || effect.except?.haste) grantKeywords(g, instance, ["haste"]);
        if (effect.endStepUnless) grantAbilityText(g, instance, `At the beginning of your end step, sacrifice this permanent unless you pay ${effect.endStepUnless}.`);
        if (effect.sacrificeAtEnd) grantAbilityText(g, instance, "At the beginning of each end step, sacrifice this permanent.");
        caster.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, instance)}.`);
        break;
      }
      case "copyEquipped": {
        const equipped = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
        if (!equipped || equipped.zone !== "battlefield" || equipped.faceDown) break;
        const data = effect.nonLegendary ? copyDataWith(g, equipped.cardId, equipped.faceIndex, { nonLegendary: true }) : equipped.cardId;
        const instance = newInstance(g, data, caster.id, "battlefield");
        instance.faceIndex = data === equipped.cardId ? equipped.faceIndex : 0;
        instance.isToken = true;
        instance.summoningSick = true;
        if (effect.haste) grantKeywords(g, instance, ["haste"]);
        caster.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, equipped)}.`);
        break;
      }
      case "copyTarget": {
        // Ashling's Command : un jeton copie d'un permanent ciblé.
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        const copyId = effect.except ? copyDataWith(g, c.cardId, c.faceIndex, effect.except) : c.cardId;
        const instance = newInstance(g, copyId, caster.id, "battlefield");
        instance.faceIndex = copyId === c.cardId ? c.faceIndex : 0;
        instance.isToken = true;
        instance.summoningSick = true;
        if (effect.except?.haste) grantKeywords(g, instance, ["haste"]);
        caster.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, c)}.`);
        break;
      }
      case "copySelf": {
        // Council of Reeds : copie de la source (valeurs copiables conservées même si elle a quitté le champ de bataille).
        const src = ability ? g.cards[ability.sourceId] : self;
        if (!src || src.faceDown) break;
        const copyId = effect.except ? copyDataWith(g, src.cardId, src.faceIndex, effect.except) : src.cardId;
        const instance = newInstance(g, copyId, caster.id, "battlefield");
        instance.faceIndex = copyId === src.cardId ? src.faceIndex : 0;
        instance.isToken = true;
        instance.summoningSick = true;
        if (effect.except?.haste) grantKeywords(g, instance, ["haste"]);
        caster.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, src)}.`);
        break;
      }
      case "copySpell": {
        // « When you cast this spell, copy it » : des copies du sort source, au-dessus de lui sur la pile (règle 707.10).
        // « When you cast this spell » : le sort source ; sinon (Cosmic Crucible, Galvanic Iteration) le sort de l'événement.
        const sourceCard = ability ? g.cards[ability.sourceId] : undefined;
        const spell = sourceCard?.zone === "stack" && !sourceCard.ability ? sourceCard : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!spell || spell.zone !== "stack" || spell.ability) break;
        // Cosmic Crucible : une seule copie par tour.
        if (effect.once && self) {
          if (self.copiedTurn === g.turn.number) break;
          self.copiedTurn = g.turn.number;
        }
        const n = effect.perCommanderCast ? Object.values(caster.commanderCasts).reduce((a, b) => a + b, 0) : 1;
        for (let i = 0; i < n; i++) copySpellOnStack(g, spell, caster.id, effect.newTargets);
        if (n > 0) log(g, null, `${caster.name} copie ${cardName(g, spell)}${n > 1 ? ` ${n} fois` : ""}.`);
        else log(g, null, `${cardName(g, spell)} n'est pas copié (commandant jamais lancé depuis la zone de commandement).`);
        break;
      }
      case "copyTriggered": {
        const original = legal[effect.target] ? card(effect.target) : undefined;
        if (!original || original.zone !== "stack" || !original.ability || original.ability.activated) break;
        for (let i = 0; i < effect.times; i++) {
          const copy = newInstance(g, original.cardId, caster.id, "stack");
          copy.faceIndex = original.faceIndex;
          copy.ownerId = caster.id;
          copy.isToken = true;
          copy.revealedTo = [...g.turnOrder];
          copy.ability = structuredClone(original.ability);
          copy.targets = original.targets ? original.targets.map((t) => ({ ...t })) : [];
          if (original.modes) copy.modes = structuredClone(original.modes);
          if (original.choices) copy.choices = structuredClone(original.choices);
          // « You may choose new targets for the copies » : le contrôleur les choisit (il peut reprendre les mêmes).
          if (effect.newTargets && (original.targets ?? []).length > 0) {
            copy.targets = [];
            copy.ability.needsTargets = true;
          }
          g.stack.push(copy.instanceId);
        }
        log(g, null, `${caster.name} copie la capacité de ${original.ability.sourceName} ${plural(effect.times, "fois", "fois")}.`);
        break;
      }
      case "delayedCopyCast": {
        (g.delayedTriggers ??= []).push({
          text: `Whenever you cast an instant or sorcery spell, copy that spell.${effect.newTargets ? " You may choose new targets for the copy." : ""}`,
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: ability?.sourceId ?? source.instanceId,
          step: "cast",
          playerId: caster.id,
          turn: g.turn.number,
          castTypes: effect.types,
        });
        log(g, null, `${caster.name} copiera le prochain sort ${effect.types.join(" ou ")} qu'il lance ce tour (${sourceName}).`);
        break;
      }
      case "damageCreaturesOf": {
        const t = targets[effect.target];
        if (!t || t.kind !== "player" || !legal[effect.target]) break;
        const n = amountOf(effect.amount);
        for (const id of [...g.players[t.id]!.zones.battlefield]) {
          const c = g.cards[id]!;
          if (isCreature(g, c)) dealt += dealDamage(g, sourceName, { kind: "card", id }, n, damageFrom);
        }
        break;
      }
      case "shieldCounter": {
        const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
        const c = id ? g.cards[id] : undefined;
        if (!c || c.zone !== "battlefield") break;
        c.counters.shield = (c.counters.shield ?? 0) + 1;
        log(g, null, `${cardName(g, c)} reçoit un marqueur bouclier.`);
        break;
      }
      case "exchangeWithEventSpell": {
        // 701.12b : l'échange n'a lieu que si les deux objets sont encore là, l'un à toi, l'autre à un autre joueur.
        const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!self || self.zone !== "battlefield" || self.controllerId !== caster.id) break;
        if (!spell || spell.zone !== "stack" || spell.ability || spell.controllerId === caster.id) break;
        const other = spell.controllerId;
        spell.controllerId = caster.id;
        log(g, null, `${caster.name} prend le contrôle de ${cardName(g, spell)} et donne ${cardName(g, self)} à ${g.players[other]!.name}.`);
        giveControl(g, self, other);
        if (effect.newTargets && (spell.targets?.length ?? 0) > 0) spell.newTargets = true;
        break;
      }
      case "copyExiledForOthers": {
        const info = lastExiledInfo;
        if (!info) break;
        // 101.4 : dans l'ordre du tour en partant du joueur actif ; chaque autre joueur crée sa copie.
        const active = g.turnOrder.indexOf(g.turn.activePlayerId);
        const order = [...g.turnOrder.slice(active), ...g.turnOrder.slice(0, active)];
        for (const pid of order) {
          const p = g.players[pid];
          if (!p || p.hasConceded || pid === info.controllerId) continue;
          const instance = newInstance(g, info.values.dataId, pid, "battlefield");
          instance.faceIndex = info.values.faceIndex;
          instance.isToken = true;
          instance.summoningSick = true;
          p.zones.battlefield.push(instance.instanceId);
          emitEnters(g, instance);
          log(g, null, `${p.name} crée un jeton copie de ${info.name}.`);
        }
        break;
      }
      case "copyToken": {
        const t = targets[effect.player];
        const self3 = ability ? g.cards[ability.sourceId] : undefined;
        if (!t || t.kind !== "player" || !self3) break;
        const owner = g.players[t.id]!;
        const values = copiable(g, self3);
        const instance = newInstance(g, values.dataId, owner.id, "battlefield");
        instance.faceIndex = values.faceIndex;
        instance.isToken = true;
        instance.summoningSick = true;
        owner.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${owner.name} crée un jeton copie de ${cardName(g, self3)}.`);
        break;
      }
      case "shuffleIntoLibrary": {
        const c = card(effect.target);
        if (!c) break;
        const owner = g.players[c.ownerId]!;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "library", "top");
        g.rngState = shuffleInPlace(owner.zones.library, g.rngState);
        log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
        if (!effect.revealPermanent) break;
        const topId = owner.zones.library[0];
        if (!topId) break;
        const top = g.cards[topId]!;
        addRevealed(top, g.turnOrder);
        const topName = cardName(g, top);
        const typeLine = g.cardData[top.cardId]?.faces?.[0]?.typeLine ?? g.cardData[top.cardId]?.typeLine ?? "";
        if (/\b(Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/.test(typeLine)) {
          moveCardTo(g, topId, "battlefield", "top", { controllerId: owner.id });
          log(g, null, `${owner.name} révèle ${topName} et le met sur le champ de bataille.`);
        } else {
          log(g, null, `${owner.name} révèle ${topName} (pas un permanent).`);
        }
        break;
      }
      case "approach": {
        const name = cardName(g, source);
        const castCount = (caster.castNames ?? []).filter((n) => n === name).length;
        if (source.castFromHand && castCount >= 2) {
          const losers = opponentsOf(g, caster.id);
          for (const p of losers) p.lostReason = `${caster.name} gagne avec ${name}`;
          log(g, null, `${caster.name} gagne la partie grâce à ${name} !`);
          leaveGame(g, losers);
          break;
        }
        if (source.zone === "stack") {
          const owner = g.players[source.ownerId]!;
          moveCardTo(g, source.instanceId, "library", Math.min(effect.position - 1, owner.zones.library.length));
          log(g, null, `${name} va en ${effect.position}e position de la bibliothèque de ${owner.name}.`);
        }
        changeLife(g, caster.id, effect.life);
        break;
      }
      case "drawIfNeither": {
        const a = card(effect.a);
        const b = card(effect.b);
        if (a?.controllerId === caster.id || b?.controllerId === caster.id) break;
        drawCards(g, caster, effect.count);
        break;
      }
      case "loseLifeManaValue": {
        const t = targets[effect.target];
        const target = t?.kind === "card" ? g.cards[t.id] : undefined;
        const mv = target ? (g.cardData[target.cardId]?.manaValue ?? 0) : 0;
        if (mv > 0) changeLife(g, caster.id, -mv);
        break;
      }
      case "halfLibraryHalfLife": {
        for (const p of whoOf(effect.who)) {
          drawCards(g, p, Math.ceil(p.zones.library.length / 2));
          const loss = Math.ceil(Math.max(0, p.life) / 2);
          if (loss > 0) changeLife(g, p.id, -loss);
        }
        break;
      }
      case "goad": {
        let power = 0;
        const seen = new Set<PlayerId>();
        for (const i of effect.targets) {
          const c = card(i);
          if (!c || c.zone !== "battlefield" || c.controllerId === caster.id || seen.has(c.controllerId)) continue;
          seen.add(c.controllerId);
          c.goadedBy = [...new Set([...(c.goadedBy ?? []), caster.id])];
          power += Math.max(0, creatureStats(g, c).power);
          log(g, null, `${cardName(g, c)} est provoqué(e) par ${caster.name}.`);
        }
        if (effect.countersFromPower && self?.zone === "battlefield" && power > 0 && addCounters(g, self, "+1/+1", power) > 0) {
          log(g, null, `${cardName(g, self)} reçoit ${plural(power, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        }
        break;
      }
      case "myriad": {
        const attacker = ability ? g.cards[ability.sourceId] : undefined;
        const defending = attacker ? g.combat?.attackers[attacker.instanceId] : undefined;
        if (!attacker || attacker.zone !== "battlefield" || !defending || !g.combat) break;
        for (const opponent of opponentsOf(g, caster.id)) {
          if (opponent.id === defending) continue;
          const token = newInstance(g, attacker.cardId, caster.id, "battlefield");
          token.faceIndex = attacker.faceIndex;
          token.isToken = true;
          token.tapped = true;
          caster.zones.battlefield.push(token.instanceId);
          g.combat.attackers[token.instanceId] = opponent.id;
          (g.endOfCombatExile ??= []).push(token.instanceId);
          emitEnters(g, token);
          log(g, null, `Myriade : un jeton copie de ${cardName(g, attacker)} attaque ${opponent.name}.`);
        }
        break;
      }
      case "encore": {
        const dataId = source.cardId;
        for (const opponent of opponentsOf(g, caster.id)) {
          const instance = newInstance(g, dataId, caster.id, "battlefield");
          instance.faceIndex = source.faceIndex;
          instance.isToken = true;
          instance.summoningSick = true;
          grantKeywords(g, instance, ["haste"]);
          grantAbilityText(g, instance, "At the beginning of your end step, sacrifice this permanent.");
          caster.zones.battlefield.push(instance.instanceId);
          emitEnters(g, instance);
          log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, instance)} qui doit attaquer ${opponent.name} ce tour-ci.`);
        }
        break;
      }
      case "cascade": {
        // Jodah : la valeur de mana du sort lancé (X compris), notée au lancement.
        const spellId = effect.ofEvent ? ability?.eventCardId : ability?.sourceId;
        const spell = spellId ? g.cards[spellId] : undefined;
        const record = effect.ofEvent ? caster.castHistory?.spells.find((r) => r.cardId === spellId) : undefined;
        const mv = record ? record.manaValue : spell ? (g.cardData[spell.cardId]?.manaValue ?? 0) : 0;
        const exiled: CardInstanceId[] = [];
        let hit: CardInstance | undefined;
        while (caster.zones.library.length > 0) {
          const c = moveCardTo(g, caster.zones.library[0]!, "exile", "top");
          const d = g.cardData[c.cardId];
          const typeLine = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
          if (d && !/\bLand\b/.test(typeLine) && (!effect.legendary || /\bLegendary\b/.test(typeLine)) && d.manaValue < mv) {
            hit = c;
            break;
          }
          exiled.push(c.instanceId);
        }
        g.rngState = shuffleInPlace(exiled, g.rngState);
        for (const id of exiled) moveCardTo(g, id, "library", "bottom");
        if (hit) {
          const reason = effect.ofEvent ? sourceName : "cascade";
          hit.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason };
          // 702.85a : lancée pendant la résolution ; sinon elle va au-dessous de la bibliothèque avec les autres cartes exilées.
          g.pendingCast = { cardId: hit.instanceId, playerId: caster.id, declined: "bottom" };
          log(g, null, `${effect.ofEvent ? sourceName : "Cascade"} : ${caster.name} exile ${cardName(g, hit)} (et ${plural(exiled.length, "autre carte", "autres cartes")} mises dessous) et peut la lancer sans payer son coût.`);
        } else log(g, null, `${effect.ofEvent ? sourceName : "Cascade"} : aucune carte trouvée.`);
        break;
      }
      case "revealPerType": {
        const index = effects.indexOf(effect);
        const looked = caster.zones.library.slice(0, effect.count);
        const types = noncreatureSpellTypes(caster, g.turn.number);
        const picked = types.flatMap((_, ti) => source.choices?.[keepKey(index, ti)] ?? []).filter((id) => looked.includes(id));
        for (const id of picked) moveCardTo(g, id, "hand", "top");
        const rest = looked.filter((id) => !picked.includes(id));
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const id of rest) moveCardTo(g, id, "library", "bottom");
        log(g, null, `${caster.name} révèle ${plural(looked.length, "carte")} : ${picked.length > 0 ? `${plural(picked.length, "carte")} en main` : "aucune en main"}, le reste au-dessous de sa bibliothèque dans un ordre aléatoire.`);
        break;
      }
      case "digTop": {
        const looked = caster.zones.library.slice(0, effect.count);
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => looked.includes(id));
        const rest = looked.filter((id) => !chosen.includes(id));
        for (const id of chosen) moveCardTo(g, id, "hand", "top");
        if (effect.rest === "bottom") {
          for (const id of rest) moveCardTo(g, id, "library", "bottom");
        } else {
          for (const id of rest) moveCardTo(g, id, "graveyard", "top");
        }
        const where = effect.rest === "bottom" ? "au-dessous de sa bibliothèque" : "au cimetière";
        log(g, null, `${caster.name} ${effect.reveal ? "révèle" : "regarde"} ${plural(looked.length, "carte")} du dessus de sa bibliothèque, en prend ${chosen.length} et met le reste ${where}.`);
        if (effect.treasurePerRest) createNamedTokens(g, caster, "Treasure", rest.length, false);
        break;
      }
      case "lookSplit": {
        const looked = caster.zones.library.slice(0, effect.count);
        const i = effects.indexOf(effect);
        const toHand = (source.choices?.[digPickKey(i, 0)] ?? []).filter((id) => looked.includes(id));
        const toBottom = (source.choices?.[digPickKey(i, 1)] ?? []).filter((id) => looked.includes(id) && !toHand.includes(id));
        exiledThisWay = [];
        for (const id of looked) {
          if (toHand.includes(id)) moveCardTo(g, id, "hand", "top");
          else if (toBottom.includes(id)) moveCardTo(g, id, "library", "bottom");
          else {
            const c = moveCardTo(g, id, "exile", "top");
            addRevealed(c, g.turnOrder);
            exiledThisWay.push(c.instanceId);
          }
        }
        log(g, null, `${caster.name} regarde ${plural(looked.length, "carte")} : ${toHand.length} en main, ${toBottom.length} au-dessous de sa bibliothèque, ${exiledThisWay.length} exilée(s).`);
        break;
      }
      case "playExiledThisTurn": {
        const names: string[] = [];
        for (const id of exiledThisWay) {
          const c = g.cards[id];
          if (!c || c.zone !== "exile") continue;
          c.castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true };
          names.push(cardName(g, c));
        }
        if (names.length > 0) log(g, null, `${caster.name} peut jouer ce tour : ${names.join(", ")} (${sourceName}).`);
        break;
      }
      case "digPicks": {
        const looked = caster.zones.library.slice(0, effect.count);
        const taken: string[] = [];
        for (const [k, pick] of effect.picks.entries()) {
          for (const id of (source.choices?.[digPickKey(effects.indexOf(effect), k)] ?? []).filter((id) => looked.includes(id) && !taken.includes(id))) {
            taken.push(id);
            const name = cardName(g, g.cards[id]!);
            if (pick.to === "hand") {
              moveCardTo(g, id, "hand", "top");
              log(g, null, `${caster.name} met ${name} dans sa main.`);
            } else {
              const c = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, tapped: !!pick.tapped });
              if (pick.counter) addCounters(g, c, pick.counter, 1);
              log(g, null, `${caster.name} met ${name} sur le champ de bataille${pick.tapped ? " engagé(e)" : ""}${pick.counter ? ` avec un marqueur ${pick.counter}` : ""}.`);
            }
          }
        }
        const rest = looked.filter((id) => !taken.includes(id));
        if (effect.rest === "bottom") {
          g.rngState = shuffleInPlace(rest, g.rngState);
          for (const id of rest) moveCardTo(g, id, "library", "bottom");
        } else {
          for (const id of rest) moveCardTo(g, id, "graveyard", "top");
        }
        const where = effect.rest === "bottom" ? "au-dessous de sa bibliothèque" : "au cimetière";
        log(g, null, `${caster.name} ${effect.reveal ? "révèle" : "regarde"} ${plural(looked.length, "carte")} du dessus de sa bibliothèque, en prend ${taken.length} et met le reste ${where}.`);
        break;
      }
      case "bounceOwnChoose": {
        const c = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
        if (!c || c.zone !== "battlefield" || c.controllerId !== caster.id) break;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "hand", "top");
        log(g, null, `${caster.name} renvoie ${name} dans sa main.`);
        break;
      }
      case "returnChoose": {
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && g.cards[id]!.ownerId === caster.id);
        for (const id of chosen) {
          const name = cardName(g, g.cards[id]!);
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${caster.name} reprend ${name} de son cimetière.`);
        }
        if (chosen.length === 0 && effect.orDraw) {
          drawCards(g, caster, 1);
          log(g, null, `${caster.name} n'a rien à reprendre : il pioche une carte.`);
        }
        break;
      }
      case "takeMilled": {
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && g.cards[id]!.ownerId === caster.id);
        for (const id of chosen) {
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${caster.name} reprend ${cardName(g, g.cards[id]!)} parmi les cartes meulées.`);
        }
        break;
      }
      case "exileTop": {
        exiledThisWay = [];
        for (const p of whoOf(effect.who)) {
          const n = amountOf(effect.count);
          for (let i = 0; i < n && p.zones.library.length > 0; i++) {
            const c = moveCardTo(g, p.zones.library[0]!, "exile", "top");
            if (effect.faceDown) c.revealedTo = [p.id];
            else addRevealed(c, g.turnOrder);
            exiledThisWay.push(c.instanceId);
          }
          log(g, null, `${sourceName} : ${plural(exiledThisWay.length, "carte")} du dessus de la bibliothèque de ${p.name} exilée(s)${effect.faceDown ? " face cachée" : ""}.`);
        }
        break;
      }
      case "imprint": {
        const id = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
        const c = id ? g.cards[id] : undefined;
        const holder = ability ? g.cards[ability.sourceId] : undefined;
        if (!c || c.zone !== "hand" || !holder || holder.zone !== "battlefield") break;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "exile", "top");
        holder.imprinted = c.instanceId;
        log(g, null, `${caster.name} exile ${name} de sa main (empreinte de ${cardName(g, holder)}).`);
        break;
      }
      case "delayedToHand": {
        // Au début de la prochaine étape de fin de son contrôleur, la carte exilée est mise dans sa main (capacité retardée, sur la pile).
        for (const id of exiledThisWay) {
          (g.delayedTriggers ??= []).push({
            text: "At the beginning of the end step, put that card into your hand.",
            sourceId: ability?.sourceId ?? source.instanceId,
            controllerId: caster.id,
            cardId: id,
            step: "end",
            playerId: caster.id,
          });
        }
        break;
      }
      case "eventCardToHand": {
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (c && c.zone === (ability?.eventZone ?? "exile") && ability?.eventCardId) {
          const name = cardName(g, c);
          moveCardTo(g, c.instanceId, "hand", "top");
          log(g, null, `${caster.name} met ${name} dans sa main.`);
        }
        break;
      }
      case "playExiledFree": {
        for (const id of exiledThisWay) {
          const c = g.cards[id];
          if (!c || c.zone !== "exile") continue;
          const isLand = /\bLand\b/.test(faceTypeLine(g, c, 0));
          if (isLand && !effect.lands) continue;
          if (effect.landsOnly && !isLand) continue;
          c.castPermission = { free: !effect.landsOnly && !effect.paid, turn: g.turn.number, lasting: true, reason: sourceName, caster: caster.id, ...(effect.lands ? { lands: true } : {}) };
        }
        log(g, null, `${caster.name} peut jouer ${effect.landsOnly ? "les terrains" : effect.lands ? "les terrains et lancer les sorts" : "lancer les sorts"} parmi les cartes exilées ainsi${effect.landsOnly || effect.paid ? "" : ", sans payer leur coût"} (tant qu'elles restent exilées).`);
        break;
      }
      case "exileTopEachCastFree": {
        const exiled: string[] = [];
        for (const pid of g.turnOrder) {
          const p = g.players[pid]!;
          if (p.hasConceded || p.zones.library.length === 0) continue;
          const c = moveCardTo(g, p.zones.library[0]!, "exile", "top");
          addRevealed(c, g.turnOrder);
          exiled.push(cardName(g, c));
          const d = g.cardData[c.cardId];
          if (d && !/\bLand\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine)) {
            c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
          }
        }
        log(g, null, `${sourceName} : ${exiled.length > 0 ? `${exiled.join(", ")} exilée(s)` : "aucune carte exilée"} ; ${caster.name} peut lancer gratuitement les sorts parmi elles pendant cette étape.`);
        break;
      }
      case "regenerate": {
        const src = self && self.zone === "battlefield" ? self : undefined;
        if (!src) break;
        src.regenerationShield = true;
        log(g, null, `${cardName(g, src)} recevra un bouclier de régénération jusqu'à la fin du tour.`);
        break;
      }
      case "distributeCounters": {
        // Numa : X marqueurs répartis entre les cibles choisies (au moins un chacune, règle 601.2d) ;
        // chaque marqueur en plus est attribué par le contrôleur (`distributeKey`).
        const n = source.xValue ?? 0;
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "battlefield");
        if (n <= 0 || chosen.length === 0) break;
        const given = new Map<CardInstanceId, number>(chosen.map((id) => [id, 1]));
        for (let j = 0; j < n - chosen.length; j++) {
          const pick = source.choices?.[distributeKey(effects.indexOf(effect), j)]?.[0] ?? chosen[0]!;
          given.set(pick, (given.get(pick) ?? 0) + 1);
        }
        const parts: string[] = [];
        for (const [id, k] of given) {
          const c = g.cards[id]!;
          if (addCounters(g, c, effect.kind, k) === 0) continue;
          parts.push(`${cardName(g, c)} (${k})`);
        }
        log(g, null, `${plural(n, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)} répartis : ${parts.join(", ")}.`);
        break;
      }
      case "doubleCounters": {
        // The Thing : chaque sorte de marqueur double sur les permanents visés (autant de cibles que voulu, choisies en mettant sur la pile).
        for (const [i, tgt] of targets.entries()) {
          if (i < effect.target || !legal[i] || tgt.kind !== "card") continue;
          const c = g.cards[tgt.id];
          if (!c || c.zone !== "battlefield") continue;
          const kinds = Object.keys(c.counters).filter((k) => (c.counters[k] ?? 0) > 0);
          if (countersForbiddenOn(g, c)) continue;
          for (const k of kinds) c.counters[k] = (c.counters[k] ?? 0) * 2;
          if (kinds.length > 0) log(g, null, `${caster.name} double les marqueurs de ${cardName(g, c)} (${kinds.join(", ")}).`);
        }
        break;
      }
      case "reflexive": {
        // 603.12 : la capacité réflexe est mise sur la pile maintenant ; son contrôleur choisit ses cibles à ce moment-là.
        const origin = ability ? g.cards[ability.sourceId] : source;
        const reflex = newInstance(g, source.cardId, source.controllerId, "stack");
        reflex.faceIndex = source.faceIndex;
        reflex.ownerId = source.controllerId;
        reflex.revealedTo = [...g.turnOrder];
        reflex.ability = {
          sourceId: ability?.sourceId ?? source.instanceId,
          sourceName,
          text: "When you do, …",
          index: -1,
          faceIndex: source.faceIndex,
          reflexive: effect.effects,
          ...(ability?.eventCardId ? { eventCardId: ability.eventCardId } : {}),
          ...(ability?.eventPlayerId ? { eventPlayerId: ability.eventPlayerId } : {}),
          ...(ability?.eventAmount !== undefined ? { eventAmount: ability.eventAmount } : {}),
        };
        if (!assignAbilityTargets(g, reflex, effect.effects.targets)) {
          log(g, null, `La capacité réflexe de ${origin ? cardName(g, origin) : sourceName} n'a pas de cible valide.`);
          break;
        }
        g.stack.push(reflex.instanceId);
        log(g, null, `Capacité réflexe de ${sourceName} (${caster.name} choisit ses cibles).`);
        break;
      }
      case "sacrificeMany": {
        for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer)) {
          for (const id of source.choices?.[sacrificeKey(effects.indexOf(effect), seat)] ?? []) {
            const c = g.cards[id];
            if (!c || c.zone !== "battlefield" || c.controllerId !== p.id) continue;
            const name = cardName(g, c);
            sacrificePermanent(g, c);
            log(g, null, `${p.name} sacrifie ${name}.`);
          }
        }
        break;
      }
      case "defenderSacrifices": {
        for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
          const c = g.cards[id];
          if (!c || c.zone !== "battlefield") continue;
          const name = cardName(g, c);
          const who = g.players[c.controllerId]!.name;
          sacrificePermanent(g, c);
          log(g, null, `${who} sacrifie ${name}.`);
        }
        break;
      }
      case "topLandOrHand": {
        const top = caster.zones.library[0];
        if (!top) break;
        const name = cardName(g, g.cards[top]!);
        if ((source.choices?.[effects.indexOf(effect)] ?? []).includes(top)) {
          moveCardTo(g, top, "battlefield", "top", { controllerId: caster.id, tapped: !effect.permanent });
          log(g, null, `${caster.name} met ${name} sur le champ de bataille${effect.permanent ? "" : " engagé"}.`);
        } else if (effect.stays) {
          log(g, null, `${caster.name} laisse la carte du dessus sur sa bibliothèque.`);
        } else {
          moveCardTo(g, top, "hand", "top");
          log(g, null, `${caster.name} met la carte du dessus de sa bibliothèque dans sa main.`);
        }
        break;
      }
      case "lookTopKeepOne": {
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        const entered = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : chosen.length;
        const looked = caster.zones.library.slice(0, x);
        const rest = looked.filter((id) => !chosen.includes(id));
        for (const id of rest) moveCardTo(g, id, "library", "bottom");
        log(g, null, `${caster.name} regarde ${plural(looked.length, "carte")} du dessus de sa bibliothèque et en met ${rest.length} dessous.`);
        break;
      }
      case "drawIfGreatestPower": {
        const entered = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!entered || entered.zone !== "battlefield" || !isCreature(g, entered)) break;
        const power = creatureStats(g, entered).power;
        const others = g.turnOrder
          .flatMap((id) => g.players[id]!.zones.battlefield)
          .map((id) => g.cards[id]!)
          .filter((c) => c.instanceId !== entered.instanceId && isCreature(g, c));
        if (others.every((c) => creatureStats(g, c).power < power)) drawCards(g, g.players[entered.controllerId]!, 1);
        else log(g, null, `${cardName(g, entered)} n'a pas la plus grande force : pas de pioche.`);
        break;
      }
      case "counterTarget":
      case "counterAll": {
        // Collective Effort : « each creature target player controls » (la cible joueur choisie, encore légale).
        const owner = effect.type === "counterAll" && effect.player !== undefined ? (legal[effect.player] ? player(effect.player) : undefined) : undefined;
        const list =
          effect.type === "counterTarget"
            ? [card(effect.target)].filter((c): c is CardInstance => !!c && c.zone === "battlefield")
            : effect.player !== undefined
              ? owner
                ? allMatching(effect.filter).filter((c) => c.controllerId === owner.id)
                : []
              : allMatching(effect.filter);
        // Flame On! : « where X is … », lu maintenant.
        const nCounters = effect.type === "counterTarget" && effect.x ? amountOf(effect.x) : amountOf(effect.count);
        const got = list.filter((c) => addCounters(g, c, effect.kind, nCounters) > 0);
        if (got.length > 0 && nCounters > 0) log(g, null, `${got.map((c) => cardName(g, c)).join(", ")} ${got.length > 1 ? "reçoivent" : "reçoit"} ${plural(nCounters, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)}.`);
        break;
      }
      case "fight": {
        const a = legal[effect.a] ? card(effect.a) : undefined;
        const b = legal[effect.b] ? card(effect.b) : undefined;
        if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || !isCreature(g, a) || !isCreature(g, b)) break;
        const pa = Math.max(0, creatureStats(g, a).power);
        const pb = Math.max(0, creatureStats(g, b).power);
        log(g, null, `${cardName(g, a)} et ${cardName(g, b)} se battent.`);
        // Les deux créatures s'infligent leurs blessures en même temps (701.12).
        const doneA = creatureDamage(g, a, { kind: "card", id: b.instanceId }, pa);
        const doneB = creatureDamage(g, b, { kind: "card", id: a.instanceId }, pb);
        lifelinkGain(g, a, doneA);
        lifelinkGain(g, b, doneB);
        break;
      }
      case "biteAll": {
        // Nova Flame : la créature ciblée inflige des blessures égales à sa force (après les marqueurs) à chaque autre créature.
        const a = legal[effect.source] ? card(effect.source) : undefined;
        if (!a || a.zone !== "battlefield" || !isCreature(g, a)) break;
        const power = Math.max(0, creatureStats(g, a).power);
        log(g, null, `${cardName(g, a)} inflige ${power} blessures à chaque autre créature.`);
        let total = 0;
        for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
          if (c.instanceId === a.instanceId) continue;
          total += creatureDamage(g, a, { kind: "card", id: c.instanceId }, power);
        }
        lifelinkGain(g, a, total);
        break;
      }
      case "bite": {
        const a = legal[effect.a] ? card(effect.a) : undefined;
        const b = legal[effect.b] ? card(effect.b) : undefined;
        if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || !isCreature(g, a) || !isCreature(g, b)) break;
        const power = Math.max(0, creatureStats(g, a).power);
        log(g, null, `${cardName(g, a)} inflige des blessures égales à sa force (${power}) à ${cardName(g, b)}.`);
        let toCreature = power;
        let excess = 0;
        // Ram Through : avec le piétinement, seules les blessures létales vont à la créature, le surplus à son contrôleur (120.4a).
        if (effect.trampleExcess && hasKeyword(g, a, "Trample") && power > 0) {
          const lethal = hasKeyword(g, a, "Deathtouch") ? (b.deathtouched ? 0 : 1) : Math.max(0, creatureStats(g, b).toughness - (b.damage ?? 0));
          toCreature = Math.min(power, lethal);
          excess = power - toCreature;
        }
        const controller = b.controllerId;
        let dealtTotal = creatureDamage(g, a, { kind: "card", id: b.instanceId }, toCreature);
        if (excess > 0 && !g.players[controller]?.hasConceded) dealtTotal += creatureDamage(g, a, { kind: "player", id: controller }, excess);
        lifelinkGain(g, a, dealtTotal);
        break;
      }
      case "forceBlock": {
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield" || !self || self.zone !== "battlefield") break;
        (c.blockRequirements ??= []).push({ attackerId: self.instanceId, turn: g.turn.number });
        log(g, null, `${cardName(g, c)} doit bloquer ${cardName(g, self)} ce tour-ci si elle le peut.`);
        break;
      }
      case "poison": {
        for (const p of whoOf(effect.who)) givePoison(g, p.id, effect.count);
        break;
      }
      case "proliferate": {
        // Prolifération (701.27) : chaque permanent ou joueur choisi qui a des marqueurs en reçoit un de plus de chaque type.
        const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
        const grown: string[] = [];
        for (const id of chosen) {
          if (id.startsWith(PROLIFERATE_PLAYER)) {
            const p = g.players[id.slice(PROLIFERATE_PLAYER.length)];
            if (!p || p.hasConceded) continue;
            const sharers = lifeSharers(g, p.id).filter((q) => !q.hasConceded);
            let any = false;
            if (playersCantGetCounters(g)) continue;
            if (p.poison > 0) {
              for (const q of sharers) q.poison += 1;
              any = true;
            }
            for (const [kind, n] of Object.entries(p.counters)) {
              if (n > 0) {
                p.counters[kind] = n + 1;
                any = true;
              }
            }
            if (any) grown.push(p.name);
            continue;
          }
          const c = g.cards[id];
          if (!c || c.zone !== "battlefield") continue;
          const kinds = Object.keys(c.counters).filter((k) => (c.counters[k] ?? 0) > 0);
          if (kinds.length === 0 || countersForbiddenOn(g, c)) continue;
          for (const k of kinds) c.counters[k] = (c.counters[k] ?? 0) + 1;
          grown.push(cardName(g, c));
        }
        log(g, null, grown.length > 0 ? `${caster.name} prolifère : ${grown.join(", ")}.` : `${caster.name} prolifère (aucun marqueur de plus).`);
        break;
      }
      case "monarchIfDies": {
        const c = legal[effect.target] ? card(effect.target) : undefined;
        if (c && c.zone === "battlefield") c.monarchOnDeath = { playerId: caster.id, turn: g.turn.number, ifCommander: effect.ifCommander };
        break;
      }
      case "exileTargets": {
        for (let i = effect.first; i < targets.length; i++) {
          const c = legal[i] ? card(i) : undefined;
          if (!c || c.zone !== "battlefield") continue;
          const name = cardName(g, c);
          const controllerId = c.controllerId;
          moveCardTo(g, c.instanceId, "exile", "top");
          log(g, null, `${name} est exilé(e).`);
          if (effect.draw) drawCards(g, g.players[controllerId]!, 1);
        }
        break;
      }
      case "blinkSelf": {
        if (!self || self.zone !== "battlefield") break;
        const name = cardName(g, self);
        const owner = self.ownerId;
        moveCardTo(g, self.instanceId, "exile", "top");
        const back = g.cards[self.instanceId];
        if (back?.zone === "exile") moveCardTo(g, back.instanceId, "battlefield", "top", { controllerId: owner });
        log(g, null, `${name} est exilé(e) puis revient sur le champ de bataille.`);
        break;
      }
      case "monstrosity": {
        if (!self || self.zone !== "battlefield" || self.monstrous) break;
        self.monstrous = true;
        addCounters(g, self, "+1/+1", effect.count);
        log(g, null, `${cardName(g, self)} devient monstrueux (${plural(effect.count, "marqueur +1/+1", "marqueurs +1/+1")}).`);
        break;
      }
      case "counterSelf": {
        if (!self || self.zone !== "battlefield") break;
        const value = Math.max(0, (self.counters[effect.kind] ?? 0) + effect.count);
        if (value === 0) delete self.counters[effect.kind];
        else self.counters[effect.kind] = value;
        const n = Math.abs(effect.count);
        log(g, null, `${cardName(g, self)} ${effect.count >= 0 ? "reçoit" : "perd"} ${plural(n, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)}.`);
        break;
      }
      case "selfCounterDamage": {
        const n = self?.counters[effect.kind] ?? 0;
        if (self && n > 0) dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, n, damageFrom);
        break;
      }
      case "crewed":
        if (self?.zone === "battlefield") {
          const first = !self.crewedBy;
          if (!self.crewed) {
            self.crewed = nextTimestamp(g);
            log(g, null, `${cardName(g, self)} devient une créature-artefact jusqu'à la fin du tour.`);
          }
          self.crewedBy = [...new Set([...(self.crewedBy ?? []), ...(ability?.crewIds ?? [])])];
          emit(g, { type: "crewed", cardId: self.instanceId, crewIds: ability?.crewIds ?? [], first });
        }
        break;
      case "classLevel": {
        // Une Classe monte d'un niveau (le niveau suivant seulement), puis ses capacités de ce niveau se déclenchent.
        if (!self || self.zone !== "battlefield" || effect.level !== (self.counters["niveau"] ?? 1) + 1) break;
        setClassLevel(g, self, effect.level);
        log(g, null, `${cardName(g, self)} monte au niveau ${effect.level}.`);
        emit(g, { type: "classLevel", cardId: self.instanceId, level: effect.level });
        break;
      }
      case "becomeCopy": {
        // Mirage Mirror, Mindlink Mech : la source devient une copie de la cible jusqu'à la fin du tour.
        const src = card(effect.target);
        if (!self || self.zone !== "battlefield" || !src || src.zone !== "battlefield") break;
        const values = copiable(g, src);
        const copyId = copyDataWith(g, values.dataId, values.faceIndex, effect.except ?? {});
        const before = cardName(g, self);
        self.tempCopyRevert ??= self.cardId;
        self.copyBaseId ??= self.cardId;
        self.cardId = copyId;
        self.faceIndex = 0;
        log(g, null, `${before} devient une copie de ${cardName(g, src)} jusqu'à la fin du tour.`);
        break;
      }
      case "animate": {
        const cards = effect.self ? [self] : effect.target !== undefined ? [card(effect.target)] : allMatching(effect.filter!);
        for (const c of cards) {
          if (!c || c.zone !== "battlefield" || c.faceDown) continue;
          const vehicle = /\bVehicle\b/.test(currentTypeLine(g, c));
          const base = effect.power !== undefined && !(effect.unlessVehicle && vehicle) ? { power: effect.power, toughness: effect.toughness } : {};
          // Inkmoth Nexus, Scale Up : types, sous-types et couleurs de ce qu'il devient (couches 4 et 5).
          const becomes = {
            ...(effect.types ? { types: effect.types } : {}),
            ...(effect.subtypes ? { subtypes: effect.subtypes } : {}),
            ...(effect.replaceCreatureTypes ? { replaceCreatureTypes: true } : {}),
            ...(effect.colors ? { colors: effect.colors } : {}),
          };
          c.animated = { ...c.animated, ...base, ...becomes, timestamp: nextTimestamp(g), ...(effect.forever || c.animated?.forever ? { forever: true } : {}) };
          grantKeywords(g, c, effect.keywords);
          const stats = base.power !== undefined ? ` ${base.power}/${base.toughness}` : "";
          const colorNames: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
          const what = effect.subtypes || effect.colors
            ? `une créature${effect.types?.includes("Artifact") ? "-artefact" : ""} ${[...(effect.subtypes ?? []), ...(effect.colors ?? []).map((k) => colorNames[k] ?? k)].join(" ")}`
            : "une créature-artefact";
          log(g, null, `${cardName(g, c)} devient ${what}${stats}${effect.keywords.length > 0 ? ` avec ${effect.keywords.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(" et ")}` : ""}${effect.forever ? "" : " jusqu'à la fin du tour"}.`);
        }
        break;
      }
      case "switchPT": {
        // Twisted Image, Inside Out : la force et l'endurance sont échangées jusqu'à la fin du tour (couche 7d, 613.4d).
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        c.ptSwitches = (c.ptSwitches ?? 0) + 1;
        log(g, null, `La force et l'endurance de ${cardName(g, c)} sont échangées jusqu'à la fin du tour.`);
        break;
      }
      case "untapAttached": {
        const host = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
        if (host?.zone === "battlefield" && host.tapped) {
          untap(g, host);
          log(g, null, `${cardName(g, host)} se dégage.`);
        }
        break;
      }
      case "untapTarget": {
        const c = card(effect.target);
        if (c && c.zone === "battlefield" && c.tapped) {
          untap(g, c);
          log(g, null, `${cardName(g, c)} se dégage.`);
        }
        break;
      }
      case "untapSelf":
        if (self?.zone === "battlefield" && self.tapped) {
          untap(g, self);
          log(g, null, `${cardName(g, self)} se dégage.`);
        }
        break;
      case "tap": {
        const c = card(effect.target);
        if (c && !c.tapped) {
          tapCard(g, c);
          log(g, null, `${cardName(g, c)} s'engage.`);
        }
        break;
      }
      case "tapSelf":
        if (self?.zone === "battlefield" && !self.tapped) {
          tapCard(g, self);
          log(g, null, `${cardName(g, self)} s'engage.`);
        }
        break;
      case "token":
        makeTokens(effect.token, effect.forOpponents ? opponentsOf(g, caster.id) : [caster], amountOf(effect.count), effect.tapped, {
          ...(effect.attacking ? { attacking: true } : {}),
          ...(effect.exileEndOfCombat ? { exileEndOfCombat: true } : {}),
          ...(effect.hasteEOT ? { hasteEOT: true } : {}),
          ...(effect.sizeX !== undefined ? { sizeX: amountOf(effect.sizeX) } : {}),
        });
        break;
      case "otherChosenLoses": {
        const chosen = self?.chosenPlayers ?? [];
        const other = chosen.find((id) => id !== ability?.eventPlayerId);
        if (other && eventAmount > 0 && g.players[other] && !g.players[other]!.hasConceded) {
          const lostNow = -changeLife(g, other, -eventAmount);
          if (lostNow > 0) log(g, null, `${g.players[other]!.name} perd aussi ${lostNow} PV (${sourceName}).`);
        }
        break;
      }
      case "exileUntilTotalMv": {
        exiledThisWay = [];
        let total = 0;
        while (total < effect.mv && caster.zones.library.length > 0) {
          const c = moveCardTo(g, caster.zones.library[0]!, "exile", "top");
          total += g.cardData[c.cardId]?.manaValue ?? 0;
          exiledThisWay.push(c.instanceId);
        }
        log(g, null, `${caster.name} exile ${plural(exiledThisWay.length, "carte")} du dessus de sa bibliothèque (valeur de mana totale ${total}).`);
        break;
      }
      case "castAmongExiled": {
        // Les sorts (pas les terrains) parmi les cartes exilées se lancent gratuitement, un à la fois pendant la résolution (608.2g).
        const spells = exiledThisWay.filter((id) => {
          const c = g.cards[id];
          return c && c.zone === "exile" && !/\bLand\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "");
        });
        for (const id of spells) g.cards[id]!.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
        if (spells.length > 0) {
          g.pendingCast = { cardId: spells[0]!, playerId: caster.id, declined: "stay", ...(spells.length > 1 ? { queue: spells.slice(1) } : {}) };
          log(g, null, `${caster.name} peut lancer ${plural(spells.length, "sort")} parmi les cartes exilées sans payer leur coût de mana (${sourceName}).`);
        }
        break;
      }
      case "castCopyEventCard": {
        // Paradigme : une copie de la carte exilée est lancée (707.12) ; la carte reste en exil.
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!c || c.zone !== "exile") break;
        const data = g.cardData[c.cardId]!;
        const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
        const copy = newInstance(g, c.cardId, caster.id, "stack");
        copy.faceIndex = c.faceIndex;
        copy.isToken = true;
        copy.spellCopy = true;
        copy.targets = [];
        g.stack.push(copy.instanceId);
        const record: CastRecord = { cardId: copy.instanceId, typeLine, colors: data.colors ?? [], manaValue: data.manaValue, fromHand: false, hasX: false };
        const history = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
        caster.castHistory = { turn: g.turn.number, spells: [...history, record] };
        emit(g, { type: "cast", playerId: caster.id, cardId: copy.instanceId, typeLine, spell: record });
        log(g, null, `${caster.name} lance une copie de ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
        break;
      }
      case "exileGraveyardCard": {
        const c = legal[effect.target] ? card(effect.target) : undefined;
        if (!c || c.zone !== "graveyard") break;
        moveCardTo(g, c.instanceId, "exile", "top");
        log(g, null, `${caster.name} exile ${cardName(g, c)} de son cimetière (${sourceName}).`);
        break;
      }
      case "delayedCastExiled": {
        const t = targets[effect.target];
        const c = t?.kind === "card" && legal[effect.target] ? g.cards[t.id] : undefined;
        if (!c || c.zone !== "exile") break;
        (g.delayedTriggers ??= []).push({
          text: `At the beginning of your upkeep, you may cast that card without paying its mana cost.${effect.exileInstead ? " If that spell would be put into your graveyard, exile it instead." : ""}`,
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: c.instanceId,
          step: "upkeep",
          playerId: caster.id,
        });
        log(g, null, `${caster.name} pourra lancer ${cardName(g, c)} gratuitement au début de son prochain entretien (${sourceName}).`);
        break;
      }
      case "castEventCardFree": {
        // Capacité retardée : la carte exilée est lancée pendant la résolution (608.2g) ; refuser la laisse en exil.
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!c || c.zone !== "exile" || c.ability || /\bLand\b/.test(c.faceDown ? "" : (g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))) break;
        c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, ...(effect.exileInstead ? { exileInstead: true } : {}), caster: caster.id };
        g.pendingCast = { cardId: c.instanceId, playerId: caster.id, declined: "stay" };
        log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
        break;
      }
      case "castExiledFree": {
        // Le choix (« lancer ? ») a été posé avant la résolution ; la carte garde la permission jusqu'à la fin de l'étape.
        const yes = (source.choices?.[effects.indexOf(effect)] ?? []).length > 0;
        if (!yes || !source.bargained) break;
        for (const id of exiledThisWay) {
          const c = g.cards[id];
          if (!c || c.zone !== "exile") continue;
          c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, toHandIfNotCast: true, reason: sourceName };
          log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
        }
        break;
      }
      case "exiledToHandUnlessCast": {
        for (const id of exiledThisWay) {
          const c = g.cards[id];
          if (!c || c.zone !== "exile" || c.castPermission?.toHandIfNotCast) continue;
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${caster.name} met ${cardName(g, c)} dans sa main.`);
        }
        break;
      }
      case "amass": {
        // 701.47a : sans Armée, on en crée une 0/0 noire ; on choisit une Armée, on y met les marqueurs, elle devient du sous-type donné.
        const armies = () => caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c) && /\bArmy\b/.test(currentTypeLine(g, c)));
        if (armies().length === 0) {
          const spec = parseToken("0/0 black Army creature tokens");
          if (spec) makeTokens(spec, [caster], 1, false);
        }
        const options = armies();
        const picked = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).find((c) => c && options.some((o) => o.instanceId === c.instanceId));
        const army = picked ?? options[0];
        if (!army) break;
        addCounters(g, army, "+1/+1", effect.count);
        if (!new RegExp(`\\b${effect.subtype}\\b`).test(currentTypeLine(g, army))) {
          addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [army.instanceId], mod: { kind: "addSubtypes", subtypes: [effect.subtype] } });
        }
        log(g, null, `${caster.name} amasse ${effect.subtype} ${effect.count} : ${cardName(g, army)} reçoit ${plural(effect.count, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        break;
      }
      case "fabricate": {
        if (ability?.accepted) {
          if (self?.zone === "battlefield" && addCounters(g, self, "+1/+1", effect.count) > 0) {
            log(g, null, `${cardName(g, self)} reçoit ${plural(effect.count, "marqueur +1/+1", "marqueurs +1/+1")}.`);
          }
        } else {
          const servo = parseToken("1/1 colorless Servo artifact creature tokens");
          if (servo) makeTokens(servo, [caster], effect.count, false);
        }
        break;
      }
      case "tokenForController": {
        const owner = legal[effect.target] ? controllers[effect.target] : undefined;
        if (owner && !g.players[owner]!.hasConceded) makeTokens(effect.token, [g.players[owner]!], 1, false);
        break;
      }
      case "counter": {
        const c = card(effect.target);
        if (!c || c.zone !== "stack") break;
        const name = cardName(g, c);
        if (cantBeCountered(g, c)) {
          log(g, null, `${name} ne peut pas être contré(e).`);
          break;
        }
        // Malevolent Hermit : le contrôleur du sort a choisi de payer (le paiement a eu lieu en répondant).
        if (effect.unlessPay && (source.choices?.[effects.indexOf(effect)] ?? []).length > 0) {
          log(g, null, `${name} n'est pas contré(e) : ${g.players[c.controllerId]!.name} a payé ${effect.unlessPay}.`);
          break;
        }
        moveCardTo(g, c.instanceId, "graveyard", "top");
        log(g, null, `${name} est contré(e).`);
        break;
      }
      case "counterTriggering": {
        // Garde : le sort ou la capacité qui ciblait le permanent, s'il est encore sur la pile.
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!c || c.zone !== "stack") break;
        const name = c.ability ? `la capacité de ${c.ability.sourceName}` : cardName(g, c);
        if (!c.ability && cantBeCountered(g, c)) {
          log(g, null, `${name} ne peut pas être contré(e).`);
          break;
        }
        moveCardTo(g, c.instanceId, "graveyard", "top");
        log(g, null, `${name.charAt(0).toUpperCase()}${name.slice(1)} est contré(e) par la garde.`);
        break;
      }
      case "mana":
        for (const m of effect.mana) caster.manaPool[m as ManaType] += 1;
        if (effect.persist) {
          const keep = caster.manaPersist?.turn === g.turn.number ? caster.manaPersist.mana : emptyPool();
          for (const m of effect.mana) keep[m as ManaType] += 1;
          caster.manaPersist = { turn: g.turn.number, mana: keep };
        }
        log(g, null, `${caster.name} ajoute ${formatMana(effect.mana as ManaType[])}${effect.persist ? " (il reste jusqu'à la fin du tour)" : ""}.`);
        break;
      case "manaAny": {
        const color = ability?.color ?? "B";
        const count =
          effect.count === "greatestPower"
            ? Math.max(0, ...caster.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).map((id) => creatureStats(g, g.cards[id]!).power))
            : effect.count;
        caster.manaPool[color] += count;
        log(g, null, `${caster.name} ajoute ${formatMana(Array(count).fill(color))}.`);
        break;
      }
      case "manaCombo": {
        const n = Math.max(0, amountOf(effect.count));
        if (n > 0) g.pendingMana = { playerId: caster.id, count: n, allowed: effect.allowed as ManaType[], sourceName };
        break;
      }
      case "manaPer": {
        const color = effect.mana === "any" ? (ability?.color ?? "B") : (effect.mana as ManaType);
        const count = Math.max(0, amountOf(effect.amount));
        // Immortus : « Spend this mana only to cast noncreature spells » : réservé, il n'entre pas dans la réserve ordinaire.
        if (effect.restrict) {
          for (let i = 0; i < count; i++) (caster.restrictedMana ??= []).push({ mana: color, subtype: effect.restrict, abilities: false });
          log(g, null, `${caster.name} ajoute ${formatMana(Array(count).fill(color))} (réservé aux sorts : ${effect.restrict.toLowerCase()}).`);
          break;
        }
        caster.manaPool[color] += count;
        log(g, null, `${caster.name} ajoute ${formatMana(Array(count).fill(color))}.`);
        break;
      }
      case "returnSelfToBattlefield": {
        if (!self || self.zone !== "graveyard") break;
        const name = cardName(g, self);
        const faceDown = effect.faceChoice && !!ability?.faceDown;
        const back = moveCardTo(g, self.instanceId, "battlefield", "top", { controllerId: self.ownerId, faceDown });
        log(g, null, faceDown ? `${g.players[self.ownerId]!.name} remet une carte face cachée sur le champ de bataille (elle revient du cimetière).` : `${name} revient du cimetière sur le champ de bataille.`);
        void back;
        break;
      }
      case "suspendTick": {
        // Condition « si elle est suspendue » vérifiée à la résolution (603.4).
        if (!self || self.zone !== "exile" || !self.suspended || (self.counters["time"] ?? 0) <= 0) break;
        const left = (self.counters["time"] ?? 0) - 1;
        if (left > 0) self.counters["time"] = left;
        else delete self.counters["time"];
        log(g, null, `${cardName(g, self)} perd un marqueur de temps (${left} restant${left > 1 ? "s" : ""}).`);
        if (left === 0) emit(g, { type: "lastTimeCounter", cardId: self.instanceId });
        break;
      }
      case "suspendCast": {
        if (!self || self.zone !== "exile") break;
        delete self.suspended;
        // Elle se lance gratuitement tout de suite (avant la fin de l'étape) ou jamais : elle reste alors en exil.
        self.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, suspend: true, reason: "suspension" };
        // 702.62a : pendant la résolution de la capacité ; sinon elle reste exilée.
        g.pendingCast = { cardId: self.instanceId, playerId: self.ownerId, declined: "stay" };
        log(g, null, `${g.players[self.ownerId]!.name} peut lancer ${cardName(g, self)} sans payer son coût (suspension) ; sinon elle reste exilée.`);
        break;
      }
      case "returnSelf": {
        if (!self || self.zone !== "graveyard") break;
        const name = cardName(g, self);
        moveCardTo(g, self.instanceId, "hand", "top");
        log(g, null, `${name} retourne du cimetière dans la main de ${g.players[self.ownerId]!.name}.`);
        break;
      }
      case "counterEvent": {
        const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!c || c.zone !== "battlefield") break;
        if (addCounters(g, c, effect.kind, effect.count) === 0) break;
        log(g, null, `${cardName(g, c)} reçoit ${plural(effect.count, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)}.`);
        break;
      }
      case "shareKeywords": {
        // Odric : les mots-clés sont vérifiés à la résolution, puis donnés à toutes les créatures du contrôleur.
        const mine = caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => !c.faceDown && isCreature(g, c));
        const shared = effect.keywords.filter((k) => mine.some((c) => hasKeyword(g, c, (k.charAt(0).toUpperCase() + k.slice(1)) as CombatKeyword)));
        for (const c of mine) grantKeywords(g, c, shared);
        const label = shared.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(", ");
        log(g, null, shared.length > 0 ? `Les créatures de ${caster.name} gagnent ${label} jusqu'à la fin du tour.` : `Aucun mot-clé à partager.`);
        break;
      }
      case "pumpEvent":
      case "pumpSelf": {
        const pumped = effect.type === "pumpSelf" ? (ability ? g.cards[ability.sourceId] : undefined) : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!pumped || pumped.zone !== "battlefield") break;
        const boost = pumped.ptBoost ?? { power: 0, toughness: 0 };
        pumped.ptBoost = { power: boost.power + effect.power, toughness: boost.toughness + effect.toughness };
        if (effect.keywords?.length) grantKeywords(g, pumped, effect.keywords);
        const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
        const parts = [...(effect.power || effect.toughness ? [`${sign(effect.power)}/${sign(effect.toughness)}`] : []), ...(effect.keywords ?? []).map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k)];
        log(g, null, `${cardName(g, pumped)} gagne ${parts.join(" et ")} jusqu'à la fin du tour.`);
        break;
      }
      case "pumpTarget": {
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        // Bast, Storm : « +X/+X, where X is … », lu maintenant.
        const x = effect.x ? amountOf(effect.x.amount) : 0;
        const power = effect.power + (effect.x?.power ? x : 0);
        const toughness = effect.toughness + (effect.x?.toughness ? x : 0);
        if (power || toughness) {
          const boost = c.ptBoost ?? { power: 0, toughness: 0 };
          c.ptBoost = { power: boost.power + power, toughness: boost.toughness + toughness };
        }
        // Vines of Vastwood : « your opponents » désigne les adversaires du lanceur.
        grantKeywords(g, c, effect.keywords.map((k) => (k === OPPONENT_UNTARGETABLE ? `${k}${caster.id}` : k)), effect.untilNextTurn ? caster.id : undefined);
        const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
        const parts = [
          ...(power || toughness || effect.x ? [`${sign(power)}/${sign(toughness)}`] : []),
          ...effect.keywords.map((k) => (k === OPPONENT_UNTARGETABLE ? `« ne peut pas être la cible des sorts et capacités des adversaires de ${caster.name} »` : (KEYWORD_HELP[k]?.name.toLowerCase() ?? k))),
        ];
        log(g, null, `${cardName(g, c)} gagne ${parts.join(" et ")} ${effect.untilNextTurn ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}.`);
        break;
      }
      case "grantAll": {
        const fromX = effect.xFrom ? amountOf(effect.xFrom) : null;
        const power = fromX !== null && effect.power === "X" ? fromX : amountOf(effect.power ?? 0);
        const toughness = fromX !== null && effect.toughness === "X" ? fromX : amountOf(effect.toughness ?? 0);
        const sourceDefender = ability ? g.combat?.attackers[ability.sourceId] : undefined;
        const all = allMatching(effect.filter)
          .filter((c) => !(effect.others && c.instanceId === ability?.sourceId))
          .filter((c) => !effect.sameDefender || (sourceDefender !== undefined && g.combat?.attackers[c.instanceId] === sourceDefender));
        for (const c of all) {
          if (power || toughness) {
            const boost = c.ptBoost ?? { power: 0, toughness: 0 };
            c.ptBoost = { power: boost.power + power, toughness: boost.toughness + toughness };
          }
          grantKeywords(g, c, effect.keywords, effect.untilNextTurn ? caster.id : undefined);
          if (effect.untap && c.tapped) {
            untap(g, c);
            log(g, null, `${cardName(g, c)} se dégage.`);
          }
        }
        const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
        const parts = [
          ...(power || toughness ? [`${sign(power)}/${sign(toughness)}`] : []),
          ...effect.keywords.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k),
        ];
        const noun = effect.filter.types.includes("creature") ? "créatures" : "permanents";
        const what = `${effect.others ? "Les autres" : "Les"} ${noun}${effect.filter.legendary ? " légendaires" : ""}${effect.filter.controller === "you" ? ` de ${caster.name}` : ""}`;
        if (parts.length > 0) log(g, null, `${what} gagnent ${parts.join(", ")} ${effect.untilNextTurn ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}.`);
        break;
      }
      case "attachEventTo": {
        const equipment = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        const c = card(effect.target);
        if (!c || !equipment || c.zone !== "battlefield" || equipment.zone !== "battlefield") break;
        const before = equipment.attachedTo;
        equipment.attachedTo = c.instanceId;
        emitUnattached(g, equipment, before);
        equipment.timestamp = nextTimestamp(g);
        log(g, null, `${cardName(g, equipment)} est attaché(e) à ${cardName(g, c)}.`);
        break;
      }
      case "attachEvent":
      case "attach": {
        const c = effect.type === "attach" ? card(effect.target) : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (!c || c.zone !== "battlefield" || !self || self.zone !== "battlefield") break;
        const before = self.attachedTo;
        self.attachedTo = c.instanceId;
        emitUnattached(g, self, before);
        self.timestamp = nextTimestamp(g);
        log(g, null, `${cardName(g, self)} est attaché(e) à ${cardName(g, c)}.`);
        break;
      }
      case "attachAllEquipment": {
        const c = card(effect.target);
        if (!c || c.zone !== "battlefield") break;
        const equipment = allMatching({ types: [], notTypes: [], controller: "you", subtype: "Equipment" }).filter((e) => e.instanceId !== c.instanceId);
        for (const e of equipment) {
          const before = e.attachedTo;
          e.attachedTo = c.instanceId;
          emitUnattached(g, e, before);
          e.timestamp = nextTimestamp(g);
        }
        if (equipment.length > 0) log(g, null, `${equipment.map((e) => cardName(g, e)).join(", ")} ${equipment.length > 1 ? "sont attachés" : "est attaché"} à ${cardName(g, c)}.`);
        break;
      }
      case "gainControl": {
        const p = effect.player === "event" ? (eventPlayer && !eventPlayer.hasConceded ? eventPlayer : undefined) : player(effect.player);
        if (effect.fromIndex && typeof effect.permanent === "number") {
          // Coveted Falcon : chaque cible encore légale (toujours à toi) passe sous le contrôle du joueur ciblé.
          const from = effect.permanent;
          const list = targets.flatMap((tgt, i) => (i >= from && legal[i] && tgt.kind === "card" && g.cards[tgt.id]?.zone === "battlefield" ? [g.cards[tgt.id]!] : []));
          let gained = 0;
          for (const c of list) {
            if (!p || c.controllerId !== caster.id) continue;
            giveControl(g, c, p.id);
            if (g.cards[c.instanceId]?.controllerId === p.id) gained++;
          }
          if (effect.drawPer && gained > 0) drawCards(g, caster, gained);
          break;
        }
        const c = effect.permanent === "self" ? (self?.zone === "battlefield" ? self : undefined) : card(effect.permanent);
        if (!c || !p || c.zone !== "battlefield") break;
        // « … you control » : le permanent doit toujours être à toi.
        if (effect.permanent === "self" ? c.controllerId !== caster.id : false) break;
        giveControl(g, c, p.id);
        break;
      }
      case "takeControl": {
        const targets = effect.target !== undefined ? [card(effect.target)].filter((c): c is CardInstance => !!c && c.zone === "battlefield") : allMatching(effect.filter!);
        for (const c of targets) {
          // « Jusqu'à la fin du tour » : l'effet de couche 2 prend fin au nettoyage et le contrôleur d'avant (autre effet ou arrivée) revient.
          giveControl(g, c, caster.id, effect.untilEndOfTurn ? { type: "endOfTurn" } : { type: "forever" });
          if (effect.untap) untap(g, c);
          if (effect.haste) grantKeywords(g, c, ["haste"]);
        }
        break;
      }
      case "exchangeText": {
        // Exchange of Words (612.5) : les deux zones de texte sont échangées tant que la source reste sur le champ de bataille.
        const a = card(effect.a);
        const b = card(effect.b);
        if (!self || !a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || a === b) break;
        addContinuousEffect(g, { layer: 3, duration: { type: "sourceOnBattlefield" }, sourceId: self.instanceId, affected: [a.instanceId, b.instanceId], mod: { kind: "exchangeText", pair: [a.instanceId, b.instanceId] } });
        log(g, null, `Les zones de texte de ${cardName(g, a)} et de ${cardName(g, b)} sont échangées tant que ${cardName(g, self)} reste sur le champ de bataille.`);
        break;
      }
      case "replaceCreatureType": {
        // New Blood (612.2) : toutes les occurrences du type choisi deviennent le nouveau type, sans limite de durée.
        const t = card(effect.target);
        const chosen = (source.choices?.[effects.indexOf(effect)] ?? [])[0]?.slice(CREATURE_TYPE_OPTION.length);
        if (!t || t.zone !== "battlefield" || !chosen) break;
        addContinuousEffect(g, { layer: 3, duration: { type: "forever" }, affected: [t.instanceId], mod: { kind: "replaceCreatureType", from: chosen, to: effect.to } });
        log(g, null, `${cardName(g, t)} : chaque ${chosen} devient ${effect.to} dans son texte et sa ligne de type.`);
        break;
      }
      case "exchangeControl": {
        const a = card(effect.a);
        const b = card(effect.b);
        if (!a || !b || a.controllerId === b.controllerId) break;
        if (effect.relation && !exchangeRelationHolds(g, a, b, effect.relation)) {
          log(g, null, `L'échange de contrôle n'a pas lieu : les deux permanents ne remplissent plus la condition.`);
          break;
        }
        const [ca, cb] = [a.controllerId, b.controllerId];
        giveControl(g, a, cb);
        giveControl(g, b, ca);
        break;
      }
      case "winIf": {
        const ok =
          (effect.life !== undefined && caster.life >= effect.life) ||
          (effect.handExactly !== undefined && caster.zones.hand.length === effect.handExactly);
        if (!ok) break;
        const losers = opponentsOf(g, caster.id);
        for (const p of losers) p.lostReason = `${caster.name} gagne avec ${sourceName}`;
        log(g, null, `${caster.name} gagne la partie grâce à ${sourceName} !`);
        leaveGame(g, losers);
        break;
      }
      case "loseGame": {
        const losers = g.settings.sharedTeamLife ? lifeSharers(g, caster.id) : [caster];
        for (const p of losers) p.lostReason = sourceName;
        log(g, null, `${names(losers)} perd la partie (${sourceName}).`);
        leaveGame(g, losers);
        break;
      }
      case "targetLoses": {
        const losers = whoOf({ target: effect.target });
        for (const p of losers) p.lostReason = `${sourceName} (${caster.name})`;
        if (losers.length > 0) {
          log(g, null, `${names(losers)} perd la partie (${sourceName}).`);
          leaveGame(g, losers);
        }
        break;
      }
      case "sacrifice": {
        const picked = source.choices?.[effects.indexOf(effect)]?.[0];
        const chosenId = ability?.choice ?? picked;
        const chosen = chosenId ? g.cards[chosenId] : undefined;
        const valid = (c: CardInstance | undefined): c is CardInstance =>
          !!c && c.zone === "battlefield" && c.controllerId === caster.id && matchesPermanent(g, c, effect.filter, caster.id) && !(effect.another && c.instanceId === ability?.sourceId);
        if (!valid(chosen)) {
          // Rust Elemental : « If you can't, tap ~ and you lose 4 life. »
          if (effect.orElse && !caster.zones.battlefield.some((id) => valid(g.cards[id]))) applySpellEffects(g, source, effect.orElse, targets, legal);
          break;
        }
        const name = cardName(g, chosen);
        sacrificePermanent(g, chosen);
        log(g, null, `${caster.name} sacrifie ${name}.`);
        // Exploit : « quand ~ exploite une créature ».
        if (ability && ability.text === "Exploit") emit(g, { type: "exploits", cardId: ability.sourceId });
        break;
      }
    }
  }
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
  const count = Math.min(first.count, player.zones.library.length);
  if (count === 0) {
    // Surveiller avec une bibliothèque vide reste une surveillance (seul « surveil 0 » n'en est pas une, 701.25c).
    if (first.surveil && first.count > 0) {
      card.scry = { count: 0, surveil: true, done: true };
      noteSurveil(g, player);
    }
    return false;
  }
  card.scry = { count, ...(first.topOnly ? { topOnly: true } : {}), ...(first.mayShuffle ? { mayShuffle: true } : {}), ...(first.surveil ? { surveil: true } : {}) };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde les ${plural(count, "carte")} du dessus de sa bibliothèque${first.topOnly ? "" : first.surveil ? ` (surveillance ${first.count})` : ` (regard ${first.count})`}.`);
  return true;
}

/**
 * Surveillance en dernier effet (Price of Fame : « Destroy target creature. Surveil 2. ») :
 * les autres effets sont faits, le sort ou la capacité reste sur la pile jusqu'au choix du joueur.
 */
function startLateSurveil(g: GameState, card: CardInstance, player: PlayerState, requested: number): void {
  if (requested <= 0) return;
  const count = Math.min(requested, player.zones.library.length);
  if (count === 0 || card.zone !== "stack" || player.id !== card.controllerId) {
    if (count > 0) log(g, null, `À appliquer à la main : ${player.name} surveille ${requested}.`);
    else noteSurveil(g, player);
    return;
  }
  card.scry = { count, surveil: true, after: true };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde les ${plural(count, "carte")} du dessus de sa bibliothèque (surveillance ${requested}).`);
}

/** La résolution attend une surveillance faite après les autres effets. */
const lateSurveilPending = (card: CardInstance | undefined): boolean => Boolean(card?.scry?.after && !card.scry.done && card.zone === "stack");

/** Un joueur vient de surveiller : compte de ce tour, puis « Whenever you surveil » (Dimir Spybug, Whispering Snitch). */
function noteSurveil(g: GameState, player: PlayerState): void {
  const before = player.surveilsThisTurn?.turn === g.turn.number ? player.surveilsThisTurn.count : 0;
  player.surveilsThisTurn = { turn: g.turn.number, count: before + 1 };
  emit(g, { type: "surveilled", playerId: player.id, nth: before + 1 });
}

/** La clé du choix de la prise `k` d'un effet « digPicks » (négative, pour ne pas croiser les index des effets). */
/** La clé du choix du marqueur `j` d'un effet « distributeCounters » (au-delà du premier de chaque cible). */
const distributeKey = (index: number, j: number) => -(9000 + index * 100 + j);
/** Clé du choix de rang `ti` (un type par rang) d'un « keepOnePerPlayer ». */
/** Hurkyl : les types de carte des sorts non-créature que le joueur a lancés ce tour (dans l'ordre où ils sont apparus). */
function noncreatureSpellTypes(player: PlayerState, turn: number): string[] {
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

const keepKey = (index: number, ti: number) => -(7000 + index * 10 + ti);

const sacrificeKey = (index: number, seat: number) => -(5000 + index * 10 + seat);

/** Les joueurs touchés par un sacrifice collectif, en partant du joueur actif ; `seat` est leur rang dans cet ordre. */
function sacrificeOrder(g: GameState, who: Who, caster: PlayerState, eventPlayer: PlayerState | undefined): { player: PlayerState; seat: number }[] {
  if (who === "event") return eventPlayer && !eventPlayer.hasConceded ? [{ player: eventPlayer, seat: 0 }] : [];
  if (who === "you") return [{ player: caster, seat: 0 }];
  const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
  const ids = [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)];
  return ids.map((id, seat) => ({ player: g.players[id]!, seat })).filter(({ player }) => !player.hasConceded && (who !== "opponents" || player.id !== caster.id));
}

/** Préfixe des options de choix qui sont des types de créature (choix à la résolution d'un effet de texte). */
const CREATURE_TYPE_OPTION = "type:";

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

const digPickKey = (index: number, k: number) => -(1000 + index * 10 + k);
/** Cartes à prendre par un « digTop » : Flow State en prend deux si un éphémère et un rituel sont au cimetière. */
function digTake(g: GameState, player: PlayerState, effect: Extract<Effect, { type: "digTop" }>): number | "any" {
  const alt = effect.takeIf;
  if (alt && alt.types.every((t) => player.zones.graveyard.some((id) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))) return alt.take;
  return effect.take;
}
/** La clé qui marque « les cartes regardées ont été montrées » pour un effet « digPicks ». */
const digSeenKey = (index: number) => -(3000 + index);

/** Le texte de la fenêtre qui montre les cartes regardées quand aucune ne peut être prise. */
function viewLabel(_what: string, rest: "bottom" | "graveyard"): string {
  return `Aucune carte à prendre parmi celles-ci (le reste va ${rest === "bottom" ? "au-dessous de ta bibliothèque" : "au cimetière"})`;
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
  const where = pick.to === "hand" ? "dans ta main" : `sur le champ de bataille${pick.tapped ? " engagée" : ""}${pick.counter ? ` avec un marqueur ${pick.counter}` : ""}`;
  return `Tu peux choisir une carte (${pick.types.map(typeFr).join(" ou ")}) à mettre ${where} (le reste ira ${rest === "bottom" ? "au-dessous de ta bibliothèque" : "au cimetière"})`;
}

/**
 * Un effet qui demande de choisir des cartes (recherche dans la bibliothèque,
 * carte d'une main révélée) : la résolution attend le choix du contrôleur.
 */
function startCardChoice(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): boolean {
  const controller = g.players[card.controllerId]!;
  for (const [index, effect] of effects.entries()) {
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
    if (card.choices?.[index]) continue;
    // Malevolent Hermit : « counter target spell unless its controller pays {3} » : son contrôleur répond (et paie) avant la résolution.
    if (effect.type === "counter" && effect.unlessPay) {
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      if (t && t.zone === "stack" && !t.ability && !cantBeCountered(g, t)) {
        card.cardChoice = {
          index,
          options: [card.instanceId],
          min: 0,
          max: 1,
          label: `Payer ${effect.unlessPay} pour que ${cardName(g, t)} ne soit pas contré(e) ?`,
          playerId: t.controllerId,
          confirm: true,
          payMana: effect.unlessPay,
        };
        log(g, null, `${g.players[t.controllerId]!.name} peut payer ${effect.unlessPay} pour éviter que ${cardName(g, t)} soit contré(e).`);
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
      if (options.length <= effect.count && typed.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      if (typed.length > 0) {
        card.cardChoice = { index, options, min: 1, max: Math.min(effect.count, options.length), label: `Choisis ${plural(effect.count, "carte")} de ta main à défausser (une seule suffit si c'est une carte ${effect.unlessType === "artifact" ? "d'artefact" : effect.unlessType})`, lessIfType: effect.unlessType! };
        return true;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à défausser` };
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
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main piochées ce tour (à payer en points de vie ou à remettre sur le dessus de ta bibliothèque)` };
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
      card.cardChoice = { index, options, min: 0, max, label: `Choisis les cartes que tu gardes en payant ${effect.life} points de vie chacune (les autres vont sur le dessus de ta bibliothèque)` };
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
    // Rishkar's Expertise : on pioche, puis on peut choisir un sort de sa main de valeur de mana bornée (lancé pendant la résolution).
    if (effect.type === "castFromHandFree") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0));
        card.drewFirst = true;
      }
      const options = controller.zones.hand.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        return !!d && !/\bLand\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine) && d.manaValue <= effect.maxMv;
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort de valeur de mana ${effect.maxMv} ou moins de ta main à lancer sans payer son coût de mana` };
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
        if (effect.land) return /\bLand\b/.test(t);
        if (effect.lesserPower && !((parseInt(d?.faces?.[0]?.power ?? d?.power ?? "0", 10) || 0) < maxPower)) return false;
        return /\bCreature\b/.test(t) && (!effect.subtype || typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", effect.subtype));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const label = effect.land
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
        card.cardChoice = { index, options, min: 1, max: Math.min(n, options.length), label: `Choisis les cibles qui se partagent ${plural(n, `marqueur ${effect.kind}`, `marqueurs ${effect.kind}`)} (au moins un chacune)` };
        return true;
      }
      continue;
    }
    // Annihilateur : le joueur défenseur choisit ses permanents à sacrifier.
    // Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné choisit ses sacrifices, dans l'ordre du tour.
    if (effect.type === "sacrificeMany") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer)) {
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
        continue;
      }
      const what = effect.legendary ? "carte(s) légendaire(s)" : plural(max, "carte");
      const rest = effect.rest === "bottom" ? "au-dessous de ta bibliothèque" : "au cimetière";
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
    // Ingenious Smith, Wakanda Forever! : chaque prise est un choix facultatif d'une carte parmi celles du dessus.
    if (effect.type === "digPicks") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
      let asked = false;
      const seenKey = digSeenKey(index);
      for (const [k, pick] of effect.picks.entries()) {
        const key = digPickKey(index, k);
        if (card.choices?.[key]) continue;
        const taken = effect.picks.slice(0, k).flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []);
        const options = looked.filter((id) => !taken.includes(id) && typeLineMatches(currentTypeLine(g, g.cards[id]!), pick.types));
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
      continue;
    }
    // Roots of Wisdom : une carte du cimetière (ou des cartes qui vont être meulées) d'un des types demandés.
    if (effect.type === "returnChoose") {
      const before = effects[index - 1];
      const n = before?.type === "mill" && before.who === "you" && typeof before.count === "number" ? before.count : 0;
      const options = [...controller.zones.graveyard, ...controller.zones.library.slice(0, n)].filter((id) => {
        const data = g.cardData[g.cards[id]!.cardId];
        const line = data?.typeLine ?? "";
        return effect.kinds.some((k) => (k.type ? typeLineMatches(line, [k.type]) : typeLineHasCreatureType(line, data?.oracleText ?? "", k.subtype!)));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      for (const id of options) addRevealed(g.cards[id]!, g.turnOrder);
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la carte (${effect.kinds.map((k) => (k.type ? typeFr(k.type) : k.subtype)).join(" ou ")}) à reprendre en main` };
      return true;
    }
    // T'Chaka : les cartes qui vont être meulées par l'effet précédent ; une du bon type peut revenir en main.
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
    // Beseech the Mirror : lancer la carte trouvée gratuitement ? (la question se pose une fois la carte connue)
    if (effect.type === "castExiledFree") {
      const found = effects[index - 2]?.type === "search" ? card.choices?.[index - 2] : effects[index - 1]?.type === "search" ? card.choices?.[index - 1] : undefined;
      const id = found?.[0];
      const data = id ? g.cardData[g.cards[id]?.cardId ?? ""] : undefined;
      if (!card.bargained || !id || !data || data.manaValue > effect.maxMv || /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: [card.instanceId], min: 0, max: 1, label: `Lancer ${data.name} sans payer son coût de mana ? (sinon elle va dans ta main)`, confirm: true };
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
      const isBasic = (id: CardInstanceId) => /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      // Tuteurs filtrés (Sisay) : légendaire, valeur de mana bornée (calculée maintenant, à la résolution).
      const isLegendary = (id: CardInstanceId) => /\bLegendary\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      const mv = effect.mv;
      const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const bound = mv
        ? resolveAmount(mv.amount, card.xValue ?? 0, 0, {
            quantity: (q) =>
              "of" in q && q.of === "self" && self?.zone === "battlefield"
                ? Math.max(0, creatureStats(g, self)[q.stat])
                : "sacrificed" in q
                  ? Math.max(0, (card.ability?.sacrificedStats ?? card.sacrificedStats)?.[q.sacrificed] ?? 0)
                  : 0,
          })
        : 0;
      const mvOk = (id: CardInstanceId) => {
        if (!mv) return true;
        const v = g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
        return mv.cmp === "lt" ? v < bound : v <= bound;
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
      const fits = (id: CardInstanceId) => typeOk(id, effect.types) && (!effect.basic || isBasic(id)) && (!effect.legendary || isLegendary(id)) && mvOk(id) && colorOk(id);
      options = (libraryOwner ?? searcher).zones.library.filter(fits);
      // Finale of Devastation : « Search your library and/or graveyard » (le cimetière du lanceur aussi).
      if (effect.alsoGraveyard && !libraryOwner) options.push(...searcher.zones.graveyard.filter(fits));
      const what = [
        effect.basic ? "terrain de base" : [effect.legendary ? "légendaire" : "", effect.types.join(", "), effect.colors ? effect.colors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(" ou ") : ""].filter(Boolean).join(" "),
        mv ? `valeur de mana ${mv.cmp === "lt" ? "inférieure à" : "au plus"} ${bound}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const n = effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, 0)) : (effect.count ?? 1);
      label = `Choisis ${n > 1 ? `jusqu'à ${n} cartes` : "une carte"}${what ? ` (${what})` : ""} de ${libraryOwner ? `la bibliothèque de ${libraryOwner.name}` : effect.alsoGraveyard ? "ta bibliothèque ou ton cimetière" : "ta bibliothèque"}${effect.split ? " : la première va sur le champ de bataille engagée, les autres en main" : ""}`;
      for (const id of options) addRevealed(g.cards[id]!, [chooser.id]);
      if (hijacker) card.searchedBy = searcher.id;
    } else {
      const who = effect.who;
      const playerId = typeof who === "object" && "target" in who && legal[who.target] && targets[who.target]?.kind === "player" ? targets[who.target]!.id : undefined;
      const victim = playerId ? g.players[playerId] : undefined;
      // La main est révélée à tous avant le choix.
      for (const id of victim?.zones.hand ?? []) addRevealed(g.cards[id]!, g.turnOrder);
      options = victim ? victim.zones.hand.filter((id) => typeOk(id, effect.types)) : [];
      label = `Choisis la carte que ${victim?.name ?? "le joueur"} défausse`;
      min = options.length > 0 ? 1 : 0;
    }
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    card.cardChoice = { index, options, min, max: effect.type === "search" ? Math.min(effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, 0)) : (effect.count ?? 1), options.length) : 1, label, ...(effect.type === "search" && effect.sameLandType ? { sameLandType: true } : {}), ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
    log(g, null, `${chooser.name} choisit une carte pour ${cardName(g, card)}.`);
    return true;
  }
  return false;
}

/** Les modes choisis, triés, s'ils respectent « Choose two — » et compagnie. */
function checkModes(spec: NonNullable<SpellEffects["modes"]>, modes: number[], withCommander: boolean): number[] {
  // Planewide Celebration : le même mode peut être choisi plusieurs fois (700.2d), et le nombre de modes est exact.
  const chosen = (spec.repeat ? [...modes] : [...new Set(modes)]).sort((a, b) => a - b);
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
function grantKeywords(g: GameState, card: CardInstance, keywords: string[], untilTurnOf?: PlayerId): void {
  if (keywords.length === 0) return;
  addContinuousEffect(g, { layer: 6, duration: untilTurnOf ? { type: "untilTurnOf", playerId: untilTurnOf } : { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "keywords", keywords: keywords.map((k) => k.toLowerCase()) } });
}

/** Donne une capacité déclenchée (texte « At the beginning of … ») jusqu'à la fin du tour (couche 6, 613.1f). */
function grantAbilityText(g: GameState, card: CardInstance, text: string): void {
  addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "ability", text } });
}

/** Un sort ou une capacité modale (« Choose one or more — ») attend le choix de son contrôleur. */
function startModes(g: GameState, card: CardInstance, effects: SpellEffects): boolean {
  if (!effects.modes || card.modes?.chosen) return false;
  // Kimoyo Beads : tous les modes ont déjà été choisis, rien à faire.
  const done = effects.modes.exclusive && card.ability ? (g.cards[card.ability.sourceId]?.modesChosen ?? []) : [];
  if (effects.modes.exclusive && done.length >= effects.modes.list.length) {
    card.modes = { chosen: [] };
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
  if (!p || (card.zone !== "exile" && card.zone !== "graveyard" && !(card.zone === "hand" && p.fromHand))) return false;
  if (p.foretell) return g.turn.number > p.turn;
  if (p.lasting) return card.zone === "exile";
  if (p.turn !== g.turn.number) return false;
  if (p.step && g.turn.step !== p.step) return false;
  return true;
}

/** Improvisation Capstone : propose la carte suivante de la file (« any number of spells »), s'il en reste en exil. */
function promoteCastQueue(g: GameState, playerId: PlayerId, queue: CardInstanceId[] | undefined): void {
  const rest = [...(queue ?? [])];
  while (rest.length > 0) {
    const id = rest.shift()!;
    const c = g.cards[id];
    if (c && c.zone === "exile" && c.castPermission) {
      g.pendingCast = { cardId: id, playerId, declined: "stay", ...(rest.length > 0 ? { queue: rest } : {}) };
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

/** Un éphémère ou un rituel résolu va au cimetière, ou en exil avec le rebond. */
function finishSpell(g: GameState, card: CardInstance): void {
  const data = g.cardData[card.cardId];
  if (card.castFromHand && g.settings.enforceRules && /^Rebound\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "")) {
    const owner = card.ownerId;
    const name = cardName(g, card);
    const exiled = moveCardTo(g, card.instanceId, "exile", "top");
    exiled.rebound = owner;
    log(g, null, `${name} est exilé (rebond) : ${g.players[owner]!.name} pourra le relancer gratuitement à son prochain entretien.`);
    return;
  }
  // « Exile ~. » (Teferi's Protection).
  if (g.settings.enforceRules && !card.ability && spellEffectsOf(g, card)?.exileSelf) {
    const name = cardName(g, card);
    const copy = card.spellCopy;
    moveCardTo(g, card.instanceId, "exile", "top");
    log(g, null, `${name} est exilé(e).`);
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
function copySpellOnStack(g: GameState, spell: CardInstance, controllerId: PlayerId, newTargets?: boolean): CardInstance {
  const copy = newInstance(g, spell.cardId, controllerId, "stack");
  copy.faceIndex = spell.faceIndex;
  copy.isToken = true;
  copy.spellCopy = true;
  if (spell.targets) copy.targets = spell.targets.map((t) => ({ ...t }));
  if (spell.xValue !== undefined) copy.xValue = spell.xValue;
  if (spell.modes) copy.modes = structuredClone(spell.modes);
  if (spell.castWithCommander) copy.castWithCommander = true;
  if (spell.chapter !== undefined) copy.chapter = spell.chapter;
  g.stack.push(copy.instanceId);
  const specs = spell.targets && spell.targets.length > 0 ? spellEffectsOf(g, copy)?.targets : undefined;
  if (newTargets && specs && specs.length > 0) copy.newTargets = true;
  else emitTargeted(g, copy);
  return copy;
}

/** Index du choix « enter as a copy » dans `choices` d'un sort de permanent. */
const COPY_CHOICE = -1;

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
    log(g, null, `${name} se résout.`);
    applySpellEffects(g, card, withModes(effects, card), targets, legal);
    if (effects.unknown.length > 0) {
      log(g, null, `À appliquer à la main pour ${name} : « ${effects.unknown.join(" ")} »`);
    }
    if (lateSurveilPending(g.cards[id])) return;
    if (g.cards[id]?.zone === "stack") finishSpell(g, g.cards[id]!);
  } else {
    // Une aura dont la cible est devenue invalide va au cimetière (règle 608.3b).
    const data0 = g.cardData[card.cardId];
    const aura = card.targets?.length && data0 ? auraTarget(typeLine, data0.faces?.[card.faceIndex]?.oracleText ?? data0.oracleText) : null;
    const host = aura ? card.targets![0]! : null;
    if (aura && host && !isLegalTarget(g, aura, host, card.controllerId, id)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : elle va au cimetière.`);
      return;
    }
    // « You may have ~ enter as a copy of … » (Clone, Sakashima) : son contrôleur choisit d'abord la créature copiée.
    const asCopy = !card.faceDown && g.settings.enforceRules ? enterAsCopyOf(g.cardData[card.cardId], card.faceIndex) : undefined;
    let copyDataId: string | undefined;
    if (asCopy) {
      const chosen = card.choices?.[COPY_CHOICE];
      if (!chosen) {
        const options = Object.values(g.cards)
          .filter((c) => c.zone === "battlefield" && isCreature(g, c) && (!asCopy.yours || c.controllerId === card.controllerId) && (!asCopy.opponents || c.controllerId !== card.controllerId))
          .map((c) => c.instanceId);
        if (options.length > 0) {
          card.cardChoice = { index: COPY_CHOICE, options, min: 0, max: 1, label: `Choisis la créature que ${name} copie en arrivant (ou aucune)` };
          log(g, null, `${g.players[card.controllerId]!.name} choisit si ${name} arrive en copie d'une créature.`);
          return;
        }
      } else if (chosen[0]) {
        const copied = g.cards[chosen[0]];
        if (copied && copied.zone === "battlefield") {
          const values = copiable(g, copied);
          copyDataId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, asCopy.keepOthers, asCopy.vehicleCrew);
          log(g, null, `${name} arrive en copie de ${cardName(g, copied)}.`);
        }
      }
    }
    const evoked = card.evoked;
    // Évoquée : elle se sacrifie en arrivant (une capacité déclenchée, en même temps que les siennes).
    const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: card.controllerId, copyDataId, ...(evoked ? { grantAbilities: [EVOKE_TRIGGER] } : {}), ...(card.faceDown ? { faceDown: true } : {}) });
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
  spell?: { typeLine: string; oracleText: string; ability?: boolean },
  payWith?: ManaSource[],
): { spent: ManaType[]; life: number } {
  const cost = parseManaCost(costText);
  // Le mana réservé (Primal Beyond…) compte seulement pour les sorts du bon type.
  const usable = () => (actor.restrictedMana ?? []).filter((r) => restrictionFits(r, spell));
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
      if (only && !restrictionFits(only, spell)) throw new ActionError(`Le mana de ${cardName(g, card)} ne peut pas payer ${what}.`);
      tapForMana(g, actor, card, choice);
    }
  }
  let payment = payFromPool(poolWith(), cost, x, extraGeneric);
  while (!payment.ok) {
    const source = manual ? null : findManaSource(g, actor, payment.need, excludeId ?? "", spell);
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
  for (const m of MANA_TYPES) {
    const used = before[m] - payment.pool[m];
    const fromReserved = Math.min(used, reserved.filter((r) => r.mana === m).length);
    newPool[m] -= used - fromReserved;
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
  if (payment.life > 0) payLife(g, actor, payment.life);
  return { spent: payment.spent, life: payment.life };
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
  const draft = structuredClone(state);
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
    if (!p || p.hasConceded) continue;
    setController(g, card, playerId);
  }
}

/** Un effet de contrôle (couche 2) donne le permanent à ce joueur, puis le contrôleur est recalculé. */
function giveControl(g: GameState, card: CardInstance, playerId: PlayerId, duration: EffectDuration = { type: "forever" }): void {
  card.baseControllerId ??= card.controllerId;
  addContinuousEffect(g, { layer: 2, duration, affected: [card.instanceId], mod: { kind: "control", playerId } });
  syncControl(g);
}

/** Le permanent passe sous le contrôle d'un autre joueur (il a de nouveau le mal d'invocation). */
function setController(g: GameState, card: CardInstance, playerId: PlayerId): void {
  if (card.controllerId === playerId) return;
  removeFromZone(g, card);
  const previous = card.controllerId;
  card.controllerId = playerId;
  card.summoningSick = true;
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

function payLife(g: GameState, actor: PlayerState, amount: number): void {
  // Règle 119.8 : un joueur dont les points de vie ne peuvent pas changer ne peut pas payer de PV.
  if (amount > 0 && lifeLocked(g, actor.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
  for (const p of lifeSharers(g, actor.id)) p.life -= amount;
  emit(g, { type: "lifeLoss", playerId: actor.id, amount });
}

/**
 * Active une capacité d'un permanent (ou d'une carte du cimetière) : vérifie
 * le moment et les cibles, paie le coût, puis met la capacité sur la pile
 * (ou l'applique tout de suite pour une capacité de mana).
 */
/** Évocation : la capacité déclenchée donnée au permanent évoqué. */
const EVOKE_TRIGGER = "When this permanent enters, sacrifice this permanent.";

/** Sacrifie un permanent (« Whenever you sacrifice… » se déclenche : Ashling). */
function sacrificePermanent(g: GameState, card: CardInstance): void {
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
function tapCard(g: GameState, card: CardInstance): void {
  if (card.tapped) return;
  card.tapped = true;
  emit(g, { type: "tapped", cardId: card.instanceId, controllerId: card.controllerId });
}

function untap(g: GameState, card: CardInstance): void {
  if (!card.tapped) return;
  card.tapped = false;
  emit(g, { type: "untapped", cardId: card.instanceId });
}

/** Les points de vie de ce joueur (ou de son équipe, s'ils sont partagés) ne peuvent pas changer (Teferi's Protection). */
function lifeLocked(g: GameState, playerId: PlayerId): boolean {
  return lifeSharers(g, playerId).some((p) => p.untilNextTurn?.lifeCantChange);
}

/**
 * Met des permanents hors phase (règle 702.26) : ils restent les mêmes objets mais
 * sont traités comme s'ils n'existaient pas, sans quitter le champ de bataille (rien
 * ne se déclenche). Ce qui leur est attaché part avec eux (hors phase « indirecte »).
 */
function phaseOut(g: GameState, cards: CardInstance[]): void {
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
  const names = done.filter((c) => !c.phasedOutIndirectly).map((c) => cardName(g, c));
  const extra = done.length - names.length;
  log(g, null, `${names.join(", ")}${extra > 0 ? ` (et ${plural(extra, "carte attachée", "cartes attachées")})` : ""} ${done.length > 1 ? "passent" : "passe"} hors phase.`);
}

/** Les permanents hors phase de ces joueurs reviennent, avec ce qui leur était attaché (règle 502.1). */
function phaseIn(g: GameState, players: PlayerState[]): void {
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
      if (!c.phasedOutIndirectly) bring(c);
    }
  }
  if (back.length > 0) log(g, null, `${back.map((c) => cardName(g, c)).join(", ")} ${back.length > 1 ? "reviennent" : "revient"} (fin de la mise hors phase).`);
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
    return c;
  }
  if (what === "card") {
    const t = v.toLowerCase();
    if (!["artifact", "creature", "enchantment", "instant", "sorcery"].includes(t)) throw new ActionError("Choisis : artifact, creature, enchantment, instant ou sorcery.");
    return t;
  }
  if (!/^[A-Za-z][A-Za-z'-]*$/.test(v)) throw new ActionError("Type de créature invalide (un seul mot, en anglais : Elemental, Elf…).");
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
}

const COLOR_LETTERS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", blanc: "W", bleu: "U", noir: "B", rouge: "R", vert: "G" };

const COMBAT_STEPS: TurnStep[] = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];

const PERMANENT_TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
const CARD_TYPE_WORDS = [...PERMANENT_TYPES, "instant", "sorcery", "kindred", "tribal"];

/** Condition entre deux permanents échangés (Role Reversal, Daring Thief, Puca's Mischief, Modify Memory). */
/** Nombre de cibles obligatoires : les dernières « up to one target » peuvent manquer. */
function requiredTargets(specs: { upTo?: boolean; anyNumber?: boolean }[]): number {
  let n = specs.length;
  while (n > 0 && (specs[n - 1]!.upTo || specs[n - 1]!.anyNumber)) n--;
  return n;
}

function exchangeRelationHolds(g: GameState, a: CardInstance, b: CardInstance, relation: ExchangeRelation): boolean {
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
  } else if (card.zone !== ability.zone || card.ownerId !== actor.id) {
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
  if (ability.oncePerTurn && used.includes(usedKey)) {
    throw new ActionError(loyaltyAbility ? `${name} a déjà activé une capacité de loyauté ce tour.` : "Cette capacité s'active une seule fois par tour.");
  }
  if (cost.tap) {
    if (card.tapped) throw new ActionError(`${name} est déjà engagé.`);
    if (card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste")) {
      throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
    }
  }
  if (cost.loyalty !== undefined && cost.loyalty < 0 && (card.counters["loyauté"] ?? 0) < -cost.loyalty) {
    throw new ActionError(`${name} n'a pas assez de loyauté.`);
  }
  // War Room : autant de PV que de couleurs dans l'identité de couleur de ses commandants.
  const lifeCost = cost.lifeCommanderColors ? commanderColorCount(g, actor.id) : cost.life;
  if (lifeCost > 0 && actor.life < lifeCost) throw new ActionError(`Tu n'as pas assez de points de vie.`);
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
    for (const c of chosen) {
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.instanceId === card.instanceId || !matchesPermanent(g, c, cost.sacrifice, actor.id)) {
        throw new ActionError(`Il faut sacrifier ${count > 1 ? `${count} permanents (${label})` : `un(e) ${label}`} que tu contrôles.`);
      }
    }
    [sacrificed, ...alsoSacrificed] = chosen;
  }
  // Kethis : les cartes du cimetière à exiler, toutes différentes et autres que la source.
  let toExile: CardInstance[] = [];
  if (cost.exileFromGraveyard) {
    const { count, filter } = cost.exileFromGraveyard;
    const label = graveyardLabel(filter).replace(/^carte/, "cartes").replace(/ légendaire/, " légendaires");
    const spec = { label, graveyard: filter };
    const ids = [...new Set(exileIds)];
    if (ids.length !== count || ids.length !== exileIds.length) throw new ActionError(`Choisis ${count} ${count > 1 ? label : graveyardLabel(filter)} à exiler.`);
    toExile = ids.map((id) => getCard(g, id));
    if (toExile.some((c) => c.instanceId === card.instanceId || !isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, actor.id))) {
      throw new ActionError(`Il faut exiler ${count} ${count > 1 ? label : graveyardLabel(filter)}.`);
    }
  }
  // Trading Post : les cartes de la main à défausser pour le coût.
  let toDiscard: CardInstance[] = [];
  if (cost.discardCards) {
    const ids = [...new Set(discardIds)];
    if (ids.length !== cost.discardCards || ids.length !== discardIds.length) throw new ActionError(`Choisis ${plural(cost.discardCards, "carte")} de ta main à défausser.`);
    toDiscard = ids.map((id) => getCard(g, id));
    if (toDiscard.some((c) => c.zone !== "hand" || c.ownerId !== actor.id)) throw new ActionError("Choisis des cartes de ta main.");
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
  if (cost.removeCounter && (card.counters[cost.removeCounter.kind] ?? 0) < cost.removeCounter.count) {
    throw new ActionError(`${name} n'a pas assez de marqueurs ${cost.removeCounter.kind}.`);
  }
  const specs = ability.effects.targets;
  if (targets.length !== specs.length && !(targets.length >= requiredTargets(specs) && targets.length < specs.length)) {
    throw new ActionError(`Choisis ${specs.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
  }
  targets.forEach((t, i) => {
    if (!isLegalTarget(g, specs[i]!, t, actor.id, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${specs[i]!.label}.`);
  });
  const duplicate = duplicateTargetError(specs, targets);
  if (duplicate) throw new ActionError(duplicate);
  const anyColor = ability.effects.effects.some((e) => e.type === "manaAny" || (e.type === "manaPer" && e.mana === "any"));
  if (anyColor && (!color || !isManaType(color) || color === "C")) throw new ActionError("Choisis la couleur du mana.");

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
  for (const c of crew) tapCard(g, c);
  for (const c of tapped) tapCard(g, c);
  if (lifeCost > 0) payLife(g, actor, lifeCost);
  if (cost.loyalty !== undefined) setCounter(card, "loyauté", (card.counters["loyauté"] ?? 0) + cost.loyalty);
  if (cost.removeCounter) setCounter(card, cost.removeCounter.kind, (card.counters[cost.removeCounter.kind] ?? 0) - cost.removeCounter.count);
  if (ability.oncePerTurn) card.usedAbilities = { turn: g.turn.number, indices: [...used, usedKey] };
  if (ability.powerUp) card.powerUpUsed = [...(card.powerUpUsed ?? []), index];
  const costParts = [
    paid && paid.spent.length > 0 ? formatMana(paid.spent) : "",
    cost.tap ? "en l'engageant" : "",
    lifeCost > 0 ? `${lifeCost} PV` : "",
    cost.loyalty !== undefined ? `${cost.loyalty > 0 ? "+" : ""}${cost.loyalty} loyauté` : "",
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
    ...(grantedActivation !== undefined ? { grantedText: grantedActivation } : {}),
    ...(anyColor ? { color: color! } : {}),
    // Pyre of Heroes : la créature sacrifiée, telle qu'elle était.
    ...(sacrificed ? { eventDataId: sacrificed.cardId, eventFaceIndex: sacrificed.faceIndex } : {}),
    ...(sacrificed && isCreature(g, sacrificed) ? { sacrificedStats: creatureStats(g, sacrificed) } : {}),
    ...(crew.length > 0 ? { crewIds: crew.map((c) => c.instanceId) } : {}),
  };
  if (sacrificed) {
    const sacNames = [sacrificed, ...alsoSacrificed].map((c) => cardName(g, c));
    for (const c of [sacrificed, ...alsoSacrificed]) {
      if (cost.sacrificeExile) {
        moveCardTo(g, c.instanceId, "exile", "top");
        c.exiledWith = card.instanceId;
      } else sacrificePermanent(g, c);
    }
    costParts.push(`en ${cost.sacrificeExile ? "exilant" : "sacrifiant"} ${sacNames.join(" et ")}`);
  }
  if (ability.mana && cost.exileSelf && card.zone === "hand") costParts.push("en l'exilant de sa main");
  const how = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  if (ability.mana) {
    // Capacité de mana : pas de pile.
    log(g, actor.id, `${actor.name} active ${name}${how}.`);
    const source = { ...card, controllerId: actor.id, ability: stackAbility } as CardInstance;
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
    if (/^Cycling\b/i.test(ability.text)) emit(g, { type: "cycled", playerId: actor.id, cardId: card.instanceId, x: hasX ? xPaid : 0 });
  }
  if (toDiscard.length > 0) {
    const names = toDiscard.map((c) => cardName(g, c));
    for (const c of toDiscard) discardCard(g, c.instanceId);
    costParts.push(`en défaussant ${names.join(" et ")}`);
  }
  if (toExile.length > 0) {
    const names = toExile.map((c) => cardName(g, c));
    for (const c of toExile) moveCardTo(g, c.instanceId, "exile", "top");
    costParts.push(`en exilant ${names.join(" et ")} de son cimetière`);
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
  if (hasX) instance.xValue = xPaid;
  instance.targets = targets.map((t) => ({ ...t }));
  g.stack.push(instance.instanceId);
  emitTargeted(g, instance);
  const aimed = instance.targets.length > 0 ? ` sur ${instance.targets.map((t) => targetName(g, t)).join(", ")}` : "";
  const how2 = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  log(g, actor.id, `${actor.name} active ${name}${aimed}${how2} : « ${ability.text} ».`);
}

function tapForMana(g: GameState, actor: PlayerState, card: CardInstance, choice: number): void {
  const mana = cardManaOptions(g, card)[choice];
  if (!mana) throw new ActionError("Choix de mana invalide.");
  const owner = g.players[card.controllerId]!;
  // Capacité de mana avec effet supplémentaire (Ancient Tomb, terrains de douleur, terrains de l'Horizon) : appliqué à l'activation (605.3).
  const detail = cardManaDetailed(g, card)[choice];
  if (detail?.life) {
    if (lifeLocked(g, owner.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
    if (detail.life > owner.life) throw new ActionError(`Tu n'as pas assez de points de vie pour engager ${cardName(g, card)}.`);
  }
  tapCard(g, card);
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
    log(g, actor.id, `${actor.name} engage ${cardName(g, card)} pour ${formatMana(produced)} (réservé : ${only.subtype || "type choisi"})${plus}${lifeNote}.`);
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
): { card: CardInstance; choice: number } | null {
  let best: { card: CardInstance; choice: number; score: number } | null = null;
  for (const id of actor.zones.battlefield) {
    const card = g.cards[id]!;
    if (card.tapped || id === exclude || card.controllerId !== actor.id) continue;
    const options = cardManaOptions(g, card);
    const restrictions = cardManaRestrictions(g, card);
    options.forEach((mana, choice) => {
      const only = restrictions[choice];
      if (only && !restrictionFits(only, spell)) return;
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

/** Vitesse de rituel : son propre tour, phase principale, pile vide. */
function assertSorceryTiming(g: GameState, actor: PlayerState, what: string): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError(`Tu ne peux ${what} que pendant ton tour.`);
  assertNoResponseWindow(g);
  if (g.turn.step !== "main1" && g.turn.step !== "main2") {
    throw new ActionError(`Tu ne peux ${what} que pendant une phase principale.`);
  }
  if (g.stack.length > 0) throw new ActionError(`Tu ne peux ${what} que quand la pile est vide.`);
}

function faceTypeLine(g: GameState, card: CardInstance, faceIndex: number): string {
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
    mana: o.mana,
    ...(o.damage ? { damage: o.damage } : {}),
    ...(o.life ? { life: o.life } : {}),
    ...(o.only ? { only: { subtype: o.only.subtype === "chosen" ? (card.chosenType ?? "") : o.only.subtype, abilities: o.only.abilities, ...(o.only.anyAbility ? { anyAbility: true } : {}) } } : {}),
  }));
  // Chrome Mox : une couleur de la carte exilée avec l'empreinte (rien si elle est incolore ou n'existe plus).
  if (/^\{T\}: Add one mana of any of the exiled card's colors\.?$/m.test(oracleText)) {
    const imprinted = card.imprinted ? g.cards[card.imprinted] : undefined;
    const colors = imprinted ? (g.cardData[imprinted.cardId]?.colors ?? []).filter((c): c is ManaType => ["W", "U", "B", "R", "G"].includes(c)) : [];
    for (const c of colors) options.push({ mana: [c] });
  }
  // Reflecting Pool : « one mana of any type that a land you control could produce » (106.7 : ce que ces terrains pourraient produire maintenant).
  const could = /^\{T\}: Add one mana of any (type|color) that a land (you control|an opponent controls) could produce\.?$/im.exec(oracleText);
  if (could) {
    for (const m of landsCouldProduce(g, card.controllerId, /opponent/i.test(could[2]!))) {
      if (could[1]!.toLowerCase() === "type" || m !== "C") options.push({ mana: [m] });
    }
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
  const abilities: string[] = [];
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
function restrictionFits(r: ManaRestriction, spell: { typeLine: string; oracleText: string; ability?: boolean } | undefined): boolean {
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
function landsCouldProduce(g: GameState, playerId: PlayerId, opponents: boolean): ManaType[] {
  const found = new Set<ManaType>();
  const players = opponents ? opponentsOf(g, playerId) : [g.players[playerId]!];
  for (const p of players) {
    for (const id of p.zones.battlefield) {
      const land = g.cards[id]!;
      if (!/\bLand\b/.test(cardTypeLine(g, land))) continue;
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
        else if (/any color/i.test(add[1]!)) for (const m of ["W", "U", "B", "R", "G"] as const) found.add(m);
        for (const sym of add[1]!.matchAll(/\{([WUBRGC])\}/g)) found.add(sym[1] as ManaType);
      }
    }
  }
  return (["W", "U", "B", "R", "G", "C"] as const).filter((m) => found.has(m));
}

export function cardManaOptions(g: GameState, card: CardInstance): ManaType[][] {
  return cardManaDetailed(g, card).map((o) => o.mana);
}

function currentTypeLine(g: GameState, card: CardInstance): string {
  if (!g.cardData[card.cardId]) return "";
  return cardTypeLine(g, card);
}

function assertActive(g: GameState, actor: PlayerState): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError("Ce n'est pas ton tour.");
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
function attackDutyBreach(g: GameState, actor: PlayerState, declared: CardInstanceId[]): CardInstance | null {
  if (declared.length > 0 && maxOneCreature(g, true)) return null;
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    if (!(combatDuties(g, c).has(ATTACKS_EACH_COMBAT) || c.goadedBy?.length) || !canAttack(g, c) || declared.includes(id)) continue;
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
    if (!g.players[id]!.hasConceded) {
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
      return queue[0] === "combat" ? "beginCombat" : "main2";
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
function removeAttacker(combat: CombatState, id: CardInstanceId): void {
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
    // Toutes les blessures d'un même passage sont infligées en même temps.
    for (const hit of hits) applyCombatHit(g, hit);
    destroyLethal(g);
  }
}

function applyCombatHit(
  g: GameState,
  hit: { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number },
): void {
  const source = g.cards[hit.source]!;
  const sourceName = cardName(g, source);
  const infect = hasKeyword(g, source, "Infect");
  // Prévention et blessures doublées (Statecraft, Glacial Chasm, Goldnight Castigator…).
  const modified = modifyDamage(
    g,
    { controllerId: source.controllerId, spell: false, creature: source, combat: true, colors: colorsOf(g, source) },
    hit.card ? { card: g.cards[hit.card] } : { player: hit.player },
    hit.amount,
  );
  if (modified <= 0) {
    log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return;
  }
  hit = { ...hit, amount: modified };
  if (hit.card) {
    const target = g.cards[hit.card]!;
    // Planeswalker : les blessures retirent des marqueurs de loyauté ; bataille : des marqueurs de défense.
    if (target.hasLoyalty) target.counters["loyauté"] = Math.max(0, (target.counters["loyauté"] ?? 0) - hit.amount);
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
    emit(g, { type: "damaged", cardId: target.instanceId, amount: hit.amount });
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
    if (sharers.length > 0) emit(g, { type: "combatDamage", cardId: source.instanceId, controllerId: source.controllerId, playerId: hit.player, amount: hit.amount });
    if (sharers.length > 0) emit(g, { type: "playerDamaged", playerId: hit.player, amount: hit.amount });
    const what = infect ? plural(hit.amount, "marqueur poison", "marqueurs poison") : plural(hit.amount, "blessure");
    log(g, null, `${sourceName} inflige ${what} à ${names(sharers)}${infect ? "" : ` (${sharers[0]?.life ?? 0} PV)`}.`);
    // Monarque : le contrôleur d'une créature qui inflige des blessures de combat au monarque le devient (règle 724.2).
    if (g.monarch && sharers.some((p) => p.id === g.monarch)) setMonarch(g, source.controllerId);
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
 * cartes la quittent aussi (règle 800.4a) : on les range dans leur exil, et
 * les permanents qu'ils contrôlaient sans les posséder reviennent à leur
 * propriétaire. Si c'était leur tour, le tour passe au suivant.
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

function leaveGame(g: GameState, leaving: PlayerState[]): void {
  for (const p of leaving) p.hasConceded = true;
  // Dernière équipe en lice : la victoire est dite dans le journal (le joueur n'a pas à la deviner).
  if (evaluateOutcomeOver(g)) {
    const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => g.players[id]!);
    if (alive.length > 0) log(g, null, `${names(alive)} ${alive.length > 1 ? "gagnent" : "gagne"} la partie.`);
  }
  // Le monarque quitte la partie : le joueur actif le devient, ou le suivant dans l'ordre du tour si c'est lui qui part (règle 724.4).
  if (g.monarch && leaving.some((p) => p.id === g.monarch)) {
    const from = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const next = [...g.turnOrder.slice(from), ...g.turnOrder.slice(0, from)].map((id) => g.players[id]!).find((p) => !p.hasConceded);
    delete g.monarch;
    if (next) setMonarch(g, next.id);
  }
  if (g.settings.enforceRules) {
    const ids = new Set(leaving.map((p) => p.id));
    for (const card of Object.values(g.cards)) {
      if (card.zone === "exile" || card.zone === "planarDeck" || card.zone === "plane") continue;
      if (ids.has(card.ownerId)) {
        if (card.zone !== "library" && card.zone !== "schemes") moveCardTo(g, card.instanceId, "exile", "top");
      }
    }
    // 800.4a : les effets qui donnent à un joueur qui part le contrôle d'objets prennent fin ; les permanents reviennent au contrôleur suivant.
    if (g.continuousEffects) g.continuousEffects = g.continuousEffects.filter((e) => !(e.mod.kind === "control" && ids.has(e.mod.playerId)));
    for (const card of Object.values(g.cards)) {
      if (card.zone !== "battlefield" || !ids.has(card.controllerId)) continue;
      removeFromZone(g, card);
      card.controllerId = ids.has(card.baseControllerId ?? "") || card.baseControllerId === undefined ? card.ownerId : card.baseControllerId;
      card.baseControllerId = card.controllerId;
      g.players[card.controllerId]!.zones.battlefield.push(card.instanceId);
    }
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
      else if (next !== null) startTurn(g, next);
    }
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
function checkStateBasedActions(g: GameState): void {
  for (let guard = 0; guard < 20; guard++) {
    const before = g.log.length;
    syncControl(g);
    // Khârn the Betrayer : l'adversaire choisi pendant la prévention prend le contrôle.
    for (const card of Object.values(g.cards)) {
      if (!card.betrayedTo) continue;
      const to = card.betrayedTo;
      delete card.betrayedTo;
      if (card.zone === "battlefield" && g.players[to] && !g.players[to]!.hasConceded) giveControl(g, card, to);
    }
    destroyLethal(g);
    if (g.settings.enforceRules) {
      // Défaites : points de vie, poison, blessures de commandant, pioche dans une bibliothèque vide.
      const losers = g.turnOrder
        .map((id) => g.players[id]!)
        .filter((p) => !p.hasConceded)
        .map((p) => [p, eliminationReason(g, p, noLoseAtZeroLife(g, p.id))] as const)
        .filter(([, reason]) => reason !== null);
      if (losers.length > 0 && !evaluateOutcomeOver(g)) {
        for (const [p, reason] of losers) {
          p.lostReason = reason!;
          log(g, null, `${p.name} perd la partie (${reason}).`);
        }
        leaveGame(g, losers.map(([p]) => p));
      }
      for (const card of Object.values(g.cards)) {
        if (card.zone !== "battlefield") continue;
        // Marqueurs +1/+1 et -1/-1 : ils s'annulent.
        const plus = card.counters["+1/+1"] ?? 0;
        const minus = card.counters["-1/-1"] ?? 0;
        if (plus > 0 && minus > 0) {
          const n = Math.min(plus, minus);
          setCounter(card, "+1/+1", plus - n);
          setCounter(card, "-1/-1", minus - n);
        }
        // Planeswalker sans loyauté.
        if (card.hasLoyalty && (card.counters["loyauté"] ?? 0) <= 0 && /\bPlaneswalker\b/.test(currentTypeLine(g, card))) {
          const name = cardName(g, card);
          moveCardTo(g, card.instanceId, "graveyard", "top");
          log(g, null, `${name} n'a plus de loyauté et va au cimetière.`);
        }
      }
      // Bataille sans marqueur de défense (704.5v, 704.5w). Un Siège dont la capacité inhérente s'est déclenchée
      // (310.12b) reste jusqu'à ce qu'elle ait quitté la pile ; sinon il va au cimetière de son propriétaire.
      for (const card of Object.values(g.cards)) {
        if (card.zone !== "battlefield" || !card.hasDefense || !/\bBattle\b/.test(currentTypeLine(g, card))) continue;
        if ((card.counters["défense"] ?? 0) > 0) {
          delete card.defeatTriggered;
          continue;
        }
        const name = cardName(g, card);
        if (/\bSiege\b/.test(currentTypeLine(g, card))) {
          if (!card.defeatTriggered) {
            card.defeatTriggered = true;
            emit(g, { type: "defeated", cardId: card.instanceId });
            log(g, null, `${name} n'a plus de marqueurs de défense : sa capacité « vaincu » se déclenche.`);
            continue;
          }
          const pending = (g.events ?? []).some((e) => e.type === "defeated" && e.cardId === card.instanceId);
          if (pending || g.stack.some((id) => g.cards[id]?.ability?.sourceId === card.instanceId)) continue;
        }
        moveCardTo(g, card.instanceId, "graveyard", "top");
        log(g, null, `${name} n'a plus de marqueurs de défense : elle est vaincue.`);
      }
      // Déclencheurs d'état (603.8) : « When you have 20 or more life » (Transcendence) ; pas de nouveau déclenchement
      // tant que la capacité est encore sur la pile (ou en attente d'y être mise).
      for (const card of Object.values(g.cards)) {
        if (card.zone !== "battlefield" || card.faceDown) continue;
        for (const t of abilitiesOfCard(g, card).triggers) {
          if (t.condition.on !== "lifeAtLeast" || (g.players[card.controllerId]?.life ?? 0) < t.condition.amount) continue;
          if ((g.events ?? []).some((e) => e.type === "lifeState" && e.cardId === card.instanceId)) continue;
          if (g.stack.some((id) => g.cards[id]!.ability?.sourceId === card.instanceId && g.cards[id]!.ability?.text === t.text)) continue;
          if (g.triggerOrder?.some((o) => o.ids.some((id) => g.cards[id]?.ability?.sourceId === card.instanceId))) continue;
          emit(g, { type: "lifeState", cardId: card.instanceId });
        }
      }
      // Une saga à son dernier chapitre est sacrifiée une fois ce chapitre parti de la pile (règle 714.4).
      for (const card of Object.values(g.cards)) {
        if (card.zone !== "battlefield" || card.faceDown) continue;
        const last = sagaChapters(g.cardData[card.cardId], card.faceIndex);
        if (last === 0 || (card.counters["savoir"] ?? 0) < last) continue;
        if ((g.events ?? []).some((e) => e.type === "lore" && e.cardId === card.instanceId)) continue;
        if (g.stack.some((id) => g.cards[id]!.ability?.sourceId === card.instanceId)) continue;
        const name = cardName(g, card);
        sacrificePermanent(g, card);
        log(g, null, `${name} a fini son dernier chapitre : elle est sacrifiée.`);
      }
      // Nine Lives : exilée à neuf marqueurs.
      for (const card of Object.values(g.cards)) {
        if (card.zone !== "battlefield" || card.faceDown) continue;
        const rule = staticsOf(g, card).find((s) => s.kind === "exileAtCounters");
        if (rule && rule.kind === "exileAtCounters" && (card.counters[rule.counter] ?? 0) >= rule.count) {
          const name = cardName(g, card);
          moveCardTo(g, card.instanceId, "exile", "top");
          log(g, null, `${name} a ${rule.count} marqueurs ${rule.counter} : elle est exilée.`);
        }
      }
      legendRule(g);
      illegalAttachments(g);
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
function addCounters(g: GameState, card: CardInstance, kind: string, n: number): number {
  if (n <= 0 || countersForbiddenOn(g, card)) return 0;
  card.counters[kind] = (card.counters[kind] ?? 0) + n;
  return n;
}

/** Donne des marqueurs poison (rien si Solemnity l'interdit : « Players can't get counters »). */
function addPoison(g: GameState, players: PlayerState[], n: number): void {
  if (n <= 0 || playersCantGetCounters(g)) return;
  for (const p of players) p.poison += n;
}

function setCounter(card: CardInstance, kind: string, value: number): void {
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

function copyDataWith(g: GameState, dataId: string, faceIndex: number, except: CopyExcept): string {
  const id = `${dataId}#copie:${faceIndex}:${JSON.stringify(except)}`;
  if (g.cardData[id]) return id;
  const base = g.cardData[dataId]!;
  const face = base.faces?.[faceIndex];
  let typeLine = face?.typeLine ?? base.typeLine;
  if (except.nonLegendary) typeLine = typeLine.replace(/\bLegendary\s+/, "");
  let [types, subs] = typeLine.split(/\s+—\s+/) as [string, string | undefined];
  for (const t of except.types ?? []) {
    if (!new RegExp(`\\b${t}\\b`).test(types)) types = /\bCreature\b/.test(types) ? types.replace(/\bCreature\b/, `${t} Creature`) : `${types} ${t}`;
  }
  const subList = (subs ?? "").split(/\s+/).filter(Boolean);
  for (const sub of except.subtypes ?? []) if (!subList.includes(sub)) subList.push(sub);
  typeLine = subList.length > 0 ? `${types} — ${subList.join(" ")}` : types;
  g.cardData[id] = {
    ...base,
    id,
    name: face?.name ?? base.name,
    manaCost: face?.manaCost ?? base.manaCost,
    typeLine,
    // 707.9d : une exception qui fixe la force et l'endurance retire la capacité caractéristique de l'original qui les définit.
    oracleText: [stripPTDefinition(face?.oracleText ?? base.oracleText, face?.name ?? base.name, except.power !== undefined), ...(except.keywords ?? []).map((k) => k.replace(/^\w/, (c) => c.toUpperCase()))].filter(Boolean).join("\n"),
    keywords: [...new Set([...base.keywords, ...(except.keywords ?? []).map((k) => k.replace(/^\w/, (c) => c.toUpperCase()))])],
    power: except.power ?? face?.power ?? base.power,
    toughness: except.toughness ?? face?.toughness ?? base.toughness,
    colors: [...new Set([...base.colors, ...(except.colors ?? [])])],
    faces: undefined,
  } as CardData;
  return id;
}

/** Une Classe prend les données de son niveau : le texte des niveaux atteints (elle redevient elle-même hors du champ de bataille). */
function setClassLevel(g: GameState, card: CardInstance, level: number): void {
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
  kind: "flashback" | "disturb" | "escape" | "discard" | undefined,
  permission: CardInstance["castPermission"],
): { mana: string; reason: string; face?: number; exile: boolean; escapeN?: number; discard?: boolean } | undefined {
  if (!kind || permission) return undefined;
  if (card.zone !== "graveyard" || card.ownerId !== actor.id) throw new ActionError("Cette carte n'est pas dans ton cimetière.");
  const data = g.cardData[card.cardId]!;
  const name = cardName(g, card);
  if (kind === "flashback") {
    const cost = flashbackCost(data, 0);
    if (!cost) throw new ActionError(`${name} n'a pas de rétrospective (flashback).`);
    return { mana: cost, reason: "rétrospective", exile: true };
  }
  if (kind === "disturb") {
    const cost = disturbCost(data);
    if (!cost) throw new ActionError(`${name} n'a pas de perturbation (disturb).`);
    return { mana: cost, reason: "perturbation", face: 1, exile: true };
  }
  // Dragon Man : « You may cast this card from your graveyard by discarding a card in addition to paying its other costs. »
  if (kind === "discard") {
    if (!/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/im.test(data.faces?.[0]?.oracleText ?? data.oracleText)) {
      throw new ActionError(`${name} ne se lance pas depuis le cimetière en défaussant une carte.`);
    }
    return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: "défausse d'une carte", exile: false, discard: true };
  }
  const n = escapeGranted(g, actor.id);
  const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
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
function copiable(g: GameState, card: CardInstance): { dataId: string; faceIndex: number } {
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

/**
 * Règle des légendes (704.5j) : un joueur qui contrôle plusieurs permanents légendaires de même nom
 * en garde un de son choix (`keepLegend`) ; les autres vont au cimetière. Le choix attendu est
 * recalculé à chaque vérification (`legendChoices`).
 */
function legendRule(g: GameState): void {
  const groups: NonNullable<GameState["legendChoices"]> = [];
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
  if (groups.length > 0) g.legendChoices = groups;
  else delete g.legendChoices;
}

/**
 * Aura attachée à un objet illégal (704.5m : hôte qui ne correspond plus à « Enchant … », protection
 * contre la couleur de l'aura) → cimetière ; Équipement attaché à un permanent qui n'est plus une
 * créature ou qui en est protégé (704.5n) → il se détache et reste sur le champ de bataille.
 */
function illegalAttachments(g: GameState): void {
  for (const card of Object.values(g.cards)) {
    // Aura attachée à un joueur (704.5m) : « Enchant player / opponent ». Elle va au cimetière si le joueur
    // a quitté la partie ou ne correspond plus à la restriction (« Enchant opponent » dont le contrôleur change).
    if (card.zone === "battlefield" && !card.faceDown && card.attachedPlayer && /\bAura\b/.test(currentTypeLine(g, card))) {
      const hostPlayer = g.players[card.attachedPlayer];
      const data = g.cardData[card.cardId];
      const spec = auraTarget(currentTypeLine(g, card), data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const illegal = !hostPlayer || hostPlayer.hasConceded || !spec?.player || (spec.opponent && (hostPlayer.id === card.controllerId || areTeammates(g, hostPlayer.id, card.controllerId)));
      if (illegal) {
        moveCardTo(g, card.instanceId, "graveyard", "top");
        log(g, null, `${cardName(g, card)} est attachée à un joueur illégal et va au cimetière.`);
      }
      continue;
    }
    if (card.zone !== "battlefield" || card.faceDown || !card.attachedTo) continue;
    const host = g.cards[card.attachedTo];
    if (!host || host.zone !== "battlefield") continue;
    const typeLine = currentTypeLine(g, card);
    const name = cardName(g, card);
    if (/\bAura\b/.test(typeLine)) {
      const data = g.cardData[card.cardId];
      const oracle = data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      const spec = auraTarget(typeLine, oracle);
      const illegal = (spec?.permanent && !matchesPermanent(g, host, spec.permanent, card.controllerId)) || protectedFromObject(g, host, card);
      if (illegal) {
        moveCardTo(g, card.instanceId, "graveyard", "top");
        log(g, null, `${name} est attachée à un objet illégal et va au cimetière.`);
      }
    } else if (/\bEquipment\b/.test(typeLine) || /\bFortification\b/.test(typeLine)) {
      // Équipement : créature ; Fortification : terrain.
      const legalHost = /\bFortification\b/.test(typeLine) ? /\bLand\b/.test(currentTypeLine(g, host)) : isCreature(g, host);
      if (!legalHost || protectedFromObject(g, host, card)) {
        delete card.attachedTo;
        emitUnattached(g, card, host.instanceId);
        log(g, null, `${name} n'est plus attaché à un permanent légal : il se détache.`);
      }
    }
  }
}

/** Les créatures blessées mortellement (ou d'endurance nulle) vont au cimetière. */
function destroyLethal(g: GameState): void {
  for (const id of Object.values(g.players).flatMap((p) => [...p.zones.battlefield])) {
    const card = g.cards[id];
    if (!card || card.zone !== "battlefield" || !isCreature(g, card)) continue;
    if (!hasLethalDamage(g, card)) continue;
    // Des blessures mortelles détruisent la créature (704.5g) ; une endurance nulle ou négative ne la détruit pas (704.5f) : aucun remplacement de destruction.
    if (creatureStats(g, card).toughness > 0 && replaceDestruction(g, card)) continue;
    const name = cardName(g, card);
    moveCardTo(g, id, "graveyard", "top");
    log(g, null, `${name} meurt.`);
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
  g.turn.number += 1;
  g.turn.activePlayerId = playerId;
  // Un tour supplémentaire n'avance pas l'ordre du tour (500.7).
  if (!extra) g.turn.baseActiveId = playerId;
  delete g.turn.extraPhases;
  delete g.turn.resumeStep;
  delete g.turn.cleanupAgain;
  g.turn.planarDieRolls = 0;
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
    if (queue.length > 0 && step === (queue[0] === "combat" ? "beginCombat" : "main2")) {
      const kind = queue.shift();
      if (queue.length === 0) delete g.turn.extraPhases;
      log(g, null, kind === "combat" ? "Phase de combat supplémentaire." : "Phase principale supplémentaire.");
    } else if (queue.length === 0 && g.turn.resumeStep === step) {
      delete g.turn.resumeStep;
    }
  }
  if (step === "upkeep") {
    if (g.turn.step === "upkeep") {
      g.turn.extraUpkeeps = Math.max(0, (g.turn.extraUpkeeps ?? 0) - 1);
      log(g, null, "Étape d'entretien supplémentaire.");
    }
    g.turn.upkeeps = (g.turn.upkeeps ?? 0) + 1;
  }
  // Beseech the Mirror : la carte exilée qu'on pouvait lancer gratuitement et qui ne l'a pas été va dans la main.
  for (const c of Object.values(g.cards)) {
    if (c.zone === "exile" && c.castPermission?.toHandIfNotCast && g.stack.length === 0) {
      const name = cardName(g, c);
      moveCardTo(g, c.instanceId, "hand", "top");
      log(g, null, `${name} n'a pas été lancée : elle va dans la main de ${g.players[c.ownerId]!.name}.`);
    }
  }
  g.turn.step = step;
  // Mise hors phase : les permanents du joueur actif reviennent avant son dégagement (règle 502.1).
  if (step === "untap") phaseIn(g, activePlayers(g));
  // Provocation : elle dure jusqu'au prochain tour du joueur qui a provoqué.
  if (step === "untap") {
    const active = activePlayers(g).map((p) => p.id);
    for (const pid of g.turnOrder) {
      for (const id of g.players[pid]!.zones.battlefield) {
        const c = g.cards[id]!;
        if (!c.goadedBy) continue;
        c.goadedBy = c.goadedBy.filter((by) => !active.includes(by));
        if (c.goadedBy.length === 0) delete c.goadedBy;
      }
    }
  }
  // Myriade : les jetons sont exilés à la fin du combat.
  if ((step === "endCombat" || step === "main2" || step === "end") && g.endOfCombatExile?.length) {
    for (const id of g.endOfCombatExile) {
      const c = g.cards[id];
      if (c?.zone === "battlefield") moveCardTo(g, id, "exile", "top");
    }
    delete g.endOfCombatExile;
  }
  // The Eternal Wanderer : les cartes exilées reviennent au début de l'étape de fin de leur propriétaire.
  if (step === "end" && g.delayedReturns?.length) {
    const due = g.delayedReturns.filter((r) => isActivePlayer(g, r.playerId));
    g.delayedReturns = g.delayedReturns.filter((r) => !due.includes(r));
    for (const r of due) {
      const c = g.cards[r.cardId];
      if (!c || c.zone !== "exile") continue;
      moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: c.ownerId });
      log(g, null, `${cardName(g, c)} revient sur le champ de bataille.`);
    }
  }
  if (step === "upkeep" || step === "draw" || step === "main1" || step === "beginCombat" || step === "end") {
    for (const p of activePlayers(g)) emit(g, { type: "step", step, playerId: p.id });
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
        const from = card.counters["savoir"] ?? 0;
        if (addCounters(g, card, "savoir", 1) === 0) continue;
        log(g, null, `${cardName(g, card)} reçoit un marqueur de savoir (${from + 1}).`);
        emit(g, { type: "lore", cardId: id, from, to: from + 1 });
      }
    }
  }
  // « Until your next turn » : les effets du joueur actif prennent fin au début de son tour.
  if (step === "untap") {
    const active = new Set(activePlayers(g).map((p) => p.id));
    for (const id of active) endEffectsUntilTurnOf(g, id);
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
        log(g, null, `${names(players)} n'${players.length > 1 ? "ont" : "a"} aucune créature pouvant attaquer.`);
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
      // Les blessures et les effets « jusqu'à la fin du tour » disparaissent (règle 514.2).
      for (const card of Object.values(g.cards)) {
        delete card.damage;
        delete card.deathtouched;
        delete card.damagedBy;
        delete card.blockRequirements;
        delete card.regenerationShield;
        delete card.ptBoost;
        delete card.ptSwitches;
        delete card.crewed;
        delete card.crewedBy;
        if (card.tempCopyRevert) {
          card.cardId = card.tempCopyRevert;
          delete card.tempCopyRevert;
          if (card.copyBaseId === card.cardId) delete card.copyBaseId;
        }
        if (card.animated && !card.animated.forever) delete card.animated;
      }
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
      for (const p of players) {
        for (const id of p.zones.battlefield) {
          const c = g.cards[id]!;
          // « doesn't untap during your untap step » (Traxos, Claustrophobia).
          if (c.tapped && g.settings.enforceRules && doesntUntap(g, c)) {
            log(g, null, `${cardName(g, c)} ne se dégage pas.`);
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
        const excess = p.zones.hand.length - MAX_HAND_SIZE;
        if (excess > 0 && !hasNoMaxHandSize(g, p.id)) {
          log(g, null, `${p.name} a ${p.zones.hand.length} cartes en main et doit en défausser ${excess} (maximum ${MAX_HAND_SIZE}).`);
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
  return Math.max(0, player.zones.hand.length - MAX_HAND_SIZE);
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
function setMonarch(g: GameState, playerId: PlayerId): void {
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

function drawCards(g: GameState, player: PlayerState, count: number): void {
  const library = player.zones.library;
  const drawn = Math.min(count, library.length);
  for (let i = 0; i < drawn; i++) {
    const drawnId = library[0]!;
    moveCardTo(g, drawnId, "hand", "top");
    const before = player.drawsThisTurn?.turn === g.turn.number ? player.drawsThisTurn.count : 0;
    player.drawsThisTurn = { turn: g.turn.number, count: before + 1 };
    player.drawnThisTurn = { turn: g.turn.number, ids: [...(player.drawnThisTurn?.turn === g.turn.number ? player.drawnThisTurn.ids : []), drawnId] };
    // Orcish Bowmasters : combientième carte piochée pendant l'étape de pioche de ce tour.
    const inStep = g.turn.step === "draw" ? (player.drawStepDraws?.turn === g.turn.number ? player.drawStepDraws.count : 0) + 1 : 0;
    if (inStep > 0) player.drawStepDraws = { turn: g.turn.number, count: inStep };
    emit(g, { type: "draw", playerId: player.id, nth: before + 1, ...(inStep > 0 ? { drawStepNth: inStep } : {}) });
  }
  log(g, player.id, `${player.name} pioche ${plural(drawn, "carte")}.`);
  if (drawn < count) {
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
  for (const id of [...g.plane]) moveCardTo(g, id, "planarDeck", "bottom");
  // Le dessus a pu changer si la pioche ne contenait qu'un plan.
  const plane = moveCardTo(g, g.planarDeck[0]!, "plane", "top");
  log(g, actor.id, `${actor.name} se rend sur le plan ${cardName(g, plane)}.`);
}

function names(players: PlayerState[]): string {
  const list = players.map((p) => p.name);
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} et ${list.at(-1)}`;
}

export function cardName(g: GameState, card: CardInstance): string {
  const data: CardData | undefined = g.cardData[card.cardId];
  if (!data) return "une carte";
  // Un effet qui donne un nom (Witness Protection) joue dans les couches.
  if (card.zone === "battlefield" && !card.faceDown) {
    const named = characteristics(g, card).name;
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

function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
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
 * Joueur attaqué par une créature qui arrive « tapped and attacking » : celui
 * qu'attaque la source (Kari Zev, Shadowfax), sinon celui d'un autre attaquant
 * du joueur, sinon son seul adversaire. `undefined` hors combat.
 */
function attackDefender(g: GameState, sourceId: CardInstanceId | undefined, playerId: PlayerId): PlayerId | undefined {
  if (!g.combat) return undefined;
  const bySource = sourceId ? g.combat.attackers[sourceId] : undefined;
  if (bySource) return bySource;
  const other = Object.entries(g.combat.attackers).find(([id]) => g.cards[id]?.controllerId === playerId)?.[1];
  if (other) return other;
  const opponents = g.turnOrder.filter((id) => id !== playerId && !g.players[id]!.hasConceded);
  return opponents.length === 1 ? opponents[0] : undefined;
}

/** Divine Visitation : le jeton qui remplace les jetons de créature que ce joueur crée. */
function tokenReplacement(g: GameState, playerId: PlayerId): TokenSpec | undefined {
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
function drawFirstCount(g: GameState, controller: PlayerState, count: Amount, x: number, sacrificedStats?: { power: number; toughness: number; manaValue?: number }): number {
  const mine = () => controller.zones.battlefield.map((id) => g.cards[id]!);
  return resolveAmount(count, x, 0, {
    count: (filter) => mine().filter((c) => matchesPermanent(g, c, { ...filter, controller: "you" }, controller.id)).length,
    quantity: (q) => ("sacrificed" in q ? Math.max(0, sacrificedStats?.[q.sacrificed] ?? 0) : "greatest" in q ? Math.max(0, ...mine().filter((c) => isCreature(g, c) && matchesPermanent(g, c, q.filter, controller.id)).map((c) => creatureStats(g, c)[q.greatest])) : 0),
  });
}
